# Connect Puddles to Liftosaur

**Status:** Proposed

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
    Owner -->|Browser sign-in and consent| Liftosaur
```

#### What the assistant can do

Grant the complete catalog advertised by Liftosaur at integration time, including creates, edits, and deletes. This covers programs, workout history, exercises, gyms and equipment, exercise settings, measurements, dashboards, simulations, and reference tools. For example, the owner can ask what they lifted last week, log today's workout, or update next week's program. Liftosaur defines which operations each record supports. [Liftosaur tool catalog](https://www.liftosaur.com/doc/mcp)

#### Connection and consent

Configure one remote server named `liftosaur` at `https://www.liftosaur.com/mcp` with Streamable HTTP and OAuth. The owner needs a Liftosaur Premium account. At activation, the operator starts `openclaw mcp login liftosaur` on the target host and the owner signs in through Liftosaur's browser page. OpenClaw owns refresh and stores the grant in protected host state. If Liftosaur revokes the grant, repeat sign-in. [OpenClaw OAuth workflow](https://docs.openclaw.ai/cli/mcp/transports)

#### Who can use it

Give the personal assistant the exact discovered tool names through its existing tool policy. Apply those permissions on the actual conversation runtime and its sandbox. Keep account access out of household, reader, browser, and other agent contexts. Retain the normal tool approval and guard behavior for external calls. Reconcile catalog additions as exact grants when Liftosaur ships new tools. [Puddles security architecture](../openclaw-setup/security-architecture.md)

### Status

**Approval:** Proposed. **Approval reference:** The requester asked for a straightforward plan with full MCP access and offered to complete OAuth. The scope proposed for approval is the personal assistant, including Liftosaur writes and deletes. Implementation and account connection are pending.

## Agent section

### State

Liftosaur documents its hosted endpoint, dynamic OAuth registration, Premium requirement, and tool families. Authenticated catalog and conversation-runtime access still need verification.

### Scope and acceptance criteria

* Compare the full paginated upstream tool list with the effective callable tools in a personal assistant turn. Record names and gaps without account data.
* An authenticated read succeeds after restart. A representative create, edit, and delete sequence works against recorded synthetic data. A restricted agent cannot call the tools by name.
* The conversation, repository, and diagnostics never receive access or refresh tokens. Reauthorization failures identify the sign-in step.

### Architecture and decisions

The OpenClaw 2026.11.5 source includes the [login handler](https://github.com/openclaw/openclaw/blob/v2026.11.5/src/cli/mcp-cli-oauth.ts) and [connection resolver tests](https://github.com/openclaw/openclaw/blob/v2026.11.5/src/agents/mcp-connection-resolver.test.ts). The [2026.12.1 stable release](https://github.com/openclaw/openclaw/releases/tag/v2026.12.1) and [upstream MCP configuration](https://docs.openclaw.ai/tools/mcp) were also checked. Use the existing host connection and tool-policy mechanisms. The implementation uses the pinned runtime. Live credentials and environment bindings belong outside public source.

### Implementation

1. Add the named server in reviewed companion configuration. Bind DEV and TEST to a recording MCP fixture, and PROD to the hosted endpoint. Keep OAuth state separate for each environment.
2. Enumerate the tool names, reconcile the exact main-agent grants across the runtime and sandbox, and verify any fallback runtime observes the same policy. Prefer the existing guarded OpenClaw tool path. If a runtime drops the OAuth connection or bypasses required hooks, resolve that before rollout. A core patch or security exception requires a revised design.
3. Add a short operator note for sign-in, reauthorization, and disconnection. Use Liftosaur's schemas directly.

### Validation

Use the installed conversation entry point against a fixture for discovery, representative reads and mutations, denial from a restricted agent, expired/revoked credentials, and refresh after restart. Check that returned free text receives applicable ingress handling and outbound values pass applicable egress checks. A failed write with unknown outcome must surface without automatic replay. DEV and TEST use synthetic credentials and records. After live consent, run a bounded authenticated read such as `list_programs` and record only pass/fail.

### Rollout and rollback

After approval, follow the application review and CI path through DEV and TEST. Arrange owner availability for OAuth before the live acceptance window. Roll back the configuration and grants through the normal release path, and use host logout or revoke the Liftosaur grant if disconnecting. Removing the connection does not undo earlier user-requested workout changes.

### Review log

Design checked against Liftosaur's published catalog and OpenClaw's host OAuth and tool-policy interfaces. Implementation review and deployed verification are pending.

### Checklist

- [x] Identify the hosted server, account prerequisite, and supported auth flow.
- [ ] Obtain design approval.
- [ ] Configure the server, reconcile exact tool grants, and pass fixture checks and independent review.
- [ ] Complete CI, owner consent, and a read-only live check.
