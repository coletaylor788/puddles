# Named specialist handoffs

A local CLI agent can ask a named specialist to perform work with tools that the caller cannot use directly. The operator lists the target under the caller's `subagents.delegateToolsTo` and `allowAgents`. For this handoff the Gateway considers only concrete tools listed in both the specialist's agent policy and its sandbox configuration.

The host prepares the grant for a normal admitted run. Sender restrictions, provider policies and turn-specific tool limits still apply. The target executes under its own agent identity and workspace. The parent retains its original tool snapshot when the result comes back. Revoking the target grant removes the exception.

OpenClaw 2026.12.2 and 2026.12.3 support a native handoff from a requester with a deny-only policy. This adaptation covers a local managed CLI requester with an explicit allowlist. Scheduled requests, same-agent spawns and ACP use upstream behavior.

For a configured owner's direct iMessage into Main, OpenClaw stores the conversation in Main and looks up tool permissions using a separate sender key. The channel binds that pair to the incoming message. Only its admitted reply can use the pair for a named handoff.

The cumulative patch suite exercises grant selection, target identity, tool removal and revocation. Installed application coverage exercises actual tool calls in delegated sessions.
