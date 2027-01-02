"""Shared browser auth. Callers must be trusted host code, never agent sandboxes."""

import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urlsplit

from .chrome import HostChrome
from .diagnostics import LoginDiagnostic, read_diagnostic
from .errors import AuthError
from .state import account_lock, atomic_json, private_directory, read_private


def now():
    return datetime.now(UTC).isoformat()


@dataclass(frozen=True)
class Site:
    home: str
    api: str
    renew: str
    login_origins: tuple[str, ...]


class BrowserAuth:
    def __init__(self, directory: Path, site: Site, executable: str | None = None, *, debug_port: int = 9223):
        self.directory = private_directory(directory)
        self.site = site
        for url in (site.home, site.api, site.renew):
            if urlsplit(url).scheme != "https":
                raise AuthError("INVALID_AUTH_CONFIG")
        self.executable = executable
        self.debug_port = debug_port
        self.chrome = None
        self.browser = None
        self.webdriver = None
        self.download_session = None
        self.context = None
        self.http_context = None
        self.driver = None
        self.lock = None
        self.login_diagnostic = None

    def status(self):
        state = read_private(self.directory / "status.json", {})
        return {
            "status": "ok",
            "authentication": state.get("authentication", "unknown"),
            "observedAt": state.get("observedAt"),
            "loginDiagnostic": read_diagnostic(self.directory),
            "guidance": "Open Rocket Money Login on the host desktop."
            if state.get("authentication") != "ready"
            else None,
        }

    def mark(self, state):
        atomic_json(
            self.directory / "status.json",
            {"authentication": state, "observedAt": now()},
        )

    def start(self):
        if self.context:
            return self.context
        lock = account_lock(self.directory, timeout=2)
        lock.__enter__()
        self.lock = lock
        try:
            from playwright.sync_api import sync_playwright

            self.chrome = HostChrome(
                private_directory(self.directory / "chrome"), self.executable, self.debug_port
            )
            if self.login_diagnostic:
                self.login_diagnostic.stage = "chrome_start"
            endpoint = self.chrome.start()
            if self.login_diagnostic:
                self.login_diagnostic.observe(chromeStarted=True)
                self.login_diagnostic.stage = "controller_attach"
            # Chrome runs before the controller, with its normal native autofill.
            self.driver = sync_playwright().start()
            self.browser = self.driver.chromium.connect_over_cdp(endpoint, timeout=30000)
            if len(self.browser.contexts) != 1:
                raise RuntimeError("Owned Chrome context is unavailable")
            self.context = self.browser.contexts[0]
            if self.login_diagnostic:
                self.login_diagnostic.observe(controllerAttached=True)
            page = self.context.pages[0] if self.context.pages else self.context.new_page()
            self.download_session = self.browser.new_browser_cdp_session()
            self.download_session.send("Browser.setDownloadBehavior", {"behavior": "deny"})
            self.webdriver = page.evaluate("navigator.webdriver")
            if self.login_diagnostic:
                self.login_diagnostic.observe(automationFlag=self.webdriver)
            if self.webdriver is not False:
                raise RuntimeError("Chrome automation flag is unexpected")
            state = read_private(self.directory / "session.json")
            if self.login_diagnostic:
                self.login_diagnostic.stage = "restore_session"
            if state:
                # APIRequestContext shares the browser cookie jar, so there is one
                # owner for browser and HTTP updates. Restore session-only cookies too.
                self.context.add_cookies(state.get("cookies", []))
            return self.context
        except Exception:  # noqa: BLE001 - sanitize host/provider failures
            self.close()
            self.mark("unavailable")
            raise AuthError("AUTH_UNAVAILABLE") from None

    def start_http(self):
        """Use saved cookies without launching Chrome; reuse a live browser jar."""
        if self.context or self.http_context:
            return
        lock = account_lock(self.directory, timeout=2)
        lock.__enter__()
        self.lock = lock
        try:
            from playwright.sync_api import sync_playwright

            self.driver = sync_playwright().start()
            self.http_context = self.driver.request.new_context(
                storage_state=read_private(self.directory / "session.json", {"cookies": [], "origins": []}),
                timeout=30000,
            )
        except Exception:  # noqa: BLE001 - never expose host or credential diagnostics
            self.close()
            raise AuthError("AUTH_UNAVAILABLE") from None

    def post(self, body):
        request = self.http_context or self.start().request
        try:
            response = request.post(
                self.site.api, data=body, timeout=30000, max_redirects=0, max_retries=0
            )
            try:
                if response.status in (401, 403):
                    self.mark("expired")
                    raise AuthError("NEEDS_USER_LOGIN")
                if response.status < 200 or response.status >= 300:
                    raise AuthError("PROVIDER_ERROR")
                raw = response.body()
                if len(raw) > 16 * 1024 * 1024:
                    raise AuthError("LIMIT_EXCEEDED")
                import json

                value = json.loads(raw)
                if not isinstance(value, dict):
                    raise AuthError("PROVIDER_ERROR")
                self.persist()
                return value
            finally:
                response.dispose()
        except AuthError:
            raise
        except Exception:  # noqa: BLE001 - sanitize host/provider failures
            # A user may close the private browser window. Retire dead handles so
            # the next call can reopen the saved session instead of staying stuck.
            self.close()
            self.mark("unavailable")
            raise AuthError("PROVIDER_ERROR") from None

    def persist(self):
        context = self.http_context or self.context
        if context:
            # Deliberately host-private; never returned through MCP or logs.
            atomic_json(self.directory / "session.json", context.storage_state())

    def open_login(self, interactive=False, *, verify: Callable[[], None] | None = None,
                   before_submit: Callable[[object, float], bool] | None = None):
        if not interactive and verify is None:
            raise AuthError("INVALID_AUTH_CONFIG")
        self.mark("renewing")
        diagnostic = LoginDiagnostic(self.directory, interactive)
        self.login_diagnostic = diagnostic
        submitted = False
        next_check = 0.0
        try:
            ctx = self.start()
            page = ctx.pages[0] if ctx.pages else ctx.new_page()
            deadline = time.monotonic() + 60
            diagnostic.stage = "navigate"
            page.goto(
                self.site.home if interactive else self.site.renew,
                wait_until="domcontentloaded",
                timeout=45000,
            )
            diagnostic.observe(navigationCompleted=True)
            if interactive:
                diagnostic.finish("operator_open")
                return
            allowed = {*self.site.login_origins}
            for url in (self.site.home, self.site.renew):
                parts = urlsplit(url)
                allowed.add(f"{parts.scheme}://{parts.netloc}")
            while time.monotonic() < deadline:
                diagnostic.stage = "wait_login"
                parts = urlsplit(page.url)
                origin = f"{parts.scheme}://{parts.netloc}"
                diagnostic.observe(loginOrigin=origin in self.site.login_origins)
                if origin not in allowed:
                    diagnostic.finish("failed", "unexpected_origin")
                    raise AuthError("NEEDS_USER_LOGIN")
                if time.monotonic() >= next_check:
                    diagnostic.stage = "verify_identity"
                    try:
                        verify()
                        diagnostic.observe(identityVerified=True)
                        diagnostic.stage = "complete"
                        diagnostic.finish("passed")
                        return
                    except AuthError as exc:
                        if exc.code != "NEEDS_USER_LOGIN":
                            raise
                    next_check = time.monotonic() + 1
                diagnostic.stage = "wait_login"
                # SPA redirects, Chrome autofill and the session callback can finish
                # after DOMContentLoaded. Wait for verified identity, not a fixed sleep.
                if not submitted and origin in self.site.login_origins:
                    filled = page.locator('input[type="password"]')
                    submit = page.locator('button[type="submit"]')
                    present = filled.count() == 1 and filled.is_visible()
                    password_filled = present and filled.evaluate("el => el.value.length > 0")
                    submit_ready = submit.count() == 1 and submit.is_visible() and submit.is_enabled()
                    diagnostic.observe(passwordFieldPresent=present, passwordFilled=password_filled,
                                       submitReady=submit_ready)
                    if password_filled and submit_ready:
                        # Site-specific readiness must not consume the single
                        # saved-login submission while verification is pending.
                        if before_submit is not None:
                            diagnostic.stage = "site_verification"
                            diagnostic.observe(verificationChecked=True)
                            try:
                                ready = before_submit(page, deadline)
                                diagnostic.observe(verificationReady=bool(ready))
                            finally:
                                observations = getattr(before_submit, "observations", {})
                                if isinstance(observations, dict):
                                    diagnostic.observe(**{key: observations[key] for key in
                                        ["challengePresent", "checkboxPresent", "checkboxClickAttempted",
                                         "checkboxClicked", "verificationResponsePresent"]
                                        if key in observations})
                            if not ready:
                                page.wait_for_timeout(250)
                                continue
                            parts = urlsplit(page.url)
                            if f"{parts.scheme}://{parts.netloc}" not in self.site.login_origins:
                                diagnostic.finish("failed", "unexpected_origin")
                                raise AuthError("NEEDS_USER_LOGIN")
                            # The callback can navigate or replace the form.
                            if not (filled.count() == 1 and filled.is_visible()
                                    and filled.evaluate("el => el.value.length > 0")
                                    and submit.count() == 1 and submit.is_visible()
                                    and submit.is_enabled()):
                                page.wait_for_timeout(250)
                                continue
                        # Use only Chrome's already-filled credential, at most once.
                        # Never extract values, select accounts or dismiss OS/MFA prompts.
                        submitted = True
                        diagnostic.stage = "submit"
                        remaining = int((deadline - time.monotonic()) * 1000)
                        if remaining <= 0:
                            break
                        diagnostic.observe(submissionAttempted=True)
                        submit.click(timeout=min(10000, remaining))
                        diagnostic.observe(submitted=True)
                page.wait_for_timeout(250)
            raise AuthError("NEEDS_USER_LOGIN")
        except AuthError as error:
            if diagnostic.value["outcome"] == "running":
                reason = {"ACCOUNT_MISMATCH": "account_mismatch", "PROVIDER_ERROR": "provider_error",
                          "AUTH_UNAVAILABLE": "startup_failed", "BUSY": "startup_failed"}.get(error.code)
                diagnostic.finish("failed", reason or diagnostic.unresolved_reason())
            self.mark("needs_user_login")
            raise
        except Exception:  # noqa: BLE001 - sanitize host/provider failures
            diagnostic.finish("failed", "navigation_failed" if diagnostic.stage == "navigate" else "browser_error")
            self.mark("needs_user_login")
            raise AuthError("NEEDS_USER_LOGIN") from None
        finally:
            self.login_diagnostic = None

    def close(self):
        try:
            if self.http_context:
                try:
                    self.persist()
                finally:
                    self.http_context.dispose()
            if self.context:
                try:
                    self.persist()
                finally:
                    if self.browser:
                        self.browser.close()
                    else:
                        self.context.close()
        except Exception:  # noqa: BLE001, S110 - closed handles need cleanup, not sensitive diagnostics
            pass
        finally:
            self.context = None
            self.http_context = None
            try:
                if self.driver:
                    self.driver.stop()
            except Exception:  # noqa: BLE001, S110 - release the profile without logging driver diagnostics
                pass
            finally:
                self.driver = None
                self.browser = None
                self.download_session = None
                if self.chrome:
                    self.chrome.close()
                    self.chrome = None
                if self.lock:
                    self.lock.__exit__(None, None, None)
                    self.lock = None
