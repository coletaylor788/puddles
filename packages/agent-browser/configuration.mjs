import { isAbsolute } from 'node:path';

export const namespace = 'agent_browser';
export const pluginId = 'agent-browser';
// Native MCP selection. No replacement tool schemas or result filtering.
// Leave vault management to the owner, and expose only named login and discovery.
export const browserTools = [
  'open', 'read', 'snapshot', 'click', 'fill', 'type', 'press', 'check', 'uncheck',
  'select', 'scroll', 'wait_ms', 'wait_for_selector', 'wait_for_text', 'wait_for_load',
  'wait_for_download', 'screenshot', 'get_text', 'get_url', 'get_title', 'eval', 'close', 'back', 'forward',
  'reload', 'keydown', 'keyup', 'keyboard_type', 'keyboard_insert_text', 'mouse_move',
  'mouse_down', 'mouse_up', 'mouse_wheel', 'set_viewport', 'set_device', 'set_geo',
  'set_media', 'tab_new', 'tab_list', 'tab_switch', 'tab_close', 'window_new',
  'frame_switch', 'frame_main', 'dialog_status', 'dialog_accept', 'dialog_dismiss',
  'tap', 'swipe', 'auth_login', 'auth_list',
].map(name => 'agent_browser_' + name);

export function configureAgentBrowser(before, { command, args, env, protectedPaths,
  browserAgent = 'browser-agent' }) {
  if (typeof command !== 'string' || !isAbsolute(command) || !Array.isArray(args)
    || args.some(arg => typeof arg !== 'string')) throw new Error('Explicit browser MCP command required');
  const config = structuredClone(before);
  const entries = config.agents?.entries;
  if (!entries?.[browserAgent]) throw new Error('Browser agent must already exist');
  const profiles = config.plugins?.entries?.anthropic?.config?.cliProfiles;
  if (profiles) {
    if (!profiles[browserAgent]) throw new Error('Explicit Claude browser profile required');
    if (!Array.isArray(protectedPaths) || protectedPaths.length === 0 ||
        protectedPaths.some(path => typeof path !== 'string' || !isAbsolute(path))) {
      throw new Error('Absolute protected browser state paths required');
    }
  } else if (!config.plugins?.entries?.anthropic?.config?.cliLoginAgents?.includes(browserAgent)) {
    throw new Error('Explicit Claude browser login required');
  }
  if (config.mcp?.servers?.[namespace]) throw new Error('Direct browser MCP is already configured');
  if (config.plugins.entries[pluginId]) throw new Error('Browser plugin is already configured');
  config.plugins.entries[pluginId] = { enabled: true,
    config: { command, args: [...args], env: { ...env }, agentId: browserAgent } };
  if (Array.isArray(config.plugins.allow) && !config.plugins.allow.includes(pluginId)) config.plugins.allow.push(pluginId);
  const add = (previous, next) => [...new Set([...(previous ?? []), ...next])];
  for (const [id, agent] of Object.entries(entries)) {
    agent.tools ??= {};
    if (id !== browserAgent) {
      agent.tools.deny = add(agent.tools.deny, [namespace + '_*']);
      continue;
    }
    agent.tools.deny = add(agent.tools.deny, ['browser']);
    for (const field of ['allow', 'alsoAllow']) {
      if (agent.tools[field]) agent.tools[field] = agent.tools[field].filter(tool => tool !== 'browser');
    }
    const field = Array.isArray(agent.tools.allow) ? 'allow' : 'alsoAllow';
    agent.tools[field] = add(agent.tools[field], browserTools);
    agent.tools.sandbox ??= {}; agent.tools.sandbox.tools ??= {};
    agent.tools.sandbox.tools.alsoAllow = add(
      agent.tools.sandbox.tools.alsoAllow?.filter(tool => tool !== 'browser'),
      browserTools);
    agent.sandbox ??= {}; agent.sandbox.browser ??= {};
    agent.sandbox.browser.enabled = false;
  }
  if (profiles) profiles[browserAgent] = { ...profiles[browserAgent], mode: 'workspace',
    protectedPaths: add(profiles[browserAgent].protectedPaths, protectedPaths) };
  return config;
}
