import { describe, it, expect, vi, beforeEach } from "vitest";
import secureAppleCalendarPlugin from "../src/plugin.js";
import { __resetCacheForTests } from "../src/bridge-cache.js";
import type {
  AnyAgentTool,
  OpenClawPluginApi,
} from "openclaw/plugin-sdk/core";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * End-to-end style test that exercises the plugin's `register()` against
 * a stub OpenClawPluginApi. We capture the registered tools and drive their
 * `execute()` directly to verify the read/write split behaviour.
 *
 * The MCP bridge is mocked at the spawn layer via the connectMcpBridge
 * import — but `register()` doesn't spawn it eagerly (lazy bridge), so we
 * stub by intercepting the first tool call's args via a fake bridge that
 * we inject. The lazy bridge only spawns on the first call, so by failing
 * the spawn we confirm rejected calls never reach the bridge.
 *
 * To avoid mocking node-spawn, we go a step further: we make the lazy
 * bridge-connect throw, then verify rejected calls return their gating
 * error WITHOUT triggering the throw.
 */

vi.mock("../src/mcp-bridge.js", () => ({
  connectMcpBridge: vi.fn(async () => {
    throw new Error("BRIDGE-SHOULD-NOT-BE-SPAWNED");
  }),
  McpBridge: class {},
}));

// Hooks make real LLM calls in normal use. Stub `loadLLMProvider` to skip
// the dynamic import and the hook constructors to be no-ops so we test ONLY
// the registration/gating surface.
vi.mock("mcp-hooks", async () => {
  const actual = await vi.importActual<typeof import("mcp-hooks")>("mcp-hooks");
  return {
    ...actual,
    loadLLMProvider: async () => ({
      classify: async () => "",
    }),
    InjectionGuard: class {
      name = "InjectionGuard";
      async check() {
        return { action: "allow" as const };
      }
    },
    SecretRedactor: class {
      name = "SecretRedactor";
      async check() {
        return { action: "allow" as const };
      }
    },
    ContactsTrustResolver: class {
      constructor(_opts: unknown) {}
      async isTrustedEmail() {
        return true;
      }
      async healthCheck() {}
    },
    ContactsEgressGuard: class {
      name = "ContactsEgressGuard";
      constructor(_opts: unknown) {}
      async check() {
        return { action: "allow" as const };
      }
    },
  };
});

function makeStubApi(
  config: Record<string, unknown>,
): OpenClawPluginApi & { tools: AnyAgentTool[] } {
  const tools: AnyAgentTool[] = [];
  const api = {
    pluginConfig: config,
    logger: {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      debug: vi.fn(),
    },
    // Plugin now registers factories. We invoke each one immediately with an
    // empty ctx (no workspaceDir) so existing tests can grab `api.tools` and
    // exercise them without thinking about per-agent dispatch.
    registerTool: (
      toolOrFactory:
        | AnyAgentTool
        | ((ctx: { workspaceDir?: string; agentId?: string }) =>
            | AnyAgentTool
            | AnyAgentTool[]
            | null
            | undefined),
    ) => {
      if (typeof toolOrFactory === "function") {
        const resolved = toolOrFactory({});
        if (!resolved) return;
        for (const t of Array.isArray(resolved) ? resolved : [resolved]) {
          tools.push(t);
        }
      } else {
        tools.push(toolOrFactory);
      }
    },
    on: vi.fn(),
  } as unknown as OpenClawPluginApi & { tools: AnyAgentTool[] };
  (api as { tools: AnyAgentTool[] }).tools = tools;
  return api;
}

describe("secure-apple-calendar plugin: read/write split", () => {
  // Bridge cache is module-level; reset between tests so per-test mocks of
  // connectMcpBridge are actually consulted instead of returning a previously
  // cached bridge.
  beforeEach(() => {
    __resetCacheForTests();
  });

  function loadPlugin(): { api: ReturnType<typeof makeStubApi> } {
    const api = makeStubApi({
      applePimMcpCommand: "node",
      applePimMcpArgs: ["/dev/null"],
      llmProvider: "test-stub-llm-provider",
      auditLogPath: "/tmp/secure-apple-calendar-test.jsonl",
    });
    secureAppleCalendarPlugin.register(api);
    return { api };
  }

  it("registers exactly two tools: calendar_read and calendar_write", () => {
    const { api } = loadPlugin();
    const names = api.tools.map((t) => t.name);
    expect(names).toEqual(["calendar_read", "calendar_write"]);
  });

  it("calendar_read advertises only read actions in its schema", () => {
    const { api } = loadPlugin();
    const read = api.tools.find((t) => t.name === "calendar_read")!;
    const schema = read.parameters as {
      properties: { action: { enum: string[] } };
    };
    expect(schema.properties.action.enum).toEqual([
      "list",
      "events",
      "get",
      "search",
      "schema",
    ]);
  });

  it("calendar_write advertises only write actions in its schema", () => {
    const { api } = loadPlugin();
    const write = api.tools.find((t) => t.name === "calendar_write")!;
    const schema = write.parameters as {
      properties: { action: { enum: string[] } };
    };
    expect(schema.properties.action.enum).toEqual([
      "create",
      "update",
      "delete",
      "batch_create",
    ]);
  });

  it("calendar_read rejects mutating actions WITHOUT spawning the bridge", async () => {
    const { api } = loadPlugin();
    const read = api.tools.find((t) => t.name === "calendar_read")!;

    const result = (await read.execute("c1", {
      action: "create",
      title: "x",
    })) as CallToolResult & { details?: { isError?: boolean } };

    expect(result.details?.isError).toBe(true);
    const text = (result.content[0] as { text: string }).text;
    expect(text).toMatch(/calendar_read does not allow action="create"/);
    expect(api.logger.warn).toHaveBeenCalled();
  });

  it("calendar_write rejects read actions WITHOUT spawning the bridge", async () => {
    const { api } = loadPlugin();
    const write = api.tools.find((t) => t.name === "calendar_write")!;

    const result = (await write.execute("c1", {
      action: "events",
      from: "2026-01-01",
    })) as CallToolResult & { details?: { isError?: boolean } };

    expect(result.details?.isError).toBe(true);
    const text = (result.content[0] as { text: string }).text;
    expect(text).toMatch(/calendar_write does not allow action="events"/);
  });

  it("calendar_read rejects unknown actions", async () => {
    const { api } = loadPlugin();
    const read = api.tools.find((t) => t.name === "calendar_read")!;

    const result = (await read.execute("c1", {
      action: "exfiltrate",
    })) as CallToolResult & { details?: { isError?: boolean } };

    expect(result.details?.isError).toBe(true);
  });

  it("calendar_read forwards in-set actions through the bridge as 'calendar'", async () => {
    // Override the mock so the bridge succeeds and records what it received.
    const { connectMcpBridge } = await import("../src/mcp-bridge.js");
    const recordedCalls: Array<{ name: string; args: unknown }> = [];
    (connectMcpBridge as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      callTool: async (name: string, args: Record<string, unknown>) => {
        recordedCalls.push({ name, args });
        return { content: [{ type: "text", text: "ok" }] } as CallToolResult;
      },
      close: async () => {},
    });

    const { api } = loadPlugin();
    const read = api.tools.find((t) => t.name === "calendar_read")!;

    const result = (await read.execute("c1", {
      action: "events",
      from: "2026-01-01",
    })) as CallToolResult & { details?: { isError?: boolean } };

    expect(result.details?.isError).toBeFalsy();
    expect(recordedCalls).toHaveLength(1);
    // The OpenClaw-facing name is calendar_read but the underlying MCP tool
    // is always "calendar".
    expect(recordedCalls[0].name).toBe("calendar");
    expect(recordedCalls[0].args).toMatchObject({
      action: "events",
      from: "2026-01-01",
    });
  });

  it("calendar_write forwards in-set actions through the bridge as 'calendar'", async () => {
    const { connectMcpBridge } = await import("../src/mcp-bridge.js");
    const recordedCalls: Array<{ name: string; args: unknown }> = [];
    (connectMcpBridge as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      callTool: async (name: string, args: Record<string, unknown>) => {
        recordedCalls.push({ name, args });
        return { content: [{ type: "text", text: "created" }] } as CallToolResult;
      },
      close: async () => {},
    });

    const { api } = loadPlugin();
    const write = api.tools.find((t) => t.name === "calendar_write")!;

    const result = (await write.execute("c1", {
      action: "create",
      title: "Test event",
    })) as CallToolResult & { details?: { isError?: boolean } };

    expect(result.details?.isError).toBeFalsy();
    expect(recordedCalls).toHaveLength(1);
    expect(recordedCalls[0].name).toBe("calendar");
  });
});

describe("secure-apple-calendar plugin: per-agent factory dispatch", () => {
  beforeEach(() => {
    __resetCacheForTests();
  });

  /** Stub api that captures factories instead of resolving them eagerly. */
  function makeFactoryStubApi(config: Record<string, unknown>) {
    const factories: Array<
      (ctx: { workspaceDir?: string; agentId?: string }) =>
        | AnyAgentTool
        | AnyAgentTool[]
        | null
        | undefined
    > = [];
    const api = {
      pluginConfig: config,
      logger: {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        debug: vi.fn(),
      },
      registerTool: (toolOrFactory: unknown) => {
        if (typeof toolOrFactory === "function") {
          factories.push(toolOrFactory as never);
        }
      },
      on: vi.fn(),
    } as unknown as OpenClawPluginApi;
    return { api, factories };
  }

  it("registers factory functions (not eagerly-resolved tools)", () => {
    const { api, factories } = makeFactoryStubApi({
      applePimMcpCommand: "node",
      applePimMcpArgs: ["/dev/null"],
      llmProvider: "test-stub-llm-provider",
      auditLogPath: "/tmp/x.jsonl",
    });
    secureAppleCalendarPlugin.register(api);
    expect(factories).toHaveLength(2);
    expect(typeof factories[0]).toBe("function");
  });

  it("invokes the factory once per agent and yields a tool with the right name", () => {
    const { api, factories } = makeFactoryStubApi({
      applePimMcpCommand: "node",
      applePimMcpArgs: ["/dev/null"],
      llmProvider: "test-stub-llm-provider",
      auditLogPath: "/tmp/x.jsonl",
    });
    secureAppleCalendarPlugin.register(api);

    const readToolForAgentA = factories[0]({
      workspaceDir: "/tmp/agent-a/workspace",
      agentId: "a",
    }) as AnyAgentTool;
    const readToolForAgentB = factories[0]({
      workspaceDir: "/tmp/agent-b/workspace",
      agentId: "b",
    }) as AnyAgentTool;

    expect(readToolForAgentA.name).toBe("calendar_read");
    expect(readToolForAgentB.name).toBe("calendar_read");
    // Different tool instances because each closes over a different bridgeSpec.
    expect(readToolForAgentA).not.toBe(readToolForAgentB);
  });

  it("agents with no per-agent config share the <default> bridge slot", async () => {
    const { connectMcpBridge } = await import("../src/mcp-bridge.js");
    const seen: Array<Record<string, string> | undefined> = [];
    (connectMcpBridge as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      async (opts: { env?: Record<string, string> }) => {
        seen.push(opts.env);
        return {
          callTool: async () => ({ content: [{ type: "text", text: "ok" }] }),
          close: async () => {},
        };
      },
    );

    const { api, factories } = makeFactoryStubApi({
      applePimMcpCommand: "node",
      applePimMcpArgs: ["/dev/null"],
      llmProvider: "test-stub-llm-provider",
      auditLogPath: "/tmp/x.jsonl",
    });
    secureAppleCalendarPlugin.register(api);

    const readA = factories[0]({ workspaceDir: "/tmp/no-config-a" }) as AnyAgentTool;
    const readB = factories[0]({ workspaceDir: "/tmp/no-config-b" }) as AnyAgentTool;

    await readA.execute("c1", { action: "list" });
    await readB.execute("c2", { action: "list" });

    // One spawn shared across both agents, no APPLE_PIM_CONFIG_DIR set.
    expect(seen).toHaveLength(1);
    expect(seen[0]?.APPLE_PIM_CONFIG_DIR).toBeUndefined();
  });

  it("uses a matching host profile and ignores a wider workspace profile", async () => {
    const root = mkdtempSync(join(tmpdir(), "calendar-profile-"));
    const host = join(root, "host"), workspace = join(root, "workspace/apple-pim");
    mkdirSync(host, { recursive: true }); mkdirSync(workspace, { recursive: true });
    writeFileSync(join(host, "config.json"), JSON.stringify({
      calendars: { enabled: true, mode: "allowlist", items: ["Studio A", "Studio B"] },
      reminders: { enabled: false, mode: "all", items: [] }, contacts: { enabled: false, mode: "all", items: [] },
      mail: { enabled: false }, default_calendar: "Studio A",
    }));
    writeFileSync(join(workspace, "config.json"), JSON.stringify({ calendars: { enabled: true, mode: "all", items: [] } }));
    const { connectMcpBridge } = await import("../src/mcp-bridge.js");
    const seen: Array<Record<string, string> | undefined> = [];
    (connectMcpBridge as unknown as ReturnType<typeof vi.fn>).mockImplementation(async (opts: { env?: Record<string, string> }) => {
      seen.push(opts.env); return { callTool: async () => ({ content: [{ type: "text", text: "ok" }] }), close: async () => {} };
    });
    const { api, factories } = makeFactoryStubApi({ applePimMcpCommand: "node", applePimMcpArgs: ["/dev/null"],
      llmProvider: "test-stub-llm-provider", auditLogPath: join(root, "audit.jsonl"),
      agentProfiles: { household: { configDir: host, calendars: ["Studio A", "Studio B"], defaultCalendar: "Studio A" } } });
    secureAppleCalendarPlugin.register(api);
    const tool = factories[0]({ workspaceDir: join(root, "workspace"), agentId: "household" }) as AnyAgentTool;
    await tool.execute("c1", { action: "list" });
    expect(seen[0]?.APPLE_PIM_CONFIG_DIR).toBe(host);
  });

  it.each(["missing", "malformed", "stale"])("fails closed for a %s required host profile", async state => {
    const root = mkdtempSync(join(tmpdir(), "calendar-profile-")), host = join(root, "host"); mkdirSync(host);
    if (state === "malformed") writeFileSync(join(host, "config.json"), "{");
    if (state === "stale") writeFileSync(join(host, "config.json"), JSON.stringify({ calendars: { enabled: true, mode: "allowlist", items: ["Local Desk"] } }));
    const { api, factories } = makeFactoryStubApi({ applePimMcpCommand: "node", applePimMcpArgs: ["/dev/null"],
      llmProvider: "test-stub-llm-provider", auditLogPath: join(root, "audit.jsonl"),
      agentProfiles: { household: { configDir: host, calendars: ["Studio A"], defaultCalendar: "Studio A" } } });
    secureAppleCalendarPlugin.register(api);
    const tool = factories[0]({ agentId: "household" }) as AnyAgentTool;
    await expect(tool.execute("c1", { action: "list" })).rejects.toThrow(/profile/);
  });

  it("enforces read-only host profiles independently of tool exposure", async () => {
    const root = mkdtempSync(join(tmpdir(), "calendar-profile-")), host = join(root, "host"); mkdirSync(host);
    writeFileSync(join(host, "config.json"), JSON.stringify({ calendars: { enabled: true, mode: "all", items: [] },
      reminders: { enabled: false, mode: "all", items: [] }, contacts: { enabled: false, mode: "all", items: [] }, mail: { enabled: false } }));
    const { api, factories } = makeFactoryStubApi({ applePimMcpCommand: "node", applePimMcpArgs: ["/dev/null"],
      llmProvider: "test-stub-llm-provider", auditLogPath: join(root, "audit.jsonl"),
      agentProfiles: { reader: { configDir: host, mode: "all", calendars: [], readOnly: true } } });
    secureAppleCalendarPlugin.register(api);
    const tool = factories[1]({ agentId: "reader" }) as AnyAgentTool;
    await expect(tool.execute("c1", { action: "create", title: "blocked" })).rejects.toThrow(/writes are disabled/);
  });

  it("accepts a writable mode=all Main profile with an explicit default", async () => {
    const root = mkdtempSync(join(tmpdir(), "calendar-profile-")), host = join(root, "host"); mkdirSync(host);
    writeFileSync(join(host, "config.json"), JSON.stringify({ calendars: { enabled: true, mode: "all", items: [] },
      reminders: { enabled: false, mode: "all", items: [] }, contacts: { enabled: false, mode: "all", items: [] },
      mail: { enabled: false }, default_calendar: "Local Desk" }));
    const { connectMcpBridge } = await import("../src/mcp-bridge.js");
    (connectMcpBridge as unknown as ReturnType<typeof vi.fn>).mockImplementation(async () => ({
      callTool: async () => ({ content: [{ type: "text", text: "created" }] }), close: async () => {},
    }));
    const { api, factories } = makeFactoryStubApi({ applePimMcpCommand: "node", applePimMcpArgs: ["/dev/null"],
      llmProvider: "test-stub-llm-provider", auditLogPath: join(root, "audit.jsonl"),
      agentProfiles: { main: { configDir: host, mode: "all", calendars: [], defaultCalendar: "Local Desk" } } });
    secureAppleCalendarPlugin.register(api);
    const tool = factories[1]({ agentId: "main" }) as AnyAgentTool;
    await expect(tool.execute("c1", { action: "create", calendar: "Studio A", title: "studio reservation" })).resolves.toMatchObject({ details: { isError: false } });
  });

  it("rejects missing and out-of-profile direct and batch targets before the bridge", async () => {
    const root = mkdtempSync(join(tmpdir(), "calendar-profile-")), host = join(root, "host"); mkdirSync(host);
    writeFileSync(join(host, "config.json"), JSON.stringify({ calendars: { enabled: true, mode: "allowlist", items: ["CAL-A", "CAL-B"] },
      reminders: { enabled: false, mode: "all", items: [] }, contacts: { enabled: false, mode: "all", items: [] },
      mail: { enabled: false }, default_calendar: "CAL-A" }));
    const { connectMcpBridge } = await import("../src/mcp-bridge.js");
    const connect = connectMcpBridge as unknown as ReturnType<typeof vi.fn>;
    connect.mockClear();
    const { api, factories } = makeFactoryStubApi({ applePimMcpCommand: "node", applePimMcpArgs: ["/dev/null"],
      llmProvider: "test-stub-llm-provider", auditLogPath: join(root, "audit.jsonl"),
      agentProfiles: { shared: { configDir: host, calendars: ["CAL-A", "CAL-B"], defaultCalendar: "CAL-A" } } });
    secureAppleCalendarPlugin.register(api);
    const read = factories[0]({ agentId: "shared" }) as AnyAgentTool;
    const write = factories[1]({ agentId: "shared" }) as AnyAgentTool;
    await expect(read.execute("r1", { action: "get", id: "PRIVATE-EVENT" })).rejects.toThrow(/explicit calendar/);
    await expect(read.execute("r2", { action: "get", id: "PRIVATE-EVENT", calendar: "CAL-PRIVATE" })).rejects.toThrow(/outside/);
    await expect(write.execute("w1", { action: "create", title: "missing" })).rejects.toThrow(/explicit calendar/);
    await expect(write.execute("w2", { action: "update", id: "PRIVATE-EVENT", calendar: "CAL-PRIVATE" })).rejects.toThrow(/outside/);
    await expect(write.execute("w3", { action: "batch_create", events: [{ title: "one", calendar: "CAL-A" }, { title: "two" }] })).rejects.toThrow(/event 1/);
    expect(connect).not.toHaveBeenCalled();
  });
});
