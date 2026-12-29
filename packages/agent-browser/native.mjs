import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { startBrowserProxy } from './egress.mjs';
import { startHostChrome, stopHostChrome } from './host-chrome.mjs';

const cli = fileURLToPath(new URL('./upstream/bin/agent-browser.js', import.meta.url));
export function validateNative(spec) {
  const keys = new Set(['version','stateDir','executable','profile','downloads','headless','timezone','additionalStopSpec','additionalStopSpecs','cdpPort','downloadPdfs']);
  if (Object.keys(spec).some(key => !keys.has(key))) throw new Error('Unsupported native browser setting');
  if (![2,3].includes(spec.version) || typeof spec.headless !== 'boolean') throw new Error('Invalid native browser spec');
  if (spec.version === 3 && (!Number.isInteger(spec.cdpPort) || spec.cdpPort < 1024 || spec.cdpPort > 65535))
    throw new Error('Explicit native Chrome CDP port required');
  if (spec.version === 2 && spec.cdpPort !== undefined) throw new Error('Host Chrome requires specification version 3');
  if (spec.downloadPdfs !== undefined && typeof spec.downloadPdfs !== 'boolean') throw new Error('PDF download preference must be boolean');
  for (const field of ['stateDir','executable','profile','downloads']) {
    if (typeof spec[field] !== 'string' || !isAbsolute(spec[field]) || /[\0\r\n]/.test(spec[field]))
      throw new Error('Absolute native browser binding required: ' + field);
  }
  if (spec.profile !== join(spec.stateDir, 'native-profile') || spec.downloads !== join(spec.stateDir, 'downloads'))
    throw new Error('Native browser requires dedicated profile and downloads in its control directory');
  if (spec.additionalStopSpec !== undefined && spec.additionalStopSpecs !== undefined)
    throw new Error('Use one additional browser shutdown setting');
  const additional = spec.additionalStopSpecs ?? (spec.additionalStopSpec === undefined ? [] : [spec.additionalStopSpec]);
  if (!Array.isArray(additional) || new Set(additional).size !== additional.length)
    throw new Error('Invalid additional browser shutdown specs');
  for (const other of additional) {
    if (typeof other !== 'string' || !isAbsolute(other) || resolve(other) !== other || basename(other) !== 'config.json')
      throw new Error('Invalid additional browser shutdown spec');
    const within = (parent, child) => {
      const path = relative(parent,child);
      return !path || (!isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep));
    };
    const parent=dirname(spec.stateDir), root=dirname(other);
    if (parent === '/' || !within(parent,root) || root === parent || within(root,spec.stateDir) || within(spec.stateDir,root))
      throw new Error('Additional browser shutdown spec must be disjoint within this environment');
  }
  if (spec.timezone !== undefined) new Intl.DateTimeFormat('en-US', { timeZone: spec.timezone });
  return spec;
}
function writeJson(path, data) {
  const temp = path + '.' + randomUUID();
  writeFileSync(temp, JSON.stringify(data) + '\n', { flag: 'wx', mode: 0o600 });
  renameSync(temp, path);
}
function directory(path) {
  mkdirSync(path, { mode: 0o700, recursive: true });
  if (realpathSync(path) !== path) throw new Error('Browser directory must be canonical: ' + path);
}
export function prepareNative(spec) {
  validateNative(spec);
  for (const path of [spec.stateDir, spec.profile, join(spec.profile, 'Default'), spec.downloads,
    join(spec.stateDir, 'home'), join(spec.stateDir, 'native-sockets')]) directory(path);
  const localState = join(spec.profile, 'Local State');
  const prefsPath = join(spec.profile, 'Default/Preferences');
  for (const path of [localState, prefsPath]) {
    const data = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
    (data.select_file_dialogs ??= {}).allowed = false;
    if (path === prefsPath) {
      (data.webrtc ??= {}).ip_handling_policy = 'disable_non_proxied_udp';
      (data.policy ??= {}).url_blocklist = ['file://*','chrome://*','chrome-untrusted://*','devtools://*','chrome-extension://*'];
      data.download = { ...data.download, default_directory: spec.downloads, prompt_for_download: false, extensions_to_open: '' };
      if (spec.downloadPdfs !== undefined) {
        (data.plugins ??= {}).always_open_pdf_externally = spec.downloadPdfs;
      }
    }
    writeJson(path, data);
  }
}
function nativeEnvironment(spec) {
  return { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: join(spec.stateDir, 'home'),
    AGENT_BROWSER_SOCKET_DIR: 'native-sockets', AGENT_BROWSER_SCREENSHOT_DIR: spec.downloads,
    AGENT_BROWSER_CONTENT_BOUNDARIES: '1', AGENT_BROWSER_MAX_OUTPUT: '50000', ...(spec.timezone ? { TZ: spec.timezone } : {}) };
}
function closeDaemonSessions(spec, socketDir, executable) {
  const root = join(spec.stateDir, socketDir);
  if (!lstatSync(root, {throwIfNoEntry:false})) return;
  if (realpathSync(root) !== root) throw new Error('Browser socket directory must be canonical');
  const markers = () => readdirSync(root).filter(name => name.endsWith('.pid') || name.endsWith('.sock'));
  const sessions = markers();
  if (!sessions.length) return;
  for (const name of sessions.filter(name => name.endsWith('.sock'))) {
    if (!lstatSync(join(root, name)).isSocket()) throw new Error('Unrecognized browser daemon socket');
  }
  const pids = sessions.filter(name => name.endsWith('.pid')).map(name => {
    const path = join(root, name);
    if (!lstatSync(path).isFile()) throw new Error('Unrecognized browser daemon PID file');
    const pid = Number(readFileSync(path, 'utf8').trim());
    if (!Number.isSafeInteger(pid) || pid <= 1) throw new Error('Unrecognized browser daemon PID');
    return pid;
  });
  const config = join(spec.stateDir, 'native-config.json');
  const args = existsSync(config) ? ['--config', config] : [];
  execFileSync(process.execPath, [executable, ...args, 'close', '--all'], {
    cwd: spec.stateDir, env: {...nativeEnvironment(spec), AGENT_BROWSER_SOCKET_DIR:socketDir},
    timeout: 15_000, stdio: ['ignore', 'pipe', 'pipe'] });
  const running = pid => {
    try { process.kill(pid, 0); return true; }
    catch (error) { if (error.code === 'ESRCH') return false; throw error; }
  };
  const deadline = Date.now() + 5000;
  while (markers().length || pids.some(running)) {
    if (Date.now() >= deadline) throw new Error('Browser daemon still owns ' + socketDir + ' after Vercel shutdown');
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,50);
  }
}
function closeBrowserClient(spec, executable) {
  closeDaemonSessions(spec, 'native-sockets', executable);
  if (spec.version === 3) return; // The host closes externally launched Chrome separately.
  const singleton = join(spec.profile, 'SingletonLock');
  for (const deadline = Date.now() + 5000; lstatSync(singleton, {throwIfNoEntry:false}); ) {
    const pid = Number(/-(\d+)$/.exec(readlinkSync(singleton))?.[1]);
    if (!Number.isSafeInteger(pid) || pid <= 1) throw new Error('Unrecognized native Chrome profile lock');
    try { process.kill(pid, 0); } catch (error) { if (error.code === 'ESRCH') return; throw error; }
    if (Date.now() >= deadline) throw new Error('Native Chrome still owns its profile after Vercel shutdown');
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,50);
  }
}
export function closeNative(spec, executable = cli) {
  validateNative(spec);
  // Credential administration may precede the first browser session.
  closeDaemonSessions(spec, 'owner-sockets', executable);
  closeBrowserClient(spec, executable);
}
const lockOptions = { stale: 60_000, retries: { retries: 12, minTimeout: 250, maxTimeout: 500, factor: 1.4 },
  staleRecovery: 'remove-if-definitely-stale' };
const sdkModule = name => import('openclaw/plugin-sdk/' + name);
// The host's preexisting shutdown adapter supplies the primary spec. Its
// protected manifest may name other owned controllers in this environment.
export function nativeStopOrder(spec) {
  validateNative(spec);
  const paths = spec.additionalStopSpecs ?? (spec.additionalStopSpec ? [spec.additionalStopSpec] : []);
  if (!paths.length) return [spec];
  if (realpathSync(spec.stateDir) !== spec.stateDir || paths.some(path => realpathSync(path) !== path))
    throw new Error('Browser shutdown bindings must be canonical');
  const others = paths.map(path => {
    const other = validateNative(JSON.parse(readFileSync(path,'utf8')));
    if (other.additionalStopSpec || other.additionalStopSpecs || other.stateDir !== dirname(path) || other.executable !== spec.executable)
      throw new Error('Additional browser shutdown identity differs');
    return other;
  });
  return [...others,spec];
}
export async function stopNative(spec) {
  const { acquireFileLock } = await sdkModule('file-lock');
  for (const owned of nativeStopOrder(spec)) {
    if (!existsSync(owned.stateDir)) continue;
    const lock = await acquireFileLock(join(owned.stateDir, 'native-controller'), lockOptions);
    try { closeNative(owned); if (owned.version === 3) await stopHostChrome(owned); } finally { await lock.release(); }
  }
}
export async function launchNative(spec, { executable = cli, connectionProxy = startBrowserProxy,
    sdk = sdkModule } = {}) {
  validateNative(spec);
  directory(spec.stateDir);
  const { acquireFileLock } = await sdk('file-lock');
  const lock = await acquireFileLock(join(spec.stateDir, 'native-controller'), lockOptions);
  let proxy, child, chrome, forceStop;
  const terminateMcp = () => {
    child?.kill('SIGTERM');
    forceStop ??= setTimeout(() => child?.kill('SIGKILL'), 5000);
    forceStop.unref();
  };
  const abort = new AbortController();
  const stop = () => { abort.abort(new Error('Browser launcher stopped')); terminateMcp(); };
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
  try {
    closeBrowserClient(spec, executable);
    if (spec.version === 3) await stopHostChrome(spec);
    prepareNative(spec);
    const { resolvePinnedHostnameWithPolicy } = await sdk('ssrf-runtime');
    proxy = await connectionProxy(host => resolvePinnedHostnameWithPolicy(host, { signal: AbortSignal.timeout(10_000) }));
    const config = join(spec.stateDir, 'native-config.json');
    const settings = { headed: !spec.headless, executablePath: spec.executable, profile: spec.profile,
      downloadPath: spec.downloads, proxy: proxy.url, proxyBypass: '<-loopback>',
      args: ['--disable-quic','--webrtc-ip-handling-policy=disable_non_proxied_udp','--disable-sync',
        '--disable-extensions','--disable-background-networking','--disable-component-update','--no-first-run'].join('\n') };
    const env = { ...nativeEnvironment(spec), HTTP_PROXY: proxy.url, HTTPS_PROXY: proxy.url, ALL_PROXY: proxy.url, NO_PROXY: '' };
    if (spec.version === 3) {
      chrome = await startHostChrome(spec, proxy.url, nativeEnvironment(spec), {signal:abort.signal});
      for (const key of ['headed','executablePath','profile','args','proxyBypass']) delete settings[key];
      settings.cdp = chrome.endpoint;
      env.AGENT_BROWSER_CDP = chrome.endpoint;
    }
    abort.signal.throwIfAborted();
    writeJson(config, settings);
    child = spawn(process.execPath, [executable, 'mcp', '--tools', 'all', '--config', config], {
      env, cwd: spec.stateDir, stdio: 'inherit' });
    const finished = once(child, 'close');
    let browserExited = false;
    if (chrome) chrome.closed.then(() => { browserExited = true; terminateMcp(); });
    const [code, signal] = await finished;
    if (browserExited && !abort.signal.aborted) throw new Error('Host Chrome exited while MCP was active');
    if (code && !signal) throw new Error('Native browser MCP exited with code ' + code);
  } finally {
    clearTimeout(forceStop);
    process.off('SIGINT', stop); process.off('SIGTERM', stop);
    try { closeBrowserClient(spec, executable); }
    finally {
      try { if (spec.version === 3) await stopHostChrome(spec, chrome); }
      finally { try { await proxy?.close(); } finally { await lock.release(); } }
    }
  }
}
