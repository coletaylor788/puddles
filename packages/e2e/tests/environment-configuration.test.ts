import { describe, expect, it } from "vitest";
// @ts-expect-error Executable release module.
import { assertEnvironmentConfiguration, renderEnvironmentConfiguration, configurationDigest } from "../src/environment-configuration.mjs";
// @ts-expect-error Executable release module.
import { validateMigrationManifest } from "../src/native-state-migration.mjs";

const base = {
  gateway: { port: 18000 },
  agents: { defaults: { model: { primary: "example/model" } } },
  plugins: { entries: { memory: { enabled: true, config: { legacy: true } } } },
  tools: { deny: ["external-write"] },
  secrets: { providers: { local: { path: "/production/credentials.json" } } },
};
const bindings = [
  { path: "/gateway/port", category: "port", reason: "Separate listener" },
  { path: "/secrets/providers/local/path", category: "credential-reference", reason: "Local credential file" },
];
const overrides = { "/gateway/port": 18001, "/secrets/providers/local/path": "/test/credentials.json" };

describe("environment configuration", () => {
  it("binds the sign-in command to its recording CLI only for the declared plugin", () => {
    const config = { plugins: { entries: {
      "claude-chat-login": { config: { executable: "/host/claude" } },
      other: { config: { executable: "/host/other" } },
    } } };
    const rule = { path: "/plugins/entries/claude-chat-login/config/executable", category: "fixture", reason: "Recording sign-in CLI" };
    const selected = renderEnvironmentConfiguration(config, [rule], { [rule.path]: "/fixture/claude" });
    expect(selected.plugins.entries["claude-chat-login"].config.executable).toBe("/fixture/claude");
    const path = "/plugins/entries/other/config/executable";
    expect(() => renderEnvironmentConfiguration(config, [{ ...rule, path }], { [path]: "/fixture/other" }))
      .toThrow(/Unsupported environment binding/);
  });
  it("allows only the leaf path for host-owned calendar profiles", () => {
    const config = { plugins: { entries: { "secure-apple-calendar": { config: { agentProfiles: { household: { configDir: "/host/profile", calendars: ["CAL-SHARED-A"] } } } } } } };
    const path = "/plugins/entries/secure-apple-calendar/config/agentProfiles/household/configDir";
    expect(renderEnvironmentConfiguration(config, [{ path, category: "path", reason: "Isolated profile" }], { [path]: "/fixture/profile" })
      .plugins.entries["secure-apple-calendar"].config.agentProfiles.household.configDir).toBe("/fixture/profile");
  });
  it("binds native calendar identifiers without changing profile policy", () => {
    const config = { plugins: { entries: { "secure-apple-calendar": { config: { agentProfiles: { household: { calendars: ["CAL-A", "CAL-B"], defaultCalendar: "CAL-A" } } } } } } };
    const calendarPath = "/plugins/entries/secure-apple-calendar/config/agentProfiles/household/calendars/0";
    const defaultPath = "/plugins/entries/secure-apple-calendar/config/agentProfiles/household/defaultCalendar";
    const rules = [calendarPath, defaultPath].map(path => ({ path, category: "account", reason: "Environment calendar identity" }));
    const selected = renderEnvironmentConfiguration(config, rules, { [calendarPath]: "DEV-A", [defaultPath]: "DEV-A" });
    expect(selected.plugins.entries["secure-apple-calendar"].config.agentProfiles.household)
      .toEqual({ calendars: ["DEV-A", "CAL-B"], defaultCalendar: "DEV-A" });
  });
  it("binds Friends and Family identifiers for both Friends profiles", () => {
    const config = { plugins: { entries: { "secure-apple-calendar": { config: { agentProfiles: {
      friends: { calendars: ["CAL-FRIENDS"], defaultCalendar: "CAL-FRIENDS" },
      "friends-reader": { calendars: ["CAL-FRIENDS"] },
    } } } } } };
    const paths = [
      "/plugins/entries/secure-apple-calendar/config/agentProfiles/friends/calendars/0",
      "/plugins/entries/secure-apple-calendar/config/agentProfiles/friends/defaultCalendar",
      "/plugins/entries/secure-apple-calendar/config/agentProfiles/friends-reader/calendars/0",
    ];
    const rules = paths.map(path => ({ path, category: "account", reason: "Environment calendar identity" }));
    const selected = renderEnvironmentConfiguration(config, rules, Object.fromEntries(paths.map(path => [path, "CAL-BOUND"])));
    expect(selected.plugins.entries["secure-apple-calendar"].config.agentProfiles.friends)
      .toEqual({ calendars: ["CAL-BOUND"], defaultCalendar: "CAL-BOUND" });
    expect(selected.plugins.entries["secure-apple-calendar"].config.agentProfiles["friends-reader"].calendars)
      .toEqual(["CAL-BOUND"]);
  });
  it("binds CLI discovery and execution to a fixture profile", () => {
    const config = {
      env: { vars: { CLAUDE_CONFIG_DIR: "/host/profile", OTHER: "fixed" } },
      plugins: { entries: { anthropic: { config: { cliConfigDir: "/host/profile" } } } },
    };
    const paths = ["/env/vars/CLAUDE_CONFIG_DIR", "/plugins/entries/anthropic/config/cliConfigDir"];
    const rules = paths.map(path => ({ path, category: "fixture", reason: "Recorded CLI profile" }));
    const result = renderEnvironmentConfiguration(config, rules, Object.fromEntries(paths.map(path => [path, "/fixture/profile"])));
    expect(result.env.vars.CLAUDE_CONFIG_DIR).toBe("/fixture/profile");
    expect(result.plugins.entries.anthropic.config.cliConfigDir).toBe("/fixture/profile");
    const path = "/env/vars/OTHER";
    expect(() => renderEnvironmentConfiguration(config, [{ ...rules[0], path }], { [path]: "changed" })).toThrow(/Unsupported/);
  });
  it("isolates native browser command and state paths without changing tool policy", () => {
    const config = {plugins:{entries:{'agent-browser':{enabled:true,config:{command:"/host/node",args:["/host/launch.mjs","/host/config.json"],agentId:"browser-agent"}}}}};
    const paths=["command","args/0","args/1"];
    const rules=paths.map(field=>({path:`/plugins/entries/agent-browser/config/${field}`,category:"path",reason:"Separate browser environment"}));
    const rendered=renderEnvironmentConfiguration(config,rules,Object.fromEntries(rules.map(rule=>[rule.path,"/fixture/isolated"])));
    expect(rendered.plugins.entries['agent-browser'].config.args).toEqual(["/fixture/isolated","/fixture/isolated"]);
    expect(rendered.plugins.entries['agent-browser'].config.agentId).toBe("browser-agent");
    const path="/plugins/entries/agent-browser/config/agentId";
    expect(()=>renderEnvironmentConfiguration(config,[{path,category:"path",reason:"Invalid"}],{[path]:"main"})).toThrow(/Unsupported/);
  });
  it("isolates the packaged Gmail entrypoint while preserving interpreter flags", () => {
    const config = { plugins: { entries: { "secure-gmail": { config: { gmailMcpArgs: ["-I", "/host/run.py"] } } } } };
    const path = "/plugins/entries/secure-gmail/config/gmailMcpArgs/1";
    const rules = [{ path, category: "path", reason: "Recording runtime" }];
    const selected = renderEnvironmentConfiguration(config, rules, { [path]: "/fixture/run.py" });
    expect(selected.plugins.entries["secure-gmail"].config.gmailMcpArgs).toEqual(["-I", "/fixture/run.py"]);
    const flags = path.slice(0, -1) + "0";
    expect(() => renderEnvironmentConfiguration(config, [{ ...rules[0], path: flags }], { [flags]: "-m" })).toThrow(/Unsupported/);
  });
  it("isolates plugin approval destinations without changing approval behavior", () => {
    const plugin = { enabled: true, mode: "targets", agentFilter: ["main"], targets: [{ channel: "imessage", accountId: "default", to: "production-owner" }] };
    const config = { approvals: { plugin } };
    const path = "/approvals/plugin/targets/0/to";
    const rules = [{ path, category: "account", reason: "Recording approval destination" }];
    const selected = renderEnvironmentConfiguration(config, rules, { [path]: "fixture-owner" });
    expect(selected.approvals.plugin).toEqual({ ...plugin, targets: [{ ...plugin.targets[0], to: "fixture-owner" }] });
    expect(() => assertEnvironmentConfiguration(config, config, rules, { [path]: "fixture-owner" })).toThrow(/parity failed/);
    for (const field of ["enabled", "mode", "agentFilter/0", "targets/0/channel"]) {
      const path = `/approvals/plugin/${field}`;
      expect(() => renderEnvironmentConfiguration(config, [{ path, category: "account", reason: "Invalid override" }], { [path]: "changed" })).toThrow(/Unsupported|Behavior/);
    }
  });
  it("binds Rocket Money host executables and state without changing write permission", () => {
    const config = {plugins:{entries:{"rocket-money":{enabled:true,config:{command:"/host/python",chromeExecutable:"/host/chrome",stateDir:"/host/private",writesEnabled:true}}}}};
    const rules = ["command", "chromeExecutable", "stateDir"].map(field => ({path:`/plugins/entries/rocket-money/config/${field}`,category:field === "stateDir" ? "path" : "fixture",reason:"Synthetic transport"}));
    const result = renderEnvironmentConfiguration(config,rules,Object.fromEntries(rules.map(r => [r.path,"/fixture/isolated"])));
    expect(result.plugins.entries["rocket-money"].config.writesEnabled).toBe(true);
    for (const field of ["writesEnabled", "unknownCommand"]) {
      const path = `/plugins/entries/rocket-money/config/${field}`;
      expect(() => renderEnvironmentConfiguration(config,[{path,category:"fixture",reason:"Invalid"}],{[path]:false})).toThrow(/Unsupported|Behavior/);
    }
  });
  it("does not let environment bindings change the household agent or approval target", () => {
    const config = { plugins: { entries: { "approved-session-send": { enabled: true,
      config: { requesterAgentId: "household", targetSessionKey: "agent:main:main" } } } } };
    for (const field of ["requesterAgentId", "targetSessionKey"]) {
      const path = `/plugins/entries/approved-session-send/config/${field}`;
      expect(() => renderEnvironmentConfiguration(config, [{ path, category: "account", reason: "Invalid behavior change" }], { [path]: "changed" })).toThrow(/Unsupported|Behavior/);
    }
  });

  it.each(["ownerHandles", "allowedCallers"])("binds a synthetic FaceTime caller through %s while preserving carrier and Talk behavior", (callersKey) => {
    const config = { plugins: { entries: { facetime: { enabled: true,
      config: { enabled: true, [callersKey]: ["owner@example.invalid"], realtime: { mode: "talk" } } } } } };
    const path = `/plugins/entries/facetime/config/${callersKey}/0`;
    const rules = [{ path, category: "account", reason: "Synthetic caller" }];
    const result = renderEnvironmentConfiguration(config, rules, { [path]: "fixture@example.invalid" });
    expect(result.plugins.entries.facetime.config[callersKey]).toEqual(["fixture@example.invalid"]);
    expect(result.plugins.entries.facetime.enabled).toBe(true);
    expect(result.plugins.entries.facetime.config.realtime).toEqual({ mode: "talk" });
    expect(() => assertEnvironmentConfiguration(config, config, rules, { [path]: "fixture@example.invalid" })).toThrow(/parity failed/);
    for (const invalid of ["enabled", "config/enabled", "config/realtime/mode", "config/allowedCallers", "config/ownerHandles"]) {
      const path = `/plugins/entries/facetime/${invalid}`;
      expect(() => renderEnvironmentConfiguration(config, [{ path, category: "account", reason: "Invalid override" }], { [path]: "changed" })).toThrow(/Unsupported|Behavior/);
    }
  });

  it.each(["defaults", "entries/main"])("isolates heartbeat delivery at %s without changing its schedule or model", (agent) => {
    const heartbeat = { every: "60m", model: "example/model", target: "example-channel", to: "prod-recipient", accountId: "prod-account" };
    const config = agent === "defaults"
      ? { agents: { defaults: { heartbeat } } }
      : { agents: { entries: { main: { heartbeat } } } };
    const fields = { target: "none", to: "fixture-recipient", accountId: "fixture-account" };
    const routing = Object.keys(fields).map((key) => ({ path: `/agents/${agent}/heartbeat/${key}`, category: "account", reason: "Isolated delivery" }));
    const selected = Object.fromEntries(Object.entries(fields).map(([key, value]) => [`/agents/${agent}/heartbeat/${key}`, value]));
    const result = renderEnvironmentConfiguration(config, routing, selected);
    const actual = agent === "defaults" ? result.agents.defaults.heartbeat : result.agents.entries.main.heartbeat;
    expect(actual).toEqual({ ...heartbeat, ...fields });
    expect(() => assertEnvironmentConfiguration(config, config, routing, selected)).toThrow(/Configuration parity failed/);
    for (const field of ["every", "model"]) {
      const path = `/agents/${agent}/heartbeat/${field}`;
      expect(() => renderEnvironmentConfiguration(config, [{ path, category: "account", reason: "Invalid behavior override" }], { [path]: "changed" })).toThrow(/Unsupported|Behavior/);
    }
  });

  it("renders only declared bindings and preserves legacy authored behavior", () => {
    const config = renderEnvironmentConfiguration(base, bindings, overrides);
    expect(config.gateway.port).toBe(18001);
    expect(config.plugins).toEqual(base.plugins);
    expect(config.secrets.providers.local.path).toBe("/test/credentials.json");
    expect(assertEnvironmentConfiguration(config, base, bindings, overrides).configSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(base.gateway.port).toBe(18000);
  });

  it.each(["missing-plugin", "disabled-plugin", "model", "permissions", "credential-substitution", "extra-default"])("rejects %s without printing values", (change) => {
    const config = renderEnvironmentConfiguration(base, bindings, overrides);
    if (change === "missing-plugin") delete config.plugins.entries.memory;
    if (change === "disabled-plugin") config.plugins.entries.memory.enabled = false;
    if (change === "model") config.agents.defaults.model.primary = "private-unexpected-value";
    if (change === "permissions") config.tools.deny = [];
    if (change === "credential-substitution") config.secrets.providers.local.path = "/production/credentials.json";
    if (change === "extra-default") config.agents.defaults.timeoutSeconds = 900;
    expect(() => assertEnvironmentConfiguration(config, base, bindings, overrides)).toThrow(/Configuration parity failed at/);
    try { assertEnvironmentConfiguration(config, base, bindings, overrides); } catch (error) {
      expect(String(error)).not.toContain("private-unexpected-value");
    }
  });

  it("rejects undeclared, missing, duplicate and broad overrides", () => {
    expect(() => renderEnvironmentConfiguration(base, bindings, { ...overrides, "/tools/deny": [] })).toThrow(/exactly/);
    expect(() => renderEnvironmentConfiguration(base, bindings, {})).toThrow(/exactly/);
    expect(() => renderEnvironmentConfiguration(base, [...bindings, bindings[0]], overrides)).toThrow(/Duplicate/);
    expect(() => renderEnvironmentConfiguration(base, [{ path: "/plugins", category: "fixture", reason: "invalid" }], {})).toThrow(/Unsupported|leaf/);
    expect(() => renderEnvironmentConfiguration(base, [{ path: "/plugins/entries/memory/enabled", category: "fixture", reason: "invalid" }], {})).toThrow(/Unsupported|Behavior/);
  });

  it("does not allow a fixture declaration to override a behavioral scalar", () => {
    expect(() => renderEnvironmentConfiguration({ tools: { profile: "minimal" } }, [
      { path: "/tools/profile", category: "fixture", reason: "must not bypass behavior" },
    ], { "/tools/profile": "full" })).toThrow(/Unsupported environment binding/);
  });

  it("permits only the supported path-valued service argument", () => {
    const path = "/models/providers/local/localService/args/1";
    const binding = [{ path, category: "path", reason: "Separate service files" }];
    const model = (args: string[]) => ({ models: { providers: { local: { localService: { args } } } } });
    expect(() => renderEnvironmentConfiguration(model(["--models-max", "2"]), binding, { [path]: "200" })).toThrow(/service path argument/);
    const result = renderEnvironmentConfiguration(model(["--models-preset", "/prod/models.ini"]), binding, { [path]: "/test/models.ini" });
    expect(result.models.providers.local.localService.args).toEqual(["--models-preset", "/test/models.ini"]);
  });

  it("allows a reviewed behavior transition while rejecting drift at either stage", () => {
    const candidate = structuredClone(base);
    candidate.agents.defaults.model.primary = "example/new-model";
    const before = renderEnvironmentConfiguration(base, bindings, overrides);
    const after = renderEnvironmentConfiguration(candidate, bindings, overrides);
    expect(() => assertEnvironmentConfiguration(before, base, bindings, overrides)).not.toThrow();
    expect(() => assertEnvironmentConfiguration(after, candidate, bindings, overrides)).not.toThrow();
    expect(() => assertEnvironmentConfiguration(after, base, bindings, overrides)).toThrow();
    expect(() => assertEnvironmentConfiguration(before, candidate, bindings, overrides)).toThrow();
  });

  it("ignores only enumerated bookkeeping fields", () => {
    expect(configurationDigest({ ...base, meta: { lastTouchedAt: "later" } })).toBe(configurationDigest(base));
    expect(configurationDigest({ ...base, meta: { unexpected: true } })).not.toBe(configurationDigest(base));
  });

  it("binds both configuration stages in a migration manifest", () => {
    const manifest = { schemaVersion: 1, configOperations: [{ kind: "set", path: ["example"], expected: { exists: false }, value: true }],
      configuration: { schemaVersion: 1, baseSha256: "a".repeat(64), bindingsSha256: "b".repeat(64), predecessorSha256: "c".repeat(64), candidateSha256: "d".repeat(64) } };
    expect(validateMigrationManifest(manifest)).toEqual(manifest);
    expect(() => validateMigrationManifest({ ...manifest, configuration: { ...manifest.configuration, candidateSha256: "missing" } })).toThrow(/parity/);
  });
});
