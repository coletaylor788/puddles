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

Released to production on December 16, 2026. Full qualification, DEV, TEST and production acceptance passed. [PR 421](https://github.com/coletaylor788/puddles/pull/421) merged the exact tested source. The build remains retained because CI still references it; workspace retirement is held.

## Agent section

### State

The released public head is `f3e22232dc50faf16ba60219aaefcad4c4011b75`, merged as `dbe1b67ec14ab9874727c1d9e96ba5c72e759089`. Its ordered parents and tree match the tested candidate. The original source and warm output remain intact because the maintained retirement command reports `Retained candidate references build`. Run teardown and source queue closure are complete. No active test or deployment consumer remains.

The upstream baseline remains `8c9b2cb02e839b61a73c9ed0c605fb02f49f51c7` (2026.12.2). The later stable source check was December 16, 2026. No upgrade or fallback policy change was included.

### Scope and acceptance criteria

- A rejected CLI command returns one generic failure to its active voice call.
- The original rejection remains intact.
- Aborted requests and replaced calls do not publish stale failures.
- A later request succeeds in the same call.
- Existing success, fallback and authority behavior remains intact.

### Architecture and decisions

The runtime invokes `onCommandFailed` for the admitted operational command instance. The consultation runner records it only for the matching current owner. `claimFailureAppend` consumes the owner and existing embedded claim, accepting either valid receipt. No new queue, timer, replay or provider error classifier is introduced.

### Implementation

The maintained patch changes two Talk source files, with 19 additions and one deletion. Its regression is registered in the cumulative suite. Composition metadata was refreshed without changing another patch.

### Validation

The stock regression reproduces missing socket delivery and a false current failure claim. All 21 Gateway Talk command cases pass with the fix, including recorded failure delivery, same-call recovery, one-shot consumption, original exception identity, abort and replaced-call suppression. Five patch-registration checks and 46 composition/control contracts pass.

The full application suite, installed DEV checks, TEST rehearsal, backup and read-only production acceptance passed on the exact artifact. Both tested source trees were merged, intake resumed, and transaction cleanup closed. Behavior tests use synthetic responses and recording fixtures. Only the existing two minimal CI provider connection checks use live inference.

### Rollout and rollback

The release used triggered CI and reused the unchanged, cleanup-closed full qualification from DEV. TEST, backup, production acceptance and exact source merges completed through the same transaction. The current deployment receipt is released and the recovery backup is valid. Existing transaction recovery remains available. Retire this patch only after a verified upstream replacement passes its regression.

### Review log

Retained independent reviewer `/root/voice_review` reviewed the complete current public and companion diff on December 16 and reported no actionable high-confidence findings. It checked exact command identity, current-owner guards, one-shot cleanup, original exception preservation and synthetic behavior inputs. The same reviewer cleared the authored six-phase native controls, exact closure and asset hashes, unchanged production configuration and patch-order registration. The retained reviewer also cleared integration onto the released main bases. Final composed CI acceptance passed.

### Checklist

- [x] Record specific patch approval and latest stable check.
- [x] Implement the narrow failure record and focused regressions.
- [x] Verify stock regression and complete focused source tests.
- [x] Complete retained independent behavior review.
- [x] Pass DEV, TEST and PROD through CI and merge exact source.
- [x] Verify release and audit cleanup. Preserve the referenced build under the recorded retirement hold.
