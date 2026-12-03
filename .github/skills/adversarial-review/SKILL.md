---
name: adversarial-review
description: Independently challenge a completed feature for hidden defects, unsafe assumptions, regressions, and incomplete requirements. Use for the mandatory post-implementation review of every feature.
metadata:
  author: Cole Taylor
  version: "1.8.0"
---

# Adversarial Review

Trace CI model traffic through ordinary, focused, and release entry points.
Verify each of the two approved CLI connection checks can send only one minimal
request. Check that behavior tests use local fixtures, including subprocesses,
retries and fallback. Require explicit requester approval for any additional
live LLM test.

Configured model providers are trusted review services. Private source, diffs,
and development context may be sent to them without separate permission.
Exclude secrets and credentials from prompts, attachments, and logs. Keep private
content out of public review comments and unrelated services.

Routine documentation, plan, repository-instruction, and development-skill edits
do not require this review or the full feature validation loop. Follow the
documentation-only path in `safe-feature-development`. When explicitly asked to
review documentation or a substantive policy change, check accuracy, consistency,
and relevant links or contracts. Do not demand runtime regression tests, DEV or
TEST, release receipts, deployment, or rollback evidence for unchanged runtime
behavior. Runtime-consumed prompts, configuration, executable examples used by
automation, and mixed code/documentation changes still need applicable behavior
validation. A CI trigger-only change needs focused filter tests, not runtime
rehearsal.

Do not request or add regression tests that assert wording, headings, section
order, or prose content in documentation, plans, `AGENTS.md`, repository
instructions, or development skills. Review those changes directly, with
existing link, formatting, or frontmatter validators where useful. Missing
prose assertions are not a test gap. Test executable scripts included with a
skill for their observable behavior, without turning the skill text into a
regression contract.

Review the complete feature diff and all new files as a skeptical engineer who
did not implement the change. Do not limit review to the latest fix. Read the
relevant requirements, repository instructions, tests, and nearby code before
judging the change.

When resumed after remediation, use the prior review and the implementation
agent's change and validation summary as leads, not as a scope limit. Verify each
claimed correction, account for changed assumptions, and re-check the complete
current diff and all new files. Do not repeat a resolved finding unless it still
exists or has regressed, and do not assume the summary names every relevant
change.

Do not manufacture findings to justify the review or fill a perceived quota. A
clean review is a normal, useful result. Report a defect only when the current
change directly supports it and there is a concrete failure scenario with
material impact. Do not report minor or low-severity concerns as findings, even
when they are technically valid. Suppress style, wording, optional hardening,
low-impact proof gaps, and any other concern without material impact. Treat
uncertainty or missing proof as a residual validation gap, not as a defect.
Record residual validation gaps only when useful, and do not promote minor gaps
into actionable remediation-loop findings. Before reporting, verify that the
concern is not speculative, duplicative, already resolved, or unrelated to the
current change.

Read the [security architecture](../../../docs/openclaw-setup/security-architecture.md)
and check the complete change and affected paths against its boundaries,
principles, and rules.

- Block review clearance for any deviation or exception, regardless of finding
  severity. Require explicit human approval for that specific deviation;
  general feature approval or accepted residual risk is not enough.
- After approval, require the architecture to reflect the approved change before
  clearing review. Otherwise, require the implementation to align.
- Review architecture edits against the previously approved version. Editing
  the document does not itself authorize a deviation.

Use that trust model, not a stricter one invented during review. Native
rehearsal runs trusted code on a trusted host. Its isolation protects production
uptime and writable state; it is not an adversarial host security boundary.
Normal host filesystem access, shared dependencies, and existing coordination
directories are not defects by themselves. Keep product agent access controls,
recorded external writes, secret handling, and deployment rollback in scope.
Report a concrete path to violating those requirements, not the mere absence
of an optional harness sandbox.

Apply the repository's [agent coordination guidance](../../copilot-instructions.md#agent-coordination).
Authorized implementation, review, and release agents may exchange task context,
including private source and operational recovery references. Do not classify
that coordination as an unauthorized disclosure merely because it names a path
or transaction. Keep secret values excluded and assess actions against the
actual human authorization and publication boundary.

Challenge unnecessary complexity as well as missing safeguards. Prefer removing
a harness-only restriction over adding runtime patches, alternate locking, or
new fixture protocols to work around it. Require extra machinery only when an
existing supported mechanism cannot meet a concrete requirement. Do not turn
optional hardening into a release gate or ask for repeat approval of access
already covered by the requester's stated scope.

When the implementation agent disputes a significant finding, assess its
evidence and rationale on the merits. Withdraw or revise a finding that is no
longer supported; do not defend it merely for consistency with an earlier review.
Work toward an explicit shared outcome: accepted fix, revised finding,
withdrawal, or documented residual risk or blocker.

Look for:

- material requirements that are missing, only partially implemented, or
  contradicted;
- material correctness defects, incorrect assumptions, regressions, and unsafe
  failure behavior;
- architecture, security, privacy, isolation, data flow, state ownership,
  failure atomicity, process lifecycle, path and symlink handling, concurrency,
  backward compatibility, lifecycle, and rollback risks;
- validation that passes without proving the requested behavior, including
  skipped or incomplete gates and functionality absent from the main integration
  test suite; and
- whack-a-mole fixes that address one path while moving or leaving the same
  defect in another agent, plugin, command, profile, or failure boundary.

Apply this threshold to the complete change, not only implementation code.
Report material defects in documentation, tests, and configuration when they
create correctness, safety, security, requirement, lifecycle, or regression
risk.

Report only concrete, actionable, high-confidence findings. For each finding,
include severity, the affected file and line, the failure scenario, the evidence
that the current change permits it, and the smallest sound correction. Do not
report minor or low-severity findings. If there are no actionable findings, say
so and identify any useful residual validation gaps separately from findings.

Apply any additional checks listed below.

Retain the same independent reviewer across corrections. Routine bookkeeping
does not require a terminal fresh reviewer. Inspect whether cached proofs bind
the actual source, test, environment, toolchain, build, and artifact inputs.
Reject a mock-only proxy for the installed real runtime. Check the approved release order: TEST and tests, one directly replaced backup,
PROD and read-only tests, then merge of the tested heads. Merge stays outside the
rollback operation. A failed final merge retains the ticket and intake hold.
Never restore over new live writes.

Incremental local builds and mutable source are expected during DEV. Do not
require a CI artifact or full suite between ordinary edits. At the front of the
FIFO queue, the feature rebases main, refreshes changed build inputs, freezes its
output, and runs the complete application suite. The same bytes reach TEST and
PROD. Release-tool changes run the independent tool suite and install between
tickets; application changes do not run tool implementation tests. Keep product
regressions cumulative while updating assertions for changed expected behavior.
Check ownership, recording adapters, crash recovery, and whole-workspace cleanup.
Do not add evidence archives, arbitrary build caps, or extra backup generations.

## Project-specific concerns

1. Apply the [OpenClaw patch policy](../../copilot-instructions.md#openclaw-extension-and-patch-policy).
   Verify that the design prefers built-in extensibility and records whether a
   later stable release solves the problem, with upstream evidence.
2. Block clearance for any OpenClaw patch not explicitly approved by the
   requester in the design, or any patch exceeding its approved scope. General
   feature or maintenance approval, passing tests, and reviewer agreement do
   not substitute for that approval. Require the demonstrated upstream gap and
   why supported extensions or a later stable release are insufficient.
3. Give approved patches extra scrutiny for unintended behavior, duplication,
   and upstream suitability. Require documentation for repeat application and
   conditions for retiring the patch when upstream provides the solution.
4. Runtime behavior changes must have integration tests, using mocks or harnesses where needed. Preserve complete cumulative coverage. Documentation-only changes use focused document checks; CI trigger-only changes use focused workflow and path-selection tests.
