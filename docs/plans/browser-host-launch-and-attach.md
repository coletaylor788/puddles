# Host-launched Chrome with agent-browser attachment

Status: Implemented and reviewed. Final validation and release are in progress.
Issue: https://github.com/coletaylor788/puddles/issues/445
Last updated: 2026-12-26

## Human section

### Design

The prior native browser let agent-browser launch Chrome. Change ownership so the host launcher starts Chrome on an explicitly configured local port, waits for Chrome to become ready, and then runs stock agent-browser attached to that endpoint. Browser actions and named login remain agent-browser's responsibility.

```mermaid
flowchart LR
  G[Gateway browser plugin] --> H[Host launcher]
  H -->|Start with specified CDP port| C[Native Chrome]
  H -->|Wait for owned endpoint| C
  H -->|Start with explicit CDP endpoint| A[Stock agent-browser MCP]
  A -->|Control through CDP| C
  C -->|Web requests| P[Existing policy proxy]
  P --> W[Website]
```

#### Host launch

Add a new trusted specification version for host ownership, with an explicit `cdpPort` and the existing executable, profile, downloads, display mode and timezone bindings. Keep the existing native and Docker specifications usable for recovery. Chrome retains its dedicated profile, renderer sandbox, file-dialog restrictions and the existing proxy that checks web destinations against OpenClaw's network policy.

The host records its child before allowing that child to execute the exact configured executable with `--remote-debugging-port`, loopback binding, the dedicated user-data directory, and the existing browser arguments. The port belongs to this controller. A collision fails startup rather than attaching to an unknown browser. Wait for the launched browser's own CDP endpoint before starting MCP. Bound startup and shutdown, and fail explicitly if Chrome exits or readiness times out.

#### Attach and control

Configure stock agent-browser with the explicit CDP endpoint. Remove its executable and profile launch settings for this mode. Keep its isolated controller home, socket directory, screenshot directory, named authentication and tool selection. Preserve the proxy for agent-browser's separate URL reader. The Gateway plugin remains the only agent-facing browser route.

#### Shutdown and recovery

The host owns Chrome's lifetime as well as the policy proxy. Close the owned agent-browser controller, stop and join the exact owned Chrome process, then close the proxy and release the controller lock. Record enough process identity to reconcile interrupted startup or shutdown without scanning unrelated processes. A CDP disconnect alone is insufficient because Chrome was launched externally.

Each browser role and environment keeps separate state and ports. Retain existing declared-controller shutdown semantics. Tests use disposable browser roles, synthetic sites and recorded external writes. This session will neither inspect nor communicate with other sessions.

### Status

**Approval:** Production approved. **Approval reference:** The requester replied “Approved” on 2026-12-26 after reviewing this design. Scope includes implementation, validation, landing and production deployment. The explicit prohibition on inspecting or communicating with other sessions remains in force.

The implementation, retained review, complete source suites and staged browser-provider proof pass. The prior candidate passed full qualification; its deployed DEV fixture exposed an outer recording-rehearsal collision. That fixture is repaired, and a refreshed candidate needs fresh DEV acceptance. The production application has not changed. The session owns one registered workspace on Work; other sessions have not been inspected or contacted.

## Agent section

### State

The assigned checkout initially pointed at `a5952fc`; it has been refreshed to public main `f6400f2` on `codex/browser-host-attach`. The same checkout was relocated to Work. Only this session's registration and attachments were queried. Neither contained an existing Work workspace. The installed command has now registered this session's own relocated workspace and returned its development binding. The app refused attachment of the relocated checkout because it is not a managed worktree; Git's worktree link has been repaired and the source is intact.

### Scope and acceptance criteria

- Host starts native Chrome with the specified loopback CDP port before MCP startup.
- Stock agent-browser attaches to that owned browser and controls it without launching another browser.
- Existing proxy, renderer sandbox, profile persistence, downloads, login and tool restrictions continue to pass.
- Collisions, early browser exit, timeout, controller failure and interruption close only owned processes.
- Separate synthetic roles have separate browser processes and ports; stopping one preserves the other.
- No other session inspection or messaging. No new OpenClaw patch or version upgrade.

### Architecture and decisions

Current code: `packages/agent-browser/native.mjs` writes `executablePath` and `profile` into native config, then starts agent-browser MCP. That gives browser launch ownership to agent-browser. `packages/agent-browser/launch.mjs` dispatches version 2 to this implementation. Docker version 1 is a recovery path, not evidence of the active native design.

Pinned agent-browser is 0.43.0. Its official [flags source](https://github.com/vercel-labs/agent-browser/blob/v0.43.0/cli/src/flags.rs) supports `--cdp`, `AGENT_BROWSER_CDP` and a config CDP field. Its [MCP source](https://github.com/vercel-labs/agent-browser/blob/v0.43.0/cli/src/mcp.rs) delegates actions to the native CLI. Use those supported mechanisms without modifying upstream.

The public OpenClaw pin is 2026.12.14. Later stable 2026.12.21 was checked through its [release notes](https://github.com/openclaw/openclaw/releases/tag/v2026.12.21) and [browser configuration](https://github.com/openclaw/openclaw/blob/v2026.12.21/docs/tools/browser/configuration.md). It supports attach-only browser profiles, but that is OpenClaw's built-in controller. The requested controller is stock agent-browser through the existing plugin. No upgrade or core patch is needed.

Update the security architecture's stale personal-browser Docker description to describe the native host launcher and retained protections. Keep private executable, state and port bindings in the companion repository or generated environment configuration.

### Implementation

Implemented `host-chrome.mjs`, version 3 dispatch, stock CDP attachment and ownership-aware shutdown. Chrome execution waits for the durable PID record. An IPC worker exits on parent disconnect before handoff, then executes Chrome with the same PID. Native qualification verifies that CDP reports the recorded host child and does not depend on `DevToolsActivePort` for version 3. Regressions cover launch, collision, early exit, cancellation, interruption and unrelated process identities. Shutdown tolerates a displayed-command change only while waiting for an already-signalled child with the same start identity. Every further signal still requires the exact owned command. A delayed-exit fixture reproduces the CI failure and passes with the repair.

The paired companion checkout was created from freshly fetched main. It generates and preserves explicit ports, updates native shutdown and recovery consumers, and publishes version 3 settings only after the matching runtime is installed. Its new ordering test is in the cumulative application inventory. Primary checkouts remain untouched.

### Validation

Run focused browser package and plugin checks through `puddles-dev`, with all scratch on Work. Qualify the actual packaged stock CLI against host-launched Chrome, including renderer sandbox, network denial, persistence, login, downloads and owned cleanup. Then follow the application build, DEV, review and production CI gates within the approved scope. Focused browser tests and plugin tests pass. The final worker-based installed proof passed. Both complete independent release suites passed; the affected recovery tests passed again after remediation. The full native application build uses this task's fresh pinned source and unchanged maintained patches. Full application qualification and DEV, TEST and PROD are still required. The first qualification attempt stopped at setup without the paired public-root binding. A later run exposed an omitted unchanged packaged CLI; its owned processes closed and the output was rebuilt with that asset. The corrected initial full run passed with completed cleanup. The subsequent DEV run passed installed acceptance within qualification but failed the source package shutdown check; its queue and transfer cleanup closed before resubmission. The repaired source suite and real Chrome proof pass. The companion repaired a reproduced tooling guard self-contention bug; reviewed shutdown adapters are installed and active. Other sessions remain untouched.

The corrected native candidate passed full application qualification. The latest deployed DEV check then exposed an outer recording rehearsal intercepting an independent browser-provider fixture. The native fixture now selects its own child environment, and the paired control runs the qualifier through the existing supervised runner with a real host toolchain. Its complete staged proof passes, including native browser tools, sandbox enforcement and cleanup. Product browser grants and network protections are unchanged. Fresh DEV acceptance is still required.

### Rollout and rollback

Render the new launch specification with distinct environment and role ports selected by trusted host preparation and persisted for restart. Use the companion host-browser control for all six boundaries and its production post-install hook. Install the reviewed release tooling between transactions before any native version 3 backup capture. Preserve old specifications and the existing recovery backup. Use installed CI for deployment and verification. Rollback restores the prior artifact and its matching specification; do not launch both owners against one profile.

### Review log

One independent reviewer within this task reviewed the complete paired diff. The startup crash window and recovery-drill mismatch were accepted and repaired. The reviewer cleared the complete current diff with no actionable findings. Review did not inspect or communicate with other sessions. Final installed proof and the application/deployment gates remain validation gaps, not code findings.

### Checklist

- [x] Refresh assigned source and verify native launch ownership.
- [x] Check supported upstream CDP attachment and later stable OpenClaw behavior.
- [x] Prepare concrete design on Work.
- [x] Obtain design approval.
- [x] Implement and complete independent review.
- [ ] Complete final installed proof, application qualification and deployment.
- [ ] Verify landing and retire eligible owned output.
