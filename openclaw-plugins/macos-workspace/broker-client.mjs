import { randomBytes } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { createConnection } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { ensureWorkspaceBroker } from './broker-lifecycle.mjs';

function ancestorContains(root, path) {
  const identity = statSync(root, { bigint: true });
  for (let cursor = path; ; cursor = dirname(cursor)) {
    const component = statSync(cursor, { bigint: true });
    if (component.dev === identity.dev && component.ino === identity.ino) return true;
    if (cursor === dirname(cursor)) return false;
  }
}

export function verifyBrokerState(directory, mounts, helpersDir = import.meta.dirname) {
  if (!directory || resolve(directory) !== directory || realpathSync(directory) !== directory) {
    throw new Error('Expected canonical native broker state');
  }
  const stat = lstatSync(directory, { bigint: true });
  if (!stat.isDirectory() || stat.uid !== BigInt(process.getuid()) || (stat.mode & 0o077n) !== 0n) {
    throw new Error('Expected private native broker state');
  }
  for (const mount of mounts) {
    if (ancestorContains(mount.path, directory) || ancestorContains(directory, mount.path)) {
      throw new Error('Broker state overlaps a workspace mount');
    }
    if (!mount.readOnly && ancestorContains(mount.path, helpersDir)) {
      throw new Error('Native broker helpers overlap a writable workspace mount');
    }
  }
  return stat;
}

export async function prepareBrokerExec(directory, spec, assertCurrent, helpersDir = import.meta.dirname, isCancelled) {
  const relay = join(helpersDir, 'relay.py');
  const stat = verifyBrokerState(directory, []);
  let row = JSON.parse(readFileSync(join(directory, 'service-generation.json'), 'utf8'));
  if (row.status === 'stopped' && row.admission === 'open') {
    await ensureWorkspaceBroker(directory, undefined, helpersDir);
    row = JSON.parse(readFileSync(join(directory, 'service-generation.json'), 'utf8'));
  }
  if (row.pid !== process.pid || row.status !== 'started' || row.admission !== 'open' || row.stateDir !== directory) {
    throw new Error('This Gateway does not own a running native workspace broker');
  }
  const token = randomBytes(32).toString('hex');
  // Darwin's file-ID namespace avoids the sockaddr_un path limit for deep
  // worktrees, and selects the verified control directory by filesystem identity.
  const path = '/.vol/' + stat.dev + '/' + stat.ino + '/control.sock';
  const socket = createConnection(path);
  const lines = createInterface({ input: socket });
  let confirmed = false;
  let failure;
  let closed;
  const ended = new Promise(resolveEnd => { closed = resolveEnd; });
  let accept;
  let decline;
  const ready = new Promise((resolveReady, rejectReady) => { accept = resolveReady; decline = rejectReady; });
  const timer = setTimeout(() => socket.destroy(new Error('Native broker admission timed out')), 5_000);
  const recordError = error => {
    failure ??= error;
    decline(failure);
  };
  socket.on('error', recordError);
  lines.on('error', recordError);
  socket.on('close', () => {
    clearTimeout(timer);
    lines.close();
    if (!confirmed) recordError(new Error('Native broker closed without confirming execution stopped'));
    closed();
  });
  socket.once('connect', () => {
    socket.write(JSON.stringify({ op: 'prepare', token, generation: row.generation,
      spec: { argv: spec.argv, cwd: spec.cwd, env: spec.env } }) + '\n');
  });
  lines.on('line', line => {
    if (line === 'READY') {
      clearTimeout(timer);
      accept();
    } else if (line === 'CHECK') {
      if (socket.writableEnded || socket.destroyed) return;
      if (isCancelled?.()) {
        // Decline a claimed relay without granting dispatch. DONE still has
        // to arrive before the supervisor acknowledges the requested stop.
        socket.end();
        return;
      }
      try {
        assertCurrent();
        socket.write('GO\n');
      } catch (error) {
        recordError(error);
        socket.end();
      }
    } else if (line === 'DONE') {
      confirmed = true;
    } else {
      recordError(new Error(line));
    }
  });
  await ready;
  return {
    argv: ['/usr/bin/python3', '-I', '-B', '-S', relay, directory, row.generation, token],
    cwd: dirname(relay), env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' }, stdinMode: spec.stdinMode, assertCurrent,
    finalizeToken: {
      generation: row.generation,
      signal(op, timeoutMs, check) {
        return signalJob(path, row.generation, token, op, timeoutMs, check);
      },
      async close() {
        // The broker treats EOF as cancellation and can still send its stop proof.
        if (!socket.destroyed && !socket.writableEnded) socket.end();
        const deadline = setTimeout(() => socket.destroy(new Error('Native command cleanup timed out')), 8000);
        try { await ended; } finally { clearTimeout(deadline); }
        if (!confirmed) throw new Error('Writer stop is unverified', { cause: failure });
        if (failure) throw failure;
      },
      get confirmed() { return confirmed; },
    },
  };
}

function signalJob(path, generation, token, op, timeoutMs, assertCurrent) {
  return new Promise((resolveSignal, rejectSignal) => {
    const socket = createConnection(path);
    const lines = createInterface({ input: socket });
    const timer = setTimeout(() => socket.destroy(new Error('Native command signal timed out')), timeoutMs);
    socket.on('error', rejectSignal);
    lines.on('error', rejectSignal);
    socket.once('close', () => {
      clearTimeout(timer);
      lines.close();
      rejectSignal(new Error('Native command signal was not acknowledged'));
    });
    socket.once('connect', () => {
      socket.write(JSON.stringify({ generation, token, op }) + '\n');
    });
    lines.on('line', line => {
      if (line === 'CHECK') {
        try {
          assertCurrent();
          socket.write('GO\n');
        } catch (error) {
          rejectSignal(error);
          socket.destroy();
        }
      } else {
        if (line === 'SENT' || line === 'EMPTY') resolveSignal(line === 'SENT');
        else rejectSignal(new Error(line));
        socket.destroy();
      }
    });
  });
}
