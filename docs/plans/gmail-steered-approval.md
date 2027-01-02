# Gmail approval after a steered request

**Status:** Proposed repair
**Issue:** [#455](https://github.com/coletaylor788/puddles/issues/455)

## Human section

### Problem

The owner explicitly requested email tests while the assistant was already working. The request entered the active CLI run as steering input. The first send was rejected before native approval with `Sending requires an interactive request from the owner to the main agent`. No email was sent.

OpenClaw intentionally stops exposing the original requester’s owner flag after mixed input enters a run. The Gmail plugin treats an absent flag as a non-owner request. The email regression injects an owner flag directly and therefore misses this actual runtime path.

### Design

Use native authenticated approval as the final owner authorization when the opener flag is absent. Require the main agent, a user-triggered run and a present requester. Reject an explicitly false owner flag. Do not infer authority from transcript text, sender names, session history or model arguments.

```mermaid
flowchart LR
    Call[Main proposes email] --> Gate{Explicit non-owner?}
    Gate -->|Yes| Stop[No email]
    Gate -->|No| Prepare[Resolve email read-only]
    Prepare --> Approval[Built-in authenticated owner approval]
    Approval -->|Allow once| Send[Send frozen email once]
    Approval -->|Deny, timeout or unavailable| Stop
```

#### Proposal gate

The tool remains optional, disabled by default and available only to main. A requester with `senderIsOwner: false` stays blocked. Missing requester context or a non-user trigger stays blocked. A present requester with a missing owner flag can proceed to read-only preparation and native approval. This broadens who can cause an approval proposal, but grants no authority to send an email.

#### Owner decision

Keep the existing native approval UI, complete recipients and subject, bounded body preview, ten-minute timeout and allow-once/deny decisions. Native OpenClaw authenticates the approving actor. No tool argument or ordinary chat message authorizes sending. Missing approval delivery, denial, cancellation and timeout stop dispatch. No automatic retry or alternate sender is added.

#### Scope

Change only the Gmail proposal gate and its durable tests and documentation. Keep reply, reply all, forward, recipient editing, resolved argument snapshots, single dispatch and safe errors. Drafts, read tools and archive behavior remain outside scope. There is no OpenClaw patch or upgrade.

### Status

**Approval:** Proposed.
**Approval reference:** Requester asked on 2027-01-01 to inspect the failed test transcript and logs and fix the feature. That authorizes investigation; the change to the pre-approval owner gate is presented here for explicit approval.
**Decision needed:** Permit main in a user-triggered run with requester context to request native owner approval when the original owner flag is absent. Continue blocking non-user runs, missing requester context and an explicitly non-owner requester.

The retained reviewer independently confirmed the cause and recommends these narrow conditions. Implementation and deployment have not begun. The previous feature is merged and deployed; the failed test produced no email.

## Agent section

### Evidence

Read the actual main-agent transcript and gateway logs locally. The owner test request carries host `senderIsOwner: true` and steering metadata. The send is rejected before Gmail preparation. Keep private transcript content and identifiers outside the public repository.

The current plugin checks `ctx.requester?.senderIsOwner !== true`. OpenClaw’s `agent-tools.before-tool-call.policy.ts` removes that field after `hasMixedCliInput(run)`. Its `cli-runner/input-attribution.ts` deliberately marks runs whose input cannot retain the opener’s authority. Do not patch or bypass that attribution mechanism.

Checked pinned OpenClaw 2026.12.22 and official stable [2026.12.27](https://github.com/openclaw/openclaw/releases/tag/v2026.12.27). The stable policy and hook context retain the same field removal and provide no replacement current-input owner field. The supported before-tool-call native approval hook supplies the required decision boundary. No upgrade is proposed.

### Validation and review

Add a committed regression using the actual native before-tool-call pipeline with a mixed-input operational run, rather than directly inventing the owner flag. Exercise absent owner provenance, explicit non-owner rejection, non-main rejection, native allow-once, denied or unavailable approval, cancellation and frozen recipients. All automated email delivery uses recordings. Preserve existing reply and forward regressions. Keep the retained independent reviewer through repair and complete the current paired behavior diff review.

### Delivery

Reuse the existing Work workspace. Refresh both source bases and prepare the currently pinned application from main before building. Frozen previous output remains retained by CI; do not alter an active submission or delete referenced source. Use the installed native build, DEV and production workflow. Production CI owns TEST, backup, production acceptance, exact merge and teardown. Finish eligible retirement using maintained lifecycle commands and preserve retained references.
