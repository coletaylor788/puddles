# Gmail MCP Server

A Model Context Protocol (MCP) server for Gmail integration with AI assistants like Claude.

## Features

- **Secure authentication** - OAuth tokens stored in macOS Keychain or via environment variable (Azure Key Vault)
- **List emails** - View recent emails with filters
- **Read emails** - Get full email content and attachments
- **Download attachments** - Save attachments to disk
- **Archive emails** - Remove from inbox, keep in All Mail
- **Label emails** - Add labels to one or more emails

## Prerequisites

- Python 3.10+
- macOS (Keychain) or Linux with `GOOGLE_MCP_TOKEN` env var (Azure Key Vault)
- A Google Cloud project with the Gmail API enabled

## Setup

### 1. Google Cloud Setup

1. Go to the [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project or select an existing one
3. Enable the Gmail API:
   - Navigate to "APIs & Services" > "Library"
   - Search for "Gmail API" and enable it
4. Create OAuth 2.0 credentials:
   - Navigate to "APIs & Services" > "Credentials"
   - Click "Create Credentials" > "OAuth client ID"
   - Select **"Desktop application"** as the application type
   - Download the credentials JSON file

### 2. Save Credentials

Save the downloaded `credentials.json` to:

```
~/.config/gmail-mcp/credentials.json
```

Create the directory if needed:

```bash
mkdir -p ~/.config/gmail-mcp
mv ~/Downloads/credentials.json ~/.config/gmail-mcp/
```

### 3. Install

```bash
# Clone the repo
git clone https://github.com/yourusername/gmail-mcp.git
cd gmail-mcp

# Create and activate a virtual environment
python -m venv .venv
source .venv/bin/activate

# Install the package
pip install -e .
```

### 4. Configure Claude

See the [root README](../../README.md#configuring-claude) for Claude Desktop and Claude Code configuration instructions.

### 5. Authenticate

In Claude, ask it to authenticate with Gmail:

> "Authenticate with Gmail" or "Connect to my Gmail account"

This calls the `authenticate` tool, which:
1. Opens your browser for Google OAuth consent
2. You grant access to your Gmail
3. The refresh token is securely stored in your macOS Keychain

You only need to do this once. The token persists across sessions.

**Note:** If you see a "scope" error, just run authenticate again - the server will automatically request the updated permissions.

Existing installations that used the Python `keyring` backend need one
non-destructive credential migration. Run the migration module with the
currently trusted legacy virtual environment while loading this release's
source:

```bash
cd servers/gmail-mcp
PYTHONPATH="$PWD/src" /path/to/legacy/.venv/bin/python \
  -m gmail_mcp.scripts.migrate_legacy_keychain
```

The legacy interpreter reads service `gmail-mcp` in memory. The migration
creates service `gmail-mcp-stable`, trusts `/usr/bin/security`, and verifies an
exact round trip without printing or writing the credential outside Keychain.
It refuses to overwrite a different stable item and leaves the legacy item
untouched for rollback.

## Available Tools

### authenticate

Authenticate with Gmail. Opens browser for OAuth login.

```
No parameters required.
```

**Example:** "Authenticate with Gmail"

### list_emails

List emails from Gmail with optional filters.

**Parameters:**
- `max_results` (optional): Maximum emails to return (default: 10, max: 50)
- `label` (optional): Filter by Gmail label (INBOX, SENT, DRAFTS, SPAM, TRASH, STARRED, IMPORTANT, or custom)
- `category` (optional): Filter by Gmail category (primary, social, promotions, updates, forums)
- `unread_only` (optional): Only return unread emails (default: false)
- `query` (optional): Raw Gmail search query for advanced filtering

**Examples:**
- "Show me my last 5 emails"
- "Show me unread emails in my primary inbox"
- "List emails from boss@company.com in the last week"

**Query Examples:**
The `query` parameter accepts Gmail search syntax:
- `from:sender@example.com` - From specific sender
- `subject:meeting` - Subject contains "meeting"
- `has:attachment` - Has attachments
- `newer_than:7d` - Last 7 days
- `older_than:1m` - Older than 1 month
- Combine: `from:boss@company.com newer_than:7d has:attachment`

### get_email

Get the full contents of an email by ID.

**Parameters:**
- `email_id` (required): The email ID (from list_emails)
- `format` (optional): `readable` (default), or its `text_only` alias. Both prefer
  nonempty plain text and extract text from HTML when needed. Raw formats are rejected.

HTML is parsed by pinned `html5lib` with ElementTree in a separate worker. Only
allowlisted body text and layout separators survive; scripts, styles, comments,
embedded content, unsupported subtrees and all attributes are excluded. Ordinary
text is still untrusted and must pass the plugin's security guards.

The worker inherits no credentials or extra file descriptors. On macOS it seals
filesystem, network and process access with Seatbelt after trusted imports. Linux
requires `bubblewrap` (`bwrap`) with user namespaces enabled and read-only runtime
mounts. Conversion fails if containment is unavailable. CPU and wall deadlines
bound parsing; Linux also enforces an address-space limit. Errors contain no source.
Responses are complete text: no paging, truncation, raw fallback, or new size preflight.

**Examples:**
- "Read email ID abc123"
- "Show me the full content of that email"
- "Get the text-only version of that email"

### get_attachments

Download attachments from an email.

**Parameters:**
- `email_id` (required): The email ID (from list_emails)
- `filename` (optional): Specific attachment filename to download (downloads all if omitted)
- `save_to` (optional): Directory to save files (default: ~/Downloads)

**Examples:**
- "Download attachments from email abc123"
- "Save the PDF attachment to my Documents folder"
- "Download report.pdf from that email"

### archive_email

Archive one or more emails (remove from inbox, keep in All Mail).

**Parameters:**
- `email_ids` (required): Array of email IDs to archive

**Examples:**
- "Archive email abc123"
- "Archive these 5 emails"
- "Move those emails out of my inbox"

### add_label

Add a label to one or more emails.

**Parameters:**
- `email_ids` (required): Array of email IDs to label
- `label` (required): Label name to apply (e.g., "STARRED", "IMPORTANT", or custom label)

**Examples:**
- "Star these emails"
- "Mark these 3 emails as important"
- "Add the 'Work' label to these emails"

### send_email (trusted host only)

Disabled by default. The approved OpenClaw Gmail integration enables this tool
on its own bridge with `GMAIL_MCP_ENABLE_SEND=1`. The existing authenticated
Gmail profile supplies the sender address. Native owner approval and content guards run in
the plugin before it calls this MCP handler. Direct MCP callers do not acquire
those protections and must not receive an enabled raw connection.

The closed input includes `mode` (`new`, `reply`, `reply_all`, or `forward`),
`source_email_id` for replies and forwards, mailbox arrays `to`/`cc`/`bcc`,
`subject`, `body_text`, and recipient edits `add_to`/`add_cc`/`add_bcc` and
`remove_recipients`. New messages require To and subject. Replies derive their
default recipients and retain the source subject. Forwards require explicit To
and quote the source as plain text without Bcc. Attachments are excluded unless
`include_attachments: true` is set for a forward. This includes all source files,
up to 10 files and 10 MiB total, with names and sizes in native approval.
The host verifies the approved file bytes again before dispatch.

The trusted plugin first calls the opt-in, read-only `prepare_email` bridge
operation. This operation is not exposed as an agent tool. It resolves recipients,
source text and subject before built-in OpenClaw approval. To/Cc/Bcc replace
defaults; additions and removals are resolved once, with duplicate removal and
self exclusion for reply defaults. Alias discovery uses the existing Gmail scope.

Dispatch accepts only resolved inputs with explicit To, subject and body. It
validates again, checks the actual mailbox, constructs plain-text MIME and reply
headers, and attempts `users.messages.send` once. It returns
`sent` with message/thread IDs, `failed_before_send`, or `unknown`. Never retry
an unknown outcome automatically. No message content or recipients enter send
or preparation logs. No local file uploads, sender aliases, outgoing HTML or arbitrary
headers. Reply context is fetched by fixed source message ID; recipients and the
approved body are not recomputed after approval.

## Security

- **Refresh tokens** are stored in macOS Keychain (encrypted at rest) or read from `GOOGLE_MCP_TOKEN` env var (for Azure deployments where Key Vault injects secrets)
- **Access tokens** are kept in memory only (never persisted)
- **Client credentials** (`credentials.json`) stay local in `~/.config/gmail-mcp/` (macOS) or bundled in the Key Vault secret (Azure)
- The server requests **modify** Gmail access (`gmail.modify` scope) to support archiving
- Attachment filenames are sanitized to prevent path traversal attacks
- Keychain operations use `/usr/bin/security` with a five-second timeout, so an invisible macOS approval prompt cannot wedge the MCP bridge

On macOS, you can inspect or delete stored credentials in Keychain Access.app (search for "gmail-mcp").

### Azure / Linux Deployment

For Azure Container Apps with Key Vault:

1. **Seed the token** (one-time, from a machine with a browser):
   ```bash
   python -m gmail_mcp.scripts.seed_keyvault \
     --vault-name my-vault \
     --credentials ~/path/to/credentials.json
   ```

2. **Configure Container App** to map the Key Vault secret to an env var:
   ```json
   "secrets": [{"name": "google-mcp-token", "keyVaultUrl": "https://<vault>.vault.azure.net/secrets/google-mcp-token", "identity": "system"}],
   "env": [{"name": "GOOGLE_MCP_TOKEN", "secretRef": "google-mcp-token"}]
   ```

The server automatically uses the env var backend when `GOOGLE_MCP_TOKEN` is set.

## Development

```bash
# Install dev dependencies
pip install -e ".[dev]"

# Run linter
ruff check src/

# Run tests
pytest
```

## Logging

The bridge emits one JSON record per line on stderr, captured by the MCP host
(OpenClaw writes these to `~/.openclaw/logs/` on the mini). Useful events:

| Event          | When                                            | Key fields                              |
|----------------|-------------------------------------------------|-----------------------------------------|
| `tool_start`   | Tool call received                              | `tool`, `args` (sanitized)              |
| `tool_done`    | Tool call returned (success or error)           | `tool`, `ok`, `elapsed_ms`              |
| `auth_refresh` | OAuth token refresh attempted                   | `source`, `ok`, `elapsed_ms`            |
| `api_call`     | About to invoke a Google API method             | `op` (e.g. `messages.list`)             |
| `api_done`     | Google API method returned                      | `op`, `elapsed_ms`, `result_size`       |
| `slow_call`    | API call still in flight after 10s, then 30s    | `op`, `elapsed_ms`, `threshold_s`       |
| `api_timeout`  | API call exceeded the 60s asyncio timeout       | `op`, `elapsed_ms`, `timeout_s`         |
| `api_error`    | API call raised                                 | `op`, `exc_type`, `msg`                 |

A `slow_call` event is the early warning that real-world Google API latency is
trending toward our timeout threshold. An `api_timeout` should be rare; if it
recurs, investigate Google API status or network issues before raising the
limit.

Sanitization rules: OAuth tokens, bodies (`body_text`/`body_html`/`snippet`),
attachment payloads, and lists with >10 items are scrubbed. Email addresses,
subjects, and IDs are logged as-is.

## License

MIT

### Native release artifact

Use Python 3.11 to run `scripts/build-runtime.py --output /absolute/empty/path`
when packaging the server with a native plugin release. The builder installs
hash-locked dependencies and copies the server into a relocatable directory.
Launch it with `python3.11 -I /installed/path/run.py`. Authentication continues
to use the existing account and credential storage. Include this directory in
the same immutable artifact as the plugin so activation and rollback keep them
in sync.
