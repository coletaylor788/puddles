import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { connect } from './mcp-client.mjs';

export async function verifySeparateControllers(runtime, paths) {
  const specs = paths.map(path => JSON.parse(readFileSync(path, 'utf8')));
  for (const field of ['stateDir','profile','downloads']) assert.notEqual(specs[0][field], specs[1][field]);
  const clients = [];
  async function call(i, name, args={}) {
    const reply = await clients[i].call('agent_browser_' + name, args);
    assert.ok(!reply.error && !reply.result?.isError, name + ' failed for synthetic role ' + i);
    return JSON.stringify(reply.result);
  }
  async function stop(i) {
    await clients[i]?.close();
    clients[i]=undefined;
    execFileSync(process.execPath,[join(runtime,'launch.mjs'),'stop',paths[i]],{stdio:'pipe',timeout:20000});
  }
  try {
    for (const [i,spec] of specs.entries()) {
      const home = join(spec.stateDir,'home');
      mkdirSync(home,{recursive:true,mode:0o700});
      const env={PATH:process.env.PATH,HOME:home};
      execFileSync(process.execPath,[join(runtime,'upstream/bin/agent-browser.js'),'auth','save','only-role-'+i,
        '--url','https://fixture.example.org/','--username','fixture','--password-stdin'],{
        cwd:spec.stateDir, env:{...env,AGENT_BROWSER_SOCKET_DIR:'owner-sockets'}, input:'synthetic-browser-only\n',timeout:15000,stdio:['pipe','pipe','pipe']});
      clients[i]=await connect(join(runtime,'launch.mjs'),env,[paths[i]]);
      await call(i,'open',{url:'about:blank'});
      await call(i,'eval',{script:'document.title="synthetic-role-'+i+'"'});
    }
    const ports=specs.map(s=>readFileSync(join(s.profile,'DevToolsActivePort'),'utf8').trim().split('\n')[0]);
    assert.notEqual(ports[0],ports[1]);
    for (const i of [0,1]) {
      const logins=await call(i,'auth_list');
      assert.ok(logins.includes('only-role-'+i) && !logins.includes('only-role-'+(1-i)));
      assert.ok((await call(i,'get_title')).includes('synthetic-role-'+i));
      const prior=specs.map(s=>new Set(readdirSync(s.downloads)));
      await call(i,'screenshot');
      assert.ok(readdirSync(specs[i].downloads).some(name=>name.endsWith('.png')&&!prior[i].has(name)));
      assert.deepEqual(new Set(readdirSync(specs[1-i].downloads)),prior[1-i]);
    }
    await stop(1);
    assert.ok((await call(0,'get_title')).includes('synthetic-role-0'));
  } finally {
    const outcomes=await Promise.allSettled(clients.map(client=>client?.close()));
    // This is the single shutdown invocation used by the installed host adapter.
    await stop(0);
    for (const spec of specs) {
      assert.ok(!readdirSync(join(spec.stateDir,'native-sockets')).some(name=>name.endsWith('.sock')||name.endsWith('.pid')));
    }
    for (const outcome of outcomes) if(outcome.status==='rejected') throw outcome.reason;
  }
}
