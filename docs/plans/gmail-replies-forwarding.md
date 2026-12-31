# Reply and forward through the existing email sender

**Status:** Implementation
**Issue:** [#455](https://github.com/coletaylor788/puddles/issues/455)
**Last updated:** 2026-12-30

## Human section

### Design

Extend `send_email` with reply, reply-all, forwarding, and recipient edits. Keep
the existing new-message behavior and the same agent tool count. Drafts, mailbox
management, and read tools stay outside this change.

```mermaid
flowchart LR
    Agent[Owner asks main to send] --> Resolve[Resolve source and recipient edits]
    Resolve --> Approval[Built-in OpenClaw approval with final parameters]
    Approval --> Send[Send the approved message once through Gmail]
```

#### Message preparation

`mode` selects `new`, `reply`, `reply_all`, or `forward`. Replies and forwards
identify one source with `source_email_id`. The existing To/Cc/Bcc fields replace
their defaults when supplied. `add_to`, `add_cc`, `add_bcc`, and
`remove_recipients` support small edits. Contradictory edits fail. Duplicates are
removed across To, Cc, and Bcc, in that order. At least one To address is required.

Reply defaults respect Reply-To. Reply-all uses the selected message's sender
and To/Cc, excluding the account and its verified send-as addresses. Replies to
our own sent messages use the original recipients. Bcc is never inherited.
Explicit recipient edits may include our own address. Replies retain the source
subject and build their threading headers from Gmail, without model-supplied
headers. Changing a reply subject requires a new message instead.

Forwards require explicit recipients. Preparation adds a plain-text copy of the
source using the existing MIME extraction and contained HTML conversion. It
excludes Bcc and attachments. Sending files remains outside this change.

#### Built-in approval and dispatch

The plugin's existing pre-call hook resolves the message before returning the
native approval request. A host-only preparation operation on the existing MCP
connection performs reads, never sends, and is not registered as an agent tool.
The built-in approval receives the final recipient, subject, and body parameters.
There is no new approval screen, preview tool, or second confirmation.

Dispatch uses the approved explicit recipients and body. It does not recompute
recipient defaults or append quoted content after approval. Reply metadata is
read again by fixed Gmail message ID to construct the thread headers. Missing or
invalid source data fails before sending. The existing owner-only gate,
allow-once decision, cancellation, safe logs, and uncertain-outcome handling stay
in place. Preparation failures never return raw provider content.

### Status

**Approval:** Production approved. **Approval reference:** The requester approved
the scoped recommendation in this chat on 2026-12-30: “Approved. We should continue
using the built in approval which shows the parameters already”. Scope covers
the existing sender, replies, reply-all, recipient edits, forwarding, validation,
landing, and deployment. No OpenClaw patch or upgrade is authorized or needed.

Implementation, focused tests, native approval recordings and full application
qualification pass. DEV acceptance exposed a Python interpreter mismatch in the
new installed test. The check now selects Python 3.11 explicitly and passes
against the packaged application. Remediation review and fresh DEV CI are next.
Production remains unchanged.

## Agent section

### State

Isolated public branch `codex/gmail-replies-forwarding` starts from `23c2cc1`.
The paired companion branch starts from current main. The session workspace is
registered with the installed native CI tooling. Private paths and configuration
remain outside this public plan.

### Scope and acceptance criteria

- New plain-text sends remain compatible.
- Reply, reply-all, and forward use the selected message, with recipient edits.
- Reply-To, self exclusion, duplicates, sent mail, and Bcc behave as described.
- Built-in approval sees final parameters and dispatch sends those exact values.
- Denial, cancellation, invalid source, and failed preparation do not send.
- Lost send responses remain unknown and are never retried automatically.
- Read and mailbox tools retain their current interfaces and behavior.
- All automated sends and approvals use synthetic recordings.

### Architecture and decisions

The pinned application is OpenClaw 2026.12.22. The official latest release API
reports [2026.12.23](https://github.com/openclaw/openclaw/releases/tag/v2026.12.23).
Its notes do not supply a replacement for our Gmail composition behavior. Stock
12.22 `src/plugins/hooks.ts` supports asynchronous `before_tool_call`, parameter
overrides, and freezing parameters when `requireApproval` is set. This supported
plugin extension suffices; no upstream edits or version changes are planned.

[Gmail threading](https://developers.google.com/workspace/gmail/api/guides/threads)
requires threadId, References, In-Reply-To, and matching subject. Source headers
are parsed case-insensitively and validated. Gmail's
[send-as list](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.sendAs/list)
accepts the existing `gmail.modify` permission, so self exclusion needs no broader
OAuth scope. Alias discovery failures fail preparation rather than guessing.

### Implementation

Extend the plugin and Python send schemas together. Add host-only preparation,
reuse the source text extraction without changing read-tool behavior, and
construct reply MIME inside the Python sender. Extend native approval and
packaged-runtime recordings to cover final-parameter binding.

### Validation

Focused validation passes: 96 plugin tests, 283 offline Gmail server tests,
Python lint, plugin typecheck/build, and seven companion controls tests. The
native approval scenario passes with five recorded sends and zero external
writes. It covers new mail, reply, reply-all with added Cc, forwarding, argument
mutation during approval, denied reply, preparation failure, abort, and runtime
stop. Schema parity includes the installed Python contract in candidate checks.

Full qualification passed on candidate `5bd6021d`. Its installed DEV check failed
because macOS Python 3.9 was selected when no interpreter override was inherited.
The scenario defaults to Python 3.11, and the companion control binds the reviewed
host interpreter explicitly. The packaged scenario passes with the inherited
override removed. Fresh DEV remains pending. Tests never send live mail.

### Rollout and rollback

Use the installed native macos-workspace build and CI commands with the session's
registered development object. Keep one task-owned build. After review and DEV,
CI owns TEST, backup, PROD checks, exact source merge, and teardown. Rollback
restores the previous application; it cannot recall an accepted email.

### Review log

Retained reviewer `email_review` cleared the complete public and companion diff.
Its material finding about native parameter merging is fixed: consumed edits
are explicitly overridden with undefined before approval and stripped before
MCP dispatch. The native regression proves this through the real wrapper.
The reviewer independently passed 96 plugin, 46 compose/send, and seven companion
control tests. It found no patch or security architecture deviation.

### Checklist

- [x] Record requester approval and scope.
- [x] Check official Gmail contracts and later stable OpenClaw.
- [x] Implement composition and recipient edits.
- [x] Pass focused and native approval regressions.
- [x] Complete retained independent review.
- [ ] Complete native DEV and production CI.
- [ ] Verify exact merge and clean up eligible owned resources.
