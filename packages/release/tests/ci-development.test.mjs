import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveDevelopment, developmentEnvironment } from '../src/ci-development.mjs';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chmodSync } from 'node:fs';
import { publishCandidate, recordGate, digest } from '../src/ci-candidate.mjs';

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'ci-development-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const registrations = join(root, 'registrations'); mkdirSync(registrations);
  const templateRoot = join(root, 'template');
  const cmd = { command: process.execPath, args: [templateRoot + '/state', '$CI_DEV_PROFILE', '$CI_DEV_PORT_GATEWAY'],
    cwd: root, timeoutMs: 1000 };
  const config = { development: { roots: [root], registrations, templateRoot },
    registry: join(root, 'registry'), runs: join(root, 'runs'),
    controller: { root: join(root, 'controller'), backup: { root: join(root, 'backup'), paths: [{ path: join(root, 'production-state') }] },
      test: { runtime: join(root, 'test-runtime') }, prod: { runtime: join(root, 'prod-runtime') } },
    dev: { runtime: templateRoot + '/runtime', stop: cmd, start: cmd, health: cmd, prepare: cmd, tests: cmd },
    devCleanup: cmd };
  const make = n => {
    const session = String(n).repeat(8) + '-1111-1111-1111-111111111111';
    const workspace = join(root, 'session-' + n); mkdirSync(workspace);
    const development = { version: 1, session, workspace,
      ports: { gateway: 20000 + n * 10, held: 20001 + n * 10, fixture: 20002 + n * 10, embedding: 20003 + n * 10 } };
    const registration = join(registrations, session + '.json');
    writeFileSync(registration, JSON.stringify({ development, status:'registered' }));
    return { manifest: { inputs: { development } }, registration };
  };
  return { config, make };
}
test('session DEV uses distinct roots and gates while the base and production bindings stay unchanged', t => {
  const {config, make} = fixture(t), a = make(1), b = make(2), before = structuredClone(config);
  const one = resolveDevelopment(config, a.manifest, { registration: true, owner: a.manifest.inputs.development.session });
  const two = resolveDevelopment(config, b.manifest, { registration: true });
  assert.notEqual(one.gateDigest, two.gateDigest);
  assert.notEqual(one.dev.runtime, two.dev.runtime);
  assert.equal(one.devCleanup.env.PUDDLES_CI_DEV_ROOT, one.root);
  assert.equal(one.dev.health.args[2], '20010');
  assert.equal(one.dev.health.args[1], one.profile);
  assert.deepEqual(config, before);
  assert.equal(digest(config), digest(before));
  assert.equal(developmentEnvironment(config, a.manifest, {}).heldGatewayPort, 20011);
});
test('native empty-slot stop and cleanup receive only their registered session ports',t=>{
  const {config,make}=fixture(t), owner=make(1), other=make(2);
  assert.equal(resolveDevelopment(config,owner.manifest).dev.stop.env.PUDDLES_CI_EMPTY_SLOT_PORTS,undefined);
  for(const command of [config.dev.stop,config.devCleanup]) {
    command.env={...command.env,PUDDLES_CI_EMPTY_SLOT_BACKEND:'macos-workspace'};
  }
  for(const {manifest} of [owner,other]) {
    const slot=resolveDevelopment(config,manifest);
    const expected=['gateway','held','fixture','embedding'].map(name=>manifest.inputs.development.ports[name]);
    for(const command of [slot.dev.stop,slot.devCleanup]) assert.deepEqual(JSON.parse(command.env.PUDDLES_CI_EMPTY_SLOT_PORTS),expected);
  }
});
test('recovery resolves immutable candidate data after registration removal, while new admission refuses it', t => {
  const {config, make} = fixture(t), a = make(1);
  const expected = resolveDevelopment(config, a.manifest);
  rmSync(a.registration);
  assert.deepEqual(resolveDevelopment(config, a.manifest), expected);
  assert.throws(() => resolveDevelopment(config, a.manifest, { registration: true }));
});
test('wrong owner, changed registration, invalid ports and overlapping production are rejected', t => {
  const {config, make} = fixture(t), a = make(1), b = make(2);
  assert.throws(() => resolveDevelopment(config, a.manifest, { owner: b.manifest.inputs.development.session }), /owner/);
  a.manifest.inputs.development.ports.gateway += 5;
  assert.throws(() => resolveDevelopment(config, a.manifest, { registration: true }), /registration changed/);
  a.manifest.inputs.development.ports.gateway = a.manifest.inputs.development.ports.held;
  assert.throws(() => resolveDevelopment(config, a.manifest), /distinct/);
  const c = make(3);
  config.controller.prod.runtime = join(c.manifest.inputs.development.workspace, '.puddles-dev/runtime');
  assert.throws(() => resolveDevelopment(config, c.manifest));
});
test('legacy fixed-slot controllers retain their existing gate identity', () => {
  const config = { dev: { runtime: '/fixed/dev' }, devCleanup: { command: '/fixed/cleanup' } };
  assert.equal(resolveDevelopment(config, { inputs: {} }).gateDigest, digest(config.dev));
});

test('installed CLI preflight accepts only the resolved session DEV gate',async t=>{
 const {config,make}=fixture(t),binding=make(1).manifest.inputs.development,root=binding.workspace;
 const command={command:process.execPath,args:['-e',''],cwd:root,timeoutMs:1000};
 const target=runtime=>({runtime,stop:command,start:command,health:command,tests:command});
 config.version=1;config.controller.version=1;
 config.controller.test=target(config.controller.test.runtime);
 config.controller.prod={...target(config.controller.prod.runtime),quiesce:command,resumeIntake:command};
 config.controller.backup.paths=[{name:'runtime',path:config.controller.prod.runtime}];
 for(const key of ['preflight','applicationTests','merge','testCleanup','notify'])config[key]=command;
 const source=join(root,'source');mkdirSync(source);writeFileSync(join(source,'version'),'fixture');
 const manifest=await publishCandidate(config.registry,source,{development:binding,repositories:[{repository:'example/app',head:'1'.repeat(40),base:'1'.repeat(40),tree:'2'.repeat(40)}]},{maxBytes:1024*1024,reserveBytes:0});
 await recordGate(config.registry,manifest.id,'dev',{status:'passed',targetDigest:resolveDevelopment(config,manifest).gateDigest,run:'fixture-dev'});
 const bin=join(root,'bin');mkdirSync(bin);const gh=join(bin,'gh');
 writeFileSync(gh,'#!'+process.execPath+'\nconsole.log(JSON.stringify(process.argv[3].endsWith("/git/ref/heads/main")?{object:{sha:"1".repeat(40)}}:{tree:{sha:"2".repeat(40)}}));\n');chmodSync(gh,0o755);
 const path=join(root,'controller.json');writeFileSync(path,JSON.stringify(config));
 const cli=fileURLToPath(new URL('../bin/puddles-ci.mjs',import.meta.url));
 const options={encoding:'utf8',env:{...process.env,PATH:bin},timeout:10000};
 assert.equal(JSON.parse(execFileSync(process.execPath,[cli,'preflight',path,manifest.id],options))[0].unchanged,true);
 config.dev.health={...config.dev.health,env:{ENGINE_BINDING:'changed'}};
 writeFileSync(path,JSON.stringify(config));
 const rejected=spawnSync(process.execPath,[cli,'preflight',path,manifest.id],options);
 assert.notEqual(rejected.status,0);assert.match(rejected.stderr,/gate|target/i);
});
