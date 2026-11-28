# Bound native rehearsal plugin snapshots

Status: Deployed and owner accepted; build retirement held
Issue: https://github.com/coletaylor788/puddles/issues/380
Last updated: 2026-11-28

## Human section

### Design

Our update rehearsal can copy unrelated global npm packages and retained installation trees. Custom plugins live inside the OpenClaw installation, and the native dependency inventory expands their first `node_modules` ancestor. A synthetic test reproduces those unwanted copies. A separate plugin directory avoids them with unchanged OpenClaw code. Excessive copying is a confirmed workload amplifier; it does not establish the exact cause of the operating system's retained file-event memory.

Fix the inputs in our CI adapter. Prepare one disposable source generation before calling the unchanged native rehearsal. Production files, installation records and runtime layout remain in place.

```mermaid
flowchart LR
  A[Production config and native database inventory] --> C[Private source generation]
  B[Verified candidate plugin payload] --> C
  C --> D[Unchanged native rehearsal]
  D --> E[Candidate plugin binding and Doctor]
  E --> F[Existing state and plugin acceptance]
  F --> G[Join processes and remove private generations]
```

#### Prepare bounded inputs

Copy the existing closed candidate plugin payload into run-owned scratch. Resolve configured plugin paths and canonical installation records from the source host to the matching candidate payload paths. This preserves the existing behavior that tests candidate versions of our plugins. Missing candidate paths fail explicitly.

Use native plugin planning with those projected inputs. Retain a total mapping from original locators to their private destinations so the native copy operation can relocate the original canonical records. Refuse a plan that still includes the shared global module directory. Keep native selection for unrelated managed plugins and bundled plugins.

Use native database discovery and snapshot functions to create the first private state generation. Native code continues to own registered database relocation, credential rebinding, execution approvals, cron identity handling and schema preservation. Rebase only plugin locators and explicit agent database directories in the staged configuration. Rediscover databases and require all selected state to be inside the private generation. Require executable plugin locators to resolve to private state or the immutable candidate. Unsupported external engine layouts fail explicitly.

#### Run normal rehearsal

Pass the private source to the unchanged native rehearsal factory. It continues to own isolation, the second snapshot and candidate validation. Track the copied plugin root through both generations, then use our existing candidate plugin binding and native metadata writer before Doctor. Verify that the final configuration and canonical records select candidate bytes. Preserve unrelated plugin records and all existing cron, inference, delivery-history and installed-plugin checks.

Keep the staging plan and code-link receipts until the full rehearsal finishes. Budget overlapping state generations and plugin copies before capture. Every child must join before cleanup. An uncertain child or failed cleanup retains run-owned scratch for normal CI recovery.

#### Alternatives and boundaries

The requester rejected the new core-patch proposal. No new OpenClaw source patch, runtime monkey-patch, live plugin relocation or privileged daemon change is part of this repair. Changing only configuration would miss canonical installation records. A symlink alias pointing back into the global installation would retain the same physical copy scope. Moving live plugins would change installation and rollback contracts; the CI-only input preparation avoids that migration.

The pinned release is 2026.11.5. Stable 2026.11.10 was also inspected and retains the same ancestor expansion, so an upgrade alone is not a demonstrated fix.

### Status

**Approval:** Production approved for the combined cron and unpatched CI repair. **Approval reference:** The requester rejected a new OpenClaw patch, asked to bundle this repair with the pending cron changes, then said “Kk pls keep this going then ship the bundle”. Keep the existing cron patch scope unchanged. No new core patch is authorized.

The CI adapter repair is deployed with the cron change. All 36 focused cases, full application qualification, DEV, TEST and PROD acceptance passed. Both paired source changes are merged, and the requester confirmed the result works. No new OpenClaw core patch was added. The production transaction, transfer cleanup and source queue are closed. CI candidate metadata still references the warm build, so guarded retirement remains held. Post-release measurements showed low file-event daemon resource use, no swap and normal notification latency. Longer-term recurrence is not yet measured.

## Agent section

### State

Delivered on November 28, 2026, with the [cron handoff change](cron-cli-sandbox.md). The candidate targets OpenClaw 2026.11.5. The private rehearsal adapter, its tests and frozen control closure contain the repair. Prepared and installed OpenClaw source were not changed for it. Exact paired source, candidate and receipt identifiers remain in private release records.

### Scope and acceptance criteria

- No new core patch or live installation migration.
- No unrelated global package or retained-install entry in inventory or copy.
- Configured and canonical-only plugin locators both project correctly.
- Owned plugins load candidate bytes; unrelated and bundled records retain their supported semantics.
- Native discovery includes registered databases outside default agent directories.
- The full native rehearsal succeeds after original synthetic paths become unavailable.
- Cron data, provenance and source configuration remain preserved; no real delivery occurs.
- Capacity covers overlapping state and code copies; every child joins before cleanup.
- Retained review and full application DEV/TEST/PROD gates pass on one combined candidate.

### Architecture and decisions

The adapter allocates owned scratch before launching a bounded native worker. It uses native `readUpdateStateDatabaseInventory`, `prepareUpdateCandidatePlugins`, `snapshotUpdateCandidateState` and native path projection. Only plan data and private configuration are composed. No native function is replaced or rewritten.

The candidate plugin subtree is copied and verified using the maintained closed-tree hash and copy helpers. The original locator map extends the native plan's `pluginPaths` so canonical records are rewritten by the native snapshot operation. The existing post-snapshot candidate binding receives the tracked copied root and uses the source-version native metadata API before Doctor.

The first state generation, plugin plan and receipts stay alive through the second rehearsal. Cleanup follows native rehearsal cleanup and joined command ownership. CI recovery retains authority over unresolved scratch.

Later stable evidence:
- [Release 2026.11.10](https://github.com/openclaw/openclaw/releases/tag/v2026.11.10)
- [Dependency inventory](https://github.com/openclaw/openclaw/blob/v2026.11.10/src/infra/update-candidate-plugin-tree.ts)
- [Plugin planner caller](https://github.com/openclaw/openclaw/blob/v2026.11.10/src/infra/update-candidate-plugins.ts)

### Implementation

The merged private adapter stages bounded plugin and state inputs before invoking the unchanged native rehearsal. The installed regression is part of the current-runtime plugin-path suite. The frozen control closure includes both the staging implementation and its test helper.

### Validation

The original unmodified planner copied unrelated global and retained-install sentinels. A separate plugin package copied neither, and its required dependency loaded. Fixtures were removed.

The new installed regression includes a canonical-only plugin record, an externally registered agent database, unavailable original state and plugin paths, deliberately unusable original plugin code, candidate import and source preservation. The complete fixture passes, as do the existing focused cases and new cleanup and large-configuration regressions. All 36 focused cases passed in about 35 seconds. Full application qualification passed in 53 minutes 15 seconds. Fresh installed DEV and TEST exercised Doctor, copied production state and real-provider cron containment; read-only PROD acceptance then passed.

After release, the file-event daemon measured 0.2% CPU and about 17 MiB resident memory, with zero system swap and about 11 ms native file-notification latency. These observations support restored health; they do not prove the exact macOS memory-retention mechanism or rule out future recurrence.

### Rollout and rollback

The same qualified bundle passed DEV, TEST and PROD, followed by exact paired source merge. The terminal receipt reports passed, complete and no child process. Source queue closure and transfer cleanup are verified. Normal backup, recovery, timeouts and copied-production acceptance remain unchanged. No further deployment or Mini reboot is needed.

Run the maintained build retirement command again after CI candidate references clear. Preserve referenced source, controls and output; do not shorten retention or remove metadata by hand. The documentation closeout uses a separate worktree so retained release inputs remain unchanged.

### Review log

The retained reviewer accepted the native two-snapshot composition in principle. Required conditions are complete native database discovery, total locator mapping, no live state references in staged discovery, candidate-byte selection, capacity for overlapping generations and joined cleanup. Retained full-feature review is clear after the bounded-receipt correction, native database-family validation and capacity checks. All 36 focused cases passed, followed by fresh installed Doctor acceptance in DEV and TEST. Documentation closeout does not change the reviewed behavior or require another runtime qualification.

### Checklist

- [x] Reproduce unwanted inventory and copying with unchanged native code.
- [x] Record rejection of the core-patch proposal.
- [x] Prove a separate plugin layout avoids unrelated copies.
- [x] Record authorization to repair and ship one combined bundle.
- [x] Pass complete private-source staging regressions.
- [x] Finish retained full-diff review.
- [x] Refresh frozen inputs and pass full DEV qualification.
- [x] Pass TEST/PROD, exact merge and run cleanup.
- [x] Pass installed snapshot checks and measure post-release host resource behavior.
- [x] Receive requester acceptance.
- [ ] Retire the warm build after CI candidate references clear.
