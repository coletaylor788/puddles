import { spawn } from "node:child_process";
import { userInfo } from "node:os";
import { isAbsolute } from "node:path";

const failed = "Claude sign-in did not finish. Send /claude-login to try again.";
const noAttempt = "There is no waiting sign-in in this conversation. Send /claude-login to start.";
const providerClient = "9d1c250a-e61b-44d9-88ed-5944d1962f5e";

function authorizationLink(output) {
  // The CLI prints both OSC 8 hyperlinks and plain URLs. Parse a complete line.
  const plain = output.replace(/\x1b\]8;;[^\x07\x1b]*(?:\x07|\x1b\\)/g, "");
  const match = /visit:\s*(https:\/\/[^\s\x00-\x1f]+)[\r\n]/i.exec(plain);
  if (!match) return;
  const url = new URL(match[1]);
  const query = url.searchParams;
  if (url.origin !== "https://claude.com" || url.pathname !== "/cai/oauth/authorize" ||
      url.username || url.password || url.hash || [...query.keys()].some(key => query.getAll(key).length !== 1) ||
      query.get("client_id") !== providerClient || query.get("response_type") !== "code" ||
      query.get("redirect_uri") !== "https://platform.claude.com/oauth/code/callback" ||
      query.get("code_challenge_method") !== "S256" || !/^[\w-]{43}$/.test(query.get("code_challenge") ?? "") ||
      !/^[\w-]{16,128}$/.test(query.get("state") ?? "")) throw new Error("Unexpected Claude sign-in link");
  return { href: url.href, state: query.get("state") };
}

export function createLogin({ executable, configDir, timeoutMs = 5 * 60_000, launch = spawn }) {
  if (!isAbsolute(executable) || !isAbsolute(configDir)) throw new Error("Claude login needs absolute environment bindings");
  let pending;
  function stop() {
    if (pending) {
      pending.aborted = true;
      pending.child.kill("SIGKILL");
    }
  }
  async function start(owner) {
    if (pending) return "A Claude sign-in is already in progress. Finish it or wait for it to expire.";
    const ready = Promise.withResolvers();
    const done = Promise.withResolvers();
    // Inherit only the host identity, executable search path and locale. In particular,
    // a token from the Gateway environment must never substitute for this profile.
    const env = {
      HOME: process.env.HOME,
      USER: userInfo().username,
      PATH: process.env.PATH,
      LANG: "en_US.UTF-8",
      CLAUDE_CONFIG_DIR: configDir,
      CLAUDE_SECURESTORAGE_CONFIG_DIR: configDir,
      BROWSER: "/usr/bin/true",
      DISABLE_AUTOUPDATER: "1",
    };
    let child;
    try {
      child = launch(executable, ["auth", "login", "--claudeai"], { env, cwd: configDir, stdio: ["pipe", "pipe", "ignore"] });
    } catch { return failed; }
    const attempt = { owner, child, done: done.promise, submitted: false, aborted: false };
    pending = attempt;
    const linkTimer = setTimeout(stop, Math.min(15_000, timeoutMs)).unref();
    const expiry = setTimeout(stop, timeoutMs).unref();
    let output = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", chunk => {
      if (attempt.state || attempt.aborted) return;
      output += chunk;
      try {
        if (output.length > 32_768) throw new Error("Unexpected CLI output");
        const link = authorizationLink(output);
        if (!link) return;
        attempt.state = link.state;
        output = "";
        clearTimeout(linkTimer);
        ready.resolve("Open this Claude sign-in link, then send /claude-code followed by a space and the full code in this chat.\n" + link.href);
      } catch { stop(); }
    });
    child.stdin.on("error", () => { if (pending === attempt) stop(); });
    function close(success) {
      clearTimeout(linkTimer);
      clearTimeout(expiry);
      if (pending === attempt) pending = undefined;
      ready.resolve(failed);
      done.resolve(success && !attempt.aborted && attempt.submitted ? "Claude Code sign-in completed." : failed);
    }
    child.once("error", () => close(false));
    child.once("close", code => close(code === 0));
    return ready.promise;
  }
  async function submit(owner, input) {
    const attempt = pending;
    if (!attempt || attempt.owner !== owner || !attempt.state || attempt.aborted || attempt.submitted) return noAttempt;
    const match = /^(?:code:\s*)?([A-Za-z0-9_-]{16,512})#([A-Za-z0-9_-]{16,128})$/i.exec(input.trim());
    if (!match || match[2] !== attempt.state) return "That code does not match the waiting sign-in. Copy the full code from Claude.";
    attempt.submitted = true;
    attempt.child.stdin.end(match[1] + "#" + match[2] + "\n");
    return attempt.done;
  }
  return { start, submit, stop };
}
