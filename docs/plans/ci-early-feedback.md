# Earlier CI failures and reliable cleanup

## Human section

### Design

Source errors and installed configuration mismatches have been reaching costly CI stages. Failed cleanup can keep the lane occupied after GitHub has finished. Improve early feedback and cleanup through the existing application adapter.

```mermaid
flowchart LR
  A[Focused local checks] --> B[Compatibility before admission]
  B --> C[Read-only host and candidate prerequisites]
  C --> D[Full qualification]
  D --> E[Existing deployment lifecycle]
  E --> F[Installed join and fixture verification]
  F --> G[Cleanup closes the lane]
```

#### Cleanup

Final fixture cleanup attempts the installed service join before verifying its recorded consumers. Local fixture cleanup retains the candidate launcher. Failed shutdown or uncertain consumers still retain ownership. Existing process scopes, slot journals and deployment recovery remain in force.

#### Earlier checks

The application adapter validates frozen slot configuration, shared assets, packaged executables and installed shutdown compatibility before full qualification or reuse. It reads the current browser shutdown roster and invokes the installed backup format validator without starting services or changing state. Deployment repeats state-sensitive checks.

Cheap companion source tests run before installed preflight and mapped upstream tests. The compatibility gate includes the regressions implicated by recent late failures. Feature owners run affected focused cases locally before submission; full qualification remains required.

### Status

**Approval:** Production approved.
**Approval reference:** The requester approved recommendations 1–3 to ship in the CI assessment chat on 2026-12-27.
**Scope:** Cleanup reliability, earlier installed-environment checks, and earlier local/source feedback through publication and installation.
**Limits:** No resource monitoring, failure-reporting project, daemon restart, upstream patch or change to deployment safeguards.

Implementation is merged and installed. Independent review and the relevant complete suites pass. All CI services are running, read-only prerequisites pass against a retained real candidate, and production health passes. The recovery manifest is unchanged. The behavior lives in the companion CI adapter; this public change documents the shared contract.

## Agent section

### State

The paired repair uses branch `codex/ci-early-feedback`. Public base: `13276ce`. The task has one registered development workspace. Earlier feature-specific Chrome fixes are already merged.

### Scope and acceptance criteria

- Independent final join is attempted before fixture consumer verification.
- Shutdown failure or uncertain ownership remains a failure.
- Read-only prerequisites reject missing or incompatible inputs before qualification.
- Cheap source cases remain in full qualification and run before costly checks.
- Focused tests do not satisfy the full release gate.

### Implementation

The companion adapter owns the executable changes. The public CI guide records their contract and the local focused loop.

### Validation

All 26 focused regressions, 28 early source cases and 512 private tooling tests pass, with no skips. Maintenance checks also pass. The read-only prerequisites pass against a retained real candidate and current host bindings, and reject the actual old backup validator. The public release suite passes 188 Node tests and 387 Vitest tests before adopting the already-landed backup compatibility correction.

### Rollout and rollback

Publish the paired source and install the reviewed tool version between closed transactions. Preserve the previous version for binding rollback. Do not alter active candidates or rotate the production backup for this CI-only change.

### Review log

The retained reviewer reports no actionable findings and independently passes all 26 focused regressions. Callback tests use a fake installed join; recovery from every unusable candidate launcher is not claimed.


The installed tool also adopts the already-landed backup format correction. No application deployment or backup rotation was performed. Cleanup retains the registered workspace scaffolding because the CI workspace registration still refers to it. Generated files and published worktrees are eligible only after their remaining consumers close.

### Checklist

- [x] Record approval and exclusions.
- [x] Isolate and register the paired workspace.
- [x] Focused regressions and full relevant suites.
- [x] Retained review.
- [x] Publish, merge and install.
- [ ] Close owned processes and eligible workspace resources.
