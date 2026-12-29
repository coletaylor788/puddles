import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, realpathSync, writeFileSync, readFileSync, existsSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { startHostChrome, stopHostChrome, chromeArguments } from '../host-chrome.mjs';
import { validateNative, prepareNative } from '../native.mjs';

async function fixture(t) {
  const stateDir = realpathSync(mkdtempSync(join(tmpdir(), 'host-chrome-')));
  const executable = join(stateDir, 'chrome.mjs');
  writeFileSync(executable, `#!${process.execPath}\nimport http from 'node:http';
import {writeFileSync} from 'node:fs';
const port=Number(process.argv.find(a=>a.startsWith('--remote-debugging-port=')).split('=')[1]);
const endpoint='ws://127.0.0.1:'+port+'/devtools/browser/fixture';
writeFileSync('arguments.json',JSON.stringify(process.argv.slice(2)));
if(process.env.FIXTURE_MODE==='exit') {
  await new Promise(resolve => setTimeout(resolve, 400));
  process.exit(7);
}
const server=http.createServer((_,res)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify({webSocketDebuggerUrl:endpoint}));});
server.listen(port,'127.0.0.1',()=>{if(process.env.FIXTURE_MODE!=='timeout')process.stderr.write('DevTools listening on '+endpoint+'\\n');});
process.on('SIGTERM',()=>{if(process.env.FIXTURE_MODE==='delayed-exit'){process.title='chrome-exiting';setTimeout(()=>server.close(()=>process.exit(0)),200);}else server.close(()=>process.exit(0));});\n`, {mode:0o755});
  const server=createServer();
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  const port=server.address().port;
  await new Promise(ok=>server.close(ok));
  const spec={version:3,stateDir,executable,profile:join(stateDir,'native-profile'),downloads:join(stateDir,'downloads'),headless:true,cdpPort:port};
  mkdirSync(spec.profile);mkdirSync(spec.downloads);
  t.after(async()=>{await stopHostChrome(spec);rmSync(stateDir,{recursive:true,force:true});});
  return spec;
}
test('host Chrome launches with a specified port, preserves protections and closes its own child', async t=>{
  const spec=await fixture(t);
  validateNative(spec);
  const owned=await startHostChrome(spec,'http://127.0.0.1:12345',{PATH:process.env.PATH});
  assert.equal(owned.endpoint,`ws://127.0.0.1:${spec.cdpPort}/devtools/browser/fixture`);
  const args=JSON.parse(readFileSync(join(spec.stateDir,'arguments.json')));
  assert.deepEqual(args,chromeArguments(spec,'http://127.0.0.1:12345'));
  assert.ok(args.includes('--proxy-bypass-list=<-loopback>'));
  assert.ok(args.includes('--remote-debugging-address=127.0.0.1'));
  assert.ok(args.includes('--headless=new'));
  assert.ok(!args.includes('--no-sandbox'));
  assert.ok(!chromeArguments({...spec,headless:false},'http://fixture').includes('--headless=new'));
  await stopHostChrome(spec,owned);
  assert.ok(owned.exited());
  assert.equal(existsSync(join(spec.stateDir,'host-chrome.json')),false);
});
test('an occupied port fails without attaching or launching Chrome', async t=>{
  const spec=await fixture(t), server=createServer();
  await new Promise(ok=>server.listen(spec.cdpPort,'127.0.0.1',ok));
  try {await assert.rejects(startHostChrome(spec,'http://fixture',{}),{code:'EADDRINUSE'});}
  finally {await new Promise(ok=>server.close(ok));}
  assert.equal(existsSync(join(spec.stateDir,'arguments.json')),false);
});
test('early exit, readiness timeout and cancellation leave no owned browser behind', async t=>{
  for(const mode of ['exit','timeout','abort']) {
    const spec=await fixture(t), abort=new AbortController();
    // Only the timeout case needs a short deadline. A slow worker must still
    // report the fixture's exit or cancellation before the normal startup limit.
    const pending=startHostChrome(spec,'http://fixture',{PATH:process.env.PATH,FIXTURE_MODE:mode==='abort'?'timeout':mode},
      {timeoutMs:mode==='timeout'?300:undefined,signal:abort.signal});
    if(mode==='abort')setTimeout(()=>abort.abort(new Error('Fixture cancelled')),100);
    await assert.rejects(pending,mode==='exit'?/Host Chrome exited before CDP readiness/:mode==='timeout'?/timed out/:/cancelled|aborted/);
    if(mode==='exit') assert.ok(existsSync(join(spec.stateDir,'arguments.json')));
    assert.equal(existsSync(join(spec.stateDir,'host-chrome.json')),false);
  }
});
test('interrupted owner cleanup stops only the recorded process and rejects replaced identities', async t=>{
  const spec=await fixture(t);
  const owned=await startHostChrome(spec,'http://fixture',{PATH:process.env.PATH});
  const path=join(spec.stateDir,'host-chrome.json'), original=readFileSync(path,'utf8');
  const changed=JSON.parse(original);changed.identity='replaced process';writeFileSync(path,JSON.stringify(changed));
  await assert.rejects(stopHostChrome(spec),/identity changed/);
  assert.equal(owned.exited(),false);
  writeFileSync(path,original);
  await stopHostChrome(spec);
  await owned.closed;
  assert.equal(existsSync(path),false);
});
test('host specification requires a valid explicit port and legacy specs retain their contract',async t=>{
  const spec=await fixture(t);
  for(const cdpPort of [undefined,0,1023,65536,'9222',1.5])assert.throws(()=>validateNative({...spec,cdpPort}),/port required/);
  const {cdpPort,...legacy}=spec;
  validateNative({...legacy,version:2});
  assert.throws(()=>validateNative({...spec,version:2}),/version 3/);
});

test('PDF download preference survives preparation without changing other profile settings', async t => {
  const spec = await fixture(t);
  const directory = join(spec.profile, 'Default');
  mkdirSync(directory);
  const path = join(directory, 'Preferences');
  writeFileSync(path, JSON.stringify({plugins:{always_open_pdf_externally:false, other:'preserved'}, download:{other:'preserved'}}));
  prepareNative(spec);
  assert.equal(JSON.parse(readFileSync(path)).plugins.always_open_pdf_externally, false);
  for (let attempt = 0; attempt < 2; attempt++) {
    prepareNative({...spec, downloadPdfs:true});
    const settings = JSON.parse(readFileSync(path));
    assert.equal(settings.plugins.always_open_pdf_externally, true);
    assert.equal(settings.plugins.other, 'preserved');
    assert.equal(settings.download.other, 'preserved');
    assert.equal(settings.download.default_directory, spec.downloads);
    assert.equal(settings.download.prompt_for_download, false);
  }
  for (const downloadPdfs of ['true',1,null]) assert.throws(() => validateNative({...spec,downloadPdfs}), /boolean/);
});


test('a launcher killed before authorizing Chrome leaves no browser execution', async t => {
 const spec=await fixture(t);
 const {spawn}=await import('node:child_process');
 const {once}=await import('node:events');
 const {fileURLToPath}=await import('node:url');
 const script=join(spec.stateDir,'parent.mjs');
 writeFileSync(script,`import {spawn} from 'node:child_process';
const child=spawn(${JSON.stringify(process.execPath)},[${JSON.stringify(fileURLToPath(new URL('../host-chrome.mjs',import.meta.url)))},'--worker'],{stdio:['ignore','ignore','ignore','ipc']});
child.once('spawn',()=>console.log(child.pid));
setInterval(()=>{},1000);
`);
 const parent=spawn(process.execPath,[script],{stdio:['ignore','pipe','ignore']});
 const [bytes]=await once(parent.stdout,'data');const pid=Number(bytes.toString());assert.ok(pid>1);
 const closed=once(parent,'close');parent.kill('SIGKILL');await closed;
 let running=true;
 for(const deadline=Date.now()+3000;running&&Date.now()<deadline;) {
   try {process.kill(pid,0);await new Promise(ok=>setTimeout(ok,20));}catch(error){if(error.code!=='ESRCH')throw error;running=false;}
 }
 assert.equal(running,false,'Unauthorised Chrome worker survived its parent');
 assert.equal(existsSync(join(spec.stateDir,'arguments.json')),false);
 await stopHostChrome(spec);
});

test('shutdown waits for its signalled child when its displayed command changes during exit',async t=>{
 const spec=await fixture(t);
 const owned=await startHostChrome(spec,'http://fixture',{PATH:process.env.PATH,FIXTURE_MODE:'delayed-exit'});
 try {await stopHostChrome(spec);} finally {await owned.closed;}
 assert.ok(owned.exited());
 assert.equal(existsSync(join(spec.stateDir,'host-chrome.json')),false);
});
