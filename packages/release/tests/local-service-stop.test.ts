import { afterEach, describe, expect, it } from "vitest";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { capturePredecessorProcessIdentity } from "../src/predecessor-process-groups.mjs";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

describe("installed local service stop entrypoint", () => {
  it("omits an exited descendant group only after a fresh snapshot proves it empty", () => {
    const root = { pid: 40, parentPid: 1, processGroupId: 40 };
    const descendant = { pid: 50, parentPid: 40, processGroupId: 50 };
    let snapshots = 0;
    const captured = capturePredecessorProcessIdentity(40, {
      startTimeOf: (pid: number) => pid === 40 ? 100 : null,
      processRows: () => ++snapshots === 1 ? [root, descendant] : [root],
    });
    expect(snapshots).toBe(2);
    expect(captured.processGroups).toEqual([{ pid: 40, startTime: 100 }]);
  });

  it("refuses an unidentified group while any member survives its leader", () => {
    const root = { pid: 40, parentPid: 1, processGroupId: 40 };
    const descendant = { pid: 50, parentPid: 40, processGroupId: 50 };
    let snapshots = 0;
    expect(() => capturePredecessorProcessIdentity(40, {
      startTimeOf: (pid: number) => pid === 40 ? 100 : null,
      processRows: () => ++snapshots === 1 ? [root, descendant]
        : [root, { pid: 51, parentPid: 1, processGroupId: 50 }],
    })).toThrow("Cannot establish gateway process group identity");
    expect(snapshots).toBe(2);
  });
  function fixture({ identityHelper = true, joinHelper = true } = {}) {
    const runtime = mkdtempSync(join(tmpdir(), "installed-service-stop-"));
    roots.push(runtime);
    writeFileSync(join(runtime, "package.json"), JSON.stringify({
      name: "openclaw", type: "module", exports: { "./plugin-sdk/process-runtime": "./api.mjs" },
    }));
    const output = join(runtime, "joined.json");
    writeFileSync(join(runtime, "api.mjs"), `
      import fs from "node:fs/promises";
      ${identityHelper ? "export const requireServiceProcessIdentity = pid => ({pid,startTime:100});" : ""}
      ${joinHelper ? `export async function stopGatewayAndJoinLocalServices(stateDir,owner,timeoutMs) {
        await new Promise(resolve=>setTimeout(resolve,10));
        await fs.writeFile(${JSON.stringify(output)},JSON.stringify({stateDir,owner,timeoutMs}));
      }` : ""}
    `);
    const run = (...args: string[]) => spawnSync(process.execPath,
      [resolve(import.meta.dirname, "../bin/openclaw-service-stop.mjs"), ...args],
      { encoding: "utf8" });
    return { runtime, output, run };
  }

  it("captures a generation and awaits the installed SDK join", () => {
    const f = fixture();
    const captured = f.run("capture", f.runtime, "42");
    expect(captured.status, captured.stderr).toBe(0);
    expect(JSON.parse(captured.stdout)).toEqual({ pid: 42, startTime: 100 });
    const joined = f.run("join", f.runtime, f.runtime, captured.stdout);
    expect(joined.status, joined.stderr).toBe(0);
    expect(JSON.parse(readFileSync(f.output, "utf8"))).toEqual({
      stateDir: f.runtime, owner: { pid: 42, startTime: 100 }, timeoutMs: 30_000,
    });
  });

  it.runIf(process.platform === "darwin" || process.platform === "linux")(
    "captures and joins the predecessor gateway process group without SDK lifecycle helpers",
    async () => {
      const f = fixture({ identityHelper: false, joinHelper: false });
      const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30_000)"], {
        detached: true, stdio: "ignore",
      });
      try {
        expect(child.pid).toBeTypeOf("number");
        const captured = f.run("capture", f.runtime, String(child.pid));
        expect(captured.status, captured.stderr).toBe(0);
        const owner = JSON.parse(captured.stdout);
        expect(owner.pid).toBe(child.pid);
        expect(owner.schema).toBe("puddles.openclaw-predecessor-process-groups/v1");
        expect(owner.processGroups).toHaveLength(1);
        expect(owner.processGroups[0].pid).toBe(child.pid);
        if (process.platform === "darwin") {
          const startedAt = execFileSync("/bin/ps", ["-o", "lstart=", "-p", String(child.pid)], {
            encoding: "utf8", env: { LC_ALL: "C", TZ: "UTC" },
          }).trim();
          expect(owner.startTime).toBe(Math.floor(Date.parse(`${startedAt} UTC`) / 1000));
        } else {
          const stat = readFileSync(`/proc/${child.pid}/stat`, "utf8");
          expect(owner.startTime).toBe(Number(stat.slice(stat.lastIndexOf(")") + 1).trimStart().split(/\s+/)[19]));
        }
        const reused = f.run("join", f.runtime, f.runtime, JSON.stringify({
          ...owner, startTime: owner.startTime + 1,
          processGroups: owner.processGroups.map((group: { pid: number; startTime: number }) =>
            ({ ...group, startTime: group.startTime + 1 })),
        }));
        expect(reused.status).not.toBe(0);
        expect(reused.stderr).toContain("Predecessor gateway process group identity changed");
        expect(() => process.kill(child.pid!, 0)).not.toThrow();
        child.kill("SIGTERM");
        await once(child, "exit");
        const joined = f.run("join", f.runtime, f.runtime, captured.stdout);
        expect(joined.status, joined.stderr).toBe(0);
      } finally {
        if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      }
    },
  );

  it.runIf(process.platform === "darwin")("refuses a foreign listener and matches only the configured router after gateway loss", async () => {
    const f = fixture({ identityHelper: false, joinHelper: false });
    const dir = join(f.runtime, "tools/llama.cpp");
    mkdirSync(join(dir, "runtime"), { recursive: true });
    const command = join(dir, "runtime/llama-server"), preset = join(dir, "models.ini");
    writeFileSync(command, "test fixture");
    writeFileSync(preset, "");
    const other = createServer();
    other.listen(0, "127.0.0.1");
    await once(other, "listening");
    try {
      const address = other.address();
      if (!address || typeof address === "string") throw new Error("Missing fixture port");
      const args = ["--host", "127.0.0.1", "--port", String(address.port), "--models-preset", preset];
      writeFileSync(join(f.runtime, "openclaw.json"), JSON.stringify({ models: { providers: { "llama-cpp": {
        localService: { command, args, cwd: f.runtime, healthUrl: `http://127.0.0.1:${address.port}/health` },
      } } } }));
      writeFileSync(join(f.runtime, "api.mjs"), `
        import assert from "node:assert/strict";
        export async function reapOrphanedProcesses({command, cwd, matchesArguments}) {
          const args = ${JSON.stringify(args)};
          assert.equal(cwd, ${JSON.stringify(f.runtime)});
          assert.equal(matchesArguments([command, ...args]), true);
          assert.equal(matchesArguments([command, ...args.slice(0,-1), "/other/models.ini"]), false);
        }
      `);
      const result = f.run("join", f.runtime, f.runtime, "null");
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain("EADDRINUSE");
      expect(other.listening).toBe(true);
    } finally { await new Promise<void>(done => other.close(() => done())); }
    rmSync(command); rmSync(preset);
    const stopped = f.run("join", f.runtime, f.runtime, "null");
    expect(stopped.status, stopped.stderr).toBe(0);
  });

  it("refuses an incomplete installed lifecycle API before shutdown", () => {
    const f = fixture({ identityHelper: true, joinHelper: false });
    const result = f.run("capture", f.runtime, String(process.pid));
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("Installed runtime has an incomplete stopped service API");
  });

  it("rejects malformed predecessor group ownership", () => {
    const f = fixture({ identityHelper: false, joinHelper: false });
    const result = f.run("join", f.runtime, f.runtime, JSON.stringify({
      schema: "puddles.openclaw-predecessor-process-groups/v1",
      pid: process.pid,
      startTime: 1,
      processGroups: [],
    }));
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("Invalid predecessor gateway process identity");
  });

  it.each(["0", "-1", "NaN", "1.5"])("rejects invalid PID %s", (pid) => {
    const f = fixture();
    const result = f.run("capture", f.runtime, pid);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("Invalid gateway PID");
  });

  it("rejects malformed generation input instead of sending an unsafe signal", () => {
    const f = fixture();
    const result = f.run("join", f.runtime, f.runtime, '{"pid":0,"startTime":100}');
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("Invalid gateway process identity");
  });
});
