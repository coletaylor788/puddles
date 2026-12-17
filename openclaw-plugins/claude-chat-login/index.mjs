import { createAccountListHelpers } from "openclaw/plugin-sdk/account-helpers";
import { createLogin } from "./login.mjs";

const accounts = createAccountListHelpers("imessage");

function ownerConversation(ctx) {
  // The iMessage adapter sets From to the service-qualified sender for a DM
  // and to imessage:group:<id> in groups. To identifies the actual reply target.
  if (!ctx.isAuthorizedSender || ctx.senderIsOwner !== true || ctx.channel !== "imessage" ||
      !ctx.accountId || !ctx.senderId || !ctx.sessionKey || !ctx.to || typeof ctx.assertOwnerCurrent !== "function") return;
  // A forced service setting overrides the observed chat GUID, including on SMS.
  const { service } = accounts.resolveAccountConfig(ctx.config, ctx.accountId);
  if (service !== undefined && service !== "auto") return;
  const direct = /^imessage:(.+)$/i.exec(ctx.from ?? "");
  if (!direct || direct[1] !== ctx.senderId) return;
  const owners = ctx.config.commands?.ownerAllowFrom ?? [];
  if (!owners.includes(ctx.senderId) && !owners.includes(ctx.from)) return;
  ctx.assertOwnerCurrent();
  return JSON.stringify([ctx.channel, ctx.accountId, ctx.senderId, ctx.from, ctx.to, ctx.sessionKey, ctx.messageThreadId]);
}

export function register(api) {
  let login;
  for (const [name, description] of [
    ["claude-login", "Start Claude Code sign-in in your private iMessage."],
    ["claude-code", "Finish the pending Claude Code sign-in."],
  ]) {
    api.registerCommand({ name, description, requireAuth: true, requiredScopes: ["operator.admin"], acceptsArgs: true,
      async handler(ctx) {
        const owner = ownerConversation(ctx);
        if (!owner) return { text: "Claude sign-in requires the owner's private iMessage conversation." };
        if (name === "claude-login" && ctx.args?.trim()) return { text: "Send /claude-login by itself to start." };
        login ??= createLogin({ executable: api.pluginConfig.executable,
          configDir: ctx.config.plugins.entries.anthropic.config.cliConfigDir });
        const text = name === "claude-login" ? await login.start(owner) : await login.submit(owner, ctx.args ?? "");
        return { text };
      },
    });
  }
  api.registerService({ id: "claude-chat-login", start() {}, stop() { login?.stop(); } });
}

export default { id: "claude-chat-login", name: "Claude chat login", register };
