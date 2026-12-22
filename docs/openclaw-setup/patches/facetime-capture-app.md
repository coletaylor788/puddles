# FaceTime capture app

OpenClaw 2026.12.14 starts the Homebrew capture helper directly. With
`plugins.entries.facetime.config.captureApp` enabled, the FaceTime extension
uses the client in the signed capture app packaged with that runtime. The same selection serves
audio preflight and admitted calls. A missing client fails setup. The default
configuration keeps the Homebrew helper.

The capture app obtains its own macOS recording permission. The client streams
the existing capture protocol and closes its connection on process exit.
Disabling the setting restores the upstream selection.
