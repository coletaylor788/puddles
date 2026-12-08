# Skill Workshop in sandboxed chats

On OpenClaw 2026.12.2, the bundled Workshop plugin builds the tool for a chat turn. Stock construction hides it from every sandboxed turn. This patch admits a direct owner chat when the agent's effective sandbox policy names `skill_workshop` and permits it. The Gateway still applies ordinary agent and run tool policy.

Workshop saves to the current agent's learned skills directory. The native tool validates files, records versions and supports undo. The CLI bridge regression exercises discovery, creation and readback with isolated state. It also checks that a sandbox without the grant cannot call the tool.

The [repair plan](../../plans/workshop-sandbox-access.md) records the approved scope and release checks.
