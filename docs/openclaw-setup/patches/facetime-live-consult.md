# Agent consultation during a FaceTime call

OpenClaw 2026.12.2 lets a FaceTime voice session call the configured agent through a named tool. Some realtime model families instead ask their host for a function that runs the consultation. The stock FaceTime driver omits that function. Provider configuration can pass model settings but cannot supply a function.

Enable `plugins.entries.facetime.config.realtime.nativeAgentConsult` for this route. The extension checks the selected model family's declared capability and passes the appropriate handler when it opens the audio bridge. The callback uses the admitted call's identity, forked agent context, transcript and tool permissions. It observes both the provider's cancellation signal and the lifetime of the call. The caller can end the call in FaceTime.

The [2026.12.12 driver](https://github.com/openclaw/openclaw/blob/v2026.12.12/extensions/facetime/src/talk-driver.ts) still supplies only the named tool handler. Retirement requires an upstream caller that supplies the direct consultation callback and passes the call lifecycle regressions. The runtime patch is confined to the FaceTime extension.
