import { isAbsolute, join, resolve } from 'node:path';
import { realpathSync } from 'node:fs';
import { canonical, readJson, separate } from './files.mjs';
import { digest } from './ci-candidate.mjs';
import { validateCommand } from './commands.mjs';

const portNames = ['gateway', 'held', 'fixture', 'embedding'];
export function validateDevelopment(binding, policy, { registration = false, owner, allowPreparing = false } = {}) {
  if (!policy || !Array.isArray(policy.roots) || !policy.roots.length ||
      binding?.version !== 1 || !/^[a-f0-9-]{36}$/.test(binding.session ?? '') ||
      !isAbsolute(binding.workspace ?? '') || resolve(binding.workspace) !== binding.workspace) {
    throw Error('Explicit session development binding required');
  }
  if (owner !== undefined && binding.session !== owner) throw Error('Development session differs from request owner');
  const workspace = realpathSync(binding.workspace);
  if (workspace !== binding.workspace || !policy.roots.some(root => {
    canonical(root); return workspace.startsWith(root + '/');
  })) throw Error('Development workspace is outside its configured roots');
  if (!binding.ports || Object.keys(binding.ports).sort().join() !== [...portNames].sort().join() ||
      portNames.some(name => !Number.isInteger(binding.ports[name]) || binding.ports[name] < 1024 || binding.ports[name] > 65535) ||
      new Set(Object.values(binding.ports)).size !== 4) throw Error('Four distinct development ports required');
  if (registration) {
    canonical(policy.registrations);
    const registered = readJson(join(policy.registrations, binding.session + '.json'));
    if (registered.status !== 'registered' && !(allowPreparing && registered.status === 'preparing')) throw Error('Development registration is not complete');
    if (digest(registered.development) !== digest(binding)) throw Error('Session development registration changed');
  }
  return binding;
}

export function resolveDevelopment(config, manifest, options = {}) {
  const binding = manifest.inputs?.development;
  if (!config.development) {
    if (binding) throw Error('Controller does not support session development');
    return { dev: config.dev, devCleanup: config.devCleanup, gateDigest: digest(config.dev) };
  }
  validateDevelopment(binding, config.development, options);
  const root = join(binding.workspace, '.puddles-dev');
  const profile = join(binding.workspace, '.puddles-ci/dev-services.json');
  const template = config.development.templateRoot;
  if (!isAbsolute(template ?? '') || resolve(template) !== template) throw Error('Invalid development template root');
  const values = {
    '$CI_DEV_PROFILE': profile, '$CI_DEV_CONTROL': join(binding.workspace, '.puddles-ci/control'), '$CI_DEV_SESSION': binding.session,
    ...Object.fromEntries(portNames.map(name => ['$CI_DEV_PORT_' + name.toUpperCase(), String(binding.ports[name])])),
  };
  const substitute = value => {
    if (Object.hasOwn(values, value)) return values[value];
    if (value.startsWith('$CI_DEV_CONTROL/')) return values['$CI_DEV_CONTROL'] + value.slice('$CI_DEV_CONTROL'.length);
    if (value === template || value.startsWith(template + '/')) return root + value.slice(template.length);
    return value;
  };
  const command = spec => {
    if (!spec) return spec;
    const result = { ...spec, cwd: substitute(spec.cwd), args: spec.args.map(substitute),
      env: { ...Object.fromEntries(Object.entries(spec.env ?? {}).map(([key, value]) => [key, substitute(value)])),
        PUDDLES_CI_DEV_ROOT: root, PUDDLES_CI_DEV_SERVICES: profile, PUDDLES_CI_DEV_SESSION: binding.session } };
    validateCommand(result);
    if (result.env.PUDDLES_CI_EMPTY_SLOT_BACKEND === 'macos-workspace') {
      result.env.PUDDLES_CI_EMPTY_SLOT_PORTS = JSON.stringify(portNames.map(name=>binding.ports[name]));
    }
    return result;
  };
  const dev = { ...config.dev, runtime: substitute(config.dev.runtime) };
  for (const key of ['stop', 'start', 'health', 'tests', 'prepare', 'postInstall']) {
    if (config.dev[key]) dev[key] = command(config.dev[key]);
  }
  const devCleanup = command(config.devCleanup);
  separate([root, config.registry, config.runs, config.controller.root,
    config.controller.backup.root, config.controller.test.runtime, config.controller.prod.runtime]);
  for (const item of config.controller.backup.paths) separate([root, item.path]);
  if (dev.runtime !== join(root, 'runtime')) throw Error('DEV runtime is outside the session slot');
  return { development: binding, root, profile, dev, devCleanup,
    gateDigest: digest({ development: binding, dev, devCleanup }) };
}

export function developmentEnvironment(config, manifest, environment) {
  if (!config.development) return environment;
  const resolved = resolveDevelopment(config, manifest);
  if (!resolved.development) return environment;
  const root = resolved.root;
  return { ...environment, slotRoot: root, runtime: join(root, 'runtime'),
    stateDir: join(root, 'state'), configPath: join(root, 'state/openclaw.json'),
    heldConfigPath: join(root, 'state/held.json'), heldGatewayPort: resolved.development.ports.held };
}
