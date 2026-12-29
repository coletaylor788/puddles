# Read downloaded PDFs through the Internet agent

## Human section

### Design

Internet can fetch web pages but cannot read PDF links through web_fetch.
Use its existing browser to download PDFs, then read them with OpenClaw's stock
pdf tool while keeping the agent sandbox.

```mermaid
flowchart LR
  A[Internet opens a PDF link] --> B[Chrome downloads the file]
  B --> C[Native download wait]
  C --> D[Read-only download mount]
  D --> E[Stock pdf tool]
  E --> F[Internet returns source-attributed findings]
```

#### Downloads and tool access

Enable Chrome's PDF-download preference in the dedicated personal browser
profile. Expose Vercel's existing wait-for-download tool and call it without a
destination, as required by the CDP attachment. Keep the browser's existing
profile, network checks, process ownership and download directory.

The MCP server must offer the native wait operation. OpenClaw still registers
only the selected browser tools, so a larger discovery catalog grants no other
agent actions. The companion adds pdf and the wait tool only to Internet.

#### Local analysis

The existing download mount remains read-only. Internet passes its local alias
to the stock pdf tool instead of passing a remote URL. Keep source attribution,
untrusted-document handling and explicit failure or partial-result reporting.
Verify the existing configured model route rather than adding another account.

Disable the extra workspace-only file filter for Internet. That filter rejects
the already-granted downloads mount for media tools. The native sandbox bridge
continues to allow only its existing mounted paths and rejects writes to the
downloads directory. The global file policy and other agents remain unchanged.

#### Scope

No extraction service, new PDF parser, custom downloader, OpenClaw source patch
or version upgrade is approved. Keep Internet's sandbox and lack of shell
access. Unrelated agents retain their browser preferences and tool policies.

### Status

**Approval:** Production approved.
**Approval reference:** On 2026-12-28 the requester replied “Sounds good. Approved”
to enabling Chrome PDF downloads, exposing the native download-wait operation,
allowing pdf on Internet, and retaining its sandbox. The repository lifecycle
authorizes implementation, review, CI, landing, deployment and owned cleanup.
No OpenClaw patch is approved.

Implementation and focused checks pass. Isolated Chrome downloads pass for
both a synthetic PDF and the public document that previously failed.
Sandboxed PDF analysis and the existing-model check pass. The repaired candidate
passed the full application suite. Deployed DEV stopped on a frozen expectation
for an absent, disabled legacy plugin. Correct its acceptance inventory and
repeat the release gate. Production remains pending.

## Agent section

### State

Fresh public base: 8f6ea48. Branch: codex/internet-pdf-downloads.
The paired companion owns environment bindings, Internet guidance and release
controls. No primary checkout or production profile is edited.

### Scope and acceptance criteria

Enable PDF downloads for the personal browser, expose native wait-for-download,
allow stock pdf on Internet and prove analysis through its retained sandbox.
Preserve other tools, agents, profiles and existing downloaded files. Required
missing model or browser capabilities fail acceptance.

### Architecture and decisions

The selected OpenClaw release is 2026.12.14. Latest stable 2026.12.22 was checked:
both reject remote URLs in sandboxed pdf calls. Local references use the
sandbox bridge, so browser download followed by local analysis is the native
path. Vercel 0.43.0 documents waiting without a destination over CDP.

Sources: [PDF guide](https://docs.openclaw.ai/tools/pdf),
[native browser downloads](https://agent-browser.dev/files),
[latest OpenClaw PDF source](https://github.com/openclaw/openclaw/blob/v2026.12.22/src/agents/tools/pdf-tool.ts).

### Implementation

Add the wait tool to the selected browser catalog. Preserve exact OpenClaw
registration when using the full native discovery catalog. Add an optional
downloadPdfs setting to native browser preparation. The companion enables that
setting only for Internet's browser.

### Validation

Focused browser tests verify preference persistence, unchanged settings,
tool discovery and process cleanup. Installed acceptance uses real Chrome and
synthetic public-site responses to prove downloaded PDF bytes and the native
wait behavior. Validate the complete current diff with one retained independent
reviewer, then run the application and installed DEV/TEST/PROD gates.

The first CI run failed before DEV on existing Internet migration assertions.
The companion keeps its inherited sandbox tool policy and inserts the two new
tool entries before the existing delegation and web entries. Focused
configuration and migration checks pass (17).

The replacement full application suite passed in about 42 minutes, with cleanup
closed. Deployed DEV failed before browser acceptance because the frozen plugin
inventory included a disabled legacy placeholder that has no installed module.
Keep enabled and packaged disabled plugins in acceptance; omit absent disabled
placeholders. The failed DEV transaction completed its cleanup.

### Rollout and rollback

Use installed CI with one paired build and registered Work workspace. The same
configuration preparation and installed checks apply in DEV and TEST.
Production checks are bounded and read-only. Existing backup and recovery
restore the matching runtime, browser settings and guidance on failure.

### Review log

The retained independent reviewer found no actionable high-confidence findings
in the complete paired behavior diff on 2026-12-28. Installed PDF analysis,
existing-provider acceptance and frozen release controls remain to be checked.

### Checklist

- [x] Record the approved scope and inspect current upstream behavior.
- [x] Implement the native download and PDF workflow.
- [ ] Pass focused and installed behavior checks.
- [x] Complete retained independent review.
- [ ] Pass DEV, TEST and production gates, land and clean eligible state.
