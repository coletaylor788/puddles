import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { createMacBackend } from '../backend.mjs';

const onMac = { skip: process.platform !== 'darwin' };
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
  return { file, params, backend: createMacBackend(params, overrides) };
}

test('ordinary commands run in the selected workspace with closed or explicitly open stdin', onMac, async t => {
  const { backend, file } = setup(t);
  const spec = await backend.buildExecSpec({ command: 'cat; pwd', workdir: '/local', stdin: true });
  assert.equal(execFileSync(spec.argv[0], spec.argv.slice(1), { cwd: spec.cwd, env: spec.env, input: 'local:', encoding: 'utf8' }), 'local:' + file('local') + '\n');
  assert.equal(spec.stdinMode, 'pipe-open');
  assert.equal((await backend.buildExecSpec({ command: 'true' })).stdinMode, 'pipe-closed');
  assert.equal(backend.capabilities.cliDispatchAuthority, undefined);
});

test('filesystem aliases and descriptor-relative I/O enforce the mount permissions', onMac, async t => {
  const { backend, file } = setup(t);
  const fs = backend.createFsBridge();
  assert.equal(String(await fs.readFile({ filePath: '/reference/input' })), 'read only');
  assert.equal((await fs.stat({ filePath: '/reference/input' })).size, 9);
  assert.equal(await fs.stat({ filePath: 'missing' }), null);
  const p = { filePath: '/local/sub/output', data: 'test' };
  const pinned = await fs.resolvePinnedMutationTarget(p);
  assert.equal(pinned.pinnedPath, file('local/sub/output'));
  await fs.writeFile({ ...p, pinnedPath: pinned.pinnedPath });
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
  await assert.rejects(fs.writeFile({ filePath: 'new', pinnedPath: file('local/output'), data: 'changed' }), /changed/);
  await assert.rejects(fs.writeFile({ filePath: 'outside-link/file', data: 'forbidden' }));
  writeFileSync(file('outside/marker'), 'untouched');
  const removal = await fs.resolvePinnedMutationTarget({ filePath: 'outside-link', action: 'remove' });
  await fs.remove({ filePath: 'outside-link', pinnedPath: removal.pinnedPath });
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
  const result = await import('node:child_process').then(({ spawnSync }) =>
    spawnSync(spec.argv[0], spec.argv.slice(1), { env: spec.env, cwd: spec.cwd, input: 'typed\n', encoding: 'utf8', timeout: 5000 }));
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
  execFileSync(spec.argv[0], spec.argv.slice(1), { env: spec.env, cwd: spec.cwd });
  assert.equal(readFileSync(file('local/output'), 'utf8'), 'mounted bytes');
  const excluded = file('outside');
  const stored = await backend.buildExecSpec({ command: 'cat /local/input' });
  assert.throws(() => execFileSync(stored.argv[0], stored.argv.slice(1), { env: stored.env, cwd: stored.cwd, stdio: 'pipe' }),
    error => /No such file|not permitted|denied/i.test(error.stderr));
  assert.equal(Object.values(JSON.parse(spec.env.OPENCLAW_MOUNTS_JSON)).includes(excluded), false);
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
    await assert.rejects(bridge.resolvePinnedMutationTarget({ filePath, action: 'write' }), /stored spelling/);
    await assert.rejects(bridge.writeFile({ filePath, pinnedPath: file('work/' + filePath), data: 'changed' }), /stored spelling/);
    await assert.rejects(bridge.remove({ filePath }), /stored spelling/);
  }
  assert.equal(readFileSync(file('work/Accounting/Invoice'), 'utf8'), 'original');
});
