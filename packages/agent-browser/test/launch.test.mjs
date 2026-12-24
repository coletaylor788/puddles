import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, realpathSync, rmSync, symlinkSync, mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createServer } from 'node:http';
import { closeNative } from '../native.mjs';
import { validateSpec, browserRunArgs, inspectBrowser, containerName, stopBrowser, ensureBrowser } from '../launch.mjs';
const spec = { version: 1, image: 'sha256:' + 'a'.repeat(64), docker: '/usr/bin/docker',
  dockerHost: 'unix:///host/docker.sock', stateDir: '/protected/vercel',
  profile: '/browser/profile', downloads: '/workspace/downloads', headless: false };
const id = 'b'.repeat(64);
function fixture() {
  const args = browserRunArgs(spec, '/protected/vercel/browser.env');
  const labels = Object.fromEntries(args.flatMap((arg, i) => arg === '--label' ? [args[i + 1].split('=')] : []));
  const record = { id, image: spec.image, running: true, labels, ports: {}, mounts: [
    { Type: 'bind', Source: spec.profile, Destination: '/tmp/openclaw-home/.chrome', RW: true },
    { Type: 'bind', Source: spec.downloads, Destination: '/downloads', RW: true },
  ] };
  let present = true;
  const execute = (_, args) => {
    if (args[0] === 'ps') return present ? id : '';
    if (args[0] === 'inspect') return JSON.stringify(record);
    if (args[0] === 'stop') { assert.equal(args.at(-1), id); present = false; return id; }
    throw new Error('Unexpected Docker operation');
  };
  return { record, execute };
}
test('container launch keeps host secrets out of mounts and command arguments', () => {
  validateSpec(spec);
  const args = browserRunArgs(spec, '/protected/vercel/browser.env');
  assert.ok(args.includes('--rm') && args.includes('--read-only'));
  assert.equal(args[args.indexOf('--cap-drop') + 1], 'ALL');
  assert.equal(args[args.indexOf('--security-opt') + 1], 'no-new-privileges');
  assert.ok(!args.includes('--privileged') && !args.includes('--network=host'));
  const mounts = args.flatMap((arg, i) => arg === '--volume' ? [args[i + 1]] : []);
  assert.deepEqual(mounts, [spec.profile + ':/tmp/openclaw-home/.chrome:rw', spec.downloads + ':/downloads:rw']);
  assert.ok(!args.includes('--mount'));
  assert.ok(mounts.every(mount => !mount.includes(spec.stateDir) && !mount.includes('docker.sock')));
  for (const [i, arg] of args.entries()) if (arg === '--publish') assert.match(args[i + 1], /^127\.0\.0\.1::/);
  assert.equal(args.at(-1), spec.image);
  assert.match(containerName(spec), /^puddles-browser-[a-f0-9]{20}$/);
});
test('rejects ambiguous colon-delimited bind sources', () => {
  for (const key of ['profile', 'downloads']) {
    assert.throws(() => validateSpec({ ...spec, [key]: '/host/path:other' }), /colon/);
  }
});
test('refuses vault directories reachable through a browser bind', () => {
  for (const change of [{ stateDir: '/browser/profile/vault' }, { profile: '/protected' },
    { downloads: '/protected/vercel/downloads' }, { image: 'browser:latest' }]) {
    assert.throws(() => validateSpec({ ...spec, ...change }));
  }
});
test('browser timezone uses the native container environment and rejects invalid zones', () => {
  const pacific = { ...spec, timezone: 'America/Los_Angeles' };
  validateSpec(pacific);
  const args = browserRunArgs(pacific, '/protected/vercel/browser.env');
  assert.equal(args[args.indexOf('--env') + 1], 'TZ=America/Los_Angeles');
  assert.ok(!browserRunArgs(spec, '/protected/vercel/browser.env').includes('--env'));
  for (const timezone of ['Unknown/Place', 'PST8PDT', 'America/Los_Angeles\nX=1', '', 8]) {
    assert.throws(() => validateSpec({ ...spec, timezone }), /timezone/);
  }
});
test('reuses and stops only the exact owned container', () => {
  const { record, execute } = fixture();
  assert.equal(inspectBrowser(spec, execute).id, id);
  const saved = record.labels['puddles.browser.spec'];
  record.labels['puddles.browser.spec'] = 'foreign';
  assert.throws(() => stopBrowser(spec, execute), /ownership/);
  record.labels['puddles.browser.spec'] = saved;
  record.mounts.push({ Type: 'bind', Source: spec.stateDir, Destination: '/vault', RW: true });
  assert.throws(() => inspectBrowser(spec, execute), /mount/);
  record.mounts.pop();
  stopBrowser(spec, execute);
  assert.equal(inspectBrowser(spec, execute), null);
});

async function startupFixture(t, run) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'browser-launch-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const local = { ...spec, stateDir: join(root, 'state'), profile: join(root, 'profile'), downloads: join(root, 'downloads') };
  const server = createServer((_, response) => response.end('{}'));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  let record = null, attempts = 0;
  const execute = (_, args) => {
    if (args[0] === 'ps') return record ? id : '';
    if (args[0] === 'inspect') return JSON.stringify(record);
    assert.equal(args[0], 'run');
    const created = { id, image: local.image, running: true,
      labels: Object.fromEntries(args.flatMap((arg, i) => arg === '--label' ? [args[i + 1].split('=')] : [])),
      ports: { '9222/tcp': [{ HostIp: '127.0.0.1', HostPort: String(server.address().port) }],
        '6080/tcp': [{ HostIp: '127.0.0.1', HostPort: '12345' }] },
      mounts: [{ Type: 'bind', Source: local.profile, Destination: '/tmp/openclaw-home/.chrome', RW: true },
        { Type: 'bind', Source: local.downloads, Destination: '/downloads', RW: true }] };
    run(++attempts, local, overrides => { record = { ...created, ...overrides }; });
    record = created;
    return id;
  };
  return { local, execute, attempts: () => attempts };
}
function missingBind(path) {
  return Object.assign(new Error('Docker bind mount failed'), { status: 125,
    stderr: `docker: Error response from daemon: invalid mount config for type "bind": bind source path does not exist: /host_mnt${path}\n` });
}
test('rejects symlink bind sources before invoking Docker', async t => {
  for (const key of ['profile', 'downloads']) {
    const f = await startupFixture(t, () => assert.fail('must not launch'));
    const target = f.local[key] + '-target';
    mkdirSync(target); symlinkSync(target, f.local[key]);
    await assert.rejects(ensureBrowser(f.local, f.execute), /canonical/);
    assert.equal(f.attempts(), 0);
  }
});
test('prepares canonical host directories and preserves native startup failures', async t => {
  let failure;
  const f = await startupFixture(t, (_, local) => {
    for (const path of [local.stateDir, local.profile, local.downloads]) assert.equal(realpathSync(path), path);
    failure = missingBind(local.profile); throw failure;
  });
  await assert.rejects(ensureBrowser(f.local, f.execute), error => error === failure);
  assert.equal(f.attempts(), 1);
});
test('does not retry unrelated errors, missing host directories or replaced symlinks', async t => {
  for (const kind of ['unrelated', 'other-bind', 'missing', 'symlink']) {
    let failure;
    const f = await startupFixture(t, (_, local) => {
      failure = kind === 'unrelated' ? new Error('Docker unavailable') : missingBind(kind === 'other-bind' ? '/other' : local.profile);
      if (kind === 'missing' || kind === 'symlink') rmSync(local.profile, { recursive: true });
      if (kind === 'symlink') { const target = local.profile + '-other'; mkdirSync(target); symlinkSync(target, local.profile); }
      throw failure;
    });
    await assert.rejects(ensureBrowser(f.local, f.execute), error => error === failure);
    assert.equal(f.attempts(), 1);
  }
});
test('failed startup reuses only a running owned container and never removes residue', async t => {
  for (const kind of ['owned-running', 'owned-stopped', 'foreign']) {
    let failure;
    const f = await startupFixture(t, (_, local, publish) => {
      publish(kind === 'foreign' ? { labels: {} } : { running: kind === 'owned-running' });
      failure = missingBind(local.profile);
      throw failure;
    });
    if (kind === 'owned-running') assert.ok((await ensureBrowser(f.local, f.execute)).cdpPort);
    else if (kind === 'foreign') await assert.rejects(ensureBrowser(f.local, f.execute), /ownership/);
    else await assert.rejects(ensureBrowser(f.local, f.execute), error => error === failure);
    assert.equal(f.attempts(), 1);
  }
});

test('stop waits for Docker automatic removal after the process exits', () => {
  const { execute } = fixture();
  let stopped = false;
  let listedAfterStop = 0;
  stopBrowser(spec, (binding, args) => {
    if (args[0] === 'stop') stopped = true;
    if (stopped && args[0] === 'ps') return ++listedAfterStop === 1 ? id : '';
    return execute(binding, args);
  });
  assert.equal(listedAfterStop, 2);
});


test('native specification binds Chrome to a private profile and exact downloads leaf', () => {
  const native = { version:2, headless:true, executable:'/apps/chrome', stateDir:'/browser/control',
    profile:'/browser/control/native-profile', downloads:'/browser/control/downloads' };
  assert.deepEqual(validateSpec(native), native);
  assert.throws(()=>validateSpec({...native,profile:'/Users/fixture/Library/Application Support/Default'}), /dedicated/);
  assert.throws(()=>validateSpec({...native,downloads:'/workspace/downloads'}), /dedicated/);
  assert.throws(()=>validateSpec({...native,connectionProxy:'http://fixture'}), /Unsupported/);
});

test('the installed primary shutdown selects only declared native controllers before rollback', async t=>{
  const {nativeStopOrder}=await import('../native.mjs');
  const {writeFileSync}=await import('node:fs');
  const root=realpathSync(mkdtempSync(join(tmpdir(),'browser-stop-order-')));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const native=stateDir=>({version:2,headless:true,executable:'/apps/chrome',stateDir,profile:join(stateDir,'native-profile'),downloads:join(stateDir,'downloads')});
  const primary=native(join(root,'first')),secondary=native(join(root,'state/second'));
  const other=join(secondary.stateDir,'config.json');
  const owned={...primary,additionalStopSpec:other};
  mkdirSync(primary.stateDir,{recursive:true});mkdirSync(secondary.stateDir,{recursive:true});
  writeFileSync(other,JSON.stringify(secondary));
  assert.deepEqual(nativeStopOrder(owned),[secondary,owned]);
  assert.deepEqual(nativeStopOrder(primary),[primary]);
  const thirdPath=join(root,'state/third/config.json');mkdirSync(dirname(thirdPath),{recursive:true});
  const third={...primary,stateDir:dirname(thirdPath),profile:join(dirname(thirdPath),'native-profile'),downloads:join(dirname(thirdPath),'downloads')};
  writeFileSync(thirdPath,JSON.stringify(third));
  const multiple={...primary,additionalStopSpecs:[other,thirdPath]};
  assert.deepEqual(nativeStopOrder(multiple),[secondary,third,multiple]);
  assert.throws(()=>nativeStopOrder({...owned,additionalStopSpecs:[other]}),/one additional/);
  assert.throws(()=>nativeStopOrder({...primary,additionalStopSpecs:[other,other]}),/Invalid additional/);
  for(const path of [join(root,'config.json'),join(primary.stateDir,'config.json'),join(root,'../outsider/config.json')])
    assert.throws(()=>nativeStopOrder({...primary,additionalStopSpec:path}),/shutdown spec/);
  writeFileSync(other,JSON.stringify({...secondary,additionalStopSpec:join(root,'state/third/config.json')}));
  assert.throws(()=>nativeStopOrder(owned),/identity differs/);
  writeFileSync(other,JSON.stringify(primary));
  assert.throws(()=>nativeStopOrder(owned),/identity differs/);
});

test('shutdown rejects a linked daemon socket before invoking the packaged CLI', t => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'browser-socket-')));
  t.after(() => rmSync(root, {recursive:true, force:true}));
  const stateDir = join(root, 'controller'), sockets = join(stateDir, 'owner-sockets');
  mkdirSync(sockets, {recursive:true});
  const marker = join(root, 'called'), cli = join(root, 'record.mjs');
  writeFileSync(cli, "import {writeFileSync} from 'node:fs'; writeFileSync("+JSON.stringify(marker)+",'called');");
  symlinkSync(join(root, 'other-role.sock'), join(sockets, 'default.sock'));
  const spec = {version:2, headless:true, stateDir, executable:'/fixture/chrome',
    profile:join(stateDir,'native-profile'), downloads:join(stateDir,'downloads')};
  assert.throws(() => closeNative(spec,cli), /Unrecognized browser daemon socket/);
  assert.equal(existsSync(marker),false);
});
