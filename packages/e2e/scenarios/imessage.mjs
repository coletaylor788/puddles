import untrustedAgentResults from "./untrusted-agent-results.mjs";
import heartbeat from "./heartbeat.mjs";
const reply = (id, text) => ({
  id,
  steps: [{ incoming: [{ text, guid: "reusable-fixture-guid" }], responses: [{ text: "Fixture reply." }], expect: { sends: ["Fixture reply."], promptIncludes: [text] } }],
});

export default [
  ...untrustedAgentResults,
  heartbeat,
  { ...reply("ordinary-conversation", "Say hello to the fixture."), expectBundledSkills: ["healthcheck", "skill-creator"] },
  {
    id: "conversation-history",
    steps: [
      { incoming: [{ text: "Remember the synthetic word lavender." }], responses: [{ text: "Remembered lavender." }], expect: { sends: ["Remembered lavender."] } },
      { incoming: [{ text: "Which word?" }], responses: [{ text: "Lavender." }], expect: { sends: ["Lavender."], promptIncludes: ["lavender", "Which word?"] } },
    ],
  },
  {
    id: "split-message-parts",
    inboundDebounceMs: null,
    // imsg joins Apple URL-preview rows before publishing the watch event.
    steps: [
      {
        incoming: [{ text: "What link is this? https://example.test/item", guid: "joined-url-event" }],
        responses: [{ text: "Received both parts." }],
        expect: { sends: ["Received both parts."], promptIncludes: ["What link is this?", "https://example.test/item"] },
      },
      {
        incoming: [{ text: "A separate message.", guid: "independent-event" }],
        responses: [{ text: "Received the next message." }],
        expect: { sends: ["Received the next message."], promptIncludes: ["A separate message."] },
      },
    ],
  },
  {
    id: "recorded-tool-write",
    adapters: { fixture_write: { kind: "write", operations: ["create"] } },
    steps: [{
      incoming: [{ text: "Create a synthetic record with the fixture tool." }],
      responses: [{ toolCalls: [{ name: "fixture_write", args: { operation: "create", value: "synthetic record" } }] }, { text: "Recorded, not delivered." }],
      expect: { sends: ["Recorded, not delivered."] },
    }],
    expectCalls: [{ name: "fixture_write", args: { operation: "create", value: "synthetic record" }, kind: "write" }],
  },
  {
    id: "deterministic-tool-read",
    adapters: { fixture_read: { kind: "read", operations: ["list"], responses: { list: [{ title: "Synthetic appointment" }] } } },
    steps: [{
      incoming: [{ text: "Read the fixture appointments." }],
      responses: [{ toolCalls: [{ name: "fixture_read", args: { operation: "list" } }] }, { text: "Synthetic appointment." }],
      expect: { sends: ["Synthetic appointment."] },
    }],
    expectCalls: [{ name: "fixture_read", args: { operation: "list" }, kind: "read" }],
  },
  {
    id: "no-output",
    chatType: "group",
    allowGroupSilence: true,
    steps: [{ incoming: [{ text: "Do not reply." }], responses: [{ text: "NO_REPLY" }], expect: { sends: [], quietMs: 1800 } }],
  },
  {
    id: "direct-silent-continuation",
    steps: [
      {
        incoming: [{ text: "Stay silent for this synthetic direct message." }],
        responses: [{ text: "NO_REPLY" }],
        expect: { sends: [], quietMs: 1800 },
      },
      {
        incoming: [{ text: "Now answer this follow-up." }],
        responses: [{ text: "Visible follow-up answer." }],
        expect: { sends: ["Visible follow-up answer."], promptIncludes: ["Now answer this follow-up."] },
      },
    ],
  },
  {
    id: "model-error",
    steps: [{ incoming: [{ text: "Exercise a model failure." }], responses: [{ error: "Synthetic model failure" }], expect: {
      sends: [["LLM request rejected: Synthetic model failure", "No answer was returned. Ask again if you still need one."]],
    } }],
  },
  reply("fresh-state-reuses-guid", "This run must not inherit the prior replay cursor."),
];
