import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import test from 'node:test';
import { prepareBrokerExec } from '../broker-client.mjs';

test('control transport errors reject admission or signals, and finishing waits for broker confirmation', {
  skip: process.platform !== 'darwin', timeout: 10_000,
}, async t => {
  const directory = mkdtempSync(join(realpathSync(process.cwd()), '.macos-client-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  writeFileSync(join(directory, 'service-generation.json'), JSON.stringify({
    pid: process.pid, generation: 'fixture', status: 'started', admission: 'open', stateDir: directory,
  }));
  const prepare = () => prepareBrokerExec(directory, { argv: [], cwd: directory, env: {} }, () => {});
  await assert.rejects(prepare(), { code: 'ENOENT' });

  const stat = statSync(directory, { bigint: true });
  const server = createServer({ allowHalfOpen: true });
  server.listen('/.vol/' + stat.dev + '/' + stat.ino + '/control.sock');
  await once(server, 'listening');
  t.after(() => server.close());
  let confirm = true;
  let received = '';
  server.on('connection', peer => {
    peer.once('data', () => {
      peer.write('READY\n');
      peer.on('data', chunk => { received += chunk; });
      peer.on('end', () => peer.end(confirm ? 'DONE\n' : undefined));
    });
  });
  const first = await prepare();
  await first.finalizeToken.close();
  assert.equal(first.finalizeToken.confirmed, true);
  assert.equal(received, '', 'finalize signals EOF without writing to a potentially closed peer');

  confirm = false;
  const second = await prepare();
  await assert.rejects(second.finalizeToken.close(), /Writer stop is unverified/);
  assert.equal(second.finalizeToken.confirmed, false);

  await new Promise(resolve => server.close(resolve));
  await assert.rejects(first.finalizeToken.signal('terminate', 1000, () => {}), { code: 'ENOENT' });
});
