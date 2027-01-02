# Shared browser authentication

Trusted host integrations use `BrowserAuth` to own one private Chrome profile and
an HTTP client sharing its cookie jar. Neither the profile nor this library is a
model tool. Configure destinations in trusted code.

The owner signs in through the host desktop. Chrome may save the password in its
native credential store. Renewal follows the configured silent-login route and
waits for delayed redirects, autofill and account verification. It may submit an
already autofilled password once on an approved login origin. MFA,
passkeys and OS unlock prompts require the owner. The library never extracts a
password or exports session data to a caller outside the trusted host.

An integration may supply a `before_submit` callback for site-specific form
readiness. It receives the page and the renewal deadline, and returns false while
the form is not ready. The library rechecks the origin and autofilled form after
the callback before consuming the single submission. Account verification still
determines whether renewal succeeded.

Automatic renewal requires a trusted account-verification callback. Only an
expired-session result is retried; other verification failures stop recovery.
The recovery loop has a 60-second deadline, with each in-flight HTTP check bounded
by the client timeout. Run the browser in the owner's desktop login session so
Chrome can access its native saved-login store.

Keep the state directory owner-only and outside all agent workspace mounts.
The host launches visible Chrome on a fixed nonzero loopback debugging port
(default 9223, configurable by trusted callers). Playwright attaches only after
the owned process announces its unique browser endpoint. A busy port fails
startup. Native autofill remains enabled; the helper observes `navigator.webdriver`
after attachment and requires false without modifying it. Shutdown joins only
the owned Chrome child. A lifetime lock
prevents concurrent browser owners. Session cookies survive restart in a private
file; that file is a credential and belongs inside the same trusted boundary.

The synthetic browser regression lives in the Rocket Money server test suite.

The cached status includes `loginDiagnostic` for the latest automatic or desktop
login attempt. It reports fixed failure reasons, the failed stage, timestamps,
and boolean observations of startup, form readiness, autofill, verification,
submission and account verification. It survives browser closure and service
restart. The host keeps one owner-only record, without page contents, URLs,
credentials, cookie values, account identifiers or raw exception messages.
A failed automatic renewal still requires desktop login when the owner must
complete MFA or unlock Chrome.
