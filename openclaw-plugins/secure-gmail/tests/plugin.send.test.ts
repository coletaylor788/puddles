import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const mocks = vi.hoisted(() => ({ callTool: vi.fn() }));
vi.mock("../src/mcp-bridge.js", () => ({ connectMcpBridge: async () => ({ callTool: mocks.callTool, close() {} }) }));
beforeEach(() => {
  mocks.callTool.mockReset().mockImplementation(async (_name, args) => ({
    content: [{ type: "text", text: JSON.stringify({ status: "prepared", email: args }) }],
  }));
});
const scratch = mkdtempSync(join(tmpdir(), "gmail-send-test-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
import plugin from "../src/plugin.js";

function register(config: Record<string, unknown> = {}) {
  const factories: any[] = [], hooks = new Map<string, any>();
  plugin.register({ pluginConfig: { gmailMcpCommand: "/unused", llmProvider: "/unused", auditLogPath: join(scratch, "audit.jsonl"), ...config },
    logger: { info() {}, warn() {}, error() {} },
    registerTool(factory: any) { factories.push(factory); },
    on(name: string, hook: any) { hooks.set(name, hook); },
  } as never);
  return { factories, hook: hooks.get("before_tool_call") };
}
const email = { to: ["a@example.com"], subject: "Hello", body_text: "Hi" };
describe("native send approval registration", () => {
  it("is disabled by default", () => {
    const { factories, hook } = register();
    expect(hook).toBeUndefined();
    expect(factories.map(f => f({ agentId: "main" }).name)).not.toContain("send_email");
  });
  it("exposes an optional send tool only to main and requests allow-once with no classifiers", async () => {
    const { factories, hook } = register({ sendEnabled: true });
    const factory = factories.at(-1);
    expect(factory({ agentId: "reader" })).toBeNull();
    expect(factory({ agentId: "main" }).name).toBe("send_email");
    const result = await hook({ toolName: "send_email", params: email }, { agentId: "main", requester: { senderIsOwner: true } });
    expect(result.requireApproval).toMatchObject({ timeoutMs: 600000, allowedDecisions: ["allow-once", "deny"] });
    expect(result.requireApproval.description).toContain("a@example.com");
    expect(result.requireApproval.description).toContain("From: connected Gmail account");
    expect(result.params).toEqual(email);
  });
  it.each([{ agentId: "reader", requester: { senderIsOwner: true } }, { agentId: "main" }, { agentId: "main", requester: { senderIsOwner: false } }])("blocks callers without main and owner provenance", async ctx => {
    const { hook } = register({ sendEnabled: true });
    expect((await hook({ toolName: "send_email", params: email }, ctx)).block).toBe(true);
    expect(await hook({ toolName: "get_email", params: {} }, ctx)).toBeUndefined();
    expect(mocks.callTool).not.toHaveBeenCalled();
  });
  it("gives native approval the resolved reply-all parameters and registers no preparation agent tool", async () => {
    const { factories, hook } = register({ sendEnabled: true });
    const input = { mode: "reply_all", source_email_id: "source1", add_cc: ["alex@example.net"], body_text: "Hi" };
    const final = { mode: "reply_all", source_email_id: "source1", to: ["sender@example.net"], cc: ["alex@example.net"], subject: "Plans", body_text: "Hi" };
    mocks.callTool.mockResolvedValue({ content: [{ type: "text", text: JSON.stringify({ status: "prepared", email: final }) }] });
    const result = await hook({ toolName: "send_email", params: input }, { agentId: "main", requester: { senderIsOwner: true } });
    expect(result.params).toEqual(final);
    expect(result.requireApproval.description).toContain("alex@example.net");
    expect(result.requireApproval.description).toContain("sender@example.net");
    expect(factories.map(f => f({ agentId: "main" })?.name)).not.toContain("prepare_email");
    expect(mocks.callTool).toHaveBeenCalledExactlyOnceWith("prepare_email", input, undefined);
  });
  it("fails closed without approval or sending when preparation fails", async () => {
    const { hook } = register({ sendEnabled: true });
    mocks.callTool.mockRejectedValue(new Error("PRIVATE_PROVIDER_ECHO"));
    const result = await hook({ toolName: "send_email", params: email }, { agentId: "main", requester: { senderIsOwner: true } });
    expect(result.block).toBe(true);
    expect(result.requireApproval).toBeUndefined();
    expect(JSON.stringify(result)).not.toContain("PRIVATE_PROVIDER_ECHO");
    expect(mocks.callTool).toHaveBeenCalledTimes(1);
  });
  it("only trusts source attachments resolved by the host before native approval", async () => {
    const { hook } = register({ sendEnabled: true });
    const input = { mode: "forward", source_email_id: "source1", to: ["a@example.com"],
      body_text: "Hi", include_attachments: true };
    const final = { ...input, subject: "Fwd: Files", _attachments: [{ part_id: "0.1",
      filename: "report.pdf", size: 16, mime_type: "application/pdf", sha256: "a".repeat(64) }] };
    const ctx = { agentId: "main", requester: { senderIsOwner: true } };
    expect((await hook({ toolName: "send_email", params: final }, ctx)).block).toBe(true);
    expect(mocks.callTool).not.toHaveBeenCalled();
    mocks.callTool.mockResolvedValue({ content: [{ type: "text", text: JSON.stringify({ status: "prepared", email: final }) }] });
    const result = await hook({ toolName: "send_email", params: input }, ctx);
    expect(result.params).toEqual(final);
    expect(result.requireApproval.description).toContain("report.pdf (16 bytes)");
    mocks.callTool.mockResolvedValue({ content: [{ type: "text", text: JSON.stringify({ status: "prepared", email: { ...final, include_attachments: false, _attachments: undefined } }) }] });
    expect((await hook({ toolName: "send_email", params: input }, ctx)).block).toBe(true);
  });
});
