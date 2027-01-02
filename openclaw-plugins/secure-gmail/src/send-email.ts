import type { AnyAgentTool } from "openclaw/plugin-sdk/core";
import type { McpCaller } from "./wrap-tool.js";
import { extractText } from "./wrap-tool.js";

export const SEND_NAME = "send_email";
export const SEND_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    mode: { type: "string", enum: ["new", "reply", "reply_all", "forward"], description: "Message operation. Defaults to new." },
    source_email_id: { type: "string", pattern: "^[A-Za-z0-9_-]{1,128}$", description: "Source message for reply, reply_all, or forward." },
    to: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 20 },
    cc: { type: "array", items: { type: "string" }, maxItems: 20 },
    bcc: { type: "array", items: { type: "string" }, maxItems: 20 },
    subject: { type: "string", maxLength: 200 },
    body_text: { type: "string", maxLength: 100000 },
    include_attachments: { type: "boolean", default: false, description: "Forward source attachments. Only for forward mode." },
    _attachments: { type: "array", maxItems: 10, readOnly: true,
      description: "Filled by trusted Gmail preparation. Do not supply this field.",
      items: { type: "object", additionalProperties: false,
        required: ["part_id", "filename", "mime_type", "size", "sha256"],
        properties: { part_id: { type: "string", pattern: "^0(?:\\.[0-9]+){0,30}$" },
          filename: { type: "string", minLength: 1, maxLength: 128 },
          mime_type: { type: "string", pattern: "^[A-Za-z0-9!#$&^_.+-]+/[A-Za-z0-9!#$&^_.+-]+$" },
          size: { type: "integer", minimum: 0, maximum: 10485760 },
          sha256: { type: "string", pattern: "^[a-f0-9]{64}$" } } } },
    add_to: { type: "array", items: { type: "string" }, maxItems: 20 },
    add_cc: { type: "array", items: { type: "string" }, maxItems: 20 },
    add_bcc: { type: "array", items: { type: "string" }, maxItems: 20 },
    remove_recipients: { type: "array", items: { type: "string" }, maxItems: 60 },
  },
  required: ["body_text"],
} as const;

const ADDRESS = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/;
const HEADER_CONTROL = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u;
export function validMailbox(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 254 || !ADDRESS.test(value)) return false;
  const [local, domain] = value.split("@");
  return local.length <= 64 && domain.split(".").every((label) => label.length <= 63);
}

const EDITS = ["add_to", "add_cc", "add_bcc", "remove_recipients"];

export function validateEmail(value: unknown, resolved = true): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid email input.");
  const args = Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined));
  if (Object.keys(args).some((key) => !Object.hasOwn(SEND_SCHEMA.properties, key) && key !== "_attachments")) throw new Error("Unsupported email field.");
  const mode = args.mode ?? "new";
  if (!["new", "reply", "reply_all", "forward"].includes(mode as string)) throw new Error("Invalid email mode.");
  const include = args.include_attachments === undefined ? false : args.include_attachments;
  if (typeof include !== "boolean" || (include && mode !== "forward")) throw new Error("Invalid attachment option.");
  if (Object.hasOwn(args, "_attachments") && (!resolved || !include)) throw new Error("Unexpected attachment manifest.");
  if (resolved && include) validateAttachments(args._attachments);
  if (mode === "new" ? args.source_email_id !== undefined :
    typeof args.source_email_id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(args.source_email_id)) throw new Error("Invalid source email.");
  if (resolved && EDITS.some(key => Object.hasOwn(args, key))) throw new Error("Unresolved recipient edits.");
  for (const key of ["to", "cc", "bcc", ...EDITS]) {
    const list = args[key];
    const required = key === "to" && (resolved || mode === "new" || mode === "forward");
    if (!required && list === undefined) continue;
    if (!Array.isArray(list) || list.length > (key === "remove_recipients" ? 60 : 20) || (key === "to" && !list.length) || !list.every(validMailbox)) {
      throw new Error("Recipients must be explicit mailbox addresses.");
    }
  }
  if ((args.subject !== undefined || resolved || mode === "new") &&
    (typeof args.subject !== "string" || args.subject.length > 200 || (HEADER_CONTROL.test(args.subject) || /[\ud800-\udfff]/u.test(args.subject)))) {
    throw new Error("Invalid email subject.");
  }
  if (typeof args.body_text !== "string" || Buffer.byteLength(args.body_text, "utf8") > 100000 || (args.body_text.includes("\0") || /[\ud800-\udfff]/u.test(args.body_text))) {
    throw new Error("Invalid plain-text body.");
  }
  return args;
}

/** Host-only reads resolve the message before OpenClaw freezes its native approval. */
export async function prepareEmail(input: unknown, bridge: McpCaller): Promise<Record<string, unknown>> {
  const args = validateEmail(input, false);
  const raw = await bridge.callTool("prepare_email", args);
  const receipt = JSON.parse(extractText(raw));
  if (raw.isError || receipt.status !== "prepared") throw new Error("Email preparation failed.");
  const email = validateEmail(receipt.email);
  if ((email.mode ?? "new") !== (args.mode ?? "new") || email.source_email_id !== args.source_email_id ||
      (email.include_attachments ?? false) !== (args.include_attachments ?? false) ||
      (args.mode !== "forward" && email.body_text !== args.body_text)) throw new Error("Invalid prepared email.");
  return email;
}

type Attachment = { part_id: string; filename: string; mime_type: string; size: number; sha256: string };
function validateAttachments(value: unknown): asserts value is Attachment[] {
  if (!Array.isArray(value) || value.length > 10) throw new Error("Invalid attachment manifest.");
  const seen = new Set<string>();
  let total = 0;
  for (const file of value) {
    if (!file || typeof file !== "object" || Array.isArray(file) ||
        Object.keys(file).sort().join(",") !== "filename,mime_type,part_id,sha256,size" ||
        typeof file.part_id !== "string" || !/^0(?:\.[0-9]+){0,30}$/.test(file.part_id) || seen.has(file.part_id) ||
        typeof file.filename !== "string" || !file.filename.length || Array.from(file.filename).length > 128 ||
        HEADER_CONTROL.test(file.filename) || /[\\/\ud800-\udfff]/u.test(file.filename) ||
        typeof file.mime_type !== "string" || !/^[A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+$/.test(file.mime_type) ||
        !Number.isSafeInteger(file.size) || file.size < 0 ||
        typeof file.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(file.sha256)) throw new Error("Invalid attachment descriptor.");
    seen.add(file.part_id); total += file.size;
  }
  if (total > 10 * 1024 * 1024) throw new Error("Forward attachments too large.");
}

/** Native overrides merge with the original call. Clear consumed edits explicitly. */
export function approvalParams(email: Record<string, unknown>): Record<string, unknown> {
  return { ...email, ...Object.fromEntries(EDITS.map(key => [key, undefined])) };
}

/** Display only. Gmail validation happens after approval. */
export function approvalSummary(args: Record<string, unknown>): string {
  const display = (text: string) => text.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
  const lines = ["From: connected Gmail account"];
  for (const [key, label] of [["to", "To"], ["cc", "Cc"], ["bcc", "Bcc"]]) {
    const list = args[key];
    if (list === undefined && key !== "to") continue;
    if (!Array.isArray(list) || list.some((item) => typeof item !== "string")) throw new Error("Cannot display recipients.");
    lines.push(`${label}: ${list.map((item) => display(item as string)).join(", ")}`);
  }
  if (typeof args.subject !== "string" || typeof args.body_text !== "string") throw new Error("Cannot display email summary.");
  const envelope = lines.join("\n");
  const subject = `\nSubject: ${display(args.subject)}`;
  let attachments = "";
  if (args.include_attachments) {
    validateAttachments(args._attachments);
    attachments = `\nAttachments: ${args._attachments.length ? args._attachments.map(file => `${display(file.filename)} (${file.size} bytes)`).join(", ") : "none"}`;
  }
  // Never hide a destination or silently truncate the subject.
  if (envelope.length + subject.length + attachments.length > 470) throw new Error("Email envelope is too large for the approval summary.");
  const head = envelope + subject + attachments + "\nBody preview: ";
  const body = display(args.body_text);
  const remaining = 512 - head.length;
  return head + (body.length > remaining ? body.slice(0, remaining - 1) + "…" : body);
}

function result(status: string, message: string, receipt: Record<string, string> = {}) {
  const content = [{ type: "text" as const, text: JSON.stringify({ status, message, ...receipt }) }];
  return {
    content,
    details: { source: "secure-gmail", status, ...receipt, content },
  };
}

export function createSendTool(options: {
  bridge: McpCaller;
}): AnyAgentTool {
  return {
    name: SEND_NAME,
    label: "Send email",
    description: "Send new plain-text mail, reply, reply_all, or forward after native owner approval. Replies and forwards require source_email_id. Reply defaults respect Reply-To and exclude self; Bcc is never inherited. To/Cc/Bcc replace defaults; add_to/add_cc/add_bcc and remove_recipients edit them. Replies retain the source subject. Forwards quote source text; include_attachments defaults to false. Set true to forward all source files (at most 10 files and 10 MiB total); their names and sizes appear in approval. No local file uploads. Never automatically retry an unknown send outcome.",
    parameters: SEND_SCHEMA as never,
    async execute(_id, input, signal) {
      let args: Record<string, unknown>;
      try { args = validateEmail(input); } catch { return result("blocked", "Invalid email input. No email sent."); }
      if (signal?.aborted) return result("cancelled", "No email sent.");
      // No retry here: a bridge failure can occur after Gmail accepted the message.
      try {
        const raw = await options.bridge.callTool(SEND_NAME, args, signal);
        const receipt = JSON.parse(extractText(raw)) as Record<string, unknown>;
        if (!raw.isError && receipt.status === "sent" && typeof receipt.id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(receipt.id) && typeof receipt.threadId === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(receipt.threadId)) {
          return result("sent", "Gmail accepted the email.", { id: receipt.id, threadId: receipt.threadId });
        }
        if (receipt.status === "failed_before_send") return result("failed_before_send", "Gmail setup or validation failed. No email sent.");
      } catch { /* Provider text is untrusted and may echo the email. */ }
      return result("unknown", "Send outcome is unknown. Do not retry automatically; reconcile with Gmail first.");
    },
  } as AnyAgentTool;
}
