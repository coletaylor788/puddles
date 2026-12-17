# Preserve the Gateway binding in voice consultations

Status: Released, source merged, workspace retained by CI
Issue: [#424](https://github.com/coletaylor788/puddles/issues/424)
Last updated: 2026-12-17

## Human section

### Design

Voice reaches the configured agent, but its calls to start or contact a child
agent fail because the admitted run has operator authority without the Gateway
binding that issued it. Normal Gateway agent requests attach both. Add only the
missing binding to voice admission, using the existing helper and captured
Gateway resolver.

```mermaid
flowchart LR
  V[Authenticated voice request] --> C[Agent command admission]
  C --> B[Bind the captured Gateway to the admitted run]
  B --> T[Existing agent tools and child delegation]
  T --> R[Existing result delivery to voice]
```

The new `talk-gateway-binding` source patch changes the admission callback in
`src/gateway/talk/client-agent-runtime.ts`. It does not change permissions,
delegation policy, credentials, model selection, call ownership, or cancellation.
The exact captured Gateway remains subject to existing lifetime checks.

Stock 2026.12.2 reproduces the failure. Its normal Gateway agent path retains
the binding and passes the comparison. Stock 2026.12.14 still omits the binding;
the adapter differs only in a comment. Configuration and plugin hooks cannot
attach this internal admitted-run binding at the missing callback. The repair
therefore needs this narrowly scoped source patch. The separate upgrade and
automation-account work stay outside this feature.

### Status

**Approval:** Production approved. **Approval reference:** The requester approved
the preceding diagnosis and exact repair on 2026-12-17: "K. Approved. Keep patch
narrow and scoped to just that. Ship it." Scope includes the missing voice
Gateway binding, its regression coverage, review, release and cleanup.

The narrow repair is released. Focused checks, the complete application suite,
and deployed DEV, TEST and PROD checks pass. The source is merged in
[PR #425](https://github.com/coletaylor788/puddles/pull/425). Production intake is
resumed. Independent review has no unresolved findings. CI still references the
released build, so guarded workspace cleanup is held until those references retire.

## Agent section

### State

The feature landed from `codex/voice-gateway-binding`. The released OpenClaw pin
remains 2026.12.2. The upgrade owner received the exact release and merge receipt
and will retain the patch unless a later upstream equivalent replaces it.

### Scope and acceptance criteria

- Voice admission binds the exact captured Gateway to its admitted run.
- Child creation and follow-up can use that binding under existing authority.
- Revoked authority and a retired or replaced Gateway continue to refuse calls.
- Normal Gateway agent behavior and voice result delivery remain unchanged.
- The regression runs in the cumulative application suite.
- No cron, credential, provider, model, or OpenClaw version changes.

### Architecture and decisions

Use `bindGatewayContextResolver` as the ordinary Gateway agent execution path
does. Do not recover a global or replacement Gateway and do not weaken either
operator guard. No security architecture deviation is proposed.

Upstream evidence: [2026.12.14 voice adapter](https://github.com/openclaw/openclaw/blob/v2026.12.14/src/gateway/talk/client-agent-runtime.ts)
and [ordinary Gateway admission](https://github.com/openclaw/openclaw/blob/v2026.12.14/src/gateway/agent-turn/agent-run-execution-phase.ts).
The 2026.12.2 synthetic comparison passed two diagnostics in 15.82 seconds.
Voice reproduced both production authority errors; ordinary agent admission
retained the binding. Model execution was replaced with a local fixture.

### Implementation

Add the runtime hunk and focused Gateway regression as one maintained public
patch. Register its targets in the cumulative manifest and visible application
order. Refresh the companion's public manifest compatibility metadata and add
an installed regression using its existing local inference fixture.

### Validation

The regression failed at the missing-binding assertion before the repair. With
the repair, all 22 voice command tests pass in 41.30 seconds. All 16 voice scope
tests pass in 20.02 seconds. The five patch registration tests also pass. The
packaged voice test delegates to a child agent and receives its result through
three local inference responses. It passes in 42.62 seconds. Repository checks
pass. All 113 DEV compatibility checks pass. Full qualification passes in
2,378.390 seconds with process and scratch cleanup confirmed. Deployed DEV,
TEST and read-only PROD checks pass.

The first live connection attempt received HTTP 429 before deployment. The
requester authorized one additional minimal attempt after the reset at 12:30 PM
Pacific on 2026-12-17: "Limit resets at 12:30 so just resume after that". Both
approved CLI checks then passed once. Their receipts were reused. All behavior
checks used local model replies and recorded external effects.

A task workspace package setting made extensionless CommonJS fixture CLIs load
as ES modules. A red/green probe confirmed the cause. Correcting only that owned
workspace setting restored four focused installed checks and full qualification.
No shipped source change was needed.

Release candidate:
`7281506259613636f989a11f450e7af6eecf3c4b1c0fec6e213449e8787c58b7`.
The full-suite and DEV run is `gh-50161445257-1`. The PROD transaction is
`gh-50171116053-1`, terminal `passed`, phase `complete`, with no child process.
The controller reports the artifact released and its queue empty. Public merge:
`48559d4288e2236fefe2c1d35b23661a38cc93be`.

Guarded `retire-build` returned `Retained candidate references build`. Preserve
the registered source and output until CI can retire those references. This
cleanup hold does not hold the deployment lane or change production acceptance.

### Rollout and rollback

Use the installed build, `ci-dev`, and `ci-prod` entrypoints. CI owns TEST,
backup, PROD acceptance, exact source merge and cleanup. Roll back through its
normal transaction if activation or acceptance fails. Do not edit installed code.

### Review log

The retained independent reviewer found no material runtime or metadata issues.
Its release-validation finding requested an installed voice delegation test.
That test is implemented and passes. The same reviewer checked the complete
current diff and cleared candidate freeze with no material findings.

### Checklist

- [x] Diagnose stock behavior and check later stable source.
- [x] Record specific patch approval and scope.
- [x] Implement and register the narrow patch and regression.
- [x] Pass focused checks and independent review.
- [x] Pass full qualification and deployed DEV checks.
- [x] Pass TEST and PROD checks and merge exact source.
- [x] Run guarded cleanup. Preserve the workspace under its recorded CI hold.
