import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
// @ts-expect-error Executable fixture helpers are tested at runtime.
import { fixtureEnv, isolatedContext } from "../src/native-fixture.mjs";

it("starts its native child without an outer rehearsal preload", () => {
  const root = mkdtempSync(join(tmpdir(), "native-fixture-environment-"));
  try {
    const marker = join(root, "outer-preload-ran"), preload = join(root, "outer.mjs");
    writeFileSync(preload, `import {writeFileSync} from 'node:fs'; writeFileSync(${JSON.stringify(marker)},'ran'); throw Error('Outer preload ran');`);
    const context = isolatedContext(join(root, "inner"));
    const child = spawnSync(process.execPath, ["-e", "console.log('OWNED_FIXTURE')"], {
      env: { ...process.env, NODE_OPTIONS: `--import=${preload}`, ...fixtureEnv(context) }, encoding: "utf8",
    });
    expect(child.status, child.stderr).toBe(0);
    expect(child.stdout.trim()).toBe("OWNED_FIXTURE");
    expect(existsSync(marker)).toBe(false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
