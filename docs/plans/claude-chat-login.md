# Renew a Claude Code subscription from a private chat

Status: Production approved, preparing release
Issue: [410](https://github.com/coletaylor788/puddles/issues/410)
Last updated: 2026-12-16

## Human section

### Design

An expired Claude Code login prevents an agent from answering the person who needs to renew it. Two owner-only iMessage commands can start and finish a login on the Gateway host while the model is unavailable.

```mermaid
sequenceDiagram
    participant Owner
    participant Gateway
    participant CLI as Host Claude Code
    participant Provider as Claude in the owner's browser
    Owner->>Gateway: Start sign-in in a direct message
    Gateway->>CLI: Start subscription login
    CLI-->>Gateway: Provider sign-in link
    Gateway-->>Owner: Link and instructions
    Owner->>Provider: Approve the host login
    Provider-->>Owner: One-time code
    Owner->>Gateway: Finish sign-in in the same direct message
    Gateway->>CLI: Complete the pending attempt
    CLI-->>Gateway: Exit status
    Gateway-->>Owner: Result
```

#### Owner commands

The Gateway checks the owner and direct iMessage route. The account must use automatic service detection so the route reflects the incoming message’s actual transport. A pending attempt belongs to one sender, account and conversation. Claude Code selects the subscription account and saves the credential on its own host. The plugin checks the browser destination and OAuth state before accepting the response.

#### Message history

The commands use ordinary iMessage delivery and transcript handling. Messages and OpenClaw can retain the code or include it in a quoted reply. Claude Code holds the private PKCE verifier. It exchanges the matching code once and stores the resulting credential in its own profile.

### Status

**Approval:** Production approved for the owner-only sign-in command. On December 14 the requester approved shipping the command in public Puddles. On December 15 they confirmed the one-time code can follow ordinary chat handling after reviewing retention, quoting and replay. Deployment bindings remain private.

## Agent section

### State

The plugin lives in `openclaw-plugins/claude-chat-login`. Only setup instructions, reusable behavior and synthetic tests belong in this repository.

### Scope and acceptance criteria

A verified owner in a direct iMessage conversation can renew one pending Claude Code login with the model unavailable. Reject other senders, groups, SMS, mismatched state, stale codes and concurrent attempts. The plugin passes the code to the waiting process through stdin and replies with completion status.

### Architecture and decisions

OpenClaw 2026.12.2 provides plugin commands that bypass model inference and supports native operator scope checks. On stable 2026.12.11, the Anthropic subscription path still uses Claude Code's own login. The iMessage monitor stores raw incoming events before dispatching ordinary command handlers. See [the provider documentation](https://github.com/openclaw/openclaw/blob/v2026.12.11/docs/providers/anthropic.md) and [the monitor source](https://github.com/openclaw/openclaw/blob/v2026.12.11/extensions/imessage/src/monitor/ingress.ts).

### Implementation

Keep the native login child, its pending state and expiry in the plugin process. Run the child with the operating system username and bind both Claude's configuration and credential storage to the configured profile. A read-only check on macOS found that omitting the username hid a saved login from the CLI. The public package tests use a recording child without an account or companion checkout.

### Validation

Use generated values and a recording CLI. Check command delivery, replay and restart with the installed gateway. Exercise denial before starting a process and refusal to complete an unrelated attempt.

### Rollout and rollback

Run the installed command checks and independent review before promotion. The previous application and configuration restore the prior command set. Claude Code owns its saved subscription credential.

### Review log

Independent review found two paths that expose the pasted code. The [command delivery mirror](https://github.com/openclaw/openclaw/blob/v2026.12.2/src/config/sessions/transcript.ts) writes unlabelled arguments into the user transcript. A subsequent message can independently include the original text as a [quoted reply in model input](https://github.com/openclaw/openclaw/blob/v2026.12.2/src/auto-reply/reply/inbound-meta.ts). The requester accepted both behaviors and declined a local iMessage filter. A second review found that a forced service can label SMS as iMessage. Both commands now check the effective account configuration before accepting a message.

### Checklist

- [x] Record approval and compare stable provider behavior.
- [x] Verify the installed private-chat workflow with the recording CLI.
- [ ] Clear independent review and qualify the exact build.
- [ ] Deploy and verify the source merge.
