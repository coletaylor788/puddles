# Voice consultation Gateway binding

Stock 2026.12.22 binds the Gateway resolver when it admits a Talk run in
[the client agent runtime](https://github.com/openclaw/openclaw/blob/v2026.12.22/src/gateway/talk/client-agent-runtime.ts).
The patch now carries just the regression. It exercises delegation with local
model responses and verifies that retiring the original Gateway ends access.

The [original repair](../../plans/voice-gateway-binding.md) covered the missing
binding in 2026.12.14. Restore its runtime hunk only when reverting to that pin.
