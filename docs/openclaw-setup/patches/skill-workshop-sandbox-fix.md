# Skill Workshop in sandboxes

The selected OpenClaw 2026.12.2 source blocks Workshop in sandboxed runs. Stable
2026.12.12 retains that block. This patch admits Workshop only when the operator
names `skill_workshop` in the agent's effective sandbox `allow` or `alsoAllow`
policy, and the effective policy does not deny it. Ordinary agent tool policy
still applies. Group grants alone do not enable this host-side capability.

That sandbox exception is the patch's only runtime behavior change. It adds no
owner, channel, child, background or provenance restriction, and does not change
the CLI's remembered authoring mode. OpenClaw's native authoring selection,
personal-library permissions, agent and run scope, review guards, version
history, undo and current-authority checks remain effective. The diagnostic
recognizes the same explicit sandbox grant.

Workshop saves to the current agent's learned skills directory. The native tool
validates files, records versions and supports undo. The CLI bridge regressions
exercise owner and non-owner sandboxed turns, separate agent libraries, the
explicit grant and missing grant, native child policy and remembered personal
selection. All tests use isolated state and scripted inference.

The companion's approved household self-management design narrows the previous
[repair](../../plans/workshop-sandbox-access.md) to sandbox compatibility only.
Build and release use the normal cumulative suite and installed CI lifecycle.
