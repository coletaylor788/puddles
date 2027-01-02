"""Bounded saved-login recovery without credentials or live service access."""

import puddles_browser_auth as browser_auth
import pytest
from puddles_browser_auth import BrowserAuth, Site
from puddles_browser_auth.errors import AuthError


class Page:
    def __init__(self):
        self.elapsed = 0.0
        self.submissions = 0
        self.ready_at = None
        self.autofill_at = 5.0
        self.redirect_at = 3.0
        self.login_origin = "https://login.example.invalid"
        self.password_count = 1

    @property
    def url(self):
        return self.login_origin if self.elapsed >= self.redirect_at else "https://app.example.invalid/"

    def goto(self, _url, **_kwargs):
        pass

    def locator(self, selector):
        assert selector in ('input[type="password"]', 'button[type="submit"]')
        return Element(self, selector)

    def wait_for_timeout(self, milliseconds):
        self.elapsed += milliseconds / 1000


class Element:
    def __init__(self, page, selector):
        self.page, self.selector = page, selector

    def count(self):
        return self.page.password_count if self.selector.startswith("input") else 1

    def is_visible(self):
        return self.page.elapsed >= self.page.redirect_at

    def is_enabled(self):
        return True

    def evaluate(self, expression):
        # The only permitted observation is filled/not-filled, never a value.
        assert expression == "el => el.value.length > 0"
        return self.page.elapsed >= self.page.autofill_at

    def click(self, *, timeout):
        assert 0 < timeout <= 10000
        self.page.submissions += 1
        self.page.ready_at = self.page.elapsed + 4


@pytest.fixture
def renewal(tmp_path, monkeypatch):
    page = Page()
    auth = BrowserAuth(tmp_path / "auth", Site(
        "https://app.example.invalid/", "https://api.example.invalid/graphql",
        "https://app.example.invalid/renew", ("https://login.example.invalid",),
    ))
    monkeypatch.setattr(auth, "start", lambda: type("Context", (), {"pages": [page]})())
    monkeypatch.setattr(browser_auth.time, "monotonic", lambda: page.elapsed)
    return auth, page


def test_late_redirect_autofill_and_callback_are_verified(renewal):
    auth, page = renewal

    def verify():
        if page.ready_at is None or page.elapsed < page.ready_at:
            raise AuthError("NEEDS_USER_LOGIN")

    auth.open_login(verify=verify)
    assert page.submissions == 1
    assert page.elapsed >= 9
    diagnostic = auth.status()["loginDiagnostic"]
    assert diagnostic["outcome"] == "passed"
    assert diagnostic["submitted"] is True
    assert diagnostic["identityVerified"] is True
    # The cached safe observation survives a new host client.
    assert BrowserAuth(auth.directory, auth.site).status()["loginDiagnostic"] == diagnostic


def test_silent_renewal_needs_no_form_submission(renewal):
    auth, page = renewal

    def verify():
        if page.elapsed < 2:
            raise AuthError("NEEDS_USER_LOGIN")

    auth.open_login(verify=verify)
    assert page.submissions == 0
    assert page.elapsed == 2


@pytest.mark.parametrize("case", ["empty", "mfa", "ambiguous"])
def test_unresolved_login_is_bounded_and_never_resubmitted(renewal, case):
    auth, page = renewal
    if case == "empty":
        page.autofill_at = 1000
    if case == "ambiguous":
        page.password_count = 2

    def verify():
        raise AuthError("NEEDS_USER_LOGIN")

    with pytest.raises(AuthError, match="NEEDS_USER_LOGIN"):
        auth.open_login(verify=verify)
    assert page.elapsed == 60
    assert page.submissions == (1 if case == "mfa" else 0)
    assert auth.status()["authentication"] == "needs_user_login"
    diagnostic = auth.status()["loginDiagnostic"]
    assert diagnostic["outcome"] == "failed"
    assert diagnostic["reason"] == {"empty": "password_not_filled", "mfa": "identity_unverified",
                                     "ambiguous": "login_form_missing"}[case]


@pytest.mark.parametrize("code", ["ACCOUNT_MISMATCH", "PROVIDER_ERROR"])
def test_non_authentication_failure_does_not_submit_or_retry(renewal, code):
    auth, page = renewal

    def verify():
        raise AuthError(code)

    with pytest.raises(AuthError, match=code):
        auth.open_login(verify=verify)
    assert page.submissions == 0
    assert page.elapsed == 0


def test_unknown_origin_never_receives_saved_login_submission(renewal):
    auth, page = renewal
    page.login_origin = "https://unexpected.example.invalid"

    def verify():
        raise AuthError("NEEDS_USER_LOGIN")

    with pytest.raises(AuthError, match="NEEDS_USER_LOGIN"):
        auth.open_login(verify=verify)
    assert page.submissions == 0
    assert page.elapsed == 3


def test_operator_login_returns_control_without_submitting(renewal):
    auth, page = renewal
    auth.open_login(interactive=True)
    assert page.elapsed == 0
    assert page.submissions == 0


def test_pending_site_verification_preserves_single_submission(renewal):
    auth, page = renewal
    checks = []

    def prepare(_page, deadline):
        checks.append(page.elapsed)
        assert deadline == 60
        return page.elapsed >= 10

    def verify():
        if page.ready_at is None or page.elapsed < page.ready_at:
            raise AuthError("NEEDS_USER_LOGIN")

    auth.open_login(verify=verify, before_submit=prepare)
    assert len(checks) > 1
    assert page.submissions == 1
    assert page.elapsed >= 14
    assert auth.status()["loginDiagnostic"]["verificationReady"] is True


@pytest.mark.parametrize("change", ["origin", "form", "error", "deadline"])
def test_callback_changes_cannot_submit_stale_form(renewal, change):
    auth, page = renewal

    def prepare(_page, _deadline):
        if change == "origin":
            page.login_origin = "https://unexpected.example.invalid"
        elif change == "form":
            page.password_count = 2
        elif change == "error":
            raise AuthError("NEEDS_USER_LOGIN")
        else:
            page.elapsed = 60
        return True

    def verify():
        raise AuthError("NEEDS_USER_LOGIN")

    with pytest.raises(AuthError, match="NEEDS_USER_LOGIN"):
        auth.open_login(verify=verify, before_submit=prepare)
    assert page.submissions == 0


def test_pending_verification_diagnostic_distinguishes_autofill(renewal):
    auth, page = renewal

    def prepare(_page, _deadline):
        return False

    prepare.observations = {"challengePresent": True, "checkboxPresent": True,
                            "checkboxClicked": True, "verificationResponsePresent": False,
                            "credential": "must never escape"}
    with pytest.raises(AuthError):
        auth.open_login(verify=lambda: (_ for _ in ()).throw(AuthError("NEEDS_USER_LOGIN")),
                        before_submit=prepare)
    diagnostic = auth.status()["loginDiagnostic"]
    assert diagnostic["passwordFilled"] is True
    assert diagnostic["reason"] == "verification_pending"
    assert diagnostic["checkboxClicked"] is True
    assert diagnostic["verificationResponsePresent"] is False
    assert "credential" not in diagnostic
    assert page.submissions == 0


@pytest.mark.parametrize("operation", ["start", "goto", "click"])
def test_diagnostic_retains_failure_stage_without_exception_text(renewal, monkeypatch, operation):
    auth, page = renewal
    secret = "password cookie URL containing secret"

    def failed(*_args, **_kwargs):
        raise RuntimeError(secret)

    if operation == "start":
        monkeypatch.setattr(auth, "start", failed)
    elif operation == "goto":
        monkeypatch.setattr(page, "goto", failed)
    else:
        monkeypatch.setattr(Element, "click", failed)
    with pytest.raises(AuthError):
        auth.open_login(verify=lambda: (_ for _ in ()).throw(AuthError("NEEDS_USER_LOGIN")))
    diagnostic = auth.status()["loginDiagnostic"]
    assert diagnostic["stage"] == {"start": "account_lock", "goto": "navigate", "click": "submit"}[operation]
    assert diagnostic["reason"] == ("navigation_failed" if operation == "goto" else "browser_error")
    assert secret not in (auth.directory / "login-diagnostic.json").read_text()
    assert diagnostic["submitted"] is False
    if operation == "click":
        assert diagnostic["submissionAttempted"] is True


def test_status_redacts_unrecognized_persisted_diagnostics(renewal):
    from puddles_browser_auth.state import atomic_json

    auth, _page = renewal
    atomic_json(auth.directory / "login-diagnostic.json", {
        "version": 1, "stage": "https://secret.invalid/?password=value", "outcome": "failed",
        "reason": "password_not_filled", "passwordFilled": "secret", "cookie": "secret",
        "startedAt": "2027-01-02T00:00:00+00:00", "elapsedMs": 100000000000,
    })
    assert auth.status()["loginDiagnostic"] == {
        "version": 1, "outcome": "failed", "reason": "password_not_filled",
        "startedAt": "2027-01-02T00:00:00+00:00",
    }
