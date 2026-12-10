# Local projects and one Obsidian vault

Status: In progress
Issue: https://github.com/coletaylor788/puddles/issues/405
Last updated: 2026-12-09

## Human section

### Design

Move project knowledge out of `memory/` into ordinary nested `projects/` and
`household/projects/` folders. Use one Obsidian vault at the workspace root.
Puddles continues to read, grep, script and edit files directly.

Keep the existing local task records, Tasks reminders list and task-handling
workflow. Add references from existing tasks to their supporting project files.

```mermaid
flowchart TB
    subgraph V["Workspace root: one Obsidian vault"]
        M["memory/ and MEMORY.md<br/>Personal memory"]
        T["memory/tasks/<task>.md<br/>Existing task checkpoint and history"]
        P["projects/travel/japan/"]
        D["itinerary.md"]
        H["household/projects/home/garden/"]
        G["plan.md"]
        P --> D
        H --> G
        T -.->|supporting files| D
    end
    R["Existing Tasks reminders<br/>Pickup and next action"]
    R -.->|existing task reference| T
```

#### Ownership

| Material | Authoritative home |
|---|---|
| Personal preferences, people, experiences and lessons | Native memory, USER.md and MEMORY.md |
| Project plans, research, recipes, records and attachments | Personal projects/ or shared household/projects/ |
| Task checkpoints and history | Existing memory/tasks/ records |
| Task pickup and reminders | Existing Tasks reminders list and task-handling workflow |
| Owner browsing and editing | Obsidian over the same files |
| Skills, automation state, claims and receipts | Existing owning component and location |
| Appointments and shopping lists | Existing calendar and reminder tools |

#### Folder structure

Use ordinary grouping folders and a separate folder for each distinct effort.
For example, travel/japan/2027 and travel/vegas/2026. Add depth only when useful.
No category/type fields, required README or project database.

```text
workspace/
├── .obsidian/
├── memory/
│   ├── <date>.md
│   └── tasks/                     # existing task records stay here
├── projects/
│   └── travel/
│       ├── japan/
│       │   └── 2027/
│       └── vegas/
│           └── 2026/
└── household/
    └── projects/
        ├── home/
        │   └── garden/
        └── food/
            └── recipes/
```

Search before creating folders. Reuse an existing project for the same effort,
keep one canonical home per document, and keep attachments with their project.
Use descriptive lowercase folder names with hyphens and dates on dated records.
Preserve existing human edits and source references.

Main accesses personal projects/ and shared household/projects/. Household
accesses projects/ within its own workspace. Review each document before putting
it in shared scope; private details stay personal. Existing agent access stays
the same.

#### Keep in memory

| Material | Treatment |
|---|---|
| USER.md and MEMORY.md | Personal context, preferences, relationships and concise durable facts |
| Dated memories | Experiences, decisions, lessons and brief project recollections |
| Personal topic notes | Preferences and context; separate detailed project plans and records |
| Native generated memory and wiki | Preserve history, unique facts and useful citations |
| Existing memory/tasks/ | Preserve task checkpoints, history and operational behavior |

Project files stay outside native memory indexing. A daily memory may link to a
project event without copying the entire plan. Project questions use file search;
personal recall continues to use native memory.

#### Keep local as operational material

| Material | Treatment |
|---|---|
| AGENTS, HEARTBEAT, SOUL, IDENTITY and skills | Existing locations; update only project filing and reference guidance |
| Claims, action receipts, skill context and watch state | Existing owning component and locations |
| Credentials, databases, caches, backups and raw inbound media | Existing storage and retention rules |
| Other agents' private and runtime files | Existing scopes; this change adds no access |

#### Existing tasks and project references

The task backend and workflow stay unchanged, including task IDs, reminder IDs,
current status, next actions, pickup times, waiting, pauses, reply correlation,
claims, retries and completion checks. HEARTBEAT keeps its existing task logic.

Add a concise Supporting project files section to relevant existing task records.
Use normal Markdown links that resolve from the task file, with readable
workspace-relative paths as labels. Repair existing links when their targets
move. Do not create new tasks, rewrite history, reopen completed work or change
reminder scheduling during this file migration.

Project files need no new task backlinks or status mirrors. Preserve any existing
task-owned checklist in a project document, including its pickup references.
Task records keep their current role; project documents supply context.

#### Skills and agent routing

Add one project-workspace skill for direct file work, folder placement, naming,
sharing boundaries and references. Main AGENTS routes project knowledge to this
skill and personal facts to native memory. Household AGENTS uses the same skill
within its own projects/ scope. Existing task-handling remains the task entrypoint.

Daily consolidation keeps factual daily memory and its existing Tasks/Reminders
routing. Detailed plans, research and records go to project files. Preserve
dreaming, native recall and the memory pruner's evidence and last-copy rules.

#### Obsidian access

Promote the existing vault configuration from memory/.obsidian/ to root
.obsidian/, preserving settings and updating saved file paths. Use one root vault,
with no nested vault kept active. This changes browsing scope, not agent access.

Keep the existing file-sync transport. Do not add a second sync engine or relocate
the physical workspace as part of this change. An Obsidian folder filter is not
a sync exclusion or access control. Verify the existing transport and owner-device
round trip separately; local vault configuration alone does not prove remote
access. Puddles needs no new Obsidian API or plugin.
[File storage](https://obsidian.md/help/data-storage) ·
[Sync guidance](https://obsidian.md/help/sync/setup)

#### One-off data move

After shipping the project guidance, refresh the inventory and review individual
documents. Record original paths, destinations and content digests in private
recovery evidence. Move project files and their attachments, repair references,
and add supporting links to existing tasks. Verify content and link targets.
Keep historical memory and task records in place.

This is a manual one-off operation, not a CI data migration stage or framework.
Preserve recoverable source bytes outside active memory and reconcile newer
owner edits before rollback. Never overwrite newer files or replay task actions.

### Status

**Approval: Production approved.** **Approval reference:** The owner's December 9,
2026 approval to implement, ship and migrate, narrowed by: "cut the linear and
task migration ... keep using the local task and reminder setup that exists.
Just move to projects and add project links to tasks that exist."
The one-off document move happens after shipping. No task backend migration,
Linear setup, core patch, new sync service or unrelated access change is in scope.

The cancelled Linear implementation has been removed. Project skill, routing
and narrow guidance delivery controls are implemented and independently reviewed. No live project files, task records, reminders or vault
configuration have been changed.

## Agent section

### State

Production-approved project-only implementation. The companion plan and
inventory hold private file mappings. The existing task backend remains active.
The original branch name is retained for workspace continuity.

### Scope and acceptance criteria

- Nested personal and household project trees; direct file access.
- One workspace-root vault with existing sync transport.
- Native memory and existing access boundaries preserved.
- Existing tasks and reminders retain identity, state, history and scheduling.
- Relevant tasks link to moved project files; no reverse task mirror.
- Maintained project-workspace skill and main/household routing agree.
- Digest and link verification for each one-off moved file.
- No Linear dependency, tool, skill, credential, service or task migration.

### Architecture and decisions

Use native workspace files and Obsidian. No runtime plugin or core patch is
needed. The earlier audit checked OpenClaw 2026.12.1 and native file-backed memory;
the current source composition uses 2026.12.2. This feature changes filing
guidance and owner files, not memory implementation or the OpenClaw version.
Official v2026.12.7 release notes were checked on December 9. They retain ordinary
workspace and skill mechanisms; this filing change needs no upgrade or new patch.
[Release](https://github.com/openclaw/openclaw/releases/tag/v2026.12.7).
Check the installed memory contract before removing moved sources from indexing.

### Implementation

Keep the existing task-handling skill, HEARTBEAT task logic and Reminder routing.
Store the project skill and routing in maintained private configuration. Install
guidance through the existing supported delivery path. Do not modify generated
skill mirrors independently of their owning source.

Refresh the private inventory before the one-off move. Content review decides
shared versus personal placement. Add project links to relevant task records
without altering task behavior. Preserve source evidence and update affected
references, including historical citations where appropriate.

### Validation

Review guidance directly; do not test prose wording. Verify changed executable
delivery behavior through applicable focused and installed checks. Linear tests
are removed with the cancelled feature and do not qualify this narrowed change.

Verify copied/moved content digests, attachments, task link targets, unchanged
task checkpoints and reminder identity/scheduling, native memory scope, root vault
settings and preserved owner edits. Actual owner-device synchronization remains
an explicit acceptance check until observed.

### Rollout and rollback

Complete source publication and applicable delivery gates, then perform the
one-off file moves. No document migration logic belongs in CI. Keep recovery
bytes and path mappings outside active recall. Reconcile later edits before
reversing moves; task actions are never replayed.

### Review log

- 2026-12-09: Owner narrowed scope to project folders and links in existing tasks.
- 2026-12-09: Removed unshipped Linear implementation, dependency, config and tests.
- Retained reviewer found one stale task move in the inventory; corrected and re-reviewed.
- Complete narrowed source review is clear. Four focused guidance deployment and native skill-discovery checks pass.

### Checklist

- [x] Record approved project-only scope.
- [x] Remove Linear implementation and task-backend migration.
- [ ] Complete project guidance, source publication and delivery checks.
- [ ] Move approved project content and add existing-task links.
- [ ] Verify root vault and owner-device access.
- [ ] Close independent review and eligible cleanup.
