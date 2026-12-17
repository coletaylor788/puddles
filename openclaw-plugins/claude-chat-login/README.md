# Claude Code chat login

This OpenClaw plugin starts Claude Code's subscription login from an owner's direct iMessage conversation. The Gateway handles the command while the model is signed out. The same Claude process completes the browser handoff and stores the credential in the host's configured profile.

The commands use the gateway’s ordinary iMessage and transcript handling. Messages and quoted replies can contain the one-time code. Claude Code keeps the private verifier and stores the resulting credential in its configured host profile.

## Commands

- `/claude-login` starts a single login attempt and returns Claude's browser link.
- `/claude-code <value>` submits the complete one-time response in the same private conversation. Keep the portion after the hash sign.

Only an explicitly configured owner on a verified iMessage route can start or complete an attempt. A group, an SMS route or a different conversation cannot finish it. A pending attempt expires after five minutes. Restarting the Gateway closes it.

## Configuration

Enable the plugin, set its `executable` to the absolute path of Claude Code, and set `plugins.entries.anthropic.config.cliConfigDir` to the host profile directory. List the owner's iMessage sender explicitly in `commands.ownerAllowFrom`. Use automatic service detection (the default) for that iMessage account. A forced service setting can label an incoming SMS as iMessage, so both commands reject it.

## Local validation

Run `node --test tests/*.test.mjs` from this directory. The tests use a recording child process and generated values. They run without a Claude subscription or an iMessage account.
