import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveDevelopment, developmentEnvironment } from '../src/ci-development.mjs';
import { digest } from '../src/ci-candidate.mjs';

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
