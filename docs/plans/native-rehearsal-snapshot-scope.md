# Bound native rehearsal plugin snapshots

Status: Production approved, implementing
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

Implementation is local. The separate-directory proof passes with unchanged native code. The focused set passes all 36 cases, including complete staging and failed-child cleanup. No new CI run has been submitted and no preventive runtime fix has reached production. The separately authorized Mini reboot restored service health and normal file-notification latency.

## Agent section

### State

Use the existing paired cron feature worktrees and retained reviewer. The candidate targets OpenClaw 2026.11.5. Changes belong in the private rehearsal adapter, its tests and frozen control closure. Do not edit prepared or installed OpenClaw source for this repair.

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

Local private adapter implementation and regression changes are in progress. The new installed case joins the existing current-runtime plugin-path suite so application qualification runs it. Update the frozen control closure and documentation before creating the combined candidate.

### Validation

The original unmodified planner copied unrelated global and retained-install sentinels. A separate plugin package copied neither, and its required dependency loaded. Fixtures were removed.

The new installed regression includes a canonical-only plugin record, an externally registered agent database, unavailable original state and plugin paths, deliberately unusable original plugin code, candidate import and source preservation. The complete fixture passes, as do the existing focused cases and new cleanup and large-configuration regressions.

### Rollout and rollback

Keep historical closed runs closed. Refresh paired source, rebuild changed inputs and complete retained review before DEV submission. Submit the same qualified bundle through TEST and PROD. Preserve normal backup, recovery, exact merge and cleanup gates. Do not weaken timeouts or copied-production acceptance. No further Mini reboot is planned.

### Review log

The retained reviewer accepted the native two-snapshot composition in principle. Required conditions are complete native database discovery, total locator mapping, no live state references in staged discovery, candidate-byte selection, capacity for overlapping generations and joined cleanup. Retained full-feature review is clear after the bounded-receipt correction, native database-family validation and capacity checks. All 36 focused cases pass; installed Doctor acceptance remains a fresh CI gate.

### Checklist

- [x] Reproduce unwanted inventory and copying with unchanged native code.
- [x] Record rejection of the core-patch proposal.
- [x] Prove a separate plugin layout avoids unrelated copies.
- [x] Record authorization to repair and ship one combined bundle.
- [x] Pass complete private-source staging regressions.
- [x] Finish retained full-diff review.
- [ ] Refresh frozen inputs and pass full DEV qualification.
- [ ] Pass TEST/PROD, exact merge and cleanup.
- [ ] Measure installed snapshot scope and host resource behavior.
