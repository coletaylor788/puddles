# Triggered CI

The initial dummy completed the deployment path. Multi-feature operation then
exposed build contention and retained-payload capacity problems. The approved
output queue correction is tracked in [Plan 065](../../docs/plans/065-output-release-queue.md).
Each feature owner takes its feature through implementation, review, CI, merge,
and cleanup, including diagnosing failures and choosing the next recovery step.
Scripts own deployment execution. There is no standing CI-owner or release-manager
agent to hand failures to, and no manager heartbeat is needed.

## Application loop

1. Build incrementally in the feature's existing development-host workspace.
   The build registers a small reference to its output and controls; it does not
   create another full copy. Different worktrees can build concurrently. Leave
   the submitted output unchanged until CI closes. Private paths stay on the hosts.
2. Call DEV CI with that build ID. The shared candidate workflow first qualifies
   the full application on the development host, outside shared TEST and PROD slots. It then
   deploys DEV, runs installed acceptance and cleans the environment. DEV passes
   only when both full qualification and deployed acceptance have closed cleanly.
   Use the maintained focused runner between edits; focused success is diagnostic,
   not a full qualification or a deployed DEV pass.
3. Complete review and repository checks. Before submitting production CI, merge
   or rebase current main into each feature branch; rebuild and repeat affected
   review and DEV checks whenever inputs change. Submit the resulting build ID.
4. The source service queues small references in one FIFO for DEV and production.
   It admits one workflow after the previous transaction, callbacks and cleanup
   close. GitHub uses one shared concurrency group as an additional guard. At
   dequeue, stale bases fail and notify the owner; insufficient space holds the
   waiting request with a reason before expensive testing or transfer begins.
5. Production CI uses the same qualification, transfer and deployment workflow.
   It reuses a full passed result only for unchanged candidate, source, artifact,
   tests, tooling and host/test environment, after process and scratch cleanup.
   Otherwise it requalifies on the development host. The target checks the bound
   result and deploys the same output to TEST. It runs
   installed tests, holds production intake, replaces and verifies the one backup,
   deploys PROD, runs read-only tests, merges the exact tested PR heads, and resumes
   intake. TEST teardown must finish before a terminal deployment result.

Submission returns promptly with a durable queued submission ID. Record it and
yield; the workflow ID is attached when admitted. Start and terminal events queue a continuation for the owner; no polling
agent or heartbeat executes, recovers or cleans the run. On wake, inspect the
exact terminal deployment receipt. A workflow outcome alone is not cleanup
proof. Repeated event IDs are the same event.

Use judgment when recovering a failure. Inspect the failed check or run, repair
what needs fixing, and retry the appropriate step. A repository check that never
acquired a runner can be rerun through GitHub without rebuilding unchanged output.
Before retrying a deployment submission, inspect its recorded state so an active
or recovering transaction is not duplicated. Once it closes, use the normal CI
entrypoint for the next attempt. The feature owner carries this recovery through
deployment rather than waiting for a separate CI owner.

Full-suite setup belongs to the maintained application test entrypoint. It creates
separate service Python environments from hash-locked test tools and frozen runtime
dependencies, verifies exact source imports, and keeps native transform caches in
its owned test scratch. Children are joined before scratch removal; interrupted
operations reconcile the same tree. Shared host Python environments and immutable
artifacts are not install destinations. See the [suite prerequisites](../e2e/README.md).

## Integration requirements

GitHub orchestrates jobs; repository checks run on the configured development host through
`[self-hosted, macOS, ARM64, puddles-build]`. These OS and architecture labels
describe the owned runner, not GitHub-hosted compute. Each repository needs its
own runner registration. Use separate runner work and tool-cache directories on
the same host. Keep target deployment on its existing target runner.

Application builds and acceptance use the application loop above. The former
`Integration` workflow duplicated that work and is retired. Do not require its
`repository` or `sandbox-media` checks in new candidate inputs. CI-tooling changes
still run their independent release suite. CodeQL retains its security analysis
on the configured development host, including weekly scans. No workflow falls back to a
GitHub-hosted runner when that host is offline; jobs remain queued.

Public fork contributions must receive maintainer approval before any workflow
can execute on an owned runner. Configure GitHub's fork approval policy to
`all_external_contributors` before enabling the runner. Normal jobs also select
only same-repository PR heads. Those YAML guards are defense in depth; the
repository approval setting is the boundary for changes to workflow YAML itself.
CodeQL on Apple Silicon requires the Xcode command-line tools and Rosetta 2.

This is a single-owner workflow. User authorization and retained agent review
belong to the owning task. GitHub approving reviews, another account, branch
protection, and paid repository features are not prerequisites. Each changed
repository freezes an explicit `requiredChecks` list in the candidate inputs.
Use `[]` when the repository has no separate checks for that change; its
application tests still run in the full production suite.
Production requires those checks to succeed on the exact head, rejects any
reported pending or failed check, and verifies the current main base and tree.

The production lane is the sole main writer during releases. CI uses the normal
PR merge endpoint with the expected head. GitHub does not atomically compare the
expected base, so CI checks it immediately before merging and verifies the PR
merge SHA, exact tree, and ordered base/head parents afterward and on recovery.
An unexpected outside merge may already have changed main when detected; CI
holds intake and reconciliation instead of claiming success or admitting another
release. Source refresh and independent merges stay outside an active release.

The paired merge is not atomic. A partially completed or uncertain merge keeps
the transaction and intake held. Retry queries GitHub state and completes only
the remaining exact PR. Cancellation after merge starts retains the reconciliation
barrier. Never restore over accepted live writes or clear a partially merged pair
to admit another feature. A passing PROD check alone is not release completion.

Each host supplies a stable owner-only configuration with absolute bounded commands.
Application callbacks belong in the installed application adapter, outside disposable
feature workspaces and replaced runtimes. Candidate-specific checks, migration
specifications, and their dependency closure travel in a separate immutable
`controls` directory. Its digest is part of candidate identity; it is never copied
into PROD's runtime. Controls write witnesses into owned per-run scratch, which is
removed only after environment teardown. The target configuration wraps the existing
controller and adds `registry`, `runs`, `dev`, `preflight`, `applicationTests`, `merge`,
`devCleanup`, `testCleanup`, and optional `notify` and `reconcile` commands.
The service runs as the trusted application user under the host service manager.
Do not run a second release controller or mutate active configuration/tool inputs.

`puddles-ci.mjs` provides `request`, `wait`, `status`, `cancel`, `work`, `service`,
`preflight`, `merge`, `deliver`, and `collect`. The GitHub worker admits a request
and waits for durable state; the host service owns the transaction independently
of that worker. Request identity includes the GitHub run and attempt, owner,
candidate, mode, and configuration digest. Duplicate requests do not redeploy.
The application adapter supplies build, DEV dispatch, and production dispatch entrypoints.

## Compatibility before DEV admission

The application adapter runs its small fixed source compatibility suite before
DEV enters the shared queue. These tests use local synthetic fixtures and the
prepared candidate source, without deploying or rebuilding. A failure returns to
the feature owner and does not occupy a target slot. Per-build ownership keeps
independent worktrees concurrent and joins test processes before cleanup.

This early check complements installed DEV acceptance. The full application
suite remains required before TEST and production deployment; its receipt cannot
be replaced by a compatibility result.

Run changed package tests and affected source, mapped and installed cases in the
feature's local loop before submitting DEV. Use the maintained focused runner
described in the application guide. A late failure should gain an earlier check
where its inputs are safely available. Focused results never replace full qualification.

The native cohost adapter checks frozen slot rendering, shared assets, packaged
executables and installed shutdown compatibility before running or reusing the
full suite. It also checks the current browser shutdown roster through the
installed reader and backup format validator. These checks are read-only. Deployment repeats the checks
that depend on current state. Cheap companion source tests run before the
expensive installed and mapped checks.

## Recovery and storage

An interrupted worker's child PID, start identity, and process scope are reconciled
before recovery. DEV interruption fails that run and tears down. Production uses
the existing backup recovery state machine. Cleanup failure retains environment
ownership; a later run cannot occupy a slot that an old cleanup can still stop.
Host restart resumes registration, interrupted execution, and unfinished cleanup.

Final fixture cleanup attempts the installed service join before verifying
recorded fixture consumers. A candidate launcher failure must not prevent the
independent join attempt. Uncertain consumers or failed shutdown still retain
ownership and block slot removal.

Each registration retains source heads/bases/trees and content digests. The
source references its implementer's output; trust and exclusive ownership replace
an extra source snapshot. The Mini receives the selected payload and checks that
transfer. After terminal closure CI removes its payload and controls, retaining
small manifest and DEV gate records. A later production request retransfers the
same output and reuses its DEV receipt. Released payloads cannot be deployed
until retransfer completes. Cleanup resumes after interruption.

Active submissions pin metadata. Capacity preflight accounts for transfer copies,
installed runtime and a missing sandbox image before the full suite. Final
allocation checks still apply because unrelated disk use can change. Failure
receipts retain bounded child-output diagnostics before removing test scratch.
A held request can be cancelled with the adapter's `cancel-queued SUBMISSION`
command; active workflows use GitHub cancellation and normal recovery.

Run records default to a 100 MiB budget, 500 records, and seven-day
delivered-result retention. Unpinned metadata age defaults to one day. Host configuration
sets appropriate budgets for real payloads. Undelivered results remain bounded;
notification failure does not prevent independent artifact cleanup. Keep warm
compiler caches bounded and register transfer scratch before allocating it.

Before archiving source or finalizing its workspace, confirm that CI build and
controls registrations, retained candidates, active consumers and recovery
references no longer depend on it. The legacy finalizer alone does not verify
these CI references. Use maintained lifecycle commands for eligible resources;
preserve referenced or incompletely owned state and report the hold. Run
teardown does not authorize deletion of retained source or warm output.

Start and terminal state changes commit their outbox event atomically. Notification
delivery is at least once: the receiver must use the stable event ID to avoid
duplicate follow-up work if delivery succeeded before its acknowledgement was saved.
Workflow results and deployment results have distinct scopes: a cancelled Actions
job may leave the local transaction recovering. Only a terminal deployment record
after cleanup establishes completion. Never put credentials or raw private logs in
event messages; report the status, build ID, run reference, and owning task.


### Target sandbox gate

A candidate declares its runtime in the frozen build inputs. A native macOS
candidate includes `ci-runtime.json` in the packaged application. Source and
target check that the installed format matches the build. DEV and TEST
exercise the native broker, media tools, browser isolation and writer cleanup.
The production checks are read-only. Mixed or unrecognized formats fail.
Native build and test commands use the pinned host toolchain and recorded
fixtures. They can qualify on a host without Docker.

During retirement, older candidates and backups still use their image
contract. Before exposing a legacy configuration each target imports its frozen
image. Installed acceptance verifies the archive against the installed image
and exercises an owned container. Keep its explicit engine binding until
the corresponding candidates, slots and recovery point have retired.

## Qualification and environment parity

The shared workflow is the implementation for both `ci-dev` and `ci-prod`.
Their wrappers supply only the mode and dispatch identity. The shared controller
uses one deploy function for DEV, TEST and PROD: prepare, stop, install,
post-install migration, start, health, and applicable acceptance. The application
must use the same configuration renderer and behavior controls in each environment.
Only explicit state paths, ports, service names, credentials and delivery bindings
differ. DEV and TEST rehearse current production state through the same migration
logic; TEST refreshes the copy to catch state changes after DEV.

PROD additionally holds intake, replaces the verified backup, activates live
services, performs read-only acceptance, merges exact tested heads, and resumes
intake. Synthetic writes and recorded external delivery run in DEV/TEST rather
than against live PROD data. These are lifecycle differences, not separate feature
implementations. A later-stage failure should become an earlier regression where
it can run safely. Host capacity and production state changes still need fresh
checks at the point of use.

The installed adapter's `qualify <candidate> <run>` command runs or reuses the full
suite. `application-tests <candidate> <run>` deliberately runs it afresh.
`application-focus <candidate> <run> <installed|source|mapped> <files...>` uses the
same runner, fixture configuration, worker limits and process cleanup for selected
checks. It emits `application-focused`, which deployment receipt validation rejects.
A fresh full or focused invocation invalidates prior reusable qualification;
partial passes and failed or cleanup-incomplete runs never qualify DEV.

Qualification receipts bind the candidate and original test run; a reused receipt
also names that original run. Reuse rechecks source freshness and host inputs.
Existing pre-cutover receipts without explicit full-suite and cleanup evidence must
be replaced by qualification. Install the matched public/private tooling and shared
workflow together between closed tickets; do not change an active transaction's
configuration or frozen controls.

## Session workspaces on one host

Builds, focused tests and full qualification run on the configured development
host. Local chats use their existing workspace there. Remote chats run commands
over SSH in a session-owned workspace. Do not build a second copy on the client.

A host can enable development bindings with canonical workspace roots, a
registration directory and a DEV template root. Each candidate then carries
inputs.development: version 1, session ID, workspace, and gateway, held,
fixture and embedding ports. New requests require the matching registered
owner. Recovery uses the retained binding. The resolved DEV target and cleanup
command are part of its gate identity.

Keep shared TEST and PROD bindings separate from session DEV. Legacy build and DEV
Docker callers must use an explicit engine endpoint. When those share a machine
with production, give CI separate engine storage and cleanup ownership. Never
depend on the user's current Docker context.

A host migration may start fresh queues and rebuild preserved source. Carry
forward the actual installed-production baseline and recovery backup, not old
qualification passes. See the [session workspace design](../../docs/plans/session-development-workspaces.md).
