# Native browser integration

The Gateway registers a selected set of Vercel agent-browser MCP tools for the
browser role. Vercel launches the configured Chrome executable and controls it
through CDP. Chrome uses its normal renderer sandbox and a dedicated user-data
directory. Set `headless: false` to let the owner use that window for sign-in or
MFA. The launch specification accepts an optional IANA time zone.

## Multiple browser agents

Keep the primary browser’s existing configuration. To give another role its own browser, set `additionalAgents` in the same plugin configuration. For example, `{"research-team":"/srv/browser/team/config.json"}` uses the existing launcher with a second trusted specification. Each specification lives in a separate control directory. The Gateway selects it from the tool caller’s agent ID. Each role has its own Vercel controller, vault, Chrome profile, sockets and downloads. Grant that role access only to its own downloads. Starting both browsers requires no separate Chrome installation.

## State and owner access

The version 2 specification names an absolute `stateDir`, the Chrome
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
Vercel URL reader uses the same proxy. The controller closes Chrome before
stopping the proxy. The normal host shutdown calls `launch.mjs stop SPEC` before
backup or rollback. The launcher can also close the previous version's Docker
controller when it receives a version 1 specification.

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
