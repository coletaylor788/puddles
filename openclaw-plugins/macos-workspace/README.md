# macOS workspace shell

This OpenClaw sandbox backend runs a shell under a macOS Seatbelt profile. It uses the role's workspace mode, configured bind directories, read-only skills and resource mounts. Each command starts with a fresh environment. The profile admits system executables, the Python runtime from the Apple Command Line Tools, and an operator-installed read-only media toolchain. Ordinary shell commands have no network access. The runtime starts no container.

Set the plugin’s `toolchain` to the absolute path of its immutable Darwin bundle. Set `brokerStateDir` to a private per-environment directory outside every agent mount. Select `macos-workspace` as the sandbox backend. The supported Gateway includes the CLI dispatch authority export from the maintained handoff patch. It rechecks the grant when deferred execution starts and holds the storage receipt throughout each managed file mutation. Managed project worktrees require writer fencing and remain unavailable. Browser tools have a separate lifecycle.

## Command ownership and shutdown

The Gateway starts a per-environment launchd service under its own macOS account. The service records its boot identity and kernel resource coalition before accepting commands. OpenClaw checks session authority before launching the single-use relay for a supervised command, just as it does before launching Docker exec. The broker binds that relay to the prepared command and checks cancellation and mount identity before starting the shell. A background command can finish after the chat turn ends. Filesystem helpers and callers without supervised process cleanup still check session authority at broker launch.

Interrupt requires current command authority. Termination retains permission to stop the original command, including its foreground session and descendants that retain its execution marker after detaching. A simultaneous command keeps running. A detached process that replaces its environment can discard the marker. Environment shutdown closes admission, removes the launchd job and verifies the entire resource coalition against the kernel. This includes descendants that discarded their marker. Backup must wait for successful shutdown. An unavailable kernel operation or missing receipt for a started generation blocks that proof.

If the command loses its control channel and scoped termination cannot be verified, the backend retires its recorded service generation. This may interrupt other commands in that generation. The owning Gateway can start a new generation on a later request. A retired ticket cannot stop the replacement. The OpenClaw inventory treats the shared service as running while it could still own writers. Stop it before removing individual runtime records.

The backend supports mount-wide file mutations. It declines optional path-specific mutation grants because a case-insensitive filesystem can change the stored spelling between validation and publication.

## Mounted directories

OpenClaw file tools and the shell tool's `workdir` accept configured mount aliases. Processes see the macOS filesystem. The backend sets `OPENCLAW_MOUNTS_JSON` to a JSON object mapping each admitted alias to its absolute physical directory. A shell program can open a configured mount at any nesting depth by reading that mapping. For an alias called `/shared`:

```sh
shared=$(printf %s "$OPENCLAW_MOUNTS_JSON" | /usr/bin/plutil -extract /shared raw -o - -- -)
cat "$shared/input"
```

Existing scripts that open a virtual absolute path directly need to use the mapping. The shell reports the ordinary file-open error for an absent virtual path. Each role receives only its own mapping. Temporary files use the selected workspace. The backend permits pipes and interactive PTYs. Scripts and installed media utilities should use their documented command names.

## Development

Run `pnpm --filter puddles-macos-workspace build` and `pnpm --filter puddles-macos-workspace test`. Install the complete generated `dist` directory. The lifecycle and client modules share the Python helpers beside the plugin. The confinement regressions require a macOS host with a GUI launchd domain and permission to install a child Seatbelt profile.
