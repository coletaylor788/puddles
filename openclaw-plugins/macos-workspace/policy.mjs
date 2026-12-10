import { realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

const systemRoots = ['/bin', '/usr/bin', '/usr/lib', '/System/Library'];
const inside = (root, path) => path === root || path.startsWith(root + '/');

function rootPath(path) {
  if (typeof path !== 'string' || !isAbsolute(path) || path.includes('\0')) {
    throw new Error('Expected an absolute mounted directory');
  }
  const canonical = realpathSync(path);
  if (canonical === '/' || !statSync(canonical).isDirectory()) {
    throw new Error('Expected an existing directory other than the filesystem root');
  }
  return canonical;
}

// The trusted caller supplies the workspace and mount configuration for this agent.
// Guest paths are aliases for cwd selection. The kernel sees canonical macOS paths.
export function createWorkspacePolicy(params, protectedSkills = [], toolchainRoots = []) {
  const { cfg, workspaceDir, agentWorkspaceDir, readOnlyResourceMounts = [] } = params;
  if (!['none', 'ro', 'rw'].includes(cfg.workspaceAccess)) {
    throw new Error('Unknown workspace access mode');
  }
  const workspace = rootPath(workspaceDir);
  const mounts = [];
  function add(host, target, readOnly) {
    if (!isAbsolute(target) || resolve(target) === '/') throw new Error('Invalid mount target');
    const path = rootPath(host);
    const alias = resolve(target);
    const existing = mounts.find(m => m.alias === alias);
    if (existing) {
      if (existing.path !== path || existing.readOnly !== readOnly) throw new Error('Conflicting mount target');
      return;
    }
    const { dev, ino } = statSync(path, { bigint: true });
    mounts.push({ path, alias, readOnly, dev, ino });
  }
  const workdir = cfg.docker.workdir ?? '/workspace';
  add(workspace, workdir, cfg.workspaceAccess === 'ro');
  if (cfg.workspaceAccess !== 'none' && agentWorkspaceDir && rootPath(agentWorkspaceDir) !== workspace) {
    add(agentWorkspaceDir, '/agent', cfg.workspaceAccess === 'ro');
  }
  for (const spec of cfg.docker.binds ?? []) {
    const [host, target, mode = 'rw', ...extra] = spec.split(':');
    if (!target || extra.length || !['rw', 'ro'].includes(mode)) throw new Error('Unsupported bind options');
    add(host, target, mode === 'ro');
  }
  for (const { hostPath, containerPath } of [...protectedSkills, ...readOnlyResourceMounts]) {
    add(hostPath, containerPath, true);
  }
  // Native files have one permission profile across all aliases.
  // Never apply a wider grant to an explicitly read-only source.
  for (const writable of mounts.filter(m => !m.readOnly)) {
    if (mounts.some(m => m.readOnly && inside(m.path, writable.path))) {
      throw new Error('Writable mount lies inside a read-only mount');
    }
  }
  const maskPaths = [];
  for (const spec of cfg.docker.tmpfs ?? []) {
    const [target, options = '', ...extra] = spec.split(':');
    if (!isAbsolute(target) || extra.length) throw new Error('Unsupported tmpfs mount');
    // Standard transient Linux paths have no host grant in a native profile.
    if (['/tmp', '/var/tmp', '/run'].includes(target)) continue;
    if (!options.split(',').some(option => /^mode=0{1,4}$/.test(option))) {
      throw new Error('Native sandbox supports only inaccessible tmpfs masks under a mounted directory');
    }
    const parent = mounts.filter(m => inside(m.alias, target)).sort((a, b) => b.alias.length - a.alias.length)[0];
    if (!parent || target === parent.alias) throw new Error('Mask must be inside a configured mount');
    const mask = join(parent.path, relative(parent.alias, target));
    if (mounts.some(m => inside(mask, m.path))) throw new Error('Mask conflicts with a configured mount');
    try {
      if (realpathSync(mask) !== mask) throw new Error('Mask source must have a canonical physical spelling');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    maskPaths.push(mask);
  }
  const parameters = new Map();
  function filter(op, path) {
    if (!parameters.has(path)) parameters.set(path, 'PATH_' + parameters.size);
    return '(' + op + ' (param "' + parameters.get(path) + '"))';
  }
  const lines = [
    '(version 1)',
    '(deny default)',
    '(import "dyld-support.sb")',
    '(allow process-fork process-exec* sysctl-read mach-bootstrap syscall*)',
    '(deny sysctl-read (sysctl-name "kern.procargs" "kern.procargs2"))',
    '(allow file-read* (literal "/private/var/select/sh"))',
    '(allow file-read* file-write-data (literal "/dev/null"))',
    '(allow file-read* (literal "/dev/urandom") (literal "/dev/random"))',
  ];
  const executables = [...systemRoots, ...toolchainRoots.map(rootPath)];
  for (const path of executables) {
    if (mounts.some(m => !m.readOnly && (inside(m.path, path) || inside(path, m.path)))) {
      throw new Error('Executable runtime overlaps a writable mount');
    }
  }
  for (const path of executables) lines.push('(allow file-map-executable file-read* ' + filter('subpath', path) + ')');
  const anchors = new Set();
  for (const executable of executables) {
    for (let path = dirname(executable); path !== '/'; path = dirname(path)) anchors.add(path);
  }
  for (const mount of mounts) {
    lines.push('(allow file-read* ' + filter('subpath', mount.path) + ')');
    if (!mount.readOnly) lines.push('(allow file-write* ' + filter('subpath', mount.path) + ')');
    for (let path = mount.path; path !== '/'; path = dirname(path)) anchors.add(path);
  }
  const readOnlyPaths = new Set(mounts.filter(m => m.readOnly).map(m => m.path));
  // A read-only skill can be materialized outside the workspace while its
  // advertised guest alias sits inside it. Protect both physical names.
  for (const mount of mounts.filter(m => m.readOnly)) {
    for (const parent of mounts.filter(m => m !== mount && inside(m.alias, mount.alias))) {
      readOnlyPaths.add(join(parent.path, relative(parent.alias, mount.alias)));
    }
  }
  for (const path of readOnlyPaths) {
    lines.push('(deny file-write* ' + filter('subpath', path) + ')');
    for (let cursor = path; cursor !== '/'; cursor = dirname(cursor)) anchors.add(cursor);
  }
  for (const path of anchors) {
    lines.push('(allow file-read-metadata ' + filter('literal', path) + ')');
    lines.push('(deny file-write-unlink ' + filter('literal', path) + ')');
  }
  for (const path of maskPaths) {
    lines.push('(deny file-read* file-write* file-map-executable ' + filter('subpath', path) + ')');
    for (let cursor = dirname(path); cursor !== '/'; cursor = dirname(cursor)) {
      lines.push('(deny file-write-unlink ' + filter('literal', cursor) + ')');
    }
  }
  const sandboxArgs = [];
  for (const [path, name] of parameters) sandboxArgs.push('-D', name + '=' + path);
  sandboxArgs.push('-p', lines.join('\n'));

  function assertCurrent() {
    for (const { path, dev, ino } of mounts) {
      const current = statSync(path, { bigint: true });
      if (realpathSync(path) !== path || current.dev !== dev || current.ino !== ino) {
        throw new Error('Mounted directory changed since the sandbox was prepared');
      }
    }
  }
  const hostMounts = [...mounts].sort((a, b) => b.path.length - a.path.length);
  const aliases = [...mounts].sort((a, b) => b.alias.length - a.alias.length);
  function fileTarget(filePath, cwd = workspace) {
    if (!isAbsolute(cwd) || typeof filePath !== 'string' || !filePath || filePath.includes('\0')) {
      throw new Error('Invalid sandbox path');
    }
    const normalized = resolve(cwd, filePath);
    const alias = aliases.find(m => inside(m.alias, normalized));
    const host = alias ? join(alias.path, relative(alias.alias, normalized)) : normalized;
    const mount = hostMounts.find(m => inside(m.path, host));
    if (!mount || maskPaths.some(mask => inside(mask, host))) throw new Error('Path outside configured mounts');
    return { host, mount, withinMount: relative(mount.path, host) };
  }
  function resolveWorkdir(path = workspace) {
    if (!isAbsolute(path)) throw new Error('Expected an absolute workdir');
    const { host: candidate } = fileTarget(path);
    const host = rootPath(candidate);
    if (!mounts.some(m => inside(m.path, host))) throw new Error('Workdir outside configured mounts');
    return host;
  }
  function shellSpec(command, cwd, args = [], stdin = false) {
    assertCurrent();
    return {
      argv: ['/usr/bin/sandbox-exec', ...sandboxArgs, '/bin/sh', '-c', command, 'openclaw-exec', ...args],
      env: { HOME: workspace, TMPDIR: workspace, PATH: '/usr/bin:/bin', LC_ALL: 'C',
        OPENCLAW_MOUNTS_JSON: JSON.stringify(Object.fromEntries(mounts.map(m => [m.alias, m.path]))) },
      cwd: resolveWorkdir(cwd),
      stdinMode: stdin ? 'pipe-open' : 'pipe-closed',
      assertCurrent,
    };
  }
  return { workspace, mounts, shellSpec, resolveWorkdir, fileTarget, assertCurrent };
}
