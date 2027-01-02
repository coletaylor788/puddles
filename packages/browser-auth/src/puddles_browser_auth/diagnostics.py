"""One bounded login observation. Never store page or credential contents."""

import time
from datetime import UTC, datetime

from .state import atomic_json, read_private

STAGES = {"account_lock", "chrome_start", "controller_attach", "restore_session",
          "navigate", "wait_login", "verify_identity", "site_verification", "submit", "complete"}
OUTCOMES = {"running", "passed", "operator_open", "failed"}
REASONS = {"none", "startup_failed", "navigation_failed", "unexpected_origin", "login_form_missing",
           "password_not_filled", "submit_not_ready", "verification_pending", "identity_unverified",
           "account_mismatch", "provider_error", "browser_error"}
FLAGS = {"chromeStarted", "controllerAttached", "automationFlag", "navigationCompleted",
         "loginOrigin", "passwordFieldPresent", "passwordFilled", "submitReady", "submissionAttempted", "submitted",
         "verificationChecked", "verificationReady", "challengePresent", "checkboxPresent",
         "checkboxClickAttempted", "checkboxClicked", "verificationResponsePresent", "identityVerified"}


def safe_diagnostic(value):
    """Allowlist persisted data again before returning it through a model tool."""
    if not isinstance(value, dict) or type(value.get("version")) is not int or value["version"] != 1:
        return None
    result = {"version": 1}
    for key, allowed in [("stage", STAGES), ("outcome", OUTCOMES), ("reason", REASONS),
                         ("mode", {"automatic", "interactive"})]:
        if isinstance(value.get(key), str) and value[key] in allowed:
            result[key] = value[key]
    for key in FLAGS:
        if type(value.get(key)) is bool:
            result[key] = value[key]
    for key in ["startedAt", "finishedAt"]:
        raw = value.get(key)
        if isinstance(raw, str) and len(raw) <= 32:
            try:
                parsed = datetime.fromisoformat(raw)
                if parsed.tzinfo is not None and 2000 <= parsed.year < 2100:
                    result[key] = parsed.astimezone(UTC).isoformat()
            except ValueError:
                pass
    elapsed = value.get("elapsedMs")
    if type(elapsed) is int and 0 <= elapsed <= 86400000:
        result["elapsedMs"] = elapsed
    return result


def read_diagnostic(directory):
    return safe_diagnostic(read_private(directory / "login-diagnostic.json"))


class LoginDiagnostic:
    def __init__(self, directory, interactive):
        self.path = directory / "login-diagnostic.json"
        self.started = time.monotonic()
        self.stage = "account_lock"
        self.value = {"version": 1, "mode": "interactive" if interactive else "automatic",
                      "startedAt": datetime.now(UTC).isoformat(), "stage": self.stage,
                      "outcome": "running", "reason": "none", "submitted": False}
        atomic_json(self.path, self.value)

    def observe(self, **fields):
        # Callers can observe only the reviewed boolean fields.
        previous = self.value.copy()
        self.value.update({key: val for key, val in fields.items() if key in FLAGS and type(val) is bool})
        if self.value != previous:
            self.value["stage"] = self.stage
            atomic_json(self.path, self.value)

    def finish(self, outcome, reason="none"):
        assert outcome in OUTCOMES and reason in REASONS
        self.value.update(stage=self.stage, outcome=outcome, reason=reason,
                          finishedAt=datetime.now(UTC).isoformat(),
                          elapsedMs=min(86400000, max(0, int((time.monotonic() - self.started) * 1000))))
        atomic_json(self.path, self.value)

    def unresolved_reason(self):
        if self.value.get("submitted"):
            return "identity_unverified"
        if not self.value.get("passwordFieldPresent"):
            return "login_form_missing"
        if not self.value.get("passwordFilled"):
            return "password_not_filled"
        if not self.value.get("submitReady"):
            return "submit_not_ready"
        if self.value.get("verificationChecked") and not self.value.get("verificationReady"):
            return "verification_pending"
        return "identity_unverified"
