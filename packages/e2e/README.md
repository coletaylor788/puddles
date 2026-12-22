# Application development and tests

Each feature owns its source, prepared OpenClaw checkout, and one reusable build.
The application package builds and tests that output. The independent
[release package](../release/README.md) copies it to environments and handles
queueing, backup, recovery, and cleanup.

```mermaid
flowchart LR
  A[Refresh main and focused local tests] --> B[Incremental immutable build]
  B --> C[ci-dev: deploy, check, teardown]
  C --> D[Review and required checks]
  D --> E[ci-prod: source freshness]
  E -->|Stale| A
  E --> F[Full suite then TEST]
  F --> G[Backup then PROD checks]
  G --> H[Exact merge, intake and run cleanup]
```

Changed candidate source/control inputs repeat build, affected review and DEV.
Workspace finalization is separate and waits for CI references to close.

## Daily development

Use Node 26.1.0, Corepack 0.36.0, and pnpm 12.4.0. Keep one host package store
and one feature workspace. Install dependencies only when their inputs change.
Use task-owned public/private worktrees and prepared upstream source with the
maintained patches applied. Do not modify a primary checkout.

Run focused package tests while editing. Build the public packages with
`corepack pnpm build`. Build the prepared upstream source incrementally:

```sh
node packages/e2e/bin/build-application.mjs \
  /absolute/feature/openclaw /absolute/feature/application
```

The output must be a sibling of its owned source. The builder uses the upstream
incremental compiler, caches unchanged UI inputs, and materializes a complete
runtime with its dependencies. It refuses another workspace's output. An optional
third argument supplies application plugins as `[{"id":"plugin-id","source":"/absolute/built/plugin"}]`.
Companion builds compose their required plugins and sidecars into the same output.
Environment configuration, credentials, and writable state stay outside it.

Before checking the build cache, the builder adds nonignored new source files
to the prepared checkout's Git index with `git add --intent-to-add`. Native
plugin discovery then sees files introduced by patches as well as upstream
files. This does not stage their contents or commit them. Existing staged
changes remain intact; a recreated staged deletion requires resolution first.
The preparation version invalidates caches created before this indexing step.

The low-level builder above is a local engineering tool. For shared deployment,
use the configured installed build entrypoint, then `ci-dev CANDIDATE OWNER`
and, after review/checks, `ci-prod CANDIDATE OWNER`; see [triggered
CI](../release/CI.md). CI holds DEV through deployment, installed checks and
teardown. Other features continue focused testing and building independently.
After dispatch, save its IDs and yield to lifecycle events; inspect the exact
terminal receipt on wake.

DEV and TEST use the same complete output, configuration renderer, service adapter,
and application preparation and acceptance commands. Change bindings for paths,
ports, identities, credential references, and recording endpoints, not application
behavior. Validate the complete rendered configuration and run startup, health,
and the changed feature's installed checks in DEV before joining the queue.
CI verifies each of the two approved CLI connections with one minimal live request
per candidate. Validate all other model-facing behavior by inspecting the outbound
request or scripting the response locally. Adding another live LLM test requires
explicit requester approval. Focused probes help iteration but are not a DEV
deployment. Reconcile DEV experiments with the reviewed base before declaring ready.

## Full application suite

The implementation owner or CI runs this against the frozen, already-built feature output:

```sh
OPENCLAW_SRC=/absolute/feature/openclaw \
OPENCLAW_CANDIDATE_DIR=/absolute/feature/application \
  node packages/e2e/bin/openclaw-test-env.mjs ci
```

The suite requires CPython 3.11 for the packaged native dependencies. Set
`GMAIL_MCP_PYTHON` to the host interpreter; it is used only to create isolated
service environments. Each environment installs the hash-locked test/build tools
in `python-test-tools.lock`, selects its frozen runtime dependencies, and installs
reviewed service source without dependency resolution. Source imports are checked
explicitly before any tests. Gmail and Rocket Money remain separate because their
runtime dependency versions can differ. Chrome, Docker and embedding fixture inputs
remain explicit host prerequisites; the suite does not install those services.

The standalone command owns one deterministic `<artifact>.tests` scratch tree and
bounded SQLite control files under `<artifact>.tests.lock`, all within the feature
workspace. Success, failure and catchable signals join children before removing
scratch, including native transform caches.
Incremental build/compiler caches stay with the build workspace. After SIGKILL
the next invocation joins the recorded process scope and
reclaims the same tree before restarting. Whole-workspace finalization also owns
these files; a hosted runner owns them through job teardown. Unknown preexisting
scratch is refused. CI adapters can supply `OPENCLAW_APPLICATION_TEST_SCRATCH` only
when their durable operation owns that separate empty directory and cleans it after
child closure, including interrupted-run reconciliation. There is no unmanaged
temporary-directory fallback. The immutable artifact and shared Python environment
are never install destinations.

On macOS, native Vitest keeps an already short selected temporary root, using
`TMPDIR`, `TMP`, then `TEMP` in upstream order. If the Python scratch path is too
long, it uses the inherited host root from the CI bindings.
The canonical root plus `oc-vt-XXXXXX` must fit within 58 bytes so upstream can
reserve space for Unix sockets. If neither root fits, the check fails before
upstream falls back to system `/tmp`. Vitest owns its unique child directories
and their cleanup. Python and other checks keep the operation's original scratch.

A companion supplies `E2E_APPLICATION_EXTENSION=/absolute/companion/scripts/application-suite.mjs`.
It declares additional application targets and checks. A companion check may declare
`timeoutMs` from 1 millisecond through six hours when its sequential phases need
a different bound. Omitted values retain the 30-minute default. The runner groups mapped
public/private targets by native Vitest project, preserves distinct required modes,
and checks every selection before execution. Each original project config runs
in a separate process and completes teardown before the next starts. This bounds
coordinator memory across projects and preserves their serial and exclusive
fixture ownership. Every selected target still runs once per required project.
Each invocation has a four-worker ceiling by default; native configs retain
stricter limits. Set `E2E_TEST_WORKERS` to change that ceiling. Missing tests
or failed checks fail the suite. It prints durations and does not build, deploy,
archive reports, or run release-tool implementation tests.

The mapped Copilot attempt test creates an empty database in the source root.
The application runner removes that exact test artifact only after the test
processes finish successfully and a read-only inspection confirms it is empty.
Preexisting or changed files are preserved and fail the run. Source integrity
checks remain unchanged.



After common Python preparation and companion preflight checks, qualification runs
exactly two lanes concurrently. The source lane runs lint, package/Python tests,
prompt snapshots, typechecks, native regressions, candidate checks and companion
source checks. The installed lane runs synthetic scenarios followed by companion
installed checks. Existing worker limits and each lane's command ordering remain.
Both lanes must settle, including command descendant cleanup, before the suite
returns. Any failure fails qualification; a failed lane cannot release scratch
while the other is still running. Signals prevent new commands from starting.
The final `application-lanes` timing line reports each lane and overall elapsed time.

Companion checks may declare `lane: 'preflight'`, `'source'`, or `'installed'`.
Preflight checks run before both lanes; use them for output verification or other
shared prerequisites. An omitted lane defaults to installed, after scenarios,
preserving legacy companion ordering. Source checks must not depend on installed
checks or mutate the frozen output. Keep writable fixture state and process
ownership separate. This does not share fixtures or remove restart coverage.
Failed synthetic scenarios retain their protected `application-checks-*` fixture
directory beside the owned artifact after child cleanup. Successful scenarios
remove that directory. Retained state belongs to the feature workspace and is
not part of the immutable artifact.

Every changed behavior needs a committed regression. Use package tests for local
behavior and `openclaw-patch-suite.json` for upstream patches and cross-component
cases. Update expectations when intended behavior changes. Test functional use,
persistence, restart, and errors. Keep old-data cases only while supported;
remove completed repair fixtures after current state and backup no longer need them.

## Installed tests

DEV and TEST run the real application with separate configuration, state, sessions,
indexes, ports, and processes. External writes and delivery use deny-by-default
recording fixtures. The installed application checks belong to the application,
and are configured as the controller's DEV, TEST and PROD commands. TEST repeats
the shared checks on the frozen candidate with reset state and broader coverage.
It should not introduce a new feature setup or acceptance path. Required unavailable
checks fail. PROD checks are bounded, read-only, and never send messages.

This is a trusted host, not a VM or permission sandbox. Share host services and
package caches where useful. Protect production state and foreign processes.

## Adoption

[Plan 064](../../docs/plans/064-triggered-ci.md) records the completed neutral
dummy, including the repaired target sandbox gate and terminal cleanup. The
cleanup tool is installed and predecessor retirement passed on both hosts. All
four remaining repair checkouts were removed; Fresh target maintenance and final readiness verification passed. Installed CI owns shared DEV and
TEST/backup/PROD/merge. Follow the current [coordination
procedure](DEPLOYMENT_COORDINATION.md#current-process), including reference
checks before workspace finalization. Existing recovery transactions use [legacy
runner commands](LEGACY_README.md), [legacy
coordination](LEGACY_DEPLOYMENT_COORDINATION.md), and [legacy
storage](LEGACY_DEVELOPMENT_STORAGE.md). Do not run both controllers against the
same environments. Recovery cleanup does not reserve the ready queue.
### Focused checks through the maintained runner

Use `ci-focus` with the same source, output, companion, fixture environment and
scratch owner as `ci`. Selection only changes which maintained checks run:

```sh
PUDDLES_APPLICATION_FOCUS='{"kind":"installed","files":["installed/reader-model-default-migration"]}' \
  node packages/e2e/bin/openclaw-test-env.mjs ci-focus
```

This example assumes the same `OPENCLAW_SRC`, `OPENCLAW_CANDIDATE_DIR`,
`E2E_APPLICATION_EXTENSION` and host fixture settings as the full command above.
The installed CI adapter's `application-focus` command supplies those settings from
the registered candidate and host config, so owners need not reconstruct them.
Use a unique run ID and leave a submitted candidate idle until its queue closes.

`installed` selects private installed inventory names without `.test.mjs`;
`source` selects filenames from the companion's `tests/application-suite.json`;
`mapped` selects relative upstream test paths from the public/private regression
maps. Unknown selections fail. Installed checks preserve every fixture variant
for the selected file. The same worker limits, environment and process/scratch
cleanup apply. Focused success is diagnostic only. It cannot authorize DEV or
production; full qualification must still pass before DEV success.
