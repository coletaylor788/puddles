# Native Skill Workshop access from sandboxed agents

OpenClaw now saves Workshop mutations immediately. It versions every change,
supports history and undo, and exports pending legacy proposal drafts during
Doctor repair without activating them. Puddles uses those native behaviors and
does not restore the retired proposal workflow.

OpenClaw 2026.11.5 checks sandbox authoring authority before constructing
Workshop. This patch admits an agent's own Workshop when its resolved sandbox
allowlist includes `skill_workshop` and the sandbox policy permits the tool.
Ordinary agent, provider and run policy still filter the catalog. Personal
library operations keep their host-issued authority and revocation checks.

## Native ownership

The cumulative suite runs native regressions for immediate saves, version and
restore history, review undo, human personal-library authority and revocation,
agent-scoped Gateway methods, and Doctor export of pending or quarantined
legacy drafts. Applied legacy skills stay live and are not activated again.
The CLI bridge regression creates and reads a learned skill from a synthetic
sandboxed channel turn and checks that an ungranted agent cannot call Workshop.

## Validation and delivery

The patch tests and native Workshop regressions are registered in
`packages/e2e/openclaw-patch-suite.json`. The final candidate runs through
`node packages/e2e/bin/openclaw-test-env.mjs ci`. Tests use isolated fixture
state and never edit the live assistant's skill library.

The managed build composes this patch with the selected stack. Use the installed
`build`, `ci-dev` and `ci-prod` entrypoints. CI owns installed qualification,
deployment, recovery, merge and cleanup. Do not edit generated distribution chunks.
