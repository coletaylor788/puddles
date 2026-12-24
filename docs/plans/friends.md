# Extend Household to Friends and Family

**Status:** Production approved

**Issue:** [#434](https://github.com/coletaylor788/puddles/issues/434)

**Last updated:** 2026-12-23

## Human section

### Design

Give Friends and Family the same assistant model as Household. Friends, the agent for this tier, can organize dinner, learn how the group plans outings and run a weekly agenda. Use Household’s existing permissions and behavior with a separate roster, workspace, memory, skills, jobs, workers and calendar. Neither tier needs reminders.

```mermaid
flowchart TD
  Chat[OpenClaw app session] -->|Exact conversation| F[Friends]
  F <-->|Learn and reuse| S[Friends skills]
  F -->|Member schedules| J[Friends jobs]
  J -->|Run as Friends| F
  F -->|Search, fetch or browse| Web[Friends internet worker]
  Web <-->|Use own logins| B[Friends browser profile]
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
| Friends calendar | Full Household event permissions, including edits, cancellations and invitations for events others created |
| Household and personal calendars | None, including free/busy information |
| Skills | Use and maintain the Friends library under Household’s authoring rules |
| Automations | Any member can schedule jobs that belong to and run as Friends |
| Reminders | None |
| Browser | Dedicated Friends profile and any logins set up there |
| Main and Household sessions, logins and private files | None |

#### One trust boundary, different audiences

Everyone admitted to Friends and Family is trusted to participate in the same circle. Friends can read and manage the entire shared calendar. Within that circle, discretion is a **soft boundary**. We accept that the agent can make a mistake. There are no per-person calendar filters or per-event access lists. Keep information that needs guaranteed separation outside this tier.

Put this rule in the Friends agent’s `AGENTS.md`.

> Share only information relevant to the person or group asking. In a DM, focus on plans that involve that person. In a group, answer for the group as a whole. Leave out events involving only other friends or family members, even when someone asks for the full calendar. If you are unsure who is involved, ask which plans they mean without naming unrelated events. Apply the same discretion to details from memory, files, skills and scheduled updates.

For example, Sam and Jo are both going to dinner. Jo also has a family visit. When Sam asks about Friday, mention dinner and leave out the visit. In the dinner group, give the same answer even if Jo asks. In a DM with Jo, both plans may be relevant.

#### App access first

Select Friends directly in the OpenClaw app. Ship with no Friends DM or group bindings and no new channel senders. Keep Main as the default. Owner questions can still use the existing owner DM and return to the originating app session. The group examples below describe later enrollment.

#### When Friends joins in later

The owner maintains the iMessage sender allowlists and maps each allowed DM and group directly to Friends in OpenClaw configuration. Answer every admitted human message, including group messages without a mention. Ignore echoes. The owner maintains group membership. Anyone in a selected chat can see its replies.

#### What Friends shares with Main

At startup, the existing persona hook supplies Main’s current `SOUL.md` and `IDENTITY.md` to Friends, just as it does for Household. These are read-only instructions in the agent’s context. No workspace symlinks are needed. The hook does not import `TOOLS.md`, Main’s user notes or private memory.

Friends has its own `AGENTS.md` for the rules above, `USER.md` for its roster and `MEMORY.md` for shared context. Its files, learned skills and jobs belong to Friends. Keep DM and group transcripts separate and leave private DM details out of shared notes.

#### What runs in each workspace

| Agent | Role |
| --- | --- |
| `friends` | Handles conversations, calendar writes, skills and jobs. Delegates reads and internet work. |
| `friends-reader` | Looks up events on the Friends calendar. |
| `friends-internet` | Uses the same search, fetch and browser tools as Household’s internet worker. |

Give `friends-internet` its own instance of Household’s internet worker with the same browser login support as Main. Start with a fresh browser profile, saved-login vault and downloads directory. The owner can sign in directly in the Friends browser or configure a named login there. Friends can reuse its own sign-in across conversations and restarts. Treat it as shared by the entire tier.

For example, a later TimeTree move should require only setting up the login in the Friends browser and moving the relevant workflow. If the session expires, use the standard login flow in that browser. Never fall back to Main’s or Household’s credentials or sessions. No custom browser code or TimeTree migration is part of this proposal.

#### Allowed tools by role

These are the proposed grants for each role. The counts include tools shared by several roles. Friends follows Household’s role permissions with scoped memory and no reminder tool. The parent delegates calendar reads and internet work. Neither worker can send messages or schedule jobs.

##### `friends` (17 tools)

| Allowed tools | Scope |
| --- | --- |
| `read`, `view_image` | Read files and images in the Friends workspace. |
| `write`, `edit`, `apply_patch` | Change files in the Friends workspace. |
| `exec` | Run commands in the Friends sandbox under Household’s execution policy. |
| `scoped_memory_search`, `scoped_memory_get` | Search and retrieve Friends memory only. |
| `message` | Reply in the originating conversation, deliver authorized scheduled updates there and send private questions to the configured owner DM. |
| `session_status` | Inspect the current session and its saved return route. |
| `sessions_spawn`, `subagents`, `sessions_yield` | Start, manage and wait for delegated work within `friends`, `friends-reader` and `friends-internet`. |
| `calendar_write` | Manage events and invitations on the Friends calendar only, subject to provider rights. |
| `skill_library`, `skill_workshop` | Use available skills and maintain the Friends library under Household’s authoring rules. |
| `automations` | Members can schedule and manage Friends jobs. Run with Friends permissions and the saved delivery route. |

##### `friends-reader` (4 tools)

| Allowed tools | Scope |
| --- | --- |
| `read` | Read the reader’s own workspace. |
| `calendar_read` | List and search only the Friends calendar and read its events. No writes. |
| `session_status`, `sessions_yield` | Inspect the worker’s own session and yield control. |

##### `friends-internet` (54 tools)

| Allowed tools | Scope |
| --- | --- |
| `web_search`, `web_fetch` | Search the web and fetch URLs under the existing web policy. |
| `session_status`, `sessions_yield` | Inspect the worker’s own session and yield control. |
| `agent_browser_auth_list`, `agent_browser_auth_login` | List and use named logins in the Friends browser vault only. |
| Browser controls (48 tools) | Navigate, inspect pages, fill forms, run page scripts, capture screenshots and manage tabs, dialogs and device settings within the Friends browser. |

<details>
<summary>All 48 browser controls by function</summary>

| Allowed tools | Scope |
| --- | --- |
| `agent_browser_open`, `agent_browser_back`, `agent_browser_forward`, `agent_browser_reload`, `agent_browser_close` | Navigate and close the Friends browser. |
| `agent_browser_read`, `agent_browser_snapshot`, `agent_browser_screenshot`, `agent_browser_get_text`, `agent_browser_get_url`, `agent_browser_get_title` | Inspect pages and capture output within the Friends browser. |
| `agent_browser_click`, `agent_browser_fill`, `agent_browser_type`, `agent_browser_press`, `agent_browser_check`, `agent_browser_uncheck`, `agent_browser_select`, `agent_browser_scroll` | Interact with page controls and forms. |
| `agent_browser_wait_ms`, `agent_browser_wait_for_selector`, `agent_browser_wait_for_text`, `agent_browser_wait_for_load` | Wait for a delay or a page condition. |
| `agent_browser_eval` | Evaluate JavaScript in the Friends page context. |
| `agent_browser_keydown`, `agent_browser_keyup`, `agent_browser_keyboard_type`, `agent_browser_keyboard_insert_text` | Send keyboard input to the Friends browser. |
| `agent_browser_mouse_move`, `agent_browser_mouse_down`, `agent_browser_mouse_up`, `agent_browser_mouse_wheel`, `agent_browser_tap`, `agent_browser_swipe` | Send pointer and touch input. |
| `agent_browser_set_viewport`, `agent_browser_set_device`, `agent_browser_set_geo`, `agent_browser_set_media` | Set viewport, device, location and media emulation for the Friends browser. |
| `agent_browser_tab_new`, `agent_browser_tab_list`, `agent_browser_tab_switch`, `agent_browser_tab_close`, `agent_browser_window_new` | Manage tabs and windows within the Friends profile. |
| `agent_browser_frame_switch`, `agent_browser_frame_main`, `agent_browser_dialog_status`, `agent_browser_dialog_accept`, `agent_browser_dialog_dismiss` | Select page frames and handle dialogs. |

</details>

All browser actions use the standard worker’s web policy, isolated profile, downloads and login vault. The gateway selects the browser from the worker identity. Tools cannot select another profile or supply host paths.

Excluded across all three roles are `apple_pim_reminder`, unscoped `memory_get` and `memory_search`, `sessions_send` and the generic `browser` tool. Main handles the owner handoff separately.

#### Skills and automations

A member can teach Friends how to plan a group outing, for example, “When we plan a hike, include trail length, driving time and a weather check.” Workshop is the tool that saves these procedures. Members can use, revise and undo changes under the same rules as Household. A saved Friends procedure is available across Friends conversations. It cannot change Household's procedures or read the owner's personal library.

Any admitted member can ask Friends to schedule a job directly. For example, “Every Thursday at noon, send this group our weekend plans.” Friends creates the schedule in its own session without asking the owner. Members use the same skill and schedule controls as Household. Scheduling grants no authority over other agents or the gateway.

The job belongs to Friends and runs with Friends permissions. It reads only the Friends calendar and delivers only to the authorized conversation. Choose agenda items for the delivery audience. A scheduled agenda needs no reminder list access. An ordinary calendar request does not schedule a job.

#### Asking the owner by iMessage

Use the same exchange as Household. In this example, Alex is the owner and Sam is in the dinner group.

| Where | What happens |
| --- | --- |
| Dinner group | Sam asks, “What time does Alex’s flight land Friday?” |
| Alex’s private iMessage chat | Friends sends, “Friends here. Sam asked the dinner group when your flight lands Friday, January 8. Okay if I check your itinerary and share just the arrival time with that group?” |
| Dinner group | Once the message is sent, Friends replies, “I’ve asked Alex.” Its turn ends. |
| Alex’s private iMessage chat | Alex gives the question a thumbs-up. Main, Alex’s personal agent, checks the itinerary and passes only the arrival time and time zone back to Friends. |
| Dinner group | Friends replies once, “Alex lands at 6:20 pm Central.” |

The host saves the question’s iMessage ID and the conversation it came from. Sending the question does not start a lookup. Only the owner’s response starts Main. A reply of “pull and send” works like the thumbs-up. “Just tell them I’ll be there by eight” supplies the answer directly. “Show me first” keeps the result in the owner’s DM. A refusal closes the request. Silence triggers no follow-up.

If a “yes” could refer to either a Household or Friends question, Main asks the owner which one. Friends uses the saved conversation for the answer. A question from a DM returns to that DM. A group question returns to that group. Each new private question needs its own permission.

### Status

**Approval:** Production approved. **Approval reference:** On December 23, 2026 the requester approved implementation and shipping with no Friends bindings. Initial testing is in the OpenClaw app. Adding channel routes and moving TimeTree remain out of scope. The owner accepts the soft disclosure boundary within Friends.

Implementation is in progress. The release requires independent review and native CI.

## Agent section

### State

App-first implementation. Public base `722fe39`, branch `codex/ship-friends`. Deployment bindings stay local.

### Scope and acceptance criteria

- Preserve owner and Household routes, permissions and pending requests. Reject unknown peers, unlisted groups, echoes and unauthorized commands before any default agent turn.
- Prove two DMs and a group cannot read each other's history or address one another. Permit replies and scheduled delivery to the originating conversation plus the fixed owner question route.
- Show only the assigned calendar through discovery, search, event IDs and writes. No reminders, contacts, mail, private availability, direct session sends or access to another tier’s sandbox.
- Verify each requested change once, including changes to another person's event. Ambiguous or unauthorized requests leave events unchanged. A delayed owner answer cannot cross tiers or audiences.
- Assess audience relevance as expected agent behavior. Keep enforced controls on admission, access to other tiers and delivery destinations.
- Match Household skill permissions, member scheduling and every-turn group replies. Verify saved jobs cannot outlive their access.

### Architecture and decisions

The [resource rules](../openclaw-setup/security-architecture.md#resource-access) require explicit calendar assignments by provider ID. Treat event and web text as untrusted data. Neither can authorize actions. Use the same calendar write operations and provider constraints as Household. Configure the reader for reads only and the parent for writes. Omit reminder tools and disable reminders in both profiles.

The baseline checked was 2026.12.14. Compared its [iMessage processing](https://github.com/openclaw/openclaw/blob/v2026.12.14/extensions/imessage/src/monitor/inbound-processing.ts) and [route selection](https://github.com/openclaw/openclaw/blob/v2026.12.14/src/routing/resolve-route.ts) with [2026.12.19](https://github.com/openclaw/openclaw/releases/tag/v2026.12.19), the latest stable checked. Its [access guide](https://github.com/openclaw/openclaw/blob/v2026.12.19/docs/channels/imessage/access-control.md), [adapter](https://github.com/openclaw/openclaw/blob/v2026.12.19/extensions/imessage/src/monitor/inbound-processing.ts) and [resolver](https://github.com/openclaw/openclaw/blob/v2026.12.19/src/routing/resolve-route.ts) retain sender lists, group policy and peer bindings. The owner maintains the group roster outside the agent. No release change identified supplies our calendar or relay policy. Use configuration and existing plugin boundaries. No upgrade or core patch proposed.

The [2026.12.14 scheduling tool](https://github.com/openclaw/openclaw/blob/v2026.12.14/src/agents/tools/cron-tool.ts) and [2026.12.19 scheduling tool](https://github.com/openclaw/openclaw/blob/v2026.12.19/src/agents/tools/cron-tool.ts) distinguish caller-scoped creation from gateway administration. Verify the actual member path with the installed channel. A role grant or successful owner turn alone does not establish member scheduling.

### Implementation

Install the disclosure guidance in the Friends workspace’s `AGENTS.md` and include it in scheduled runs. Use the sender and conversation from the trusted route, plus available context about participants. Keep the shared calendar visible to the agent. Do not require a participant directory, event tags or a new authorization layer.

Leave channel configuration unchanged for this release. For future enrollment, configure iMessage with `dmPolicy` and `groupPolicy` set to `allowlist`. Maintain `allowFrom`, `groupAllowFrom`, numeric `groups` entries with `requireMention: false` and exact direct and group peer `bindings`. Keep per-peer DM scope and the existing owner DM. Test unmatched routes. Add no membership monitor or custom router.

Register only the Friends parent in the existing `persona-inherit` hook. Give all three roles separate workspaces. Preserve Household’s sandboxed editing, shell and scoped memory rules. Configure `friends-internet` through the [browser plugin’s existing agent mapping](../../openclaw-plugins/agent-browser/src/register.mjs) in `additionalAgents`. Provision its own launcher configuration, browser home, saved-login vault, profile, sockets, shutdown lock and downloads in each environment. Reuse the Household tool grants. Copy no browser data or credentials.

Grant `skill_workshop`, `skill_library` and `automations` through the same role policy as Household. Keep native validation, history, undo, human authority and owner administration. Use the same member scheduling path as Household. Derive the agent from the trusted Friends session. Let members schedule without owner approval or global owner privileges. Reject cross-agent creation. Never clone Household files, jobs, learned content or delivery targets. Recheck current grants and destination at execution.

Resolve the Friends calendar independently in each environment. Enforce the same ID in both Apple profiles and the secure calendar plugin. Reject missing profiles, implicit defaults and alternate targets. Reuse Household’s duplicate checks and verify writes. Resolve existing events by calendar, event ID and occurrence. Check both source and destination for any move. Reconcile uncertain writes across restarts and respect provider or organizer restrictions.

Extend the owner relay with an explicit Friends origin. Persist tier, account, peer, audience, session and outbound message ID. Validate owner identity, pending state and configured route before return. Preserve existing Household records. Follow the saved group route including the full chat address. Fail closed on stale, changed or missing destinations.

### Validation

Use synthetic peers, recorded transports and calendar doubles. Extend the installed Household routing, return and calendar suites with Friends cases. Verify the flight example with a synthetic itinerary. Assert one owner question, one acknowledgment, no lookup before approval and one reply containing only the arrival time and zone. Cover simultaneous questions, quoted reactions, forged approvals, refusals, removed friends, removed group bindings, restart and duplicate delivery. Assert the actual transport destination and send count.

During implementation, compare the effective tool list in each installed role with the proposed grants. Exercise tools through the parent and spawned workers, including denied calendar writes from the reader, denied browser calls from the parent and denied worker messaging.

Check bootstrap with synthetic persona files and distinct user and memory markers. Verify only the two persona files carry over. Exercise search, fetch and an interactive browser action through the parent. Use separate synthetic sign-ins and downloads for Main, Household and Friends. Use a synthetic TimeTree-style site. Check named login discovery, sign-in, session reuse after a cold restart and sign-in after expiry. Verify Friends cannot list or use another profile’s saved logins and that signing out of Friends leaves the other sessions intact. Record external actions.

Exercise the dinner and family visit example in both DMs, the dinner group and a scheduled group agenda. Include a broad calendar request, an ambiguous duplicate and a private detail from shared memory. Evaluate what the agent actually says with synthetic data and recorded delivery. Check that relevant plans are useful and unrelated details stay out. These examples measure discretion and cannot prove confidentiality.

Test an unmentioned group message, member skill creation, revision, reuse and undo, successful scheduling by a non-owner member in both a DM and a group, cross-agent creation and management refusal, scheduled execution after restart and revoked delivery. Use the same ordinary member scenario in Household and Friends. Verify the resulting agent ID, saved permissions, schedule changes, cancellation and delivery. Check that an owner turn is never needed for creation. Verify each tier’s library, files, memory and job list remain scoped.

Exercise denied IDs, same-name calendars, missing profiles, read-only providers, repeated requests, concurrent creates, incomplete searches, ambiguous times and lost receipts. Test cross-author edits, single and recurring cancellations, deletion, explicit invitations and denied cross-calendar moves. Check that only requested changes and invitations reach the recorders. Assert zero reminder operations and no live delivery. Run focused tests, independent review and normal application CI only for approved behavior changes.

### Rollout and rollback

Verify app selection and exact preservation of existing iMessage routes. No Friends DM or group enrollment in this release. Use recording fixtures in DEV and TEST and bounded read-only PROD checks. To withdraw access, pause Friends jobs, stop Friends admission and pending returns, stop its browser, remove its persona entry and revoke its calendar and worker grants and restore previous bindings through CI. Preserve Household and Main. Reconcile any uncertain event with the owner before manual correction. Rolling back configuration does not remove shared events.

### Review log

December 23, 2026. Checked Household persona inheritance, browser isolation and native iMessage routing. The design reuses these mechanisms. Runtime checks remain open.

### Checklist

- [x] Reconcile Household calendar and reminder behavior with the proposal.
- [x] Obtain production approval for app access without channel bindings.
- [ ] Verify route isolation, calendar enforcement, skill scope, scheduled runs and owner returns with recorded fixtures.
- [ ] Complete review and approved release checks before enrolling friends.
