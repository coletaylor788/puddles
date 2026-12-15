# Renew a Claude Code subscription from a private chat

Status: Draft
Issue: [410](https://github.com/coletaylor788/puddles/issues/410)
Last updated: 2026-12-14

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

The Gateway checks the command sender and the direct iMessage route. A pending attempt belongs to one sender, account and conversation. Claude Code selects the subscription account and saves the credential on its own host. The plugin checks the browser destination and OAuth state before accepting the response.

#### Message history

Messages retains the exchange. OpenClaw also records delivered commands and can include quoted messages in later model requests. The delivery mirror can persist unlabelled command arguments even when a plugin rewrites ordinary transcript writes. The release requires an installed check proving the code stays out of both paths.

### Status

**Approval:** Production approved for the owner-only sign-in command. **Approval reference:** The requester approved the command for public Puddles on December 14. Private deployment bindings travel with the installation.

The draft implements both commands and builds on the native CI toolchain. Keep the plugin disabled until the installed gateway protects both mirrored commands and later quoted replies.

## Agent section

### State

The plugin lives in `openclaw-plugins/claude-chat-login`. Only setup instructions, reusable behavior and synthetic tests belong in this repository.

### Scope and acceptance criteria

A verified owner in a direct iMessage conversation can renew one pending Claude Code login with the model unavailable. Reject other senders, groups, SMS, mismatched state, stale codes and concurrent attempts. Keep every accepted code outside agent context and application diagnostics.

### Architecture and decisions

OpenClaw 2026.12.2 provides plugin commands that bypass model inference and supports native operator scope checks. On stable 2026.12.11, the Anthropic subscription path still uses Claude Code's own login. The iMessage monitor stores raw incoming events before dispatching ordinary command handlers. See [the provider documentation](https://github.com/openclaw/openclaw/blob/v2026.12.11/docs/providers/anthropic.md) and [the monitor source](https://github.com/openclaw/openclaw/blob/v2026.12.11/extensions/imessage/src/monitor/ingress.ts).

### Implementation

Keep the native login child, its pending state and expiry in the plugin process. Configure the executable and profile for each installation. The public package must run its tests without an account or a companion checkout.

### Validation

Use generated values and a recording CLI. Check transcript mirrors, delayed replies, quoted history and restart through the installed gateway. Exercise denial before starting a process and refusal to complete an unrelated attempt.

### Rollout and rollback

Enable only after the installed privacy tests and independent review pass. The previous application and configuration restore the prior command set. Claude Code owns its saved subscription credential.

### Review log

Independent review found two paths that expose the pasted code. The [command delivery mirror](https://github.com/openclaw/openclaw/blob/v2026.12.2/src/config/sessions/transcript.ts) writes unlabelled arguments into the user transcript. A subsequent message can independently include the original text as a [quoted reply in model input](https://github.com/openclaw/openclaw/blob/v2026.12.2/src/auto-reply/reply/inbound-meta.ts). Review of the pinned command API and iMessage adapter found no command-only integration that covers both. A filter at the local iMessage bridge would cover incoming messages before the gateway reads them. That broader scope awaits approval.

### Checklist

- [x] Record approval and compare stable provider behavior.
- [ ] Verify the installed private-chat workflow including transcripts and quoted replies.
- [ ] Clear independent review and qualify the exact build.
- [ ] Deploy and verify the source merge.
