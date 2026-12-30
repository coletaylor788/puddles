# Sandboxed shell for Internet roles

## Human section

### Design

Enable local PDF processing for personal Internet, Household Internet and Friends
Internet with the existing installed command-line tools. Keep their native
sandbox and separate workspaces.

```mermaid
flowchart LR
  A[Each Internet browser] --> B[Its read-only downloads]
  B --> C[Sandboxed exec and installed clawpdf]
  C --> D[That Internet role's writable workspace]
  D --> E[view_image returns rendered pages to the agent]
```

#### Tools and filesystem

Grant read, write, exec, process, view_image and native download waiting to the
three Internet roles. The existing top-level allowlist continues to select
tools. Preserve the existing research-only model policies. Enable Chrome
PDF downloads for all three existing browsers.

Commands run only through macos-workspace with mode all, agent scope and
workspace access rw. Keep every workspace binding unchanged. Each role retains
only its own read-only downloads mount. Do not mount Main, another Internet
workspace, browser profiles, credential stores or the sandbox broker state.
The native shell retains its existing network denial. Downloads continue through
the guarded browser.

#### Local PDFs

Use the already installed clawpdf for metadata, text extraction and explicit
page rendering. Its output belongs in the calling role's workspace. Pass those
images to view_image for visual inspection. No separate PDF model, new service,
new dependency, upstream patch or upgrade is needed.

### Status

**Approval:** Production approved.
**Approval reference:** On 2026-12-29 the requester said "Okay approved to add
shell access so it can use local pdf tool. Must stay with this separate
workspace from main and sandboxed. And apply to all internet agents".
This approves the described existing sandbox shell for all three Internet roles.
Complete review, tests, CI, paired landing, production and eligible cleanup.

The full application suite passed on OpenClaw 2026.12.22. DEV then failed an
older browser qualification assertion that required shell access to be absent.
The assertion now checks the complete approved native sandbox policy and permits
only its OpenClaw bridge tools. Nineteen focused checks and all seven local
browser qualification turns pass. Failed DEV cleanup is closed. The repaired submission closed before dispatch
when Main idle compaction landed. Both branches now include that released
baseline. Fresh build, installed checks and DEV/TEST/PROD acceptance are required.

## Agent section

### State

Branch codex/internet-sandbox-shell in a fresh paired checkout under this chat's
existing Work workspace. Public base 0dc7e5e after refreshing the closed stale submissions. The companion owns private configuration. Prior released
source remains retained under its existing CI references.

### Scope and acceptance criteria

All three roles can execute the installed local PDF renderer, inspect generated
page pixels and write only their own output. Tests must reject reads from Main,
another Internet role and protected host state, and writes to downloaded inputs.
Preserve existing search, browser, payment, model and delegation policies.
Retain the released Main-only idle compaction settings and test inventory.

### Architecture and decisions

Initially checked OpenClaw 2026.12.14 and latest stable 2026.12.23.
Main and production subsequently advanced to 2026.12.22 in a separate release.
This feature uses that released pin and current main patch stack unchanged,
including the separately released Main idle compaction behavior. Supported
tool allowlists and the existing macos-workspace backend suffice. Latest stable
retains the stock PDF tool's text-threshold image extraction and model-analysis
behavior. Shell access avoids that path for local parsing and page rendering.
No upstream source changes are authorized or necessary.

### Implementation

Companion configuration grants local tools and updates browser preferences and
guidance. A bounded configuration migration preserves every workspace and mount.
Reuse native browser preparation, backup and post-install ordering. Browser
qualification checks the approved sandbox shell contract and continues to reject
native CLI tools, unrelated role grants and changed workspace or mount boundaries.
Household has no existing guidance file. Exact allowAbsent backup coverage for
its AGENTS.md was registered under lifecycle locks after confirming the source
queue and target transactions had closed. The existing recovery backup was not
changed. Production preparation also verifies coverage before publishing guidance.

### Validation

Focused configuration regressions cover all roles, idempotence and unchanged
unrelated policy. Installed synthetic inference runs commands through the real
native sandbox for each role, renders PDF pages and verifies image payloads,
cross-workspace denial, read-only download denial and network denial. No live
model acceptance is needed or authorized for this extension. Run full application,
DEV, TEST and bounded read-only PROD checks through maintained CI.

### Rollout and rollback

Use the existing session workspace registration and ports. Freeze current
production predecessors and exact paired heads. CI owns backup, deployment,
rollback, exact merges and cleanup. Preserve source while candidates reference it.

### Review log

Retained independent review found no actionable high-confidence findings.
Final frozen controls and any review remediation receive a complete-diff recheck.

### Checklist

- [x] Record requester approval and inspect all three Internet roles.
- [x] Pass configuration and installed isolation regressions.
- [x] Complete retained independent review of the initial candidate.
- [ ] Recheck refreshed build and controls with the same reviewer.
- [ ] Pass full CI, DEV, TEST and PROD; merge exact source.
- [ ] Retire eligible owned output or record concrete reference holds.
