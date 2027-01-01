# Launch Rocket Money Chrome before the controller

Status: Production approved. Reviewed browser change passes; refreshed DEV qualification pending.
Issue: https://github.com/coletaylor788/puddles/issues/457
Last updated: 2027-01-01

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

Synthetic checks prove startup ownership, collisions, failures, shutdown and cookie persistence. Real login checks separately confirm autofill, explain any post-submit prompt, verify the pinned account and perform a saved-session read after closing Chrome and reopening. Keepalive longevity is a separate observation, not a promise based on a successful login. Use the maintained application build, DEV, TEST and production CI path. The existing provider connection check retains its one-request budget. On a rate limit, report only validated retry and reset times so release recovery can wait for the service instead of repeatedly rebuilding without evidence.

### Status

**Approval:** Production approved. **Approval reference:** The requester approved this design on December 30, 2026 in the chat referenced by issue #457: “okay approved, can you update it to align with this but keep the chrome autofill for password that is working?” The current requester asks this chat to take over shipping. Scope includes implementation, review, CI, landing and deployment. No OpenClaw patch or upgrade is approved.

The browser implementation, retained review, focused tests and native build pass. The latest full DEV attempt passed both required provider checks and the source lane, then failed in installed idle-compaction acceptance. A long synthetic fixture path prevented native transcript discovery. Current main already repairs that fixture, and both branches now include it. All failed submissions closed before deployment; production was unchanged by this feature. Real Chrome still does not autofill its saved login, so authentication and longevity remain unverified. A refreshed candidate must pass full qualification and deployed acceptance.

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

`packages/browser-auth/src/puddles_browser_auth/chrome.py` owns process startup, endpoint readiness and bounded shutdown. `BrowserAuth.start` attaches to the owned browser and observes `navigator.webdriver`; the shared saved-cookie and HTTP-only paths remain. A small supervised worker stops Chrome on owner loss. A retained CDP session preserves the previous download denial. The public installed check uses a disposable local HTTPS site, and the private control invokes it only in deployed DEV and TEST. PROD keeps the existing read-only native acceptance. Browser tests live in `servers/rocket-money-mcp/tests` alongside the existing synthetic HTTPS persistence regression. The companion connection preflight validates selected retry and reset headers and reports only typed timing data. It does not log response bodies or account data, change providers, retry inference, or alter the candidate attempt ledger.

### Validation

The complete Rocket Money Python suite passes 100 tests in 11.58 seconds. Changed Python source and test lint pass. Native synthetic HTTPS checks observe a false automation flag before and after attachment, deny downloads, rotate cookies and reopen browser and HTTP-only clients. The companion control regressions pass both cases, including refusal to run synthetic login in PROD. The installed-browser check also passes against the packaged Python payload. All exact-head CodeQL checks pass after the synthetic fixture was restricted to TLS 1.2 or newer.

Native builds pass in 289, 220 and 85 seconds. The current browser artifact is unchanged across the last two builds. DEV runs `gh-52900782545-1` and `gh-52903463005-1` failed at the required connection preflight after forwarding one request and receiving HTTP 429. The intervening run `gh-52902214832-1` failed in the synthetic OAuth reconnect fixture. That exact-input check passes through the maintained focused runner and in five isolated repeats, and the retained reviewer found no concrete fixture defect. The source tests pass in the latest full attempt. Run `gh-52935444411-1` then passed both provider checks with one request each and passed the complete source lane. The installed lane failed only in Main idle compaction: the native summary persisted, but the long fixture path caused missing-transcript recovery. The same warm output passes that synthetic scenario under a shorter task-local path with three primary requests and zero external writes. Private main already contains the fixture repair in `67341a8`, using a short scenario ID and an explicit path-length assertion. Both feature branches now include current main. Full qualification did not pass, and every failed submission closed before transfer or deployment with empty scratch, operations and consumers. No production change occurred.

The supported read-only usage command and native CLI usage screen did not provide reset data. Native usage inspection reported zero model usage. The existing connection test now has synthetic regressions for selected timing headers, malformed data, and refusal to forward a second inference after HTTP 429. All ten connection and release-control checks pass in 93 milliseconds. The retained reviewer cleared the diagnostic correction. The latest full attempt passed both required connections. No additional live test or provider selection is introduced.

Bounded real Chrome probes display one email field, one password field and the normal Sign in button. The automation flag is false. Neither page navigation after attachment nor the preserved twenty-second detached page load produces autofill. Read-only password-store metadata confirms the existing Rocket Money login entry remains present; no credential value was read. No Sign in was submitted, so there is no post-submit prompt or pinned-account proof from this takeover. Synthetic checks do not establish real session longevity.

### Rollout and rollback

Use installed `puddles-ci` with the registered development binding and native `macos-workspace` output. Preserve the profile, native password store and manual launcher. Keep failed connection receipts intact; the maintained one-attempt gate rejects another request for that same candidate. Record the failed release state, collect safe timing hints on rate limits, and wait for a known recovery time when available. The latest required connections passed. Rebuild the updated main inputs and validate the inherited fixture repair before a new full DEV attempt. Refresh current source and controls, build a new candidate for changed inputs and use a fresh DEV request. Do not manually rerun Actions or bypass the provider gate. CI owns deployment, backup, recovery and exact merge. All desktop probes have closed their owned Chrome processes; they never handle MFA or human verification.

### Review log

The retained independent reviewer accepted and cleared two material findings: orphaned Chrome after owner loss and lost download denial on CDP attachment. The supervisor now watches its owner lifetime pipe and joins Chrome after SIGTERM or SIGKILL; the download-denial session remains alive for the browser lifetime. The reviewer independently reran 16 focused tests successfully. The reviewer cleared the complete paired behavior diff, including packaged DEV/TEST acceptance, and independently ran both companion control regressions. No material browser findings or architecture deviations remain. The same reviewer cleared the complete paired diff again after the timing correction, including all six bounded reset fields and the unchanged one-request budget.

The refreshed branches inherit the already-landed fixture path repair. The retained reviewer confirmed the cause and repair, cleared the complete current paired feature diff, and reran ten synthetic connection and control checks successfully.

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
