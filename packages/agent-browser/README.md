# Native browser integration

The Gateway registers a selected set of Vercel agent-browser MCP tools for the
browser role. The host launcher starts the configured Chrome executable on the
port specified in its trusted version 3 configuration, waits for its CDP endpoint,
then runs stock agent-browser attached to that browser. Agent-browser controls
Chrome through CDP. Chrome uses its normal renderer sandbox and a dedicated user-data
directory. Set `headless: false` to let the owner use that window for sign-in or
MFA. The launch specification accepts an optional IANA time zone.

Set `downloadPdfs: true` to save PDFs instead of opening Chrome's PDF viewer.
The launcher exposes the stock MCP catalog, while the OpenClaw plugin registers
only its selected tools. That selection includes `agent_browser_wait_for_download`.
When attached through CDP, call it without a destination path. The agent reads
the completed file through its read-only downloads mount and passes the local
path to OpenClaw's stock `pdf` tool. Keep incomplete `.crdownload` files out
of analysis.

## Multiple browser agents

Keep the primary browser’s existing configuration. To give another role its own browser, set `additionalAgents` in the same plugin configuration. For example, `{"research-team":"/srv/browser/team/config.json"}` uses the existing launcher with a second trusted specification. Each specification lives in a separate control directory. The Gateway selects it from the tool caller’s agent ID. Each role has its own Vercel controller, vault, Chrome profile, sockets and downloads. Grant that role access only to its own downloads. Starting both browsers requires no separate Chrome installation.

## State and owner access

The version 3 specification adds an explicit integer `cdpPort` (1024–65535) and names an absolute `stateDir`, the Chrome
`executable`, `stateDir/native-profile` as its `profile`, and
`stateDir/downloads` as its `downloads`. Use a control directory outside the
agent's writable mounts. Grant the browser role read-only access to the exact
downloads directory. Chrome writes screenshots and downloaded files there.

The owner manages saved logins using Vercel's packaged `auth save` command.
Use the isolated `HOME=stateDir/home`, run from `stateDir`, and set
`AGENT_BROWSER_SOCKET_DIR=owner-sockets`. Pass the password through
`--password-stdin`. Close the owner CLI session after administration with
`close --all` in the same socket directory. Environment shutdown also closes
owner sessions and verifies that their daemons exited. The browser role receives named login and discovery. Login state created in the
native profile survives a normal close and restart. A preexisting Linux Chrome
profile stays available for rollback. Native Chrome starts a separate profile.

When two browser roles use this package, give each its own spec, controller
root and read-only downloads mount. The plugin maps each role to its configured
spec. The primary spec can declare other specs with `additionalStopSpecs`.
The singular `additionalStopSpec` remains accepted for existing installations.
Both controller roots must be disjoint within the same environment. The
additional spec must select the same Chrome executable and cannot name another
controller. A host shutdown can then close both through its existing primary
spec. Closing an individual MCP session still affects only that role.

## Browser access

The launcher starts a loopback proxy. For each new origin the proxy calls
OpenClaw's SSRF policy to resolve and validate addresses, then connects to a
validated address. Chrome proxies loopback destinations too. The stateless
Vercel URL reader uses the same proxy. The host closes the agent-browser controller, stops and joins its owned Chrome
process, then closes the proxy. It records Chrome's exact process identity for
interrupted cleanup. A port collision or startup failure never attaches to an
unowned browser. The normal host shutdown calls `launch.mjs stop SPEC` before
backup or rollback. The launcher can also close the previous version's Docker
controller when it receives a version 1 specification. Version 2 retains the
previous agent-browser-owned native launch for recovery.

The dedicated Chrome profile disables file selection dialogs, direct UDP for
WebRTC, and local file navigation. The plugin omits upload, browser launch
overrides, alternate sessions, and caller-selected screenshot paths. Code on a
website retains access to that site's script-readable storage. The host trusts
Chrome's browser process and Vercel's controller.

## Validation

Run `node --test test/*.test.mjs` and the browser plugin tests through the
development wrapper. Installed qualification exercises private-network denial
against a loopback witness and positive cases against a synthetic site. The
synthetic site handles requests on a test-only proxy port. Qualification covers
saved login, persistent state, expiry, MFA, chooser cancellation, screenshots,
downloads, and closure.

For a focused installed check with explicit host prerequisites, run
`node test/qualify-host-attach.mjs /absolute/chrome /absolute/openclaw-package`
through the development wrapper. It uses disposable Work state, the packaged
stock CLI, and synthetic sites.
