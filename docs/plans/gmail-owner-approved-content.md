# Owner-approved Gmail content

**Status:** Focused validation passed; native application build and DEV preparation
**Issue:** [#429](https://github.com/coletaylor788/puddles/issues/429)
**Last updated:** 2026-12-18

## Human section

### Design

Gmail currently blocks some emails after the owner has approved sending them.
Remove the email tool's outbound classifier so the owner's decision authorizes
the content as well as the recipients.

```mermaid
flowchart LR
    Request[Main requests email] --> Approval[Native owner approval]
    Approval -->|Allow once| Validate[Validate frozen email]
    Validate --> Send[Gmail sends once]
    Approval -->|Deny, timeout or cancel| Stop[No dispatch]
```

The native approval continues to require host-proven owner identity, show every
recipient and the complete subject, freeze the arguments and accept allow-once
or deny. Input validation, cancellation, provider receipt handling and the rule
against retrying uncertain sends remain unchanged. The owner takes responsibility
for secrets and sensitive information in an approved email.

The existing bounded body preview remains. The native pre-call hook provides no
full-body expansion field in the current release or the latest stable release.
The requester accepts this limit when expansion would need a patch. There is no
OpenClaw patch or upgrade. Gmail ingress checks and all other egress checks stay
in place.

### Status

**Approval:** Production approved.
**Approval reference:** In this chat on 2026-12-18, after the classifier and preview
behavior were explained, the requester said: “So let’s remove egress guard from
the tool. I’ll take expansion if that’s possible without a patch. Otherwise it’s
fine”.
**Scope:** Remove Gmail sending's egress classifier, add native expansion only if
available without a patch, then review, validate, land, deploy and clean up.
**Limits:** No new OpenClaw patch, version upgrade, or live test email.

Implementation removes the classifier from the send tool. All 92 Gmail tests,
TypeScript lint and plugin build pass. Independent review is clear. The recording-only native wrapper regression passes with two synthetic sends
and zero external writes. The application release gates are pending. The security
architecture documents this specifically approved exception.

## Agent section

### State and upstream evidence

Public branch: `codex/gmail-owner-approved-send`, freshly fetched base `0b768cf`.
The task has an isolated paired workspace; its companion details and operational
build state stay outside the public repository.

The application pins OpenClaw 2026.12.14. Inspected its
`src/plugins/hook-before-tool-call-result.ts` and the official
[same source in 2026.12.15](https://github.com/openclaw/openclaw/blob/v2026.12.15/src/plugins/hook-before-tool-call-result.ts).
Both expose title, description, scope, severity, timeout, allowed decisions and
resolution callback, with no expanded detail field. The
[2026.12.15 release notes](https://github.com/openclaw/openclaw/releases/tag/v2026.12.15)
include approval display fixes but supply no plugin pre-call body expansion API.
The classifier is our plugin behavior. A supported plugin edit solves the problem.

### Implementation and regression

Remove `ContentEgressGuard` construction and execution from `secure-gmail` send.
Keep the shared class for other consumers. Update send unit cases to accept
approved synthetic sensitive and secret content. Update the actual native
approval wrapper scenario to send sensitive content through a recording MCP
bridge with no classifier call. Keep snapshot, owner, deny, abort, stopped
runtime, schema parity, invalid input and unknown-result coverage.

### Validation and review

All 92 focused plugin tests, TypeScript lint and plugin build pass. The retained
independent reviewer cleared the complete behavior diff after an unrelated
Liftosaur architecture paragraph was restored. The native wrapper regression passes with two recorded sends and no classifier
calls. The regression selects the packaged plugin from `OPENCLAW_CANDIDATE_DIR`
while native exports come from the separate prepared source. The legacy native
pipeline keeps its existing built-plugin path when no artifact is supplied. The installed CI entrypoint built the complete native application successfully.
Full CI qualification is pending. Automated delivery uses recordings.
No production email is sent as validation.

### Rollout and rollback

Use the installed native build and CI commands with this session's development
binding. DEV must pass full qualification and installed checks before production
submission. CI owns TEST, the single verified backup, PROD checks, exact source
merge and cleanup. Rollback restores the prior artifact and its configuration.
An email already accepted by Gmail cannot be recalled.

### Checklist

- [x] Record the specific owner approval and architecture exception.
- [x] Remove Gmail send classification and update expected behavior tests.
- [x] Pass focused tests, lint and native approval integration.
- [x] Complete retained independent review.
- [ ] Publish source and pass DEV, TEST and PROD through CI.
- [ ] Verify exact merges and retire eligible generated resources.
