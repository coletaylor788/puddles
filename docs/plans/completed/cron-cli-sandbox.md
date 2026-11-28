# Sandboxed scheduled runs through the managed CLI

Status: Deployed and owner accepted; build retirement held
Issue: https://github.com/coletaylor788/puddles/issues/380
Last updated: 2026-11-28

## Human section

### Design

Scheduled runs previously rejected the managed Claude CLI before its tools could reach the existing Docker sandbox. The existing `cli-sandbox-handoff.patch` now applies the same narrow bundled-Claude exception already qualified for delegated children. It preserves the separate captured-runtime authority check and all native tool permissions. Other CLI backends remain refused. This changes no job definitions, schedules, model selection, delivery policy or sandbox settings.

Qualification exercises actual cron execution through the Gateway, managed CLI, MCP and Docker. It compares the baseline refusal with the candidate and covers workspace read/write and shell operations, outside-file and symlink refusal, host-exec refusal, disabled native shell/file tools, missing-image refusal, repeated scheduled runs, creator-inherited sandbox requirements and cleanup. External delivery uses recording adapters. Durable regressions run in the integrated qualification suite.

### Status

**Approval:** Production approved, conditional on successful cron containment verification. **Approval reference:** On November 26 the requester asked to verify crons remain sandboxed as children did, then extend the guard removals if they do. This approves a narrow expansion of the existing sandbox handoff patch for Claude crons. Any materially broader change remains outside scope.

The cron change is deployed. Full application qualification, real-provider DEV/TEST containment checks and read-only PROD acceptance passed. The exact reviewed source merged in [PR 381](https://github.com/coletaylor788/puddles/pull/381). The requester confirmed the result works. The terminal production receipt is complete with no child process. Transfer cleanup and source queue closure are verified. CI still retains candidate metadata that references the warm build, so guarded build retirement remains held. This does not hold the release lane.

## Agent section

### State

Delivered on November 28, 2026, with the [CI rehearsal repair](native-rehearsal-snapshot-scope.md). Public reviewed head: `974f733298fdc03c61d2707c725b881bc098a0f1`. Public merge: `5f4b4136832b03f81833ec1c3b2df90f19cf21b5`. Environment-specific candidate, paired source and receipt identifiers remain in private release records.

### Scope and acceptance criteria

- Admit bundled Claude cron runs only through the qualified Docker handoff.
- Preserve captured-runtime authority, native tool permissions and refusal of other CLI backends.
- Preserve job definitions, schedules, model selection, delivery policy and sandbox settings.
- Verify real cron file and shell behavior in DEV/TEST, then read-only production acceptance.

### Architecture and decisions

- Baseline: merged OpenClaw 2026.11.5 composition with previously approved child exceptions.
- Upstream main inspected on November 26 rejected sandboxed CLI crons in `src/cron/isolated-agent/run-admission.ts`; latest stable discovered November 26 is v2026.11.10. The exact stable tag source also retains the blanket rejection, so an upgrade alone does not fix this case.
- Retained `assertCronRuntimeAuthorityCandidate`; an API-only captured authority cannot be reused by CLI.
- Registered changed native tests in the cumulative public manifest and installed cron boundary evidence in the maintained companion suite.
- Retained independent reviewer: `/root/cron_review`.

### Implementation

The existing handoff patch now admits qualified Claude cron sessions. Native admission regressions and installed containment checks are registered in the maintained cumulative suite. Delivery used the installed build, `ci-dev` and `ci-prod` lifecycle.

### Validation

- Baseline installed cron runs reproduced the exact `cannot honor the sandbox` refusal.
- Candidate installed cron suite passed in 79.8 seconds, including positive workspace file/shell tools, outside and symlink refusal, gateway/node host overrides, nested MCP/Code Mode, read-only mounts, per-agent and per-job tool caps, repeated isolated occurrences, same-run background process collection, missing-image refusal before inference, container inspection and cleanup.
- Existing installed Claude chat suite passed in 44.6 seconds after sharing its fixture with cron. Both suites used real Gateway, bundled Claude executable, MCP and Docker with deterministic inference. The runner verified the artifact was unchanged and closed its scratch.
- Native cron admission: 18 checks passed. Native background completion admission: 16 existing checks passed. This does not claim installed asynchronous cron wake delivery; the cron fixture intentionally collects its background process within the originating run.
- Cumulative patch manifest: six checks passed. Private inventory/overlay: 30 checks passed. Qualification/transcript/cleanup lifecycle: 58 checks passed.
- Exact patch composition: reverse the existing handoff patch from the composed baseline, apply the expansion, compare every touched file with the prepared prototype: all 43 match.
- Local real-provider attempt reached Claude but had no usable managed subscription login. No containment claim comes from that failed inference. Test consumers and Docker containers were independently verified stopped. The maintained DEV/TEST qualifier subsequently passed using the target's established native subscription, exact cron/native session identity and five tool-result checks.

### Rollout and rollback

The private control uses the existing fresh-slot and artifact-binding release path.
It changes no job definitions, schedules or policy. DEV/TEST qualify real cron
file/shell behavior; PROD acceptance remains read-only. No upgrade or original
harness/configuration migration is replayed. The full application suite, retained review, exact source checks and CI deployment gates passed. Normal backup and recovery remain unchanged. No further deployment is needed for this closeout.

### Review log

The retained reviewer completed the full public/private diff review on November 26 with no unresolved material findings. Real subscription DEV/TEST and production deployment subsequently passed on the reviewed combined candidate.

### Checklist

- [x] Reproduce the baseline refusal and qualify actual cron containment.
- [x] Commit durable regressions and complete retained review.
- [x] Pass full qualification and installed DEV/TEST/PROD acceptance.
- [x] Verify exact source merge, terminal receipt, transfer cleanup and queue closure.
- [x] Receive requester acceptance.
- [ ] Retire the warm build after CI candidate references clear.

The installed fixture collects background work within the originating cron run. Asynchronous wake and delivery after that run ends were not qualified by this change.
