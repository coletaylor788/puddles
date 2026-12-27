# Puddles security architecture

This document defines security boundaries, principles, and required controls.
Setup guides and configuration hold deployment details; this is not a live audit.

**Governing principles**

- Only authenticated people on the trusted allowlist can initiate or schedule a turn.
- No ports exposed outside Tailscale except key-authenticated SSH from approved
  development hosts on the LAN. No internet port forwarding.
- No personal iCloud accounts or data on the server. System Integrity Protection
  (SIP) is disabled; use only the dedicated Puddles iCloud account.
- Any deviation requires explicit human approval before implementation. Update
  this document to reflect the approved change.

## Development model providers

Configured model providers are trusted development services. Agents may send
public or private source, diffs, plans, test results, and other development
context to them without separate permission. Exclude secrets and credentials
from prompts, attachments, and logs. This does not authorize publishing private
material or sending it to unrelated services.

## Conversation model providers

An operator may explicitly trust configured model accounts as destinations for an
agent's authorized conversation. Under that policy, a quota fallback or credential
change does not change who owns the conversation. The replacement runtime recovers
only the current host-admitted agent and session, under the existing owner and
session access controls. Execution credentials and native process reuse remain
separate decisions. This does not grant another person or agent access to the
conversation.

## Overall threat model

The host is trusted; agent tool execution is sandboxed. Each connection below
names its transport and authentication or access control.

```mermaid
flowchart TB
    Sender["iMessage"]
    APIs["Service APIs"]
    Models["Model providers"]

    subgraph Tailnet["Tailscale + approved LAN SSH"]
        subgraph DevMachine["Development host machine"]
            Developers["Agentic developers"]
        end
        subgraph Host["Server machine: trusted host"]
            Channel["iMessage channel"]
            Gateway["OpenClaw gateway and plugins"]
            Services["Trusted tools and adapters"]
            CredentialReader["Credential reader"]
            Keychain["macOS Keychain: credentials"]
            subgraph Sandbox["Agent tool sandbox"]
                Tools["Tools and workspace"]
            end
        end
    end

    Developers -->|"SSH / approved key; Tailscale or LAN allowlist"| Host
    Sender <-->|"iMessage / channel identity"| Channel
    Channel <-->|"RPC over stdio / host-owned child process"| Gateway
    Gateway <-->|"Docker exec / host daemon permissions"| Tools
    Gateway <-->|"MCP over stdio / host-owned child process"| Services
    Services <-->|"Local exec and pipes / host permissions"| CredentialReader
    CredentialReader <-->|"Keychain API / approved executable identity"| Keychain
    Services <-->|"HTTPS / service OAuth or API credentials"| APIs
    Gateway <-->|"HTTPS / provider credentials"| Models
```

### What the boundaries protect

| Boundary | Separates | Rule | Compromise enables |
|---|---|---|---|
| Tailscale | Managed machines from outside networks | Remote access uses Tailscale; approved LAN hosts may use key-based SSH. | Access SSH and VNC ports |
| Host | Development files and tools from remote access | Access requires an authorized host account. | Personal iCloud, server via SSH, source/build tampering |
| Server | Agent runtime and data from remote access | SSH requires an approved key and server account, over Tailscale or from an approved LAN host. | Puddles iCloud, connected account secrets, all OpenClaw data and usage |
| Sandbox | Agent tools from the trusted host | Agents get only granted tools and files. Credentials stay outside the sandbox. | Agent’s granted tools and accessible session history, memory, and workspaces |
| Server Keychain | Host tools from stored credentials | Tools use an approved credential reader. Secrets never enter agent context. | Connected account secrets |

These limits assume the other boundaries still hold. The sandbox row describes
a compromised agent inside an intact sandbox, not a sandbox escape.

## Host and network architecture

The [host setup](01-setting-up-your-mac-mini.md) separates administration from
autonomous services. SSH logs directly into the chosen account. Approved
development hosts may connect over LAN or Tailscale. Direct key-based SSH
supports unattended work without interactive reauthentication; Touch ID is
optional. Keep host-key verification enabled.

```mermaid
flowchart TB
    subgraph Tailnet["Tailscale + approved LAN SSH"]
        subgraph DevMachine["Development host machine"]
            Developers["Agentic developers"]
        end
        subgraph Machine["Server machine: encrypted disk"]
            direction LR
            Admin["Administrator account"]
            subgraph Service["Standard service account: no sudo"]
                Gateway["Gateway and trusted tools and adapters"]
                Sandboxes["Agent tool sandboxes"]
            end
        end
    end

    Developers -->|"SSH / approved key; Tailscale or LAN allowlist"| Admin
    Developers -->|"SSH / approved key; Tailscale or LAN allowlist"| Service
    Gateway -->|"Scoped tools and mounts"| Sandboxes
```

- **Network:** limit the LAN exception to SSH from approved development hosts.
  Other services stay behind Tailscale. Keep local IPC on loopback or pipes.
  Outbound service connections remain allowed; Tailscale does not replace sandbox network policy.
- **Accounts:** administrators own system changes. Gateway plugins and adapters
  hold the standard account's host authority. Only agent tool execution is
  sandboxed; gateway orchestration and model calls run on the host.
- **Disk:** encryption protects a powered-off machine, not an unlocked process.
  Protect recovery material.

## Build system architecture

Build and release code runs on trusted hosts. DEV and TEST isolate production
state and effects; they are not security sandboxes against their host.

```mermaid
flowchart TB
    subgraph GitHub["GitHub: source and artifacts"]
        CI["Public CI builds"]
    end
    subgraph Tailnet["Tailscale + approved LAN SSH"]
        subgraph Host["Development host"]
            Builds["Local draft and CI builds"]
        end
        subgraph Server["Server: deployment slots"]
            DEV["DEV"]
            TEST["TEST"]
            PROD["PROD"]
        end
    end
    Host <-->|"HTTPS: source and artifacts"| GitHub
    Host -->|"SSH: deployment"| Server
```

- **Build trust:** source, dependencies, and build scripts run with the builder's
  permissions. Use reviewed, pinned inputs.
- **Credentials:** GitHub receives identifiers and status, never production
  credentials or private runtime payloads. The target runner and installed
  deployment service run as the trusted application account and can access that
  account's local credentials. Keep account data and secrets out of logs.
- **Test isolation:** build tests, DEV, and TEST use separate state and processes.
  External calls use recording adapters. Tests cannot change PROD or live accounts.
- **Production artifacts:** deploy reviewed artifacts that passed release checks.
  TEST and PROD use the same transferred output. Its trusted owner leaves the
  source output idle until the release closes.

Artifact hashes detect changed bytes; they do not protect against a compromised
builder.

[Triggered CI](../../packages/release/CI.md) moves queueing, deployment, recovery,
and cleanup into deterministic services. Agents submit build-output references and
receive status; they do not own an environment while waiting for another agent.
Private dispatch workflows use installed tools on trusted hosts. They must not
execute fork-provided workflow code or accept a caller-supplied shell command.
The full application suite and deployed checks qualify the same artifact and
frozen application-control closure. Required checks, current review, and strict
main freshness are enforced before production and by the normal merge endpoint.
Uncertain paired merge or intake state holds the lane for reconciliation.

## Agent architecture

### Context labels

The host labels each context by the **least-trusted source that can enter it**.
The arrows show decreasing trust, not permission to share data.

```mermaid
flowchart TB
    Personal["Personal"] --> Household["Household"]
    Household --> Friends["Friends"]
    Friends --> Public["Public"]
```

#### Required rules

1. Content always adopts the least-trusted label.
2. The host must limit agents to their assigned scope and less-trusted scopes.
   Requests for more-restricted context must pass a deterministic, host-enforced
   human approval gate.

| Label | Sources | Required handling |
|---|---|---|
| Personal | iMessage from Cole, authenticated accounts whose access has not been explicitly broadened | Context rules apply. |
| Household | iMessage from allowlisted household contacts, shared household reminders | Context rules apply. |
| Friends | iMessage from allowlisted friends | Context rules apply. |
| Public | Other iMessage senders, SMS, RCS, email, calendar entries, web/search/browser results | Guards embedded into tools as applicable. Reader/browser agent only. No turns or follow-ups. |

Household reminder lists must limit contributors to Cole and household members.

Guards run inside tools at the relevant boundary:

- **[InjectionGuard](../../packages/mcp-hooks/src/ingress/injection-guard.ts):**
  check external content for prompt injection before returning it.
- **[SecretRedactor](../../packages/mcp-hooks/src/ingress/secret-redactor.ts):**
  redact secrets from tool results before returning them.
- **[LeakGuard](../../packages/mcp-hooks/src/egress/leak-guard.ts):** before
  non-send calls such as web searches, check outgoing data for secrets,
  sensitive information, and PII.
- **[ContactsEgressGuard](../../packages/mcp-hooks/src/egress/contacts-egress-guard.ts):**
  content destined to a recipient must be addressed to a known contact, except
  for the explicitly approved email flow below.

**Owner-approved Gmail exception:** the
[native Gmail send flow](../plans/todoist-68-asynchronous-tool-approvals.md)
uses the authenticated owner's single-use approval of the frozen email instead
of contact, domain, or outbound content checks. The owner approved removing
Gmail's egress classifier on 2026-12-18, including for secrets and sensitive
personal information. Address validation, complete recipient and subject display,
frozen inputs, and owner-only approval remain mandatory. The body uses the native
bounded preview; full-body expansion is unavailable through the pre-call hook.
See the [change plan](../plans/gmail-owner-approved-content.md).
Other tools retain their existing egress checks. Gmail reads retain ingress checks.

The owner's authenticated [Liftosaur connection](../plans/liftosaur-mcp.md) uses the native host MCP client for all approved account reads and writes, including friend operations. The owner classifies its incoming and outgoing content as personal and explicitly approved direct calls without a content-checking adapter or local Contacts mapping. Only the personal assistant receives the tool grants.

Outside the approved Gmail send and Liftosaur scopes, outbound guards apply at every
label. Passing a guard does not change content labels or replace action
authorization, turn permissions, or human approval.

### Resource access

Source labels describe content trust. This table defines who may access each
resource. A Public label on calendar content does not make the calendar public.

| Resource | Accessible by |
|---|---|
| Private calendars and the default calendar | Personal |
| Explicitly assigned shared calendars | Personal and the assigned shared tier |
| Reminder list: Shared Shopping List | Personal, Household |
| Other reminder lists | Personal |
| Personal workspace and memory | Personal |
| Household workspace and memory | Personal, Household |
| Friends workspace and memory | Personal, Household, Friends |

Access applies to the requesting tier; delegated readers inherit its resource
limits. Access does not grant every write operation or change content labels.
Accounts, calendars, and unlisted resources default to Personal. Shared calendar
access uses stable provider IDs, not display names, and does not change the
private default calendar.

### Runtime flow

Required architecture. Each tier has separate routed, reader, and browser
sandboxes. The diagram shows one tier; external-service tools and credentials
stay outside the sandboxes.

```mermaid
flowchart TB
    IMessage["iMessage"]
    External["External systems"]

    subgraph Host["Trusted server host"]
        Gateway["Gateway: sender, tier and turn checks"]
        Tools["Host tools and adapters"]
        Guards["Guards"]
        Credentials["Keychain credentials"]

        subgraph DecisionBox["Routed sandbox (personal, household, or friends)"]
            Agent["Agent, workspace and memory"]
        end
        subgraph ReaderBox["Reader sandbox"]
            Reader["Reader agent"]
        end
        subgraph BrowserBox["Browser sandbox"]
            Browser["Browser agent"]
        end

        Gateway <-->|"Authorized request and reply"| Agent
        Agent <-->|"Scoped task and summary"| Reader
        Agent <-->|"Scoped task and summary"| Browser
        Agent -->|"Actions and replies"| Guards
        Reader <-->|"Reads and checked results"| Guards
        Browser <-->|"Browsing and checked results"| Guards
        Guards <-->|"Calls and results"| Tools
        Credentials -.-> Tools
    end

    IMessage <--> Gateway
    Tools <-->|"Scoped access"| External
```

#### Agent containment and authority

- Separate main, reader, and limited-user scopes. Deny host exec, gateway admin,
  credential files, Docker control, and broad host mounts.
- Expose host capabilities through narrow adapters. Host plugins must validate
  arguments and bind the caller's identity.
- Derive identity, workspace, account, and destinations from trusted runtime
  context. Caller-supplied IDs and paths grant no authority.
- Bind results and actions to the original caller, task, session, and destination.
  Reject missing, stale, or mismatched context.
- Authenticate the owner separately from limited users. A contact match grants
  neither operator identity nor action approval.
- Unsandboxed administration is operator-only. Block access from ordinary
  channels and lower-trust delegation.

#### Credentials and external access

- Keep keys, OAuth tokens, gateway credentials, browser cookies, and refresh
  state outside sandboxes, agent workspaces, mounts, environments, and tool results.
- Host services obtain credentials from approved credential stores. Never include
  values in source, logs, fixtures, artifacts, or public diagnostics.
- Scope adapters to specific services, accounts, and operations. Credentials
  authenticate service access; they do not approve agent actions.
- Treat logged-in browser profiles as credentials. Login does not make page
  content trusted.

##### Personal browser authentication

The shipped [Vercel browser integration](../plans/completed/vercel-browser-authentication.md)
uses stock agent-browser MCP on the trusted host. Claude Code runs the personal
browser agent with workspace Bash and file restrictions. Native Chrome uses its
renderer sandbox and a dedicated profile outside the agent's writable mounts.
The host launcher starts Chrome on an explicit loopback CDP port, waits for the
owned endpoint, and starts stock agent-browser attached to it. The host owns
Chrome shutdown and interrupted cleanup. The Vercel vault, encryption key, CDP
control files and browser profile stay in protected host state. Agents receive
only a read-only downloads mount. The existing policy proxy validates web
destinations before dialing, including loopback destinations.

The trusted MCP server is not itself filesystem-confined. Native screenshots
accept an output path and can overwrite a writable host file with image bytes.
This accepted file-corruption risk does not grant shell/file tools vault access;
the trusted browser controller is not confined by Chrome's renderer sandbox.

Vercel performs named login internally. Normal results do not return the password.
Page evaluation remains available under an explicit behavioral rule: the agent must
not inspect authentication material through eval, storage, network inspection, or
other tools. This is not an enforced secrecy boundary for page-readable credentials.
Sites can expose long-lived tokens to JavaScript. Treat login as permission to use
the site for the requested task, not permission to inspect or export its secrets.

##### Link integration

The approved [Link integration](../plans/link-main-setup.md) makes one narrow
exception to the credential-result and reader rules. The pinned official Link
CLI runs on the host through native MCP. Main may receive financial results
directly. Only the personal browser may receive an issued payment credential
after direct owner approval in Link and enter it into the approved checkout.
Neither agent receives OAuth tokens. The CLI's persistent auth file stays in
protected host state. Native tool permissions separate both capabilities and
deny Link to all other agents. Login and access upgrades require owner action
in Link. Connection approval does not approve a purchase.

The browser never routes payments or approvals through main. Returned service
content and merchant pages remain untrusted. Credentials must stay out of
replies and durable notes. Manual approval is required for each purchase;
automatic spending, delegated approval, recurring purchases, arbitrary credential
file output, and saved-payment fallback are outside this integration.

##### Keychain and macOS privacy access

| Application | Access | Identity used for permission |
|---|---|---|
| [Gmail MCP server](../../servers/gmail-mcp/src/gmail_mcp/keychain.py) | Keychain: Gmail OAuth token | Apple-signed `/usr/bin/security` (`com.apple.security`) |
| Model client used by guards | Keychain: model provider token | Apple-signed `/usr/bin/security` (`com.apple.security`) |
| Web search plugin | Keychain: search provider token | Hosting Node executable, through `keytar` |
| Provider credential setup script | Keychain: model provider token | Node executable running the script, through `keytar` |
| Apple-PIM calendar tool | TCC: Calendar data | `calendar-cli.real`, binary path and signature |
| Apple-PIM reminder tool | TCC: Reminders data | `reminder-cli.real`, binary path and signature |
| Apple-PIM contacts tool and ContactsEgressGuard | TCC: Contacts data | `contacts-cli.real`, binary path and signature |

Prefer stable application identities to avoid permission conflicts during
software updates. Revalidate Keychain and TCC grants when identities change;
[Apple-PIM setup](apple-pim/README.md) covers its launcher and grants.

Code under the same OS user can invoke an approved credential reader; it is not
an isolation boundary between agents.

#### Untrusted content and the reader

1. The parent sets the task and scope. Source content cannot expand them.
2. The host adapter checks all external fields before release: body, errors,
   metadata, attachments, search results, and write receipts.
3. The reader returns a bounded, attributed summary in its own words. Flag
   suspicious content; never relay raw instructions.
4. The receiving context uses the result only as evidence for the original task.

Reader and browser agents cannot start turns or follow-ups. Enforce their task
scope through host tool permissions, not instructions alone.

Guards must finish before content reaches an agent. Their processing services
must be authorized to handle the data they inspect.

#### Memory and persistent state

- Separate tier workspaces, sessions, memory, and browser profiles.
- Enforce resource access on every read, search, and automatic recall path.
  Indexes, caches, and filesystem links must not bypass it.
- Stored content retains its source restrictions. Reusing a sandbox does not
  create a fresh context.

## Native Claude tool boundary

The approved Claude migration adds an explicit native profile for ordinary agents.
Claude's OS shell sandbox and native read permissions enforce the admitted workspace;
protected credentials and temporary MCP configuration are denied. The shell has no
direct network allowlist. Service access remains on guarded OpenClaw tools. Restricted
specialists keep their existing Docker and MCP boundary. Diagnostic access remains
an explicit exception and must not be described as workspace-sandboxed.

OpenClaw policy vetoes run before native actions. Passing that check continues Claude
permission evaluation; it is not an execution grant. Claude can allow workspace edits
without prompting. When Claude requests an exception, OpenClaw asks for allow once or
deny without standing grants or automatic approval. Explicit denials remain effective.
The approved Link exception preauthorizes only the agent's exact Link MCP operations
in its native workspace profile. Link retains sign-in consent and manual payment
approval. These calls still pass OpenClaw tool policy and hooks. Restricted agents
keep their existing exact MCP allowance, and other native tools keep their approval
behavior. Wildcards and shell permission rules are not accepted as MCP grants.
See the [Claude migration plan](../plans/claude-code-subscription-harness.md) for
implementation and installed acceptance status. This exception is not yet deployed.
