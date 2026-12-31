# Launch Rocket Money Chrome before the controller

Status: Production approved. Reviewed implementation passes; DEV retry pending.
Issue: https://github.com/coletaylor788/puddles/issues/457
Last updated: 2026-12-30

## Human section

### Design

Rocket Money login needs the host-launched Chrome approach while preserving the native password autofill already observed in the earlier experiment. Start visible Chrome with the existing dedicated profile and a fixed nonzero loopback debugging port. Attach Playwright to that exact owned browser after startup. Keep the existing account verification, saved session and MCP keepalive.

```mermaid
flowchart LR
  L[Login or authenticated browser request] --> H[Host Chrome owner]
  H -->|Existing private profile and fixed port| C[Visible Chrome]
  C -->|Owned unique endpoint| P[Playwright attachment]
  P -->|One autofilled Sign in submission| S[Rocket Money]
  S --> V[Pinned account verification]
  V --> J[Private saved session]
  J --> K[Existing HTTP keepalive]
```

#### Browser ownership

Retain the account lock for the complete browser lifetime. A busy port fails before launching. Read the unique browser endpoint from the launched child's diagnostic stream and require the loopback version response to match it before attachment. A foreign browser cannot supply readiness just by occupying the port. Startup and attachment failures stop and join only the owned child. Shutdown persists cookies, disconnects the controller, stops the child and releases the lock.

#### Autofill and authentication

Use Chrome's normal password manager and credential store. Do not add the browser-agent's basic password store or mock Keychain flags, the automation flag, a zero debugging port, or scripts that change browser fingerprints. Observe the actual automation flag after attachment. The existing renewal loop waits for autofill and site readiness before a single submission. Account verification remains the authentication proof. Owner interaction handles MFA and any additional verification.

#### Acceptance and release

Synthetic checks prove startup ownership, collisions, failures, shutdown and cookie persistence. Real login checks separately confirm autofill, explain any post-submit prompt, verify the pinned account and perform a saved-session read after closing Chrome and reopening. Keepalive longevity is a separate observation, not a promise based on a successful login. Use the maintained application build, DEV, TEST and production CI path.

### Status

**Approval:** Production approved. **Approval reference:** The requester approved this design on December 30, 2026 in the chat referenced by issue #457: “okay approved, can you update it to align with this but keep the chrome autofill for password that is working?” The current requester asks this chat to take over shipping. Scope includes implementation, review, CI, landing and deployment. No OpenClaw patch or upgrade is approved.

The implementation, retained review, focused tests, exact-head CodeQL and native build pass. DEV qualification stops at the required provider connection check with HTTP 429 before transfer or deployment. The source queue is closed and cleanup is complete. Record the failed gate and prepare a refreshed candidate for the maintained retry path. Real Chrome still does not autofill in the preserved profile, and authentication and longevity remain unverified.

## Agent section

### State

The original keepalive shipped through PR #367. Its preserved source workspace and old login experiment remain intact. The prior experiment autofilled and submitted once, then displayed a text field and Continue. It did not verify identity. Historical builds and qualification do not qualify this feature. Both fresh branches are `codex/rocket-money-host-launch`.

### Scope and acceptance criteria

- Preserve the dedicated profile, native password store, account binding, session persistence, keepalive and manual shortcut.
- Launch visible Chrome on a fixed nonzero loopback port before Playwright.
- Reject collisions and mismatched endpoints; close only the owned child.
- Observe the actual automation flag around attachment without spoofing.
- Add durable synthetic startup, failure, ownership and restart regressions.
- Report source, deployed checks, real login and longevity evidence separately.

### Architecture and decisions

The shared `BrowserAuth` owns Chrome with `HostChrome` and uses supported Playwright `connect_over_cdp`. No upstream OpenClaw edits are involved. This reuses the ownership pattern delivered in #445 with Python subprocess lifetime control and existing private state locking. It deliberately does not copy the browser-agent credential flags. Default port 9223 is fixed; trusted callers can select a separate fixed port for a fixture or environment.

### Implementation

`packages/browser-auth/src/puddles_browser_auth/chrome.py` owns process startup, endpoint readiness and bounded shutdown. `BrowserAuth.start` attaches to the owned browser and observes `navigator.webdriver`; the shared saved-cookie and HTTP-only paths remain. A small supervised worker stops Chrome on owner loss. A retained CDP session preserves the previous download denial. The public installed check uses a disposable local HTTPS site, and the private control invokes it only in deployed DEV and TEST. PROD keeps the existing read-only native acceptance. Browser tests live in `servers/rocket-money-mcp/tests` alongside the existing synthetic HTTPS persistence regression.

### Validation

The complete Rocket Money Python suite passes 100 tests in 11.58 seconds. Changed Python source and test lint pass. Native synthetic HTTPS checks observe a false automation flag before and after attachment, deny downloads, rotate cookies and reopen browser and HTTP-only clients. The companion control regressions pass both cases, including refusal to run synthetic login in PROD. The installed-browser check also passes against the packaged Python payload. All exact-head CodeQL checks pass after the synthetic fixture was restricted to TLS 1.2 or newer.

Native builds pass in 289 seconds and 220 seconds. Candidate `a6ffdcb41e76432ce44a99f2c2afd4ce916dd22a9fdd50418c0ef9b21952b776` entered DEV run `gh-52900782545-1`. Qualification failed after 148 seconds at the required connection preflight: one request was forwarded and the upstream returned HTTP 429. The single-attempt provider receipt is retained. Full qualification did not pass. Transfer and deployment were skipped; the submission closed with `already-clean` transfer cleanup, no candidate operations and no test scratch. No production change occurred.

Bounded real Chrome probes display one email field, one password field and the normal Sign in button. The automation flag is false. Neither page navigation after attachment nor the preserved twenty-second detached page load produces autofill. No Sign in was submitted, so there is no post-submit prompt or pinned-account proof from this takeover. Synthetic checks do not establish real session longevity.

### Rollout and rollback

Use installed `puddles-ci` with the registered development binding and native `macos-workspace` output. Preserve the profile, native password store and manual launcher. Keep failed connection receipts intact; the maintained one-attempt gate rejects another request for that same candidate. Record the failed release state, refresh current source and controls, build a new candidate and submit a fresh DEV request. Do not manually rerun Actions or bypass the provider gate. CI owns deployment, backup, recovery and exact merge. All desktop probes have closed their owned Chrome processes; they never handle MFA or human verification.

### Review log

The retained independent reviewer accepted and cleared two material findings: orphaned Chrome after owner loss and lost download denial on CDP attachment. The supervisor now watches its owner lifetime pipe and joins Chrome after SIGTERM or SIGKILL; the download-denial session remains alive for the browser lifetime. The reviewer independently reran 16 focused tests successfully. The reviewer cleared the complete paired behavior diff, including packaged DEV/TEST acceptance, and independently ran both companion control regressions. No material findings or architecture deviations remain.

### Checklist

- [x] Recover source and approval; refresh paired branches.
- [x] Implement host launch and preserve native credential settings.
- [x] Pass focused synthetic checks and lint.
- [x] Complete retained independent review.
- [x] Resolve workspace ownership registration.
- [ ] Build, qualify and pass deployed DEV.
- [ ] Pass TEST, PROD and exact merge.
- [ ] Verify real login and report longevity observation separately.
- [ ] Retire eligible owned output after consumers close.
