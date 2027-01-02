import { createInterface } from "node:readline";
import { appendFileSync } from "node:fs";
const record = process.argv[2];
for await (const line of createInterface({ input: process.stdin })) {
  const request = JSON.parse(line);
  if (request.id === undefined) continue;
  let result;
  if (request.method === "initialize") result = { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "recording-gmail", version: "1" } };
  else if (request.method === "tools/call" && request.params.name === "prepare_email") {
    if (process.env.GMAIL_MCP_ENABLE_SEND !== "1") throw new Error("Missing explicit fixture enablement");
    const args = request.params.arguments;
    const email = { ...args };
    if (args.mode && args.mode !== "new") {
      if (args.source_email_id !== "source1") result = { content: [{ type: "text", text: '{"status":"failed_before_send"}' }] };
      else {
        const defaults = args.mode === "reply_all" ? ["reply@example.net", "other@example.net"] : ["reply@example.net"];
        const removed = new Set(args.remove_recipients ?? []), seen = new Set();
        for (const key of ["to", "cc", "bcc"]) {
          email[key] = [...(args[key] ?? (key === "to" ? defaults : [])), ...(args[`add_${key}`] ?? [])]
            .filter(value => { if (removed.has(value) || seen.has(value)) return false; seen.add(value); return true; });
          delete email[`add_${key}`];
        }
        delete email.remove_recipients;
        email.subject ??= args.mode === "forward" ? "Fwd: Plans" : "Plans";
        if (args.mode === "forward") email.body_text += "\n\nForwarded fixture content";
        if (args.mode === "forward" && args.include_attachments === true) email._attachments = [{
          part_id: "0.1", filename: "fixture.pdf", mime_type: "application/pdf", size: 16, sha256: "a".repeat(64),
        }];
      }
    }
    result ??= { content: [{ type: "text", text: JSON.stringify({ status: "prepared", email }) }] };
  }
  else if (request.method === "tools/call" && request.params.name === "send_email") {
    if (process.env.GMAIL_MCP_ENABLE_SEND !== "1") throw new Error("Missing explicit fixture enablement");
    appendFileSync(record, JSON.stringify(request.params) + "\n");
    result = { content: [{ type: "text", text: JSON.stringify({ status: "sent", id: "fixture-id", threadId: "fixture-thread" }) }] };
  } else throw new Error("Unrecorded MCP operation: " + request.method);
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: request.id, result }) + "\n");
}
