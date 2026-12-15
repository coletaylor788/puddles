# Claude Code chat login

This OpenClaw plugin starts Claude Code's subscription login from an owner's direct iMessage conversation. The Gateway handles the command while the model is signed out. The same Claude process completes the browser handoff and stores the credential in the host's configured profile.

This package is a draft. Keep it disabled on live gateways. The gateway can save an unlabelled code in a command transcript or include it in a later quoted reply. See the [feature plan](../../docs/plans/claude-chat-login.md) for release status.

## Commands

- `/claude-login` starts a single login attempt and returns Claude's browser link.
- `/claude-code code: <value>` submits the complete one-time response in the same private conversation. Keep the portion after the hash sign.

Only an explicitly configured owner on a verified iMessage route can start or complete an attempt. A group, an SMS route or a different conversation cannot finish it. A pending attempt expires after five minutes. Restarting the Gateway closes it.

## Local validation

Run `node --test tests/*.test.mjs` from this directory. The tests use a recording child process and generated values. They run without a Claude subscription or an iMessage account.
