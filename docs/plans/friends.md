# Extend Household to Friends and Family

**Status:** Proposed

**Issue:** [#434](https://github.com/coletaylor788/puddles/issues/434)

**Last updated:** 2026-12-23

## Human section

### Design

Give Friends and Family the same assistant model as Household. Friends, the agent for this tier, can organize dinner, learn how the group plans outings and run a weekly agenda. Use Household’s existing permissions and behavior with a separate roster, workspace, memory, skills, jobs, workers and calendar. Neither tier needs reminders.

```mermaid
flowchart TD
  Chat[Admitted iMessage DM or group] -->|Exact conversation| F[Friends]
  F <-->|Learn and reuse| S[Friends skills]
  F -->|Member schedules| J[Friends jobs]
  J -->|Run as Friends| F
  F -->|Public question| Web[Friends internet worker]
  Web -->|Findings| F
  F -->|Agenda or duplicate check| R[Friends reader]
  R -->|Read only| C[Friends calendar]
  F -->|Manage shared events| C
  F -->|Private question| O[Owner DM]
  O -->|Owner replies or reacts| M[Main]
  M -->|Authorized answer for one conversation| F
  F -->|Reply in place| Chat
```

#### Who shares what

Build on [Household](completed/022-household-and-friends-tiers.md) with separate conversations, a dedicated reader and an internet worker. Assign one shared calendar to Friends. Give Friends the same control over its calendar that Household has over its own.

| Resource | Friends access |
| --- | --- |
| Friends calendar | Read and manage all events, including those created by others |
| Household and personal calendars | None, including free/busy information |
| Skills | Use and maintain the Friends library under Household’s authoring rules |
| Automations | Any member can schedule jobs that belong to and run as Friends |
| Reminders | None |
| Other conversations, personal accounts and private files | None |

#### One trust boundary, different audiences

Everyone admitted to Friends and Family is trusted to participate in the same circle. Friends can read and manage the entire shared calendar. Within that circle, discretion is a **soft boundary**. We accept that the agent can make a mistake. There are no per-person calendar filters or per-event access lists. Keep information that needs guaranteed separation outside this tier.

Put this rule in the Friends agent’s `AGENTS.md`.

> Share only information relevant to the person or group asking. In a DM, focus on plans that involve that person. In a group, answer for the group as a whole. Leave out events involving only other friends or family members, even when someone asks for the full calendar. If you are unsure who is involved, ask which plans they mean without naming unrelated events. Apply the same discretion to details from memory, files, skills and scheduled updates.

For example, Sam and Jo are both going to dinner. Jo also has a family visit. When Sam asks about Friday, mention dinner and leave out the visit. In the dinner group, give the same answer even if Jo asks. In a DM with Jo, both plans may be relevant.

#### When Friends joins in

The owner selects exact iMessage handles and groups through the existing configuration. A DM goes to one friend's session. Answer every admitted human message in a selected group, even without a mention. Ignore outbound echoes. Keep the group on Friends even when the owner speaks. Owner approvals happen in the owner DM.

Check both the sender and conversation. An invitation to one group grants no other group or DM access. A group reply is visible to everyone present, including silent readers. Enable a group only when its audience can be verified and all members belong to the trust boundary. Pause it on membership changes until rechecked. Start with DMs if the channel cannot verify this.

Use the familiar Puddles voice. Keep conversation transcripts separate. Scope shared files, learned procedures and memory to Friends. Keep private DM details out of shared material. Give the internet worker just the public details needed for a search, such as a neighborhood and cuisine. It cannot book a table, contact the restaurant or access signed-in accounts.

#### Skills and automations

A member can teach Friends how to plan a group outing, for example, “When we plan a hike, include trail length, driving time and a weather check.” Workshop is the tool that saves these procedures. Members can use, revise and undo changes under the same rules as Household. A saved Friends procedure is available across Friends conversations. It cannot change Household's procedures or read the owner's personal library.

Any admitted member can ask Friends to schedule a job directly. For example, “Every Thursday at noon, send this group our weekend plans.” Friends creates the schedule in its own session without asking the owner. Members use the same skill and schedule controls as Household. Scheduling grants no authority over other agents or the gateway.

The job belongs to Friends and runs with Friends permissions. It reads only the Friends calendar and delivers only to the authorized conversation. Choose agenda items for the delivery audience. A scheduled agenda needs no reminder list access. An ordinary calendar request does not schedule a job.

#### From a suggestion to a shared event

“Find pizza near the theater” gets options. “Does Friday work?” gets only plans involving the asking person or group. If none are relevant, say “I don’t see any Friday plans for this group.” Avoid implying anyone is free.

“Put pizza on Friday at seven” is a request to create an event. Resolve the date, local time, duration and venue. Make the shared audience clear, especially in a DM. Search the Friends calendar for an existing match before creating. Check the entire shared calendar internally. If a possible match involves others, clarify the requested event without revealing the match. Never search Household for duplicates.

Any admitted friend can create an event, change the time, edit details, cancel or delete it, and manage invitations wherever the provider permits. For example, a second friend can move dinner to eight even if the first friend created it. Use Household’s normal confirmation rules. No separate owner approval or creator restriction applies. Clarify ambiguous matches, invitees and whether a change affects one occurrence or a whole series. Send invitations only when requested.

Verify the result before claiming success. If the search fails or the write result is unclear, explain what is uncertain and check again before retrying. Keep all changes within the assigned calendar. Create no reminders, alarms or follow-up jobs.

#### When the answer belongs to the owner

For “Can you ask Alex if he can make dinner?”, send one private question identifying the requester, audience and exact date. Acknowledge once after the send succeeds. Friends can finish its turn. No polling or automatic follow-up.

Send the question to the owner's usual private conversation with Main, the owner's agent. The owner can supply wording, authorize Main to check and share an answer, ask to see it first or decline. A thumbs-up applies only to its specific question. Clarify ambiguous replies privately, especially when Household also has a question pending. Silence grants nothing. Return only the authorized answer once to the original audience. An answer never authorizes a calendar change.

### Status

**Approval:** Proposed. **Approval reference:** On December 23, 2026 the requester asked for a public design extending Household to Friends and Family with full calendar control and the same scoped skills and automations. The requester explicitly includes scheduling by members and accepts guidance-based disclosure within this shared trust boundary. Implementation and deployment await approval.

Review the proposed admission and group reply rules. Select the actual roster and calendar separately before activation.

## Agent section

### State

Design only. Public base `ee97ae5`, branch `codex/friends-member-scheduling`. Deployment bindings stay local.

### Scope and acceptance criteria

- Preserve owner and Household routes, permissions and pending requests. Reject unknown peers, unlisted groups, echoes and unauthorized commands before any default agent turn.
- Prove two DMs and a group cannot read each other's history or address one another. Permit replies and scheduled delivery to the originating conversation plus the fixed owner question route.
- Show only the assigned calendar through discovery, search, event IDs and writes. No reminders, contacts, mail, private availability, direct session sends or access to another tier’s sandbox.
- Verify each requested change once, including changes to another person's event. Ambiguous or unauthorized requests leave events unchanged. A delayed owner answer cannot cross tiers or audiences.
- Assess audience relevance as expected agent behavior. Keep enforced controls on admission, access to other tiers and delivery destinations.
- Match Household skill permissions, member scheduling and every-turn group replies. Verify saved jobs cannot outlive their access.

### Architecture and decisions

The [resource rules](../openclaw-setup/security-architecture.md#resource-access) require explicit calendar assignments by provider ID. Treat event and web text as untrusted data. Neither can authorize actions. Use the same calendar write operations and provider constraints as Household. Configure the reader for reads only and the parent for writes. Omit reminder tools and disable reminders in both profiles.

The baseline checked was 2026.12.14. Compared its [iMessage processing](https://github.com/openclaw/openclaw/blob/v2026.12.14/extensions/imessage/src/monitor/inbound-processing.ts) and [route selection](https://github.com/openclaw/openclaw/blob/v2026.12.14/src/routing/resolve-route.ts) with [2026.12.19](https://github.com/openclaw/openclaw/releases/tag/v2026.12.19), the latest stable checked. Its [access guide](https://github.com/openclaw/openclaw/blob/v2026.12.19/docs/channels/imessage/access-control.md), [adapter](https://github.com/openclaw/openclaw/blob/v2026.12.19/extensions/imessage/src/monitor/inbound-processing.ts) and [resolver](https://github.com/openclaw/openclaw/blob/v2026.12.19/src/routing/resolve-route.ts) retain sender lists, group policy and peer bindings. A sender list alone cannot establish the audience. No release change identified supplies our calendar or relay policy. Use configuration and existing plugin boundaries. No upgrade or core patch proposed.

The [2026.12.14 scheduling tool](https://github.com/openclaw/openclaw/blob/v2026.12.14/src/agents/tools/cron-tool.ts) and [2026.12.19 scheduling tool](https://github.com/openclaw/openclaw/blob/v2026.12.19/src/agents/tools/cron-tool.ts) distinguish caller-scoped creation from gateway administration. Verify the actual member path with the installed channel. A role grant or successful owner turn alone does not establish member scheduling.

### Implementation

Install the disclosure guidance in the Friends workspace’s `AGENTS.md` and include it in scheduled runs. Use the sender and conversation from the trusted route, plus available context about participants. Keep the shared calendar visible to the agent. Do not require a participant directory, event tags or a new authorization layer.

After approval, add a separate access group, exact bindings and three sandboxed roles to shared configuration and environment bindings. Keep owner command authority separate. Check effective admission before routing, including default fallback and group history. Check current membership before enabling groups and disable mention requirements. Preserve Household’s sandboxed editing, shell and scoped memory rules with separate storage and browser profiles.

Grant `skill_workshop`, `skill_library` and `automations` through the same role policy as Household. Keep native validation, history, undo, human authority and owner administration. Use the same member scheduling path as Household. Derive the agent from the trusted Friends session. Let members schedule without owner approval or global owner privileges. Reject cross-agent creation. Never clone Household files, jobs, learned content or delivery targets. Recheck current grants and destination at execution.

Resolve the Friends calendar independently in each environment. Enforce the same ID in both Apple profiles and the secure calendar plugin. Reject missing profiles, implicit defaults and alternate targets. Resolve existing events by calendar, event ID and occurrence. Check both source and destination for any move. Reconcile uncertain writes across restarts and respect provider or organizer restrictions.

Extend the owner relay with an explicit Friends origin. Persist tier, account, peer, audience, session and outbound message ID. Validate owner identity, pending state and current audience before return. Preserve existing Household records. Follow the saved group route including the full chat address. Fail closed on stale, changed or missing destinations.

### Validation

Use synthetic peers, recorded transports and calendar doubles. Extend the installed Household routing, return and calendar suites with Friends cases. Cover simultaneous questions, quoted reactions, forged approvals, refusals, removed friends, changed group membership, restart and duplicate delivery. Assert the actual transport destination and send count.

Exercise the dinner and family visit example in both DMs, the dinner group and a scheduled group agenda. Include a broad calendar request, an ambiguous duplicate and a private detail from shared memory. Evaluate what the agent actually says with synthetic data and recorded delivery. Check that relevant plans are useful and unrelated details stay out. These examples measure discretion and cannot prove confidentiality.

Test an unmentioned group message, member skill creation, revision, reuse and undo, successful scheduling by a non-owner member in both a DM and a group, cross-agent creation and management refusal, scheduled execution after restart and revoked delivery. Use the same ordinary member scenario in Household and Friends. Verify the resulting agent ID, saved permissions, schedule changes, cancellation and delivery. Check that an owner turn is never needed for creation. Verify each tier’s library, files, memory and job list remain scoped.

Exercise denied IDs, same-name calendars, missing profiles, read-only providers, repeated requests, concurrent creates, incomplete searches, ambiguous times and lost receipts. Test cross-author edits, single and recurring cancellations, deletion, explicit invitations and denied cross-calendar moves. Check that only requested changes and invitations reach the recorders. Assert zero reminder operations and no live delivery. Run focused tests, independent review and normal application CI only for approved behavior changes.

### Rollout and rollback

Begin with one opted-in DM after audience review. Verify read access before exercising full event management. Add one verified group only after group checks pass. Use recording fixtures in DEV and TEST and bounded read-only PROD checks. To withdraw access, pause Friends jobs, stop Friends admission and pending returns, revoke its calendar and worker grants and restore previous bindings through CI. Preserve Household and Main. Reconcile any uncertain event with the owner before manual correction. Rolling back configuration does not remove shared events.

### Review log

December 23, 2026. Reviewed the Household pattern and upstream channel controls. The requester clarified that members can schedule Friends jobs directly. The design requires Household parity for calendar operations, skills and automations and accepted a soft disclosure boundary among admitted members. Audience review and runtime proofs remain open.

### Checklist

- [x] Reconcile Household calendar and reminder behavior with the proposal.
- [ ] Obtain design approval and confirm the shared audience.
- [ ] Verify route isolation, calendar enforcement, skill scope, scheduled runs and owner returns with recorded fixtures.
- [ ] Complete review and approved release checks before enrolling friends.
