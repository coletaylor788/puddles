import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createBrokerService, ensureWorkspaceBroker, retireBrokerGeneration, stopWorkspaceBroker, workspaceBrokerRunning } from '../broker-lifecycle.mjs';

function fixture(t) {
  const brokerStateDir=mkdtempSync(join(tmpdir(),'broker-lifecycle-'));
  t.after(()=>rmSync(brokerStateDir,{recursive:true,force:true}));
  const receipt=join(brokerStateDir,'service-generation.json');
  const controls={loaded:false,denyStop:false,failBootstrap:false,calls:[]};
  const run=(cmd,args)=>{
    const call=args.includes('probe')?'probe':args.includes('stop')?'stop':args.includes('verify')?'verify':args[0];
    controls.calls.push(call);
    if(cmd==='/bin/launchctl'&&call==='print'&&!controls.loaded)
      throw Object.assign(new Error('job absent'),{status:113,stderr:'Could not find service'});
    if(call==='bootstrap') {
      if(controls.failBootstrap)throw new Error('fixture bootstrap failed');
      controls.loaded=true;
    }
    if(call==='stop') {if(controls.denyStop)throw new Error('coalition still live');controls.loaded=false;}
    if(call==='verify'&&controls.denyStop)throw new Error('terminal verification failed');
    if(call==='probe'&&!controls.loaded)throw new Error('missing broker');
    return cmd==='/bin/ps'?'fixture process start':cmd==='/usr/sbin/sysctl'?'4951cd42-01aa-45b0-a905-774f96dd2fe2':'';
  };
  return {brokerStateDir,receipt,controls,run,
    service:()=>createBrokerService({brokerStateDir},run),read:()=>JSON.parse(readFileSync(receipt,'utf8'))};
}
test('launch records an exact generation, repeated startup probes it, and shutdown verifies closure',async t=>{
  const f=fixture(t),service=f.service();
  await service.start();const first=f.read();
  assert.equal(first.status,'started');assert.equal(first.pid,process.pid);
  assert.match(readFileSync(join(f.brokerStateDir,'service.plist'),'utf8'), /<key>KeepAlive<\/key><false\/>/);
  await service.start();assert.equal(f.read().generation,first.generation);
  assert.equal(f.controls.calls.filter(value=>value==='bootstrap').length,1);
  f.controls.denyStop=true;
  await assert.rejects(service.stop(),/coalition still live/);assert.equal(f.read().status,'started');
  f.controls.denyStop=false;
  await service.stop();assert.equal(f.read().status,'stopped');
  await stopWorkspaceBroker(f.brokerStateDir,f.run);
  assert.equal(f.controls.calls.filter(value=>value==='stop').length,3);
  await service.start();assert.notEqual(f.read().generation,first.generation);await service.stop();
});
test('a configured install owns the executable helpers across service startup and shutdown',async t=>{
  const f=fixture(t),helpersDir=join(f.brokerStateDir,'separate installation','dist'),controls=[];
  const run=(cmd,args)=>{
    if(cmd==='/usr/bin/python3') {
      assert.equal(args[3],join(helpersDir,'broker.py'));
      controls.push(args[4]);
    }
    return f.run(cmd,args);
  };
  const service=createBrokerService({brokerStateDir:f.brokerStateDir},run,helpersDir);
  await service.start();
  const plist=readFileSync(join(f.brokerStateDir,'service.plist'),'utf8');
  assert.ok(plist.includes('<string>'+join(helpersDir,'broker.py')+'</string>'));
  await service.stop();
  assert.deepEqual(controls,['probe','stop']);
});
test('failed bootstrap closes its generation and uncertain or unowned state blocks backup',async t=>{
  const f=fixture(t);f.controls.failBootstrap=true;
  await assert.rejects(f.service().start(),/bootstrap failed/);
  assert.equal(f.read().status,'stopped');
  rmSync(f.receipt);
  await assert.rejects(stopWorkspaceBroker(f.brokerStateDir,f.run),/Unowned broker state/);
});
test('recovery after a crashed Gateway fences the old generation before restart',async t=>{
  const f=fixture(t),old=f.service(),next=f.service();
  await old.start();const crashed=f.read();
  writeFileSync(f.receipt,JSON.stringify({...crashed,pid:2147483647}));
  f.controls.denyStop=true;
  await assert.rejects(next.start(),/coalition still live/);
  assert.equal(f.read().generation,crashed.generation);
  f.controls.denyStop=false;
  await next.start();assert.notEqual(f.read().generation,crashed.generation);
  await old.stop();assert.equal(f.read().status,'started');
  await next.stop();
});

test('a late command cannot retire its replacement and only an owning Gateway reopens admission',async t=>{
  const f=fixture(t),active=f.service();
  await assert.rejects(ensureWorkspaceBroker(f.brokerStateDir,f.run),/Missing broker generation/);
  await active.start();const first=f.read();
  await retireBrokerGeneration(f.brokerStateDir,first.generation,f.run);
  assert.equal(f.read().status,'stopped');
  await ensureWorkspaceBroker(f.brokerStateDir,f.run);const next=f.read();
  assert.notEqual(next.generation,first.generation);assert.equal(next.status,'started');
  await retireBrokerGeneration(f.brokerStateDir,first.generation,f.run);
  assert.deepEqual(f.read(),next);
  await active.stop();
  assert.equal(f.read().status,'stopped');
  await assert.rejects(ensureWorkspaceBroker(f.brokerStateDir,f.run),/Only the registered Gateway/);
  writeFileSync(f.receipt,JSON.stringify({...next,pid:2147483647}));
  await assert.rejects(ensureWorkspaceBroker(f.brokerStateDir,f.run),/Only the registered Gateway/);
  await stopWorkspaceBroker(f.brokerStateDir,f.run);
});

test('status retains active brokers and requires terminal evidence before reporting stopped', async t=>{
  const f=fixture(t),service=f.service();
  assert.equal(await workspaceBrokerRunning(f.brokerStateDir,f.run),false);
  await service.start();
  assert.equal(await workspaceBrokerRunning(f.brokerStateDir,f.run),true);
  await service.stop();
  assert.equal(await workspaceBrokerRunning(f.brokerStateDir,f.run),false);
  f.controls.denyStop=true;
  await assert.rejects(workspaceBrokerRunning(f.brokerStateDir,f.run),/terminal verification failed/);
  assert.equal(f.read().admission,'closed');
});
