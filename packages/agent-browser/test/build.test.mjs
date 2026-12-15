import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, renameSync, readFileSync, realpathSync, readdirSync, lstatSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { prepareAgentBrowser, version } from '../build.mjs';
import { treeDigest } from '../../e2e/src/native-state.mjs';
import { browserTools } from '../configuration.mjs';
import { connect } from './mcp-client.mjs';

test('relocated unmodified upstream CLI supplies selected tools and native encrypted auth storage', async t => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'pb-')));
  const state = join(dir, 'long-browser-state-'.repeat(6));
  mkdirSync(state);
  assert.ok(Buffer.byteLength(join(state, 'sockets/default.sock')) > 103);
  let mcp, cli, env;
  t.after(async () => {
    await mcp?.close();
    if (cli && env) execFileSync(process.execPath, [cli, 'close'], { cwd: state, env, timeout: 15_000, stdio: 'ignore' });
    rmSync(dir, { recursive: true, force: true });
  });
  const source = join(dir, 'source'), installed = join(dir, 'installed');
  await prepareAgentBrowser(source); renameSync(source, installed);
  function check(path) {
    if (lstatSync(path).isSymbolicLink()) assert.ok(realpathSync(path).startsWith(installed + '/'));
    else if (lstatSync(path).isDirectory()) for (const name of readdirSync(path)) check(join(path, name));
  }
  check(installed);
  const upstream = dirname(createRequire(import.meta.url).resolve('agent-browser/package.json'));
  cli = join(installed, 'upstream/bin/agent-browser.js');
  assert.deepEqual(readFileSync(cli), readFileSync(join(upstream, 'bin/agent-browser.js')));
  const home = join(state, 'home'); mkdirSync(home);
  const config = join(dir, 'agent-browser.json'); writeFileSync(config, '{}');
  env = { PATH: process.env.PATH, HOME: home, AGENT_BROWSER_SOCKET_DIR: 'sockets' };
  const sealed = treeDigest(installed);
  for (let attempt = 0; attempt < 2; attempt++) {
    assert.equal(execFileSync(process.execPath, [cli, '--version'], { cwd: state, env, encoding: 'utf8', timeout: 15_000 }).trim(),
      'agent-browser ' + version);
    assert.equal(treeDigest(installed), sealed, 'Running the packaged CLI changed its sealed runtime');
  }
  const saved = execFileSync(process.execPath, [cli, '--config', config, '--json', 'auth', 'save', 'fixture',
    '--url', 'https://example.invalid/login', '--username', 'fixture-user', '--password-stdin'],
  { cwd: state, env, input: 'synthetic-only-password\n', encoding: 'utf8', timeout: 15_000 });
  assert.ok(!saved.includes('synthetic-only-password'));
  // The documented owner CLI starts a daemon even before a browser config exists.
  const ownerEnv = {...env, AGENT_BROWSER_SOCKET_DIR:'owner-sockets'};
  execFileSync(process.execPath, [cli, 'auth', 'save', 'fixture-admin', '--url', 'https://example.invalid/login',
    '--username', 'fixture-user', '--password-stdin'], {cwd:state, env:ownerEnv, input:'synthetic-only-password\n', timeout:15_000});
  const ownerSockets=join(state,'owner-sockets');
  const ownerPid=Number(readFileSync(join(ownerSockets,'default.pid'),'utf8'));
  assert.ok(Number.isSafeInteger(ownerPid) && ownerPid > 1);
  const {closeNative}=await import('../native.mjs');
  const nativeSpec={version:2,stateDir:state,headless:true,executable:'/fixture/chrome',
    profile:join(state,'native-profile'),downloads:join(state,'downloads')};
  try {
    closeNative(nativeSpec,cli);
    assert.ok(!readdirSync(ownerSockets).some(name=>name.endsWith('.sock')||name.endsWith('.pid')));
    assert.throws(()=>process.kill(ownerPid,0),{code:'ESRCH'});
    closeNative(nativeSpec,cli);
  } finally {
    execFileSync(process.execPath,[cli,'close','--all'],{cwd:state,env:ownerEnv,timeout:15_000,stdio:'ignore'});
  }
  mcp = await connect(cli, env, ['mcp', '--tools', 'core,state,tabs,mobile', '--config', config], state);
  assert.equal(mcp.initialized.result.serverInfo.version, version);
  const tools = await mcp.tools();
  for (const name of browserTools) assert.ok(tools.some(tool => tool.name === name), 'Native tool missing: ' + name);
  const listed = await mcp.call('agent_browser_auth_list');
  assert.ok(!listed.result.isError);
  assert.match(JSON.stringify(listed), /fixture/);
  assert.ok(!JSON.stringify(listed).includes('synthetic-only-password'));
  const vault = join(home, '.agent-browser/auth');
  assert.ok(readdirSync(vault).some(name => name.endsWith('.json')));
  for (const name of readdirSync(vault)) {
    if (lstatSync(join(vault, name)).isFile()) assert.ok(!readFileSync(join(vault, name), 'utf8').includes('synthetic-only-password'));
  }
  const denied = await mcp.call('agent_browser_read', { url: 'https://example.invalid', extraArgs: ['--config', '/untrusted/config.json'] });
  assert.ok(denied.error || denied.result?.isError, 'Upstream must reject tool-supplied host configuration');
});
