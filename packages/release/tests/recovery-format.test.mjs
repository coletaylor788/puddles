import { createHash } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { materializeNativeBackup, replaceBackup, restoreBackup, verifyBackup, verifyLiveRecovery } from '../src/backup.mjs';

test('ordinary captures rotate the sole recovery point from mixed to native and restore it without an engine', async t => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'recovery-format-')));
  t.after(() => rmSync(root, {recursive:true,force:true}));
  const runtime = join(root, 'runtime'), config = join(root, 'config.json'), image = 'sha256:' + 'c'.repeat(64);
  const backup = {root:join(root,'backup'), paths:[{name:'runtime',path:runtime},{name:'config',path:config}]};
  const save = (path,value) => writeFileSync(path,JSON.stringify(value));
  const run = async () => {};
  mkdirSync(join(runtime,'sandbox-tools'), {recursive:true});
  save(join(runtime,'sandbox-tools/manifest.json'), {version:1,image});
  const settings = {agents:{defaults:{sandbox:{backend:'macos-workspace',docker:{image}}}},plugins:{entries:{'macos-workspace':{enabled:true}}}};
  save(config,settings);
  const personal = join(root,'personal'), secondary = join(root,'secondary');
  const spec = path => ({version:3,cdpPort:path===personal?9222:9223,stateDir:path,profile:join(path,'native-profile'),downloads:join(path,'downloads')});
  for (const [name,path] of [['personal',personal],['secondary',secondary]]) {
    mkdirSync(path); backup.paths.push({name,path});
    save(join(path,'config.json'),{...spec(path),...(path === personal ? {additionalStopSpec:join(secondary,'config.json')} : {})});
  }
  settings.plugins.entries['agent-browser'] = {enabled:true,config:{args:['fixture',join(personal,'config.json')],additionalAgents:{second:join(secondary,'config.json')}}};
  save(config,settings);
  const original = await replaceBackup(backup,{},run);
  assert.equal(original.version,1);
  backup.recoveryFormat = {runtimeName:'runtime',configName:'config',browserSpecs:[join(personal,'config.json'),join(secondary,'config.json')]};
  assert.equal(verifyBackup(backup).version,1);
  const legacy = await replaceBackup(backup,{},run);
  assert.equal(legacy.backend,'docker');
  assert.throws(() => materializeNativeBackup(backup,join(root,'isolated')), /verified native/);
  save(join(runtime,'ci-runtime.json'),{version:1,backend:'macos-workspace'});
  const phases = [];
  await assert.rejects(replaceBackup(backup,{},async (_command,phase)=>phases.push(phase)),/mixed recovery/);
  assert.ok(phases.includes('backup-restarted-health'));
  assert.equal(verifyBackup(backup).backend,'docker');
  await restoreBackup(backup,{},run);
  assert.equal(readFileSync(join(runtime,'sandbox-tools/manifest.json'),'utf8'),JSON.stringify({version:1,image}));
  rmSync(join(runtime,'sandbox-tools'),{recursive:true});
  save(join(runtime,'ci-runtime.json'),{version:1,backend:'macos-workspace'});
  await assert.rejects(replaceBackup(backup,{},run), /Docker binding/);
  delete settings.agents.defaults.sandbox.docker.image;
  save(config,settings);
  save(join(secondary,'config.json'),{version:1});
  await assert.rejects(replaceBackup(backup,{},run), /browser specification is mixed/);
  save(join(secondary,'config.json'),spec(secondary));
  save(join(secondary,'config.json'),{...spec(secondary),cdpPort:0});
  await assert.rejects(replaceBackup(backup,{},run), /browser specification is mixed/);
  save(join(secondary,'config.json'),spec(secondary));
  const native = await replaceBackup(backup,{},run);
  assert.equal(native.backend,'macos-workspace');
  assert.throws(()=>materializeNativeBackup(backup,runtime),/overlap/);
  const isolated=join(root,'isolated');
  assert.deepEqual(materializeNativeBackup(backup,isolated),native);
  assert.throws(()=>materializeNativeBackup(backup,isolated),/exists/);
  save(join(isolated,'config'),{changed:true});
  assert.deepEqual(verifyBackup(backup),native);
  save(config,{broken:true});
  await restoreBackup(backup,{},run);
  assert.deepEqual(JSON.parse(readFileSync(config)),settings);
  save(join(backup.root,'runtime/ci-runtime.json'),{version:2});
  assert.throws(()=>materializeNativeBackup(backup,join(root,'failed')),/backup changed/);
});

test('only the pinned snapshot can restore the previous roster during native rotation', async t => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'browser-transition-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const save = (path, value) => writeFileSync(path, JSON.stringify(value));
  const runtime = join(root, 'runtime'), config = join(root, 'config'), state = join(root, 'state');
  mkdirSync(runtime);
  save(join(runtime, 'ci-runtime.json'), { version: 1, backend: 'macos-workspace' });
  const paths = ['first', 'second', 'third'].map(id => join(state, id, 'config.json'));
  const [first, second, third] = paths;
  const format = { runtimeName: 'runtime', configName: 'config', browserSpecs: paths.slice(0, 2) };
  const backup = { root: join(root, 'backup'), recoveryFormat: format,
    paths: [{ name: 'runtime', path: runtime }, { name: 'config', path: config }, { name: 'state', path: state }] };
  function controller(path, extra = {}) {
    const dir = join(path, '..');
    mkdirSync(dir, { recursive: true });
    save(path, { version: 2, stateDir: dir, profile: join(dir, 'native-profile'), downloads: join(dir, 'downloads'), ...extra });
  }
  function configure(additionalAgents) {
    save(config, { agents: { defaults: { sandbox: { backend: 'macos-workspace' } } },
      plugins: { entries: { 'macos-workspace': { enabled: true },
        'agent-browser': { enabled: true, config: { args: ['launch', first], additionalAgents } } } } });
  }
  const run = async () => {};
  configure({ second });
  controller(first, { additionalStopSpec: second });
  controller(second);
  const prior = await replaceBackup(backup, {}, run);
  const file = join(backup.root, 'backup.json'), original = readFileSync(file);
  format.previousSnapshot = { browserSpecs: format.browserSpecs,
    manifestSha256: createHash('sha256').update(original).digest('hex') };
  format.browserSpecs = paths;
  assert.deepEqual(verifyBackup(backup), prior);
  writeFileSync(file, Buffer.concat([original, Buffer.from(' ')]));
  assert.throws(() => verifyBackup(backup), /expected recovery identities/);
  writeFileSync(file, original);
  await assert.rejects(replaceBackup(backup, {}, run), /expected recovery identities/);
  assert.deepEqual(readFileSync(file), original);
  configure({ second, third });
  controller(third);
  await restoreBackup(backup, {}, run);
  assert.deepEqual(JSON.parse(readFileSync(first)).additionalStopSpec, second);
  configure({ third, second });
  assert.throws(() => verifyLiveRecovery(backup), /expected recovery identities/);
  configure({ second, third });
  assert.throws(() => verifyLiveRecovery(backup), /browser specification/);
  const ordered = { additionalStopSpecs: [second, third] };
  controller(first, ordered);
  assert.throws(() => verifyLiveRecovery(backup), /ENOENT/);
  controller(third, { additionalStopSpecs: [] });
  assert.throws(() => verifyLiveRecovery(backup), /browser specification/);
  controller(third);
  for (const extra of [{}, { additionalStopSpec: second, ...ordered },
    ...[null, second, [third, second], [second], [second, second], [second, third, first]].map(additionalStopSpecs => ({ additionalStopSpecs }))]) {
    controller(first, extra);
    assert.throws(() => verifyLiveRecovery(backup), /browser specification/);
  }
  controller(first, ordered);
  const phases = [];
  await assert.rejects(replaceBackup(backup, {}, async (_, phase) => {
    phases.push(phase);
    if (phase === 'backup-stop') controller(first, { additionalStopSpec: second });
  }), /browser specification/);
  assert.deepEqual(phases.slice(-2), ['backup-restart', 'backup-restarted-health']);
  assert.deepEqual(verifyBackup(backup), prior);
  controller(first, ordered);
  assert.equal(verifyLiveRecovery(backup), 'macos-workspace');
  const current = await replaceBackup(backup, {}, run);
  delete format.previousSnapshot;
  assert.deepEqual(verifyBackup(backup), current);
  save(config, {});
  await restoreBackup(backup, {}, run);
  assert.deepEqual(JSON.parse(readFileSync(first)).additionalStopSpecs, [second, third]);
});
