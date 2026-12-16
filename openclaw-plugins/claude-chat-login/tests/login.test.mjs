import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough, Writable } from "node:stream";
import { randomBytes } from "node:crypto";
import { userInfo } from "node:os";
import { createLogin } from "../login.mjs";
import { register } from "../index.mjs";

function createFixture(timeoutMs) {
  const state = randomBytes(32).toString("base64url");
  const code = randomBytes(32).toString("base64url") + "#" + state;
  const link = new URL("https://claude.com/cai/oauth/authorize");
  link.search = new URLSearchParams({ client_id: "9d1c250a-e61b-44d9-88ed-5944d1962f5e",
    redirect_uri: "https://platform.claude.com/oauth/code/callback", response_type: "code",
    code_challenge_method: "S256", code_challenge: randomBytes(32).toString("base64url"), state });
  const children = [], inputs = [];
  const login = createLogin({ executable: "/recording/claude", configDir: "/recording/profile", timeoutMs,
    launch(path, args, opts) {
      assert.equal(path, "/recording/claude");
      assert.deepEqual(args, ["auth", "login", "--claudeai"]);
      assert.equal(opts.env.CLAUDE_CONFIG_DIR, opts.cwd);
      assert.equal(opts.env.CLAUDE_SECURESTORAGE_CONFIG_DIR, opts.cwd);
      assert.equal(opts.env.USER, userInfo().username);
      const child = new EventEmitter();
      child.stdout = new PassThrough();
      child.stdin = new Writable({ write(chunk, _, next) { inputs.push(chunk.toString()); next(); } });
      child.kill = () => { child.emit("close", null); };
      children.push(child);
      return child;
    } });
  function publish(url = link.href) {
    const out = children.at(-1).stdout;
    const line = "If the browser didn't open, visit: \x1b]8;;" + url + "\x07" + url + "\x1b]8;;\x07\n";
    out.write(line.slice(0, 51));
    out.write(line.slice(51));
  }
  return { login, children, inputs, publish, link, code };
}

test("complete one code on the original child and consume the attempt", async () => {
  const f = createFixture();
  const ready = f.login.start("owner-dm");
  assert.match(await f.login.start("owner-dm"), /already/);
  f.publish();
  assert.ok((await ready).includes(f.link.href));
  assert.match(await f.login.submit("another-dm", f.code), /no waiting/);
  assert.match(await f.login.submit("owner-dm", f.code + "x"), /does not match/);
  assert.deepEqual(f.inputs, []);
  const done = f.login.submit("owner-dm", "code: " + f.code);
  assert.match(await f.login.submit("owner-dm", f.code), /no waiting/);
  f.children[0].emit("close", 0);
  assert.match(await done, /completed/);
  assert.deepEqual(f.inputs, [f.code + "\n"]);
  assert.match(await f.login.submit("owner-dm", f.code), /no waiting/);
});

test("reject an unexpected provider link and close expired or stopped attempts", async () => {
  const f = createFixture(50);
  let ready = f.login.start("owner");
  f.publish(f.link.href.replace("https://claude.com", "https://example.invalid"));
  assert.match(await ready, /did not finish/);
  ready = f.login.start("owner"); f.publish(); await ready;
  await new Promise(resolve => setTimeout(resolve, 65));
  assert.match(await f.login.submit("owner", f.code), /no waiting/);
  ready = f.login.start("owner"); f.login.stop();
  assert.match(await ready, /did not finish/);
});

test("deny untrusted senders, groups and other channels before launching a process", async () => {
  const commands = [];
  register({ registerCommand: def => commands.push(def), registerService() {} });
  for (const command of commands) {
    assert.deepEqual(command.requiredScopes, ["operator.admin"]);
    const ctx = { channel:"imessage", senderId:"owner", from:"imessage:owner", to:"chat_id:1",
      sessionKey:"agent:main:imessage:direct:owner", accountId:"default", isAuthorizedSender:true,
      senderIsOwner:true, assertOwnerCurrent(){}, config:{ commands:{ownerAllowFrom:["owner"]} } };
    for (const imessage of [
      { service: "imessage" },
      { service: "sms", accounts: { default: {} } },
      { service: "auto", accounts: { DEFAULT: { service: "imessage" } } },
    ]) {
      const config = { ...ctx.config, channels: { imessage } };
      assert.match((await command.handler({ ...ctx, config })).text, /requires the owner's private/);
    }
    if (command.name === "claude-login") {
      const imessage = { service: "imessage", accounts: { default: { service: "auto" } } };
      const config = { ...ctx.config, channels: { imessage } };
      assert.match((await command.handler({ ...ctx, config, args: "extra" })).text, /by itself/);
    }
    for (const change of [{ isAuthorizedSender:false }, { senderIsOwner:false }, { from:"imessage:group:1" }, { from:"sms:owner" }, { from:"auto:owner" },
      { channel:"webchat" }, { from:"imessage:other" }, { config:{commands:{ownerAllowFrom:["*"]}} }]) {
      assert.match((await command.handler({...ctx,...change})).text, /requires the owner's private/);
    }
  }
});
