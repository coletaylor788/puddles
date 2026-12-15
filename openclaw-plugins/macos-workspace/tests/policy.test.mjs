import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { createWorkspacePolicy } from '../policy.mjs';

function fixture(t) {
  const dir = mkdtempSync(join(realpathSync(process.cwd()), '.macos-workspace-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const child of ['workspace', 'workspace/.agents/skills', 'home', 'local bind', 'reference', 'outside']) {
    mkdirSync(join(dir, child), { recursive: true });
    writeFileSync(join(dir, child, 'sample'), child);
  }
  const file = path => join(dir, path);
  const params = {
    workspaceDir: file('workspace'),
    agentWorkspaceDir: file('home'),
    cfg: { workspaceAccess: 'rw', docker: { binds: [file('local bind') + ':/local:rw', file('reference') + ':/reference:ro'] } },
  };
  const skills = [{ hostPath: file('workspace/.agents/skills'), containerPath: '/workspace/.agents/skills' }];
  return { file, params, skills };
}

test('resolves each workspace mode and rejects stale mount identity before launch', t => {
  const { file, params, skills } = fixture(t);
  const shared = createWorkspacePolicy(params, skills);
  assert.equal(shared.resolveWorkdir('/local'), file('local bind'));
  assert.equal(shared.resolveWorkdir('/agent'), file('home'));
  assert.throws(() => shared.resolveWorkdir(file('outside')), /outside/);
  const spec = shared.shellSpec('pwd');
  renameSync(file('local bind'), file('former'));
  mkdirSync(file('local bind'));
  assert.throws(spec.assertCurrent, /changed/);
  params.cfg.workspaceAccess = 'none';
  const isolated = createWorkspacePolicy(params, skills);
  assert.throws(() => isolated.resolveWorkdir(file('home')), /outside/);
  params.cfg.docker.binds.push(file('reference') + ':/another:rw');
  assert.throws(() => createWorkspacePolicy(params, skills), /read-only/);
});

test('macOS enforces configured reads, writes and nested read-only skills', { skip: process.platform !== 'darwin' }, t => {
  const { file, params, skills } = fixture(t);
  const sandbox = createWorkspacePolicy(params, skills);
  function run(policy, command, args) {
    const spec = policy.shellSpec(command, undefined, args);
    const result = spawnSync(spec.argv[0], spec.argv.slice(1), { cwd: spec.cwd, env: spec.env, encoding: 'utf8', timeout: 5000 });
    assert.ifError(result.error);
    return result;
  }
  for (const path of ['workspace', 'local bind', 'reference', 'workspace/.agents/skills']) {
    const read = run(sandbox, 'cat "$1"', [file(path + '/sample')]);
    assert.equal(read.status, 0, read.stderr);
    assert.equal(read.stdout, path);
  }
  for (const path of ['workspace', 'local bind']) {
    const dest = file(path + '/marker');
    const write = run(sandbox, 'printf result > "$1"', [dest]);
    assert.equal(write.status, 0, write.stderr);
    assert.equal(readFileSync(dest, 'utf8'), 'result');
  }
  for (const path of ['outside', 'reference', 'workspace/.agents/skills']) {
    const dest = file(path + '/marker');
    assert.notEqual(run(sandbox, 'printf denied > "$1"', [dest]).status, 0);
    assert.equal(existsSync(dest), false);
  }
  assert.notEqual(run(sandbox, 'cat "$1"', [file('outside/sample')]).status, 0);
  assert.notEqual(run(sandbox, 'mv "$1" "$2"', [file('workspace/.agents'), file('workspace/moved')]).status, 0);
  params.cfg.workspaceAccess = 'ro';
  const readonly = createWorkspacePolicy(params);
  assert.notEqual(run(readonly, 'touch marker', []).status, 0);
});

test('inaccessible tmpfs masks protect nested directories in both the shell and file-tool namespace', { skip: process.platform !== 'darwin' }, t => {
  const { file, params } = fixture(t);
  params.cfg.docker.tmpfs = ['/tmp', '/var/tmp', '/run', '/workspace/private:rw,mode=000,uid=0,gid=0'];
  mkdirSync(file('workspace/private'));
  writeFileSync(file('workspace/private/input'), 'nested canary');
  const policy = createWorkspacePolicy(params);
  assert.throws(() => policy.fileTarget('/workspace/private/input'), /outside/);
  const spec = policy.shellSpec('cat private/input');
  const result = spawnSync(spec.argv[0], spec.argv.slice(1), { env: spec.env, cwd: spec.cwd, encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /not permitted|denied/i);
  assert.equal(result.stdout, '');
  params.cfg.docker.tmpfs = ['/workspace/private:mode=0777'];
  assert.throws(() => createWorkspacePolicy(params), /inaccessible tmpfs/);
});
