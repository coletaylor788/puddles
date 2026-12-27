import { createHash } from 'node:crypto';
import { readFileSync, lstatSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { atomicJson, canonical, contains, copy, readJson, separate, snapshotTreeHash } from './files.mjs';

// Do not treat dangling links or access errors as absent files.
function absent(path) {
  try { lstatSync(path); return false; }
  catch (error) { if (error.code === 'ENOENT') return true; throw error; }
}

// The active controller copies the outgoing runtime. A gateway with a native
// workspace plugin can still require Docker for rollback if it ships an image.
function recoveryBackend(config, fromSnapshot, manifestDigest) {
  const format = config.recoveryFormat;
  if (!format) return undefined;
  const previous = format.previousSnapshot;
  const browserSpecs = fromSnapshot && previous && manifestDigest === previous.manifestSha256
    ? previous.browserSpecs : format.browserSpecs;
  const path = name => fromSnapshot ? join(config.root, name) : config.paths.find(entry => entry.name === name).path;
  const runtime = path(format.runtimeName), marker = join(runtime, 'ci-runtime.json');
  const settings = readJson(path(format.configName));
  const defaults = settings.agents?.defaults?.sandbox;
  if (absent(marker)) {
    if (previous) throw Error('Browser transition requires a native runtime');
    const sandbox = readJson(join(runtime, 'sandbox-tools/manifest.json'));
    if (!/^sha256:[a-f0-9]{64}$/.test(sandbox.image) || defaults?.docker?.image !== sandbox.image)
      throw Error('Legacy recovery sandbox image differs from the stopped runtime');
    return 'docker';
  }
  if (!lstatSync(marker).isFile()) throw Error('Invalid recovery runtime marker');
  const value = readJson(marker);
  if (value?.version !== 1 || value.backend !== 'macos-workspace' || Object.keys(value).length !== 2 ||
      !absent(join(runtime,'sandbox-tools')) || !absent(join(runtime,'browser-image')))
    throw Error('Unknown or mixed recovery runtime');
  if (defaults?.backend !== value.backend || !settings.plugins?.entries?.['macos-workspace']?.enabled)
    throw Error('Native recovery configuration differs from the runtime');
  for (const agent of [{sandbox: defaults}, ...Object.values(settings.agents.entries ?? {}), ...(settings.agents.list ?? [])]) {
    const sandbox = agent.sandbox;
    if (sandbox && ((sandbox.backend ?? defaults.backend) !== value.backend || sandbox.browser?.enabled ||
        Object.hasOwn(sandbox.browser ?? {}, 'image') || Object.hasOwn(sandbox.docker ?? {}, 'image')))
      throw Error('Native recovery configuration contains a Docker binding');
  }
  const plugin = settings.plugins?.entries?.['agent-browser'];
  const primary = plugin?.config?.args?.[1], others = Object.values(plugin?.config?.additionalAgents ?? {});
  const configured = plugin?.enabled ? [primary,...others] : [];
  if (configured.length !== browserSpecs.length || configured.some((path,i) => path !== browserSpecs[i]))
    throw Error('Configured browser controllers differ from the expected recovery identities');
  for (const specPath of configured) {
    if (!isAbsolute(specPath ?? '') || resolve(specPath) !== specPath) throw Error('Invalid recovery browser path');
    const entry = config.paths.find(item => contains(item.path, specPath));
    if (!entry) throw Error('Recovery browser specification is outside the backup');
    const location = fromSnapshot ? join(config.root, entry.name, relative(entry.path,specPath)) : specPath;
    canonical(location);
    const spec = readJson(location), control = dirname(specPath);
    const single = Object.hasOwn(spec, 'additionalStopSpec');
    const multiple = Object.hasOwn(spec, 'additionalStopSpecs');
    const stops = multiple ? spec.additionalStopSpecs : single ? [spec.additionalStopSpec] : [];
    const invalidStops = specPath === primary
      ? (single && multiple) || !Array.isArray(stops) || stops.length !== others.length ||
        stops.some((stop, index) => stop !== others[index])
      : single || multiple;
    if (![2,3].includes(spec.version) || (spec.version === 3 && (!Number.isInteger(spec.cdpPort) || spec.cdpPort < 1024 || spec.cdpPort > 65535)) || spec.stateDir !== control || spec.profile !== join(control,'native-profile') ||
        spec.downloads !== join(control,'downloads') || invalidStops)
      throw Error('Recovery browser specification is mixed or outside its assigned identity');
  }
  return value.backend;
}

export function validateBackup(config) {
  canonical(config.root);
  if (!Array.isArray(config.paths) || !config.paths.length) throw new Error('Backup requires explicit paths');
  const names = new Set();
  for (const entry of config.paths) {
    if (!/^[a-z][a-z0-9-]*$/.test(entry.name) || names.has(entry.name)) throw new Error('Backup entry names must be unique');
    if (entry.allowAbsent !== undefined && typeof entry.allowAbsent !== 'boolean') throw new Error('Backup allowAbsent must be boolean');
    names.add(entry.name);
  }
  separate([config.root, ...config.paths.map(entry => entry.path)]);
  if (config.recoveryFormat !== undefined) {
    const {runtimeName, configName, browserSpecs} = config.recoveryFormat;
    if (!Array.isArray(browserSpecs) || new Set(browserSpecs).size !== browserSpecs.length ||
        browserSpecs.some(path => !isAbsolute(path ?? '') || resolve(path) !== path ||
          !config.paths.some(entry => contains(entry.path,path))))
      throw Error('Recovery format requires an explicit list of covered browser identities');
    const previous = config.recoveryFormat.previousSnapshot;
    if (previous !== undefined && (!previous || typeof previous.manifestSha256 !== 'string' ||
        !/^[a-f0-9]{64}$/.test(previous.manifestSha256) || !Array.isArray(previous.browserSpecs) ||
        !previous.browserSpecs.length || previous.browserSpecs.length >= browserSpecs.length ||
        previous.browserSpecs.some((path, index) => path !== browserSpecs[index])))
      throw Error('Expected a pinned prior snapshot with an ordered subset of browser identities');
    if (runtimeName === configName || ![runtimeName,configName].every(key =>
        names.has(key) && !config.paths.find(entry => entry.name === key).allowAbsent))
      throw Error('Recovery format requires distinct mandatory runtime and configuration entries');
  }
}
export function verifyLiveRecovery(config) {
  validateBackup(config);
  return recoveryBackend(config, false);
}

export function verifyBackup(config) {
  validateBackup(config);
  const bytes = readFileSync(join(config.root, 'backup.json'));
  const manifest = JSON.parse(bytes);
  if (![1,2].includes(manifest.version) || (manifest.version === 2 && !config.recoveryFormat) || manifest.status !== 'valid' || manifest.paths.length !== config.paths.length) throw new Error('No verified recovery backup');
  for (const [index, entry] of config.paths.entries()) {
    const saved = manifest.paths[index];
    const snapshot = join(config.root, entry.name);
    if (saved.name !== entry.name || saved.path !== entry.path || saved.allowAbsent !== entry.allowAbsent) throw new Error('Recovery backup changed');
    if (saved.absent === true) {
      if (entry.allowAbsent !== true || saved.sha256 !== null || !absent(snapshot)) throw new Error('Recovery backup changed');
    } else if (saved.absent !== undefined || snapshotTreeHash(snapshot) !== saved.sha256) throw new Error('Recovery backup changed');
  }
  const backend = recoveryBackend(config, true, createHash('sha256').update(bytes).digest('hex'));
  if ((manifest.version === 2 && manifest.backend !== backend) || (manifest.version === 1 && backend === 'macos-workspace'))
    throw Error('Recovery format differs from the captured runtime');
  return manifest;
}
export async function replaceBackup(config, service, run) {
  validateBackup(config);
  if (config.recoveryFormat?.previousSnapshot) recoveryBackend(config, false);
  await run(service.health, 'backup-health');
  // Stop all application writers before capturing SQLite, configuration, or files.
  try {
    await run(service.stop, 'backup-stop');
    const backend = recoveryBackend(config, false);
    mkdirSync(config.root, { recursive: true, mode: 0o700 });
    atomicJson(join(config.root, 'backup.json'), { version: 1, status: 'invalid' });
    // The accepted policy intentionally discards the previous generation first.
    rmSync(config.root, { recursive: true });
    mkdirSync(config.root, { recursive: true, mode: 0o700 });
    atomicJson(join(config.root, 'backup.json'), { version: 1, status: 'capturing' });
    const paths = [];
    for (const entry of config.paths) {
      if (entry.allowAbsent === true && absent(entry.path)) {
        paths.push({ ...entry, absent: true, sha256: null });
        continue;
      }
      copy(entry.path, join(config.root, entry.name));
      const sha256 = snapshotTreeHash(join(config.root, entry.name));
      if (sha256 !== snapshotTreeHash(entry.path)) throw new Error('Backup does not match stopped production');
      paths.push({ ...entry, sha256 });
    }
    for (const entry of paths) if (entry.absent && !absent(entry.path)) throw new Error('Absent backup path appeared during capture');
    atomicJson(join(config.root, 'backup.json'), { ...(backend ? {version:2, backend} : {version:1}), status: 'valid', paths });
    return verifyBackup(config);
  } finally {
    // Capture failure must never leave the unchanged production service stopped.
    await run(service.start, 'backup-restart');
    await run(service.health, 'backup-restarted-health');
  }
}
export async function restoreBackup(config, service, run) {
  const manifest = verifyBackup(config);
  await run(service.stop, 'restore-stop');
  for (const [index, entry] of config.paths.entries()) {
    rmSync(entry.path, { recursive: true, force: true });
    if (!manifest.paths[index].absent) {
      copy(join(config.root, entry.name), entry.path);
      if (snapshotTreeHash(entry.path) !== manifest.paths[index].sha256) throw Error('Restored data differs from the verified backup');
    }
  }
  await run(service.start, 'restore-start');
  await run(service.health, 'restore-health');
}

// Copy into an exclusively created directory. Preserve saved link text as data.
// Starting services requires separate application-specific, recording-only bindings.
export function materializeNativeBackup(config, destination) {
  const manifest = verifyBackup(config);
  if (manifest.version !== 2 || manifest.backend !== 'macos-workspace') throw Error('Expected a verified native backup');
  separate([destination, config.root, ...config.paths.map(entry => entry.path)]);
  mkdirSync(destination, {mode:0o700});
  for (const entry of manifest.paths) {
    if (entry.absent) continue;
    const target = join(destination, entry.name);
    copy(join(config.root, entry.name), target);
    if (snapshotTreeHash(target) !== entry.sha256) throw Error('Isolated recovery copy differs from the verified backup');
  }
  return manifest;
}
