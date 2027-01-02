# Diagnose Rocket Money login renewal

Status: Production approved repair. Focused validation passes; review and CI pending.
Issue: https://github.com/coletaylor788/puddles/issues/457
Last updated: 2027-01-01

## Human section

### Design

The deployed read tool reaches Rocket Money login and returns `NEEDS_USER_LOGIN`
after its renewal deadline. That result does not explain whether the password
filled, verification completed, or the submission failed. Add a bounded observation
to the existing login path so the next attempt supplies evidence for the repair.

```mermaid
flowchart LR
  R[Authenticated read] --> L[Existing host login renewal]
  L --> C[Chrome and controller startup]
  C --> F[Form and verification readiness]
  F --> S[Existing single submission]
  S --> I[Pinned account verification]
  C --> D[Latest safe diagnostic]
  F --> D
  S --> D
  I --> D
  D --> T[Cached status tool]
```

#### Observe the existing login

Record the active stage, outcome, elapsed time and fixed failure reason. Boolean
observations distinguish Chrome startup, controller attachment, navigation, a
visible password field, a filled password, submission readiness, site verification,
the attempted click, the completed click and verified account identity. The site's
existing verification helper reports whether its approved checkbox and completed
response were observed. A click attempt and its completion are separate facts.

#### Keep the record safe and bounded

Keep only the latest attempt in the existing owner-only auth directory. Write it
atomically on meaningful changes and completion. Status reads it without opening
Chrome and applies a strict allowlist again before returning it. No page text,
URLs, form values, cookies, account identifiers or exception messages enter the
record. A new attempt replaces the old one; browser closure does not erase it.

#### Use the evidence to repair login

The public status description explains that authenticated reads already attempt
automatic renewal. After a failed read, inspect status to identify the blocked
stage. Keep the existing deadlines, one-submission budget, native credential store,
account pin and owner handling of MFA, passkeys and OS unlock. The diagnostics
do not establish real authentication or fix autofill by themselves. A resulting
repair must remain inside the approved design or receive specific approval if it
requires a new OpenClaw patch or a material architecture change.

### Status

**Approval:** Production approved repair. **Approval reference:** Issue #457's
December 30 approval covers the host-login implementation and shipping. On January
1 the requester confirmed: “Yes we need to be able to debug to fix login.” This is
bounded observability for the failed approved login path. It changes no account
selection, credential handling, login budget, OpenClaw patch or deployment gate.

The January 1 real read attempt reached login and failed renewal. The original
host-launch delivery passed DEV, TEST and production, but real login remained
unverified. The diagnostic repair has durable synthetic cases and passes all 105
Rocket Money tests. Retained review and fresh CI remain required before deployment.

## Agent section

### State and evidence

The original implementation landed in public PR #458 and companion PR #400.
Its production transaction `gh-53211836341-1` passed and closed. The real attempt
at 19:20 Eastern on January 1 called status, then a reviewed transaction read.
Status reported expired; the read reached the login origin and returned
`NEEDS_USER_LOGIN` after about a minute. No authenticated result was returned.
Existing logs do not identify autofill or verification readiness for that attempt.

### Implementation

`packages/browser-auth` records `login-diagnostic.json` during `open_login` and
exposes its safe projection as `loginDiagnostic` in cached status. Startup records
the owned Chrome/controller observations. Renewal records form, callback and click
observations without reading credential contents. The Rocket Money verification
callback supplies only bounded booleans for its existing behavior. Both public tool
catalogs explain automatic renewal and diagnostics. The installed synthetic browser
check also requires the packaged diagnostic path to report successful identity
verification. No companion behavior or configuration changes are needed.

### Validation and review

The complete Rocket Money suite passes 105 tests in 10.86 seconds. Added regressions
cover empty and ambiguous forms, autofill with pending verification, post-submit
identity failure, startup/navigation/click exceptions, restart persistence and
redaction of unrecognized persisted fields. The existing single-click and deadline
cases remain. Changed-file lint passes. A broader lint invocation found existing
E402 findings in the unchanged `scripts/check-runtime.py`; that script is outside
this repair. The retained reviewer will inspect the complete diff before submission.

### Delivery and recovery

Reuse this chat's Work workspace and native incremental output. Build and qualify
the new public source with the current companion main and existing native controls.
Run the changed installed check, then full DEV and reviewed production CI. Preserve
submitted output and old retained candidates. The prior workspace retirement remains
held by CI references. After deployment, inspect a bounded real attempt's new status
record and use its specific failure reason for the next login repair. Keep each
attempt and its real identity proof distinct from synthetic acceptance.

### Checklist

- [x] Review the real failed attempt and preserve approved scope.
- [x] Implement bounded diagnostics and durable synthetic regressions.
- [x] Pass the complete Rocket Money suite.
- [ ] Complete retained independent review.
- [ ] Build, qualify and pass deployed DEV.
- [ ] Pass TEST, production and exact merge.
- [ ] Inspect real-login evidence and repair the identified blocker.
- [ ] Retire eligible workspace data when CI references permit it.
