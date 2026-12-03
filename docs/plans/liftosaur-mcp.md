# Connect Puddles to Liftosaur

**Status:** Direct connection held in review. Host adapter proposed.

**Issue:** [#390](https://github.com/coletaylor788/puddles/issues/390)

**Last updated:** 2026-12-02

## Human section

### Design

Use Liftosaur from an ordinary conversation with the personal assistant. Liftosaur operates the MCP server and maintains its tool schemas. Puddles needs a connection, account consent, and tool permissions.

```mermaid
flowchart LR
    Owner -->|Requests a workout action| Main[Personal assistant]
    Main -->|Permitted tool call| Client[Host MCP client]
    Client <-->|Streamable HTTP| Liftosaur[Liftosaur MCP]
    Owner -->|One-time browser consent on Mini| Liftosaur
    Liftosaur -->|OAuth callback on loopback| Client
```

#### What the assistant can do

Grant the complete catalog advertised by Liftosaur at integration time, including creates, edits, and deletes. This covers programs, workout history, exercises, gyms and equipment, exercise settings, measurements, dashboards, simulations, reference tools, and the friend operations Liftosaur authorizes for this account. For example, the owner can ask what they lifted last week, log today's workout, or update next week's program. Liftosaur defines which operations each record supports. [Liftosaur tool catalog](https://www.liftosaur.com/doc/mcp)

#### Connection and consent

Configure one remote server named `liftosaur` at `https://www.liftosaur.com/mcp` with Streamable HTTP and OAuth. The owner needs a Liftosaur Premium account. An operator runs `openclaw mcp login liftosaur` on the Mini with the target state directory and configuration selected. The owner approves on Liftosaur's page. The loopback callback returns to OpenClaw, which stores the grant and refreshes it on the host. Repeat login if the grant is revoked. [Pinned OAuth guide](https://github.com/openclaw/openclaw/blob/v2026.11.5/docs/cli/mcp/transports.md)

#### Who can use it

Give the personal assistant the exact discovered tool names through its existing tool policy. Apply those permissions on the actual conversation runtime and its sandbox. Keep account access out of household, reader, browser, and other agent contexts. The owner explicitly approved all advertised operations, including editing a friend’s program. Liftosaur enforces the friend’s edit permission. The integration uses that permission directly without a second local Contacts mapping. Treat returned workout notes and program text as data. Existing platform tool policy still applies. Reconcile catalog additions as exact grants when Liftosaur ships new tools. [Puddles security architecture](../openclaw-setup/security-architecture.md)

### Status

**Approval:** Production approved. **Approval reference:** The requester approved shipping the full Liftosaur integration, then replaced private-chat sign-in with one-time OAuth on the Mini. This covers the personal assistant and its permitted Liftosaur reads and writes. The requester subsequently approved all MCP actions without extra restrictions and requested deployment before personal sign-in. Scope includes friend operations and a host-managed grant on the installed runtime. Live account verification follows the owner’s return.

#### Release decision

The installed host client can run workout tools, but its direct MCP path forwards tool arguments and results without the content checks required by Puddles. Notes from other people can reach the assistant unchecked, and an outgoing edit can include sensitive text. The one-time sign-in and the friend edit permission are already approved.

**Proposed change.** Put a small MCP adapter on the Mini between the gateway and Liftosaur. OpenClaw starts it over local standard input and output. It forwards the full catalog, checks outgoing text before sending it, and checks returned content before passing it to the assistant. The adapter owns the upstream OAuth grant in host-only storage. Its operator login command runs separately from the gateway and uses a loopback browser callback. This changes which program holds the grant and which command the owner uses. It needs design approval before implementation. The release stays on hold.

## Agent section

### State

The hosted discovery metadata advertises code exchange with PKCE and refresh. Anonymous tool discovery returned 54 names, including friend history and program tools and an update operation for programs accessible through a friendship. All 54 tool names are captured in exact role grants. Environment rendering and a real installed-client OAuth test with synthetic state passed. The primary runtime exercised list, create, update and delete with synthetic records. The stock backup runtime has no configured MCP tools. Full qualification and deployment are pending.

### Scope and acceptance criteria

* Compare the full paginated upstream tool list with the effective callable tools in a personal assistant turn. Record names and gaps without account data.
* An authenticated read succeeds after restart. A representative create, edit, and delete sequence works against recorded synthetic data. A restricted agent cannot call the tools by name.
* Prove host sign-in, reuse after restart, and reauthorization after revocation. Verify that only the personal assistant has access to the shared grant through tool calls.
* Using synthetic tokens, prove the sandbox cannot read the credential store, obtain bearer headers through files, environment, tool results or diagnostics, or make direct authenticated calls. The host performs the token exchange, refresh, and account calls.

### Architecture and decisions

The OpenClaw 2026.11.5 source includes the [operator login command](https://github.com/openclaw/openclaw/blob/v2026.11.5/src/cli/mcp-cli-oauth.ts) and [connection resolver tests](https://github.com/openclaw/openclaw/blob/v2026.11.5/src/agents/mcp-connection-resolver.test.ts). The [2026.12.1 stable release](https://github.com/openclaw/openclaw/releases/tag/v2026.12.1) and [upstream MCP configuration](https://docs.openclaw.ai/tools/mcp) were also checked. Use the existing host connection and tool-policy mechanisms. The implementation uses the pinned runtime. Live credentials and environment bindings belong outside public source.

### Proposed adapter

Use the supported MCP SDK and the existing Puddles ingress and egress checks. Apply checks to nested arguments and model-visible result fields, including errors and structured values. An unavailable check fails the call. Reuse the same host credential store for operator consent and refresh. If disconnected, expose an actionable error without launching a browser during a conversation. Bind DEV and TEST to a loopback recording service. Verify grant isolation, injected content handling, secret redaction, blocked outgoing writes and normal personal and friend operations. Replace the direct registration before rollout to avoid a second unchecked path. Independent review identified this blocker before submission to CI.

### Implementation of the original design

1. Set `auth: "oauth"` for this server using OpenClaw's operator-managed identity. Bind DEV and TEST to a recording MCP fixture, and PROD to the hosted endpoint. Keep OAuth state separate for each environment.
2. Enumerate the tool names, reconcile the exact main-agent grants across the runtime and sandbox, and verify any fallback runtime observes the same policy. Prefer the existing guarded OpenClaw tool path. Verify the runtime enforces agent-level tool grants and keeps the bearer out of the sandbox. A core patch or security exception requires a revised design.
3. Document Mini sign-in, retry, reauthorization, and revocation. Use Liftosaur's schemas directly.

### Validation

Use the installed conversation entry point against a fixture for discovery, representative reads and mutations, denial from a restricted agent, expired/revoked credentials, and refresh after restart. Exercise agent isolation, a revoked grant, and credential confinement on the installed path. Check that returned free text receives applicable ingress handling and outbound values pass applicable egress checks. A failed write with unknown outcome must surface without automatic replay. DEV and TEST use synthetic credentials and records. After deployment and live consent, run a bounded authenticated read such as `list_programs` and record only pass/fail.

### Rollout and rollback

After approval, follow the application review and CI path through DEV and TEST. Release with the account disconnected. Production acceptance checks the configured endpoint and effective grants read-only. The owner signs in on the Mini after deployment. Roll back the configuration and grants through the normal release path, and revoke the grant at Liftosaur if disconnecting. Removing the connection does not undo earlier user-requested workout changes.

### Review log

Design checked against Liftosaur's published catalog and OpenClaw's host OAuth and tool-policy interfaces. Implementation review and deployed verification are pending.

### Checklist

- [x] Identify the hosted server, account prerequisite, and supported auth flow.
- [x] Obtain design approval.
- [ ] Configure the server, reconcile exact tool grants, and prove host sign-in, agent isolation and sandbox confinement, and pass independent review.
- [ ] Complete CI, owner consent, and a read-only live check.
