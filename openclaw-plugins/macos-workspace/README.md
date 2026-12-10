# macOS workspace shell

This OpenClaw sandbox backend runs a shell under a macOS Seatbelt profile. It uses the role's workspace mode, configured bind directories, read-only skills and resource mounts. Each command starts with a fresh environment. The profile admits system executables, the Python runtime from the Apple Command Line Tools, and an operator-installed read-only media toolchain. Ordinary shell commands have no network access. The runtime starts no container.

Configure the plugin's `toolchain` with the absolute path of its immutable Darwin bundle, then select `macos-workspace` as the sandbox backend. The supported Gateway includes the CLI dispatch authority export from the maintained handoff patch. It rechecks the grant when deferred execution starts and holds the storage receipt throughout each managed file mutation. Managed project worktrees require writer fencing and remain unavailable. Browser tools have a separate lifecycle.

## Mounted directories

OpenClaw file tools and the shell tool's `workdir` accept configured mount aliases. Processes see the macOS filesystem. The backend sets `OPENCLAW_MOUNTS_JSON` to a JSON object mapping each admitted alias to its absolute physical directory. A shell program can open a configured mount at any nesting depth by reading that mapping. For an alias called `/shared`:

```sh
shared=$(printf %s "$OPENCLAW_MOUNTS_JSON" | /usr/bin/plutil -extract /shared raw -o - -- -)
cat "$shared/input"
```

Existing scripts that open a virtual absolute path directly need to use the mapping. The shell reports the ordinary file-open error for an absent virtual path. Each role receives only its own mapping. Temporary files use the selected workspace. The backend permits pipes and interactive PTYs. Scripts and installed media utilities should use their documented command names.

## Development

Run `pnpm --filter puddles-macos-workspace build` and `pnpm --filter puddles-macos-workspace test`. The built plugin includes `dist/plugin.mjs` and its private helpers `dist/pty.py` and `dist/mutation.py`. The confinement regressions require a macOS host that allows a child to install a Seatbelt profile.
