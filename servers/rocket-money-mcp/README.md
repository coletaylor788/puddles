# Rocket Money MCP

Five scoped finance tools backed by a trusted host browser session. The server
accepts reviewed GraphQL reads and only individual category/date edits. See
[the design](../../docs/plans/031-rocket-money-integration.md) for the contracts.

## Run locally

Install Python 3.11 and Google Chrome. Install this package and
`packages/browser-auth` in a private virtual environment. Then run:

```sh
python -m rocket_money_mcp --state-dir /absolute/private/state login
python -m rocket_money_mcp --state-dir /absolute/private/state serve
```

Login runs on the browser owner's logged-in desktop. Sign in and complete MFA
inside Chrome. Wait for `Rocket Money login verified`. Chrome can save the login;
unattended renewal depends on the site's challenge and Chrome's unlock state.
Never send credentials through chat. Each later call checks the pinned account.
Opening login again focuses an existing private session when it is already owned.

Automatic renewal waits for Rocket Money's verification response before submitting
the saved login. It can click one visible, uniquely named “Verify you are human”
checkbox in the site's direct Cloudflare verification frame. The click is never
repeated during that renewal. A missing control, additional challenge or failed
verification stops recovery at its existing deadline. No verification tokens are
extracted or synthesized. The pinned account must still verify before API work.

## Deploy

`requirements.lock` pins and hashes all runtime dependencies. Build the plugin,
then run `scripts/build-runtime.py --output /absolute/plugin/dist/python` with
Python 3.11 in a build environment with pip. The output includes the shared auth
package and an isolated `run.py` entry point. Seal the complete plugin and Python
tree as one artifact before installed validation. Run with `python3.11 -I`.
No dependency installation belongs in activation or rollback.

The OpenClaw adapter is in `openclaw-plugins/rocket-money`. Its command is the
host's Python 3.11 executable; all MCP launch arguments come from trusted config.
Keep state outside the immutable artifact and all agent mounts. Configure the
same state directory in the desktop login launcher and the adapter.

The `rocket-money://read-catalog` MCP resource describes supported fields. A main
runtime skill may retain a copy of this public catalog for clients without MCP
resource forwarding. Private finance rules belong in that runtime skill.

## Validation

```sh
python -m pytest servers/rocket-money-mcp/tests -q
python -m ruff check packages/browser-auth/src servers/rocket-money-mcp
```

Tests use synthetic data, including real Chrome against local HTTPS. They never
sign in to a live account or mutate real transactions. A lost write response
stays unknown until a read-back resolves it. Reusing its UUID never replays it.

## Session keepalive

The MCP performs a read-only account identity check on startup and every 30
minutes after the previous check completes. It uses the same serialized worker
and account locks as tool calls. Without a live Chrome context, it uses an HTTP
client with the private saved cookies, so the timer does not launch Chrome.
Rotated cookies persist through the existing host-only session store.

The timer never submits a login or changes financial data. Expiry or account
mismatch requires the owner to sign in again; transient transport failures retry
on the next interval. `rocket_money_status.keepalive` reports `checkedAt`,
`lastSuccessAt`, `intervalSeconds` and the fixed `outcome`. Status itself remains
a cached read. Activity may extend an idle session but cannot guarantee that the
provider will keep a session valid indefinitely.

## Login diagnostics

`rocket_money_status.loginDiagnostic` reports the latest login attempt without
starting Chrome. `rocket_money_read` already attempts bounded automatic renewal
when identity verification reports an expired session. Inspect the diagnostic
after a failed read to distinguish startup or navigation failure, a missing
form, an unfilled saved password, pending verification, a submission failure,
and an unverified account after submission. `submissionAttempted` records the
one allowed click attempt; `submitted` means that click completed.

The record contains fixed labels, boolean observations and timing only. It never
contains form values, cookies, URLs, page text, account identifiers or exception
messages. Only the latest attempt is retained in the private auth directory.
Desktop login remains the owner path for MFA, passkeys and OS unlock prompts.
