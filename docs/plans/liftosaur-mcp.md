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
    Client -->|Sign-in link in private chat| Owner
    Owner -->|Browser consent on own device| Liftosaur
    Liftosaur -->|Redirect owner browser to callback| Client
```

#### What the assistant can do

Grant the complete catalog advertised by Liftosaur at integration time, including creates, edits, and deletes. This covers programs, workout history, exercises, gyms and equipment, exercise settings, measurements, dashboards, simulations, and reference tools. For example, the owner can ask what they lifted last week, log today's workout, or update next week's program. Liftosaur defines which operations each record supports. [Liftosaur tool catalog](https://www.liftosaur.com/doc/mcp)

#### Connection and consent

Configure one remote server named `liftosaur` at `https://www.liftosaur.com/mcp` with Streamable HTTP and OAuth. The owner needs a Liftosaur Premium account. On the first account request in a private Puddles chat, the gateway gives the authenticated sender a single-use sign-in link. Open it on a phone or laptop and approve access on Liftosaur. The browser returns to the gateway. Repeat the request in chat. The gateway exchanges the code and stores and refreshes that sender's grant on the host. Anyone who opens the unused link can bind an account to that sender, so issue it only in the owner's private conversation. [Pinned OAuth guide](https://github.com/openclaw/openclaw/blob/v2026.11.5/docs/cli/mcp/transports.md)

Use this pattern per server when a remote HTTP MCP service supports compatible OAuth for individual accounts and accepts the gateway callback. The browser must be able to reach the HTTPS callback from the owner's device. Verify an approved route before activation. Any additional gateway exposure requires a separate design decision. This plan enables Liftosaur only.

#### Who can use it

Give the personal assistant the exact discovered tool names through its existing tool policy. Apply those permissions on the actual conversation runtime and its sandbox. Keep account access out of household, reader, browser, and other agent contexts. Retain the normal tool approval and guard behavior for external calls. Reconcile catalog additions as exact grants when Liftosaur ships new tools. [Puddles security architecture](../openclaw-setup/security-architecture.md)

### Status

**Approval:** Proposed. **Approval reference:** The requester asked for a straightforward plan with full MCP access and requested OAuth through Puddles on their own device. The scope proposed for approval is the personal assistant, including Liftosaur writes and deletes. Implementation and account connection are pending.

## Agent section

### State

Liftosaur documents its hosted endpoint, dynamic OAuth registration, Premium requirement, and tool families. Device callback reachability, authenticated catalog, and requester identity in the installed conversation runtime need verification.

### Scope and acceptance criteria

* Compare the full paginated upstream tool list with the effective callable tools in a personal assistant turn. Record names and gaps without account data.
* An authenticated read succeeds after restart. A representative create, edit, and delete sequence works against recorded synthetic data. A restricted agent cannot call the tools by name.
* Prove first sign-in and retry in the owner’s private conversation. A different or unidentified sender cannot use that grant. Shared channels cannot receive an owner sign-in link.
* Using synthetic tokens, prove the sandbox cannot read the credential store, obtain bearer headers through files, environment, tool results or diagnostics, or make direct authenticated calls. The host performs the token exchange, refresh, and account calls.

### Architecture and decisions

The OpenClaw 2026.11.5 source includes the [gateway callback handler](https://github.com/openclaw/openclaw/blob/v2026.11.5/src/gateway/mcp-oauth-callback.ts) and [connection resolver tests](https://github.com/openclaw/openclaw/blob/v2026.11.5/src/agents/mcp-connection-resolver.test.ts). The [2026.12.1 stable release](https://github.com/openclaw/openclaw/releases/tag/v2026.12.1) and [upstream MCP configuration](https://docs.openclaw.ai/tools/mcp) were also checked. Use the existing host connection and tool-policy mechanisms. The implementation uses the pinned runtime. Live credentials and environment bindings belong outside public source.

### Implementation

1. Set `auth: "oauth"` and `oauth.identity: "per-requester"` for this server. Configure an approved HTTPS `gateway.publicOrigin` for the environment and verify the path `/oauth/mcp/callback` from the consenting device. Bind DEV and TEST to a recording MCP fixture, and PROD to the hosted endpoint. Keep OAuth state separate for each environment.
2. Enumerate the tool names, reconcile the exact main-agent grants across the runtime and sandbox, and verify any fallback runtime observes the same policy. Prefer the existing guarded OpenClaw tool path. Verify the authenticated sender reaches the guarded call. If the runtime loses that identity, stop rollout. Never substitute a shared credential. A core patch or security exception requires a revised design.
3. Document private-chat sign-in, retry, reauthorization, and revocation. Use Liftosaur's schemas directly.

### Validation

Use the installed conversation entry point against a fixture for discovery, representative reads and mutations, denial from a restricted agent, expired/revoked credentials, and refresh after restart. Exercise sender isolation, an expired or reused link, and credential confinement on the installed path. Check that returned free text receives applicable ingress handling and outbound values pass applicable egress checks. A failed write with unknown outcome must surface without automatic replay. DEV and TEST use synthetic credentials and records. After live consent, run a bounded authenticated read such as `list_programs` and record only pass/fail.

### Rollout and rollback

After approval, follow the application review and CI path through DEV and TEST. Arrange owner availability for OAuth before the live acceptance window. Roll back the configuration and grants through the normal release path, and revoke the grant at Liftosaur if disconnecting. Removing the connection does not undo earlier user-requested workout changes.

### Review log

Design checked against Liftosaur's published catalog and OpenClaw's host OAuth and tool-policy interfaces. Implementation review and deployed verification are pending.

### Checklist

- [x] Identify the hosted server, account prerequisite, and supported auth flow.
- [ ] Obtain design approval.
- [ ] Configure the server, reconcile exact tool grants, and prove private sign-in, sender isolation and sandbox confinement, and pass independent review.
- [ ] Complete CI, owner consent, and a read-only live check.
