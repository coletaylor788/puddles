# Skill Workshop follows the agent's tool permissions

On OpenClaw 2026.12.2, stock Workshop construction hides the tool from every
sandboxed turn. This patch admits an agent whose configured sandbox policy
explicitly grants `skill_workshop`, either by name or through a literal `*`.
Its ordinary role and run policies and explicit denies still apply. The default
sandbox policy without an explicit grant remains refused.

The grant belongs to the agent. Direct text, voice, scheduled work, background
completion and child invocation use the same tool. Invocation source does not
remove the schema or add an execution denial. The CLI keeps the same effective
tool catalog across those turns and can reuse its native session. An actual
permission change still invalidates that catalog normally.

Workshop writes the agent's learned-skills library. Native validation, versions,
undo and review behavior remain in place. A human's personal library still needs
its own authoring authority. A remembered personal-library presentation cannot
hide an agent's separately granted learned-skills tool on a later invocation.

The real CLI MCP bridge regression creates and reads synthetic skills from each
invocation source, checks identical catalogs, and preserves denied-grant and
personal-authority cases. The inherited wildcard cases also check role restrictions
and explicit sandbox denies. Tests write only isolated fixture state.
