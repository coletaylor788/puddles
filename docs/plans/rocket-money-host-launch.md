# Launch Rocket Money Chrome before the controller

Status: Production approved. Implementation and focused validation in progress.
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

The preserved paired workspace is refreshed from main on isolated feature branches. Implementation and focused regression checks pass. The existing source pair is relocated into this chat’s Work workspace and has a fresh registered DEV binding. Historical generated assets remain in their original workspace. Real authentication and session longevity remain unverified.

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

The complete Rocket Money Python suite passes 100 tests in 11.58 seconds. Changed Python source and test lint pass. The native HTTPS regression observes false before and after Playwright attachment, rejects a synthetic download, rotates cookies, and reopens the browser and HTTP-only client. The companion control tests pass 2 cases in 0.10 seconds, including refusal to run synthetic login in PROD. The deployed-check harness passes a source sanity run; it still needs to run against the packaged application. Synthetic tests never contact a real account. Real Chrome acceptance must record the actual flag before and after controller attachment, native autofill, prompt classification, pinned identity and saved-session reads without exposing credentials. The first native application build passed in 289 seconds. The installed-browser check passes against its packaged Python payload. CodeQL identified obsolete TLS versions in that synthetic fixture; it now requires TLS 1.2, and the retained reviewer cleared the correction. A refreshed candidate and CodeQL pass precede DEV. Full application qualification and deployed DEV, TEST and PROD are pending.

### Rollout and rollback

Use installed `puddles-ci` with a freshly registered development binding and native `macos-workspace` output. Preserve the current profile and manual launcher. CI owns deployment, backup, recovery and exact merge. A bounded desktop probe of the silent renewal route submitted nothing and did not verify authentication. A normal homepage login probe is in progress. Both emit only booleans and fixed outcomes; neither handles MFA or human verification.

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
