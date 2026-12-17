# Deliver failed voice consultations

## Human section

### Design

A voice tool request can fail without telling the caller. OpenClaw's CLI handoff removes the embedded reply claim, which identifies the request allowed to publish. Success has a separate command completion record. Failure lacks that record and the voice controller drops its existing generic failure response.

Add a command failure record beside the command completion record. The voice runner may consume it once for the exact command, provided its request, session, call and lifecycle are still current. Keep the existing embedded claim and its cleanup.

```mermaid
flowchart LR
  V[Voice request] --> C[Ordinary agent command]
  C -->|Terminal rejection| F[Record failure for exact command]
  F --> O[Check current voice owner]
  O -->|Current, claimed once| R[Existing generic failure reply]
  O -->|Aborted or replaced| D[Suppress stale reply]
```

#### Narrow patch

`talk-command-failure-delivery.patch` changes only the Talk runtime and consultation runner, with Gateway and voice-controller regressions. Intermediate model failures remain within native fallback. The original command exception is rethrown. The next request can succeed in the same call.

Configuration and plugins cannot repair this internal claim without bypassing the existing owner. The defect reproduces on stock 2026.12.2. The latest stable inspected, [2026.12.13](https://github.com/openclaw/openclaw/releases/tag/v2026.12.13), retains the same embedded failure claim and command-success-only record. Its source does not establish a fix. No upgrade is included.

### Status

**Approval:** Production approved.

**Approval reference:** Requester decision in this chat on December 16, 2026: “Okay approved to make a narrow patch to fix the error handling in voice calls. Just to stop silently dropping them. Keep as narrow as possible. Ship it”.

**Scope and limits:** Deliver terminal command failures through the existing voice response, with current-owner checks and one-shot consumption. No changes to model fallback policy, provider accounts, shared session control, embedded-run registration, provider protocol or OpenClaw version.

The narrow patch, native build and focused voice check pass. Full qualification and deployment are pending after refreshing the released base.

## Agent section

### State

CI closed the first attempt after an existing installed session-reset check failed. The complete failed group then passed on the unchanged artifact with cleanup closed. The retry was rejected before dispatch because main advanced. The branches are refreshed onto released main, and affected validation will rerun. The approved voice patch is byte-identical.

The feature uses the paired isolated workspace for this chat and branch `codex/voice-failure-fallback-design`. Current public base is `9984f19dc27e25ced121c498592d31ae2f625caa`. Upstream baseline is `8c9b2cb02e839b61a73c9ed0c605fb02f49f51c7` (2026.12.2). The later stable source check was December 16, 2026.

### Scope and acceptance criteria

- A rejected CLI command returns one generic failure to its active voice call.
- The original rejection remains intact.
- Aborted requests and replaced calls do not publish stale failures.
- A later request succeeds in the same call.
- Existing success, fallback and authority behavior remains intact.

### Architecture and decisions

The runtime invokes `onCommandFailed` for the admitted operational command instance. The consultation runner records it only for the matching current owner. `claimFailureAppend` consumes the owner and existing embedded claim, accepting either valid receipt. No new queue, timer, replay or provider error classifier is introduced.

### Implementation

Maintain the runtime diff and its regression in the public patch. Register the source test in the cumulative suite. Update the companion manifest's public suite digest without changing companion patches.

### Validation

Four focused cases pass with the fix: recorded voice delivery and same-call recovery, current one-shot claim, aborted claim and replaced-call claim. The stock regression fails on missing socket delivery and the current failure claim. The complete 21-case source file passes with the fix. Independent review and CI qualification are pending. All behavior inputs are synthetic and CLI execution is mocked. No live model behavior test is authorized beyond the existing two minimal CI connection checks.

### Rollout and rollback

Use the existing incremental native application build and triggered CI. Complete review and focused checks, then DEV qualification and installed acceptance. Production CI reuses unchanged full qualification and runs TEST, backup, PROD checks and exact paired merges. Use the existing transaction rollback on failure. Retire this patch after a verified upstream replacement passes its regression.

### Review log

Retained independent reviewer `/root/voice_review` reviewed the complete current public and companion diff on December 16 and reported no actionable high-confidence findings. It checked exact command identity, current-owner guards, one-shot cleanup, original exception preservation and synthetic behavior inputs. The same reviewer cleared the authored six-phase native controls, exact closure and asset hashes, unchanged production configuration and patch-order registration. Composed CI acceptance remains pending.

### Checklist

- [x] Record specific patch approval and latest stable check.
- [x] Implement the narrow failure record and focused regressions.
- [x] Verify stock regression and complete focused source tests.
- [x] Complete retained independent behavior review.
- [ ] Pass DEV, TEST and PROD through CI and merge exact source.
- [ ] Verify release and perform eligible cleanup.
