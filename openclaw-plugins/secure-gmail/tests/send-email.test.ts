import { afterEach, describe, expect, it, vi } from "vitest";
import { approvalParams, approvalSummary, createSendTool, validateEmail } from "../src/send-email.js";
import { wrapMcpTool } from "../src/wrap-tool.js";

const email = { to: ["new@example.net"], cc: ["copy@example.net"], bcc: ["hidden@example.net"], subject: "Café", body_text: "Hello 世界" };
const receipt = { content: [{ type: "text", text: '{"status":"sent","id":"abc","threadId":"def"}' }] };
const forward = { ...email, mode: "forward", source_email_id: "source1", include_attachments: true,
  _attachments: [{ part_id: "0.1", filename: "report.pdf", mime_type: "application/pdf", size: 16, sha256: "a".repeat(64) }] };
const setup = () => {
  const bridge = { callTool: vi.fn(async () => receipt) };
  const tool = createSendTool({ bridge });
  return { tool, bridge };
};
afterEach(() => vi.restoreAllMocks());

describe("approved Gmail execution", () => {
  it("sends the exact approved source attachment descriptors", async () => {
    const { tool, bridge } = setup();
    expect((await tool.execute("files", forward)).details.status).toBe("sent");
    expect(bridge.callTool).toHaveBeenCalledExactlyOnceWith("send_email", forward, undefined);
  });
  it.each([
    { ...email, include_attachments: true }, { ...email, include_attachments: "true" },
    { ...email, include_attachments: null }, { ...forward, _attachments: undefined },
    { ...forward, include_attachments: false }, { ...forward, _attachments: [{ ...forward._attachments[0], filename: "x\ny" }] },
    { ...forward, _attachments: [{ ...forward._attachments[0], size: 11 * 1024 * 1024 }] },
  ])("rejects invalid attachment inputs without dispatch", async input => {
    const { tool, bridge } = setup();
    expect((await tool.execute("files", input)).details.status).toBe("blocked");
    expect(bridge.callTool).not.toHaveBeenCalled();
  });
  it("sends the exact approved arguments once without contact lookup", async () => {
    const { tool, bridge } = setup();
    const output = await tool.execute("call", email);
    expect(output.details).toMatchObject({ status: "sent", id: "abc" });
    expect(output.details).toHaveProperty("content", output.content);
    expect(bridge.callTool).toHaveBeenCalledExactlyOnceWith("send_email", email, undefined);
  });
  it.each([
    { ...email, to: [] }, { ...email, to: ["Name <a@example.com>"] },
    { ...email, to: ["a@example.com\r\nBcc: x@example.com"] },
    { ...email, subject: "hello\r\nBcc: x@example.com" },
    { ...email, raw: "MIME" }, { ...email, approved: true },
    { ...email, from: "alias@example.net" },
    { ...email, body_text: "界".repeat(40000) }, { ...email, bcc: "x@example.com" },
  ])("rejects invalid input before sending", async (args) => {
    const { tool, bridge } = setup();
    expect((await tool.execute("call", args)).details).toMatchObject({ status: "blocked" });
    expect(bridge.callTool).not.toHaveBeenCalled();
  });
  it.each([
    "My treatment plan is fixture medication 10 mg daily.",
    "My account balance is $1234 and annual income is $56789.",
    "The test-only password is fixture-password-123.",
  ])("sends owner-approved content without classification: %s", async (body_text) => {
    const { tool, bridge } = setup();
    const args = { ...email, body_text };
    expect((await tool.execute("call", args)).details).toMatchObject({ status: "sent" });
    expect(bridge.callTool).toHaveBeenCalledExactlyOnceWith("send_email", args, undefined);
  });
  it("does not send if already cancelled", async () => {
    const abort = new AbortController();
    abort.abort();
    const { tool, bridge } = setup();
    expect((await tool.execute("call", email, abort.signal)).details).toMatchObject({ status: "cancelled" });
    expect(bridge.callTool).not.toHaveBeenCalled();
  });
  it("clears consumed edits through native merge and strips them before dispatch", async () => {
    const { tool, bridge } = setup();
    const prepared = { ...email, mode: "reply_all", source_email_id: "source1" };
    const nativeMerged = { ...prepared, add_cc: ["alex@example.net"], ...approvalParams(prepared) };
    expect((await tool.execute("call", nativeMerged)).details).toMatchObject({ status: "sent" });
    expect(bridge.callTool).toHaveBeenCalledExactlyOnceWith("send_email", prepared, undefined);
  });
  it("refuses an unresolved reply without dispatch", async () => {
    const { tool, bridge } = setup();
    const input = { ...email, mode: "reply_all", source_email_id: "source1", add_cc: ["alex@example.net"] };
    expect((await tool.execute("call", input)).details).toMatchObject({ status: "blocked" });
    expect(bridge.callTool).not.toHaveBeenCalled();
  });
  it("returns unknown without retries or raw provider data after an ambiguous call", async () => {
    const { tool, bridge } = setup();
    bridge.callTool.mockRejectedValue(new Error("PRIVATE_EMAIL_ECHO"));
    const output = await tool.execute("call", email);
    expect(output.details).toMatchObject({ status: "unknown" });
    expect(output.details).toHaveProperty("content", output.content);
    expect(JSON.stringify(output.details)).toContain("Do not retry automatically");
    expect(bridge.callTool).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(output)).not.toContain("PRIVATE_EMAIL_ECHO");
  });
  it("does not retain the original when ingress modifies a result", async () => {
    const tool = wrapMcpTool({ name: "read", inputSchema: { type: "object" } },
      { callTool: async () => ({ content: [{ type: "text", text: "PRIVATE_RAW" }] }) },
      { ingress: [{ name: "redactor", check: async () => ({ action: "modify", content: "safe" }) }] });
    expect(JSON.stringify(await tool.execute("call", {}))).not.toContain("PRIVATE_RAW");
  });
});

describe("approval summary", () => {
  it("shows every approved file name and size", () => {
    expect(approvalSummary(forward)).toContain("Attachments: report.pdf (16 bytes)");
    expect(approvalSummary({ ...forward, _attachments: [] })).toContain("Attachments: none");
  });
  it("rejects a summary that would hide an attachment", () => {
    expect(() => approvalSummary({ ...forward, _attachments: Array.from({ length: 10 }, (_, i) =>
      ({ ...forward._attachments[0], part_id: `0.${i}`, filename: "x".repeat(100) })) })).toThrow();
  });
  it("shows all destinations and bounds the body preview", () => {
    const summary = approvalSummary({ ...email, body_text: "x".repeat(1000) });
    for (const address of [...email.to, ...email.cc, ...email.bcc]) expect(summary).toContain(address);
    expect(summary.length).toBeLessThanOrEqual(512);
    expect(summary.endsWith("…")).toBe(true);
  });
  it("rejects a summary that would hide destinations", () => {
    expect(() => approvalSummary({ ...email, to: Array(20).fill("long-mailbox@example.net") })).toThrow();
  });
  it("does not classify or reject content as part of review", () => {
    expect(approvalSummary({ ...email, body_text: "A secret for review" })).toContain("A secret for review");
  });
  it("validates ordinary unicode mail", () => expect(validateEmail(email)).toEqual(email));
});
