import { dirname, isAbsolute, resolve, sep } from 'node:path';
import { browserParameters, checkBrowserArguments } from './tool-policy.mjs';
import { browserConnection } from './bridge.mjs';

const runtimeKey = Symbol.for('puddles.agent-browser.mcp.v1');
export function sharedRuntime() { return globalThis[runtimeKey] ??= {}; }

export function registerBrowser(api, tools, connect, runtime = sharedRuntime(), instructions = '') {
  const config = api.pluginConfig;
  if (!config || !isAbsolute(config.command ?? '') || !Array.isArray(config.args)
    || config.args.some(arg => typeof arg !== 'string') || !config.agentId) {
    throw new Error('Explicit host browser command and agent identity required');
  }
  const routes = new Map([[config.agentId, config]]);
  const roots = [];
  for (const [agentId, spec] of Object.entries(config.additionalAgents ?? {})) {
    if (!agentId || routes.has(agentId) || config.args.length !== 2 ||
      !isAbsolute(config.args[0]) || !isAbsolute(config.args[1]) || typeof spec !== 'string' || !isAbsolute(spec)) {
      throw new Error('Isolated browsers require distinct agent identities and absolute launcher specifications');
    }
    if (!roots.length) roots.push(dirname(resolve(config.args[1])));
    const root = dirname(resolve(spec));
    if ([root, ...roots].includes(sep) || roots.some(existing =>
      root === existing || root.startsWith(existing + sep) || existing.startsWith(root + sep))) {
      throw new Error('Browser state directories must be disjoint');
    }
    roots.push(root);
    routes.set(agentId, { command: config.command, args: [config.args[0], spec], env: config.env, agentId });
  }
  const key = JSON.stringify([...routes]);
  function getBridge(agentId) {
    if (runtime.stopped) throw new Error('Browser plugin is stopped');
    if (runtime.key && runtime.key !== key) throw new Error('Browser configuration changed; restart Gateway before use');
    runtime.key = key;
    runtime.bridges ??= new Map();
    if (!runtime.bridges.has(agentId)) runtime.bridges.set(agentId, browserConnection(routes.get(agentId), connect));
    return runtime.bridges.get(agentId);
  }
  for (const tool of tools) {
    const parameters = browserParameters(tool.inputSchema);
    api.registerTool(({ agentId }) => routes.has(agentId) ? {
      name: tool.name, label: tool.name, description: tool.description ?? '',
      parameters,
      async execute(_id, args, signal) {
        checkBrowserArguments(parameters, args);
        // Preserve native content (including images), structured output and errors.
        const result = await getBridge(agentId).call(tool.name, args, signal);
        return { ...result, details: { ...result, ok: result.isError !== true, isError: result.isError === true } };
      },
    } : null, { names: [tool.name] });
  }
  if (instructions) api.on('before_prompt_build', (_event, ctx) =>
    routes.has(ctx.agentId) ? { appendSystemContext: instructions } : undefined);
  api.registerService({ id: 'agent-browser-mcp',
    start() { runtime.stopped = false; },
    async stop() {
      runtime.stopped = true;
      const results = await Promise.allSettled(Array.from(runtime.bridges?.values() ?? [], bridge => bridge.close()));
      const failures = results.filter(result => result.status === 'rejected').map(result => result.reason);
      if (failures.length) throw new AggregateError(failures, 'Browser shutdown failed');
      runtime.bridges = undefined;
      runtime.key = undefined;
    },
  });
}
