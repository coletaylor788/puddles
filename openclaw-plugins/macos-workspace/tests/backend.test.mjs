import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test, { after, before } from 'node:test';
import { createBrokerService } from '../broker-lifecycle.mjs';
import { createMacBackend } from '../backend.mjs';

const onMac = { skip: process.platform !== 'darwin' };
let brokerStateDir;
let service;
before(async () => {
  if (process.platform !== 'darwin') return;
  brokerStateDir = mkdtempSync(join(realpathSync(process.cwd()), '.macos-backend-service-'));
  service = createBrokerService({ brokerStateDir });
  await service.start();
});
after(async () => {
  if (service) {
    await service.stop();
    rmSync(brokerStateDir, { recursive: true, force: true });
  }
});
function execute(spec, input) {
  return new Promise((resolve, reject) => {
    const child = execFile(spec.argv[0], spec.argv.slice(1), {
      env: spec.env, cwd: spec.cwd, encoding: 'utf8', timeout: 8000,
    }, (error, stdout, stderr) => {
      if (error && typeof error.code !== 'number') reject(error);
      else resolve({ status: error?.code ?? 0, stdout, stderr });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}
function setup(t, overrides = {}) {
  const root = mkdtempSync(join(realpathSync(process.cwd()), '.macos-backend-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = name => join(root, name);
  for (const dir of ['work', 'local', 'reference', 'outside']) mkdirSync(file(dir));
  writeFileSync(file('reference/input'), 'read only');
  symlinkSync(file('outside'), file('work/outside-link'), 'dir');
  const params = {
    scopeKey: 'session:fixture',
    workspaceDir: file('work'), agentWorkspaceDir: file('work'),
    cfg: { docker: { workdir: '/workspace', binds: [file('local') + ':/local', file('reference') + ':/reference:ro'] }, workspaceAccess: 'rw' },
  };
  return { file, params, backend: createMacBackend(params, { brokerStateDir, ...overrides }) };
}

test('ordinary commands run in the selected workspace with closed or explicitly open stdin', onMac, async t => {
  const { backend, file } = setup(t);
  const spec = await backend.buildExecSpec({ command: 'cat; pwd', workdir: '/local', stdin: true });
  assert.equal((await execute(spec, 'local:')).stdout, 'local:' + file('local') + '\n');
  assert.equal(spec.stdinMode, 'pipe-open');
  const closed = await backend.buildExecSpec({ command: 'true' });
  assert.equal(closed.stdinMode, 'pipe-closed');
  assert.equal((await execute(closed)).status, 0);
  assert.equal(backend.capabilities.cliDispatchAuthority, undefined);
});

test('filesystem aliases and descriptor-relative I/O enforce the mount permissions', onMac, async t => {
  const { backend, file } = setup(t);
  const fs = backend.createFsBridge();
  assert.equal(String(await fs.readFile({ filePath: '/reference/input' })), 'read only');
  assert.equal((await fs.stat({ filePath: '/reference/input' })).size, 9);
  const large = Buffer.alloc(512 * 1024, 0xab);
  await fs.writeFile({ filePath: 'large', data: large });
  assert.deepEqual(await fs.readFile({ filePath: 'large' }), large);
  assert.equal(await fs.stat({ filePath: 'missing' }), null);
  const p = { filePath: '/local/sub/output', data: 'test' };
  await assert.rejects(fs.resolvePinnedMutationTarget(p), /Path-specific/);
  await fs.writeFile(p);
  assert.equal(readFileSync(file('local/sub/output'), 'utf8'), 'test');
  assert.equal(await fs.createFileExclusive(p), 'exists');
  assert.equal(await fs.createFileExclusive({ ...p, filePath: 'new' }), 'created');
  await fs.copyFile({ sourcePath: '/local/sub/output', destinationPath: 'copied' });
  await fs.writeFile({ filePath: 'renamed', data: 'old destination' });
  await fs.rename({ from: 'copied', to: 'renamed' });
  assert.equal((await fs.readFileWithSource({ filePath: 'renamed' })).workspaceRelativePath, 'renamed');
  await fs.mkdirp({ filePath: 'directory/deeper' });
  assert((await fs.readDirectory({ filePath: '.' })).some(entry => entry.name === 'directory' && entry.isDirectory));
  await fs.remove({ filePath: 'directory', recursive: true });
  await assert.rejects(fs.readFile({ filePath: file('outside/secret') }), /outside/);
  await assert.rejects(fs.writeFile({ filePath: '/reference/new', data: 'forbidden' }), /read-only/);
  await assert.rejects(fs.readFile({ filePath: '/reference/input', expectedPolicyPath: file('work/input') }), /changed/);
  await assert.rejects(fs.writeFile({ filePath: 'new', pinnedPath: file('local/output'), data: 'changed' }), /Path-specific/);
  await assert.rejects(fs.writeFile({ filePath: 'outside-link/file', data: 'forbidden' }));
  writeFileSync(file('outside/marker'), 'untouched');
  await fs.remove({ filePath: 'outside-link' });
  assert.equal(readFileSync(file('outside/marker'), 'utf8'), 'untouched');
});

test('captures authority for deferred exec and rechecks the prepared mutation receipt before launch', onMac, async t => {
  let revoked = false;
  let released = 0;
  let captured;
  const authority = {
    assertCurrent() { if (revoked) throw new Error('revoked'); },
    async prepareMutation() { return { assertCurrent() { throw new Error('stale receipt'); }, release() { released++; } }; },
  };
  const { backend, params } = setup(t, { captureAuthority(handle) { captured = handle; return authority; } });
  const spec = await backend.buildExecSpec({ command: 'true' });
  assert.equal(captured, backend);
  revoked = true;
  assert.throws(spec.assertCurrent, /revoked/);
  assert.notEqual((await execute(spec)).status, 0);
  await assert.rejects(backend.finalizeExec({ token: spec.finalizeToken }), /revoked/);
  revoked = false;
  await assert.rejects(backend.createFsBridge().writeFile({ filePath: 'never', data: 'no' }), /stale receipt/);
  assert.equal(released, 1);
  assert.throws(() => readFileSync(join(params.workspaceDir, 'never')), { code: 'ENOENT' });
  assert.throws(() => createMacBackend({ ...params, workspaceSource: 'managed-worktree' }), /writer fencing/);
});

test('interactive shell receives a PTY, configured environment, and the same filesystem boundary', onMac, async t => {
  const { backend, params, file } = setup(t, {
    sanitizeEnv: values => ({ allowed: Object.fromEntries(Object.entries(values).filter(([key]) => !key.endsWith('_TOKEN'))) }),
  });
  params.cfg.docker.env = { TZ: 'UTC' };
  const spec = await backend.buildExecSpec({
    usePty: true,
    command: 'test -t 0 && test -t 1 && read input && printf "%s/%s/%s/%s" "$TZ" "$DEMO_VALUE" "$input" "${DYLD_TEST-unset}" && ! cat "$HOME/outside-link/marker"; exit 23',
    env: { DEMO_VALUE: 'passed', DYLD_TEST: 'blocked', SECRET_TOKEN: 'unavailable' },
  });
  writeFileSync(file('outside/marker'), 'outside fixture bytes');
  assert.equal(spec.stdinMode, 'pipe-open');
  const result = await execute(spec, 'typed\n');
  assert.equal(result.status, 23, result.stderr);
  assert.match(result.stdout, /UTC\/passed\/typed\/unset/);
  assert.doesNotMatch(result.stdout, /outside fixture bytes/);
  assert.doesNotMatch(spec.argv.join(' '), /SECRET_TOKEN|DYLD_TEST=blocked/);
});

test('stored shell programs use the mount map while OpenClaw paths accept the guest alias', onMac, async t => {
  const { backend, file } = setup(t, { sanitizeEnv: allowed => ({ allowed }) });
  const bridge = backend.createFsBridge();
  await bridge.writeFile({ filePath: '/local/input', data: 'mounted bytes' });
  await bridge.writeFile({ filePath: 'use-mount.sh', data: [
    'set -eu',
    'dir=$(printf %s "$OPENCLAW_MOUNTS_JSON" | /usr/bin/plutil -extract /local raw -o - -- -)',
    'cat "$dir/input" > "$dir/output"',
  ].join('\n') });
  const spec = await backend.buildExecSpec({ command: 'sh use-mount.sh', env: { OPENCLAW_MOUNTS_JSON: '{}' } });
  const mounted = await execute(spec);
  assert.equal(mounted.status, 0, mounted.stderr);
  assert.equal(readFileSync(file('local/output'), 'utf8'), 'mounted bytes');
  const excluded = file('outside');
  const stored = await backend.buildExecSpec({ command: 'cat /local/input' });
  const missing = await execute(stored);
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /No such file|not permitted|denied/i);
  assert.equal(JSON.stringify(spec.env).includes(excluded), false);
});

test('file reads report descriptor provenance and reject spelling aliases on the mounted volume', onMac, async t => {
  const { backend, file } = setup(t);
  const fs = backend.createFsBridge();
  writeFileSync(file('work/Invoice'), 'protected source');
  const resolved = await fs.readFileWithSource({ filePath: 'Invoice' });
  assert.equal(resolved.canonicalPath, file('work/Invoice'));
  assert.equal(resolved.data.toString(), 'protected source');
  await assert.rejects(fs.readFileWithSource({ filePath: 'invoice' }), /stored spelling|not found/i);
  const accounting = file('work/Accounting');
  mkdirSync(accounting);
  writeFileSync(join(accounting, 'records'), 'ledger');
  await assert.rejects(fs.readFileWithSource({ filePath: 'accounting/records' }), /stored spelling|not found/i);
});

test('APFS aliases cannot pin or mutate a differently spelled path', onMac, async t => {
  const { backend, file } = setup(t);
  const bridge = backend.createFsBridge();
  mkdirSync(file('work/Accounting'));
  writeFileSync(file('work/Accounting/Invoice'), 'original');
  const alias = 'accounting/Invoice';
  const conflicting = file('work/' + alias);
  try { readFileSync(conflicting); } catch (error) {
    if (error.code === 'ENOENT') return t.skip('Requires a case-insensitive APFS volume');
    throw error;
  }
  for (const filePath of [alias, 'Accounting/invoice']) {
    await assert.rejects(bridge.resolvePinnedMutationTarget({ filePath, action: 'write' }), /Path-specific/);
    await assert.rejects(bridge.writeFile({ filePath, pinnedPath: file('work/' + filePath), data: 'changed' }), /Path-specific/);
    await assert.rejects(bridge.remove({ filePath }), /stored spelling/);
  }
  assert.equal(readFileSync(file('work/Accounting/Invoice'), 'utf8'), 'original');
});

test('PTY cancellation terminates the job and its detached tagged writer without interrupting a simultaneous shell', onMac, async t => {
  let revoked = false;
  const { backend, file } = setup(t, {
    captureAuthority: () => ({ assertCurrent() { if (revoked) throw new Error('test grant revoked'); } }),
  });
  const unrelated = await backend.buildExecSpec({ command: 'sleep 2; printf unaffected' });
  const unaffected = execute(unrelated);
  const cleanup = backend.prepareProcessCleanup({});
  const py = '/Library/Developer/CommandLineTools/Library/Frameworks/Python3.framework/Versions/Current/bin/python3';
  writeFileSync(file('work/delayed.py'), [
    'import os, signal, time',
    'if os.fork() == 0:',
    '    os.setsid()',
    '    signal.signal(signal.SIGHUP, signal.SIG_IGN)',
    '    for fd in (0, 1, 2): os.close(fd)',
    '    open("started", "w").close()',
    '    time.sleep(1.3)',
    '    open("late-write", "w").close()',
    'else:',
    '    time.sleep(3)',
  ].join('\n'));
  const spec = await backend.buildExecSpec({ usePty: true, command: py + ' -I -B -S delayed.py',
    env: { ...cleanup.env } });
  const running = execute(spec);
  for (let n = 0; n < 120 && !existsSync(file('work/started')); n++) await delay(25);
  assert.ok(existsSync(file('work/started')), 'detached child started');
  revoked = true;
  await assert.rejects(cleanup.interrupt(1000), /grant revoked/);
  await cleanup.terminate();
  assert.notEqual((await running).status, 0);
  await backend.finalizeExec({ token: spec.finalizeToken });
  assert.equal((await unaffected).stdout, 'unaffected');
  assert.equal(existsSync(file('work/late-write')), false);
});

test('native interrupt signals only the admitted, current command', onMac, async t => {
  const { backend, file } = setup(t);
  const cleanup = backend.prepareProcessCleanup({});
  assert.equal(await cleanup.interrupt(1000), false);
  const spec = await backend.buildExecSpec({ command: 'trap "exit 27" INT; touch ready; while :; do sleep 0.1; done', env: cleanup.env });
  const running = execute(spec);
  for (let n = 0; n < 120 && !existsSync(file('work/ready')); n++) await delay(25);
  assert.ok(existsSync(file('work/ready')));
  assert.equal(await cleanup.interrupt(2000), true);
  assert.equal((await running).status, 27);
  await backend.finalizeExec({ token: spec.finalizeToken });
});

test('a supervised shell admitted by the active turn can finish after the turn ends', onMac, async t => {
  let active = true;
  const { backend, file } = setup(t, {
    captureAuthority: () => ({ assertCurrent() { assert.ok(active, 'ended invocation'); } }),
  });
  const cleanup = backend.prepareProcessCleanup({});
  const spec = await backend.buildExecSpec({ command: 'printf done > result', env: cleanup.env });
  spec.assertCurrent(); // The supervisor also checks during construction.
  await spec.prepareCurrent();
  spec.assertCurrent();
  active = false;
  const result = await execute(spec);
  assert.equal(result.status, 0, result.stderr);
  await backend.finalizeExec({ token: spec.finalizeToken });
  assert.equal(readFileSync(file('work/result'), 'utf8'), 'done');
});

test('broker refuses incomplete admission, cancelled commands and replaced mounts', onMac, async t => {
  for (const stage of ['construction', 'preparation', 'refused launch', 'cancelled', 'mount replaced']) {
    await t.test(stage, async t => {
      let active = true;
      const { backend, file } = setup(t, {
        captureAuthority: () => ({ assertCurrent() { assert.ok(active, 'ended invocation'); } }),
      });
      const cleanup = backend.prepareProcessCleanup({});
      const spec = await backend.buildExecSpec({ command: 'touch ran', env: cleanup.env });
      spec.assertCurrent();
      if (stage !== 'construction') await spec.prepareCurrent();
      if (stage === 'cancelled' || stage === 'mount replaced') spec.assertCurrent();
      active = false;
      if (stage === 'refused launch') assert.throws(spec.assertCurrent, /ended invocation/);
      if (stage === 'cancelled') await cleanup.terminate();
      if (stage === 'mount replaced') {
        renameSync(file('local'), file('old-local'));
        mkdirSync(file('local'));
      }
      assert.notEqual((await execute(spec)).status, 0);
      const finalized = backend.finalizeExec({ token: spec.finalizeToken });
      if (stage === 'cancelled') await finalized;
      else await assert.rejects(finalized);
      assert.equal(existsSync(file('work/ran')), false);
    });
  }
});
