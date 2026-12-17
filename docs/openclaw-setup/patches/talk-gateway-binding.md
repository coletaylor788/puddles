# Voice consultation Gateway binding

Voice consultations retain authenticated operator authority but omit its
Gateway binding when the agent command admits the run. Child creation and
follow-up then refuse the request. Bind the existing captured Gateway resolver
at `onAdmittedRunContext`, as normal Gateway agent execution already does.

The runtime patch adds one import and one binding call. It does not change
permissions, tool policy, routing, models, accounts or cancellation. Existing
source and Gateway lifetime checks still control every tool call.

The regression exercises real voice command admission and child delegation
with local model responses. It checks result delivery and refuses further
Gateway use after the captured Gateway retires.

Stock 2026.12.2 reproduces the defect. The same callback in stock 2026.12.14
still omits the binding. No configuration or supported plugin callback can
attach this missing internal binding. Retire this patch when upstream provides
equivalent behavior and the regression passes without it.

The requester explicitly approved this exact repair and production release on
2026-12-17. See the [plan and approval](../../plans/voice-gateway-binding.md).
