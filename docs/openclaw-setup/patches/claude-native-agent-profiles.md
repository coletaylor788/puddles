# Dedicated Claude CLI login

The Anthropic plugin on OpenClaw 2026.12.2 can restrict its native tools and send workspace operations through the Gateway. The existing profile patch now covers the remaining login and history behavior.

Set the Anthropic plugin’s `cliConfigDir` to an absolute directory and list the enrolled agent IDs in `cliLoginAgents`. The Gateway launches Claude with that login directory and a small set of OS environment variables. It rejects a forwarded credential for an enrolled owner. Resume, fallback and Gateway history reads use the same directory as the owner’s CLI, including after a restart.

The stock managed tool policy selects Claude’s native tools. The sandbox handoff carries the Gateway’s file and shell operations into the configured sandbox. Agent grants and workspace mounts govern access. The earlier native host file permissions and one-time host escalation have been retired.

The cumulative suite covers enrolled and ordinary agents, child environment isolation, duplicate session IDs across login directories, Gateway history and CLI resume. Installed qualification exercises the actual Claude process and its Docker-backed tools.
