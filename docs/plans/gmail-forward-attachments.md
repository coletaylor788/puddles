# Optional attachments on email forwards

**Status:** Deployed; workspace retirement held
**Issue:** [#460](https://github.com/coletaylor788/puddles/issues/460)
**Last updated:** 2027-01-01

## Human section

### Design

Extend the existing `send_email` tool with `include_attachments`, a boolean that defaults to false. It applies only to forwards. When true, include the source email’s files as normal MIME attachments. Keep one tool and the built-in approval UI.

```mermaid
flowchart LR
    Agent[Main requests forward] --> Prepare[Resolve source text and optional files]
    Prepare --> Review[Native owner approval of recipients, text and file names]
    Review -->|Allow once| Verify[Verify approved files still match]
    Verify --> Send[Send once]
    Review -->|Deny or cancel| Stop[No email]
    Verify -->|Changed or unavailable| Stop
```

#### Default and explicit inclusion

Omitting the flag or setting false keeps current text-only forwarding and makes no attachment download. True includes all source files, including named inline images and attached messages. Attached messages remain exact downloadable `.eml` files. It accepts no local path or uploaded file bytes. A true flag on new mail or a reply is rejected.

#### Approval and dispatch

Preparation reads files through the existing Gmail connection and records their names, MIME types, sizes and content hashes. File bytes stay on the trusted host, outside model arguments, logs and disk caches. Native approval shows every filename and size along with all destinations and the subject. If that information cannot fit, fail before approval instead of hiding a file.

After allow-once, read the same source files again and verify their approved names, types, sizes and content hashes. Changed, added, missing or unreadable files fail before sending. Preserve existing frozen recipients, body, cancellation and one-dispatch behavior. No retry is added.

#### Bounds and scope

Support up to 10 files and 10 MiB of decoded file bytes in total. Reject an oversized forward as a whole, with no partial delivery. This bounds preparation, approval and MIME output. Keep current owner/main restrictions. The deferred OpenClaw attribution issue remains deferred. Draft, read and archive tools are unchanged. No OpenClaw patch, upgrade or new agent tool is needed.

### Status

**Approval:** Production approved.
**Approval reference:** In this chat, after optional source attachments in the same tool and built-in approval were described, the requester said: “Yeah default to not include but allow flag in tool to include”. This approves the flag enhancement through review, validation, landing and production under the standing repository lifecycle instructions.
**Scope:** Optional source attachments on forwards, unchanged default and native approval.
**Limits:** No local uploads, arbitrary attachment input, automatic retries, new tools or upstream patches.

The enhancement is merged and deployed. Full qualification and deployed DEV, TEST and production acceptance passed. Transaction and transfer cleanup are complete. Workspace retirement is held because retained CI candidates still reference the build. All automated email delivery used synthetic recording adapters.

## Agent section

### State

Paired branches are `codex/gmail-forward-attachments`. Public base is `14d5561c843d451bceb5e101fcd96d2f3f342f9d`; companion base and machine bindings remain private. Prepared OpenClaw stays at `4c846a0888237bb5d255af8c4f21b62acf30b82e`, version 2026.12.22. Its source fingerprint matches all 17 current public/private patches, so refresh needs no source edits or new patch.

### Scope and acceptance criteria

One existing tool gains `include_attachments`, default false. True is forward-only, includes all source files within count/byte bounds and displays every filename and size. Invalid input, missing or changed files and unavailable approval fail before dispatch. Exact approved file bytes and recipient/body snapshots reach one MIME send. Owner/main eligibility, reply behavior, drafts, read and archive tools stay unchanged. Tests use synthetic delivery only.

### Architecture and decisions

Official [Gmail attachment retrieval](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages.attachments/get) returns the source bytes, and [message send](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/send) accepts a raw MIME message. Checked pinned OpenClaw 2026.12.22 and official stable 2026.12.27. Native pre-call approval and argument validation are sufficient. No upstream patch or upgrade is proposed.

The shared schema declares the read-only `_attachments` descriptors because native final validation checks post-hook arguments against that schema. Preparation rejects this field from agent input; only the trusted source reader may fill it. The native scenario invokes actual ToolSearchRuntime with input validation enabled, then the approval hook. No private SDK import or alternate executor is needed. Attached-message bytes use a downloadable `.eml` file with application/octet-stream, preserving exact bytes without malformed base64 message/rfc822 MIME.

### Implementation

The public TypeScript and Python schemas add the flag and closed read-only descriptor list. `forward_attachments.py` reads Gmail attachment IDs and inline body data, sanitizes filenames, hashes actual bytes and rejects invalid encodings or size mismatches. `compose.py` resolves descriptors before approval; `send.py` verifies the complete list again before adding MIME files. Neither stores file bytes on disk or returns them to the model. The plugin displays names and sizes and fails if all cannot fit the native summary.

The recording scenario covers an approved and a denied file forward plus a forged descriptor rejected before approval. The public candidate expectation and companion installed control now require six recorded sends. The companion still runs the native scenario only in DEV/TEST; PROD acceptance stays read-only.

### Validation

Complete offline Python suite: 310 passed, one skipped. Plugin suite: 107 passed. Plugin lint/build and Ruff pass. Native ToolSearchRuntime validation, native approval snapshot and recording MCP scenario pass with six sends and zero external writes. Companion controls: seven passed. Retained reviewer independently passed 73 compose/send/attachment tests, 107 plugin tests and seven companion controls. Diff checks pass.

Final candidate `1b459164531271abab01ea55510744faf0bd6608f0e4b75ccb668a2cee6fd7dd` passed full qualification and deployed DEV in `gh-53254889206-1`. Production run `gh-53260535192-1` passed TEST, production acceptance and exact paired merge. Its terminal transaction is passed/complete with no child. Source queue and transfer cleanup are closed. The current controller receipt is released with artifact `7b2d624a9159fd87f46ad389ef9aca388408590808b02c400739c8225e9b2f95`. No live email has been sent by development tests.

### Rollout and rollback

[Public PR461](https://github.com/coletaylor788/puddles/pull/461) is merged at tested head `35e7088a482c8c0636411ad1121fbdc77e03eff5`. Native production acceptance and paired source merge are complete. The maintained retirement command reports `Retained candidate references build`; preserve referenced source, controls and warm output. This hold is separate from closed deployment teardown.

Reuse this chat’s registered Work workspace and one incremental output. Refresh paired source authority, freeze current target/configuration controls and build with the installed native entrypoint. Submit DEV, then production after required repository checks. CI owns full-suite qualification, TEST, the existing backup replacement, production acceptance, exact paired merge and cleanup. Rollback follows the same maintained transaction. Do not edit active inputs or delete retained candidate/recovery references.

### Review log

The retained reviewer found malformed attached-email MIME and the old public send-count expectation; both are fixed with committed regressions. Native validated invocation now proves host descriptors survive final validation. Complete current paired review is clear, with no remaining material findings or security-boundary changes.

### Checklist

- [x] Record approval and scope.
- [x] Implement the flag and preserve default exclusion.
- [x] Add durable MIME, validation and approval regressions.
- [x] Complete focused validation and retained review.
- [x] Publish paired PRs and build the first exact native candidate.
- [x] Refresh and rebuild after main advances.
- [x] Complete full qualification and deployed DEV, TEST and PROD.
- [x] Verify exact merges and terminal deployment cleanup.
- [ ] Retire workspace after retained CI references close.
