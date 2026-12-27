// The host owns Chrome. Stock agent-browser attaches to the owned CDP endpoint.
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, readFileSync, rmSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

export function chromeArguments(spec, proxy) {
  return [`--remote-debugging-port=${spec.cdpPort}`, '--remote-debugging-address=127.0.0.1',
    `--user-data-dir=${spec.profile}`, `--proxy-server=${proxy}`, '--proxy-bypass-list=<-loopback>',
    '--disable-quic', '--webrtc-ip-handling-policy=disable_non_proxied_udp', '--disable-sync',
    '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--no-first-run',
    '--disable-backgrounding-occluded-windows', '--disable-default-apps', '--disable-hang-monitor',
    '--disable-popup-blocking', '--disable-prompt-on-repost', '--disable-features=Translate', '--metrics-recording-only',
    '--no-default-browser-check', '--password-store=basic', '--use-mock-keychain', ...(spec.headless ? ['--headless=new'] : []), 'about:blank'];
}
function identity(pid) {
  try {
    const output = execFileSync('/bin/ps', ['-ww', '-p', String(pid), '-o', 'stat=', '-o', 'lstart=', '-o', 'command='], {
      encoding: 'utf8', timeout: 3000, stdio: ['ignore','pipe','pipe'],
    }).trim();
    if (!output || /^\S*[ZE]/.test(output)) return '';
    return output.replace(/^\S+\s+/, '');
  } catch (error) { if (error.status === 1) return ''; throw error; }
}
const markerPath = spec => join(spec.stateDir, 'host-chrome.json');
function record(spec, data) {
  const path = markerPath(spec), temporary = path + '.' + randomUUID();
  writeFileSync(temporary, JSON.stringify(data) + '\n', { flag:'wx', mode:0o600 });
  renameSync(temporary, path);
}
function readRecord(spec) {
  const path = markerPath(spec);
  if (!existsSync(path)) return;
  const data = JSON.parse(readFileSync(path, 'utf8'));
  if (data.version !== 1 || data.executable !== spec.executable || data.profile !== spec.profile
    || data.cdpPort !== spec.cdpPort || !Number.isSafeInteger(data.pid) || data.pid <= 1
    || typeof data.identity !== 'string' || !data.identity || typeof data.chromeCommand !== 'string') throw new Error('Host Chrome ownership differs');
  return data;
}
export async function stopHostChrome(spec, owned) {
  const data = readRecord(spec);
  if (!data) {
    if (owned && !owned.exited()) {
      owned.child.kill('SIGTERM');
      await Promise.race([owned.closed, delay(5000)]);
      if (!owned.exited()) owned.child.kill('SIGKILL');
      await Promise.race([owned.closed, delay(5000)]);
      if (!owned.exited()) throw new Error('Unrecorded Chrome child remains after shutdown');
    }
    return;
  }
  const expected = (waitForExit = false) => {
    const actual = identity(data.pid);
    if (actual && actual !== data.identity) {
      const command = actual.slice(24).trim();
      if (actual.slice(0,24) !== data.identity.slice(0,24) ||
        (!waitForExit && !(command === data.chromeCommand || command.endsWith(' ' + data.chromeCommand))))
        throw new Error('Host Chrome process identity changed');
    }
    return Boolean(actual);
  };
  if (owned && owned.child.pid !== data.pid) throw new Error('Host Chrome child identity differs');
  const signal = name => {
    try { process.kill(data.pid, name); }
    catch (error) { if (error.code !== 'ESRCH') throw error; }
  };
  if (expected()) signal('SIGTERM');
  for (const deadline = Date.now() + 10_000; ; ) {
    // A signalled process can change its displayed command while exiting.
    // Waiting still requires the same start identity; another signal requires
    // the exact owned command again, including before forced shutdown.
    if ((!owned || owned.exited()) && !expected(true)) break;
    if (Date.now() >= deadline) {
      if (expected()) signal('SIGKILL');
      for (const forceDeadline = Date.now() + 5000; expected(true) || (owned && !owned.exited()); ) {
        if (Date.now() >= forceDeadline) throw new Error('Host Chrome remains after shutdown');
        await delay(50);
      }
      break;
    }
    await delay(50);
  }
  if (owned) await owned.closed;
  rmSync(markerPath(spec));
}
async function available(port) {
  const server = createServer();
  await new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', ok);
  });
  await new Promise((ok, fail) => server.close(error => error ? fail(error) : ok()));
}
export async function startHostChrome(spec, proxy, env, { signal, timeoutMs = 20_000 } = {}) {
  signal?.throwIfAborted();
  await available(spec.cdpPort);
  signal?.throwIfAborted();
  const args = chromeArguments(spec, proxy);
  // This child cannot execute Chrome until its PID has been recorded durably.
  // If the parent dies before that handoff, IPC disconnect makes it exit.
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--worker'], {
    env, cwd:spec.stateDir, stdio:['ignore','ignore','pipe','ipc'],
  });
  let exited = false, failure, endpoint, output = '';
  const closed = new Promise(resolve => {
    child.once('error', error => { failure = error; });
    child.once('close', (code, signal) => { exited = true; resolve({code,signal}); });
  });
  const owned = {child,closed,exited:()=>exited};
  child.stderr.on('data', bytes => {
    output = (output + bytes.toString()).slice(-16_384);
    endpoint = /DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[a-zA-Z0-9-]+)/.exec(output)?.[1] ?? endpoint;
  });
  try {
    // Record the exact child and start identity, never infer ownership from a port.
    await new Promise((ok, fail) => { child.once('spawn', ok); child.once('error', fail); });
    const processIdentity = identity(child.pid);
    if (!processIdentity) throw new Error('Chrome exited before ownership was recorded');
    record(spec, { version:1, pid:child.pid, identity:processIdentity, executable:spec.executable,
      profile:spec.profile, cdpPort:spec.cdpPort, chromeCommand:[spec.executable,...args].join(' ') });
    child.send({executable:spec.executable,args,env});
    for (const deadline = Date.now() + timeoutMs; Date.now() < deadline; ) {
      signal?.throwIfAborted();
      if (failure) throw failure;
      if (exited) throw new Error('Host Chrome exited before CDP readiness');
      if (endpoint) {
        if (new URL(endpoint).port !== String(spec.cdpPort)) throw new Error('Host Chrome CDP port differs');
        try {
          const response = await fetch(`http://127.0.0.1:${spec.cdpPort}/json/version`, {
            signal:AbortSignal.any([AbortSignal.timeout(1000), ...(signal ? [signal] : [])]),
          });
          const data = await response.json();
          if (response.ok && data.webSocketDebuggerUrl === endpoint) return {...owned,endpoint};
        } catch { signal?.throwIfAborted(); }
      }
      await delay(50, undefined, {signal});
    }
    throw new Error('Host Chrome CDP startup timed out');
  } catch (error) {
    try { await stopHostChrome(spec, owned); }
    catch (cleanup) { throw new AggregateError([error,cleanup], 'Chrome startup and cleanup failed'); }
    throw error;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '--worker') {
  if (!process.send) throw new Error('Chrome worker requires its owning launcher');
  process.once('disconnect', () => process.exit(1));
  process.once('message', ({executable,args,env}) => {
    process.execve(executable, [executable,...args], env);
  });
}
