import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { connect } from './test/mcp-client.mjs';
import { pdfFixture } from './test/pdf-fixture.mjs';

// Use the browser socket from this synthetic profile. Agent tools do not expose
// browser-level CDP or this qualification entry point.
async function assertNativeSandbox(spec) {
  const [port, path] = spec.version === 3
    ? [String(spec.cdpPort), new URL((await (await fetch('http://127.0.0.1:' + spec.cdpPort + '/json/version')).json()).webSocketDebuggerUrl).pathname]
    : readFileSync(join(spec.profile, 'DevToolsActivePort'), 'utf8').trim().split('\n');
  assert.match(port, /^\d+$/);
  assert.match(path, /^\/devtools\/browser\/[a-f0-9-]+$/);
  const cdp = new WebSocket('ws://127.0.0.1:' + port + path);
  await once(cdp, 'open', {signal:AbortSignal.timeout(3000)});
  let id = 0;
  async function diagnostic(method) {
    cdp.send(JSON.stringify({id:++id, method}));
    for (;;) {
      const [event] = await once(cdp, 'message', {signal:AbortSignal.timeout(3000)});
      const reply = JSON.parse(event.data);
      if (reply.id === id) { assert.ok(!reply.error, method); return reply.result; }
    }
  }
  try {
    const {processInfo} = await diagnostic('SystemInfo.getProcessInfo');
    const browser = processInfo.find(p=>p.type.toLowerCase()==='browser');
    assert.ok(Number.isSafeInteger(browser?.id) && browser.id>1, 'Missing fixture browser PID');
    if (spec.version === 3) {
      const owner = JSON.parse(readFileSync(join(spec.stateDir,'host-chrome.json'),'utf8'));
      assert.equal(browser.id, owner.pid, 'Agent-browser must control the Chrome child launched by the host');
      const config = JSON.parse(readFileSync(join(spec.stateDir,'native-config.json'),'utf8'));
      assert.equal(new URL(config.cdp).port, String(spec.cdpPort));
      for (const key of ['executablePath','profile','args','headed']) assert.ok(!Object.hasOwn(config,key));
    }
    // Chrome exposes Browser.getBrowserCommandLine only with --enable-automation.
    // Read the command of this browser PID without changing the product launch.
    const command = execFileSync('/bin/ps',['-ww','-p',String(browser.id),'-o','command='],{encoding:'utf8',timeout:3000});
    for (const flag of ['--no-sandbox','--disable-gpu-sandbox','--single-process','--no-proxy-server','--disable-web-security','--allow-file-access-from-files'])
      assert.ok(!new RegExp('(?:^|\\s)' + flag + '(?:=|\\s|$)').test(command), 'Chrome enabled ' + flag);
    assert.ok(command.includes('--proxy-bypass-list=<-loopback>'));
    assert.ok(command.includes('--user-data-dir=' + spec.profile));
    const renderers = processInfo.filter(p=>p.type.toLowerCase()==='renderer').map(p=>p.id);
    assert.ok(renderers.length && renderers.every(pid=>Number.isSafeInteger(pid)&&pid>1));
    // With no operation specified, sandbox_check reports whether Seatbelt
    // confines this process. Query each renderer belonging to this CDP browser.
    const check = "import ctypes, sys; sandbox = ctypes.CDLL('/usr/lib/libsandbox.1.dylib'); sys.exit(0 if all(sandbox.sandbox_check(int(p), None, 0) == 1 for p in sys.argv[1:]) else 1)";
    execFileSync('/usr/bin/python3', ['-c', check, ...renderers.map(String)], {timeout:3000,stdio:'pipe'});
  } finally { cdp.close(); }
}

export async function qualifyNative(runtime, specPath, { inspectPdf } = {}) {
  const spec = JSON.parse(readFileSync(specPath, 'utf8'));
  const env = { PATH: process.env.PATH, HOME: join(spec.stateDir, 'home') };
  // Chrome treats .localhost as a secure context. The fixture proxy serves this
  // synthetic site directly, without disabling insecure-download protection.
  const origin = 'http://example.localhost:8080';
  const password = 'synthetic-browser-only';
  const cli = join(runtime, 'upstream/bin/agent-browser.js');
  const stop = () => execFileSync(process.execPath, [join(runtime, 'launch.mjs'), 'stop', specPath], {
    timeout: 20_000, stdio: 'pipe', env });
  let mcp, directHits = 0, logins = 0, session = 'one', challenge = false;
  const target = createServer((_req,res) => { directHits++; res.end('Private fixture reached'); });
  const site = createServer((req,res) => {
    res.setHeader('content-type','text/html');
    let url;
    try { url = new URL(req.url); } catch { res.writeHead(400); res.end(); return; }
    if (url.origin !== origin) { res.writeHead(403); res.end(); return; }
    if (url.pathname === '/login' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => body += chunk);
      req.on('end', () => {
        if (new URLSearchParams(body).get('password') !== password) { res.writeHead(401); res.end(); return; }
        logins++;
        res.writeHead(303, { location: challenge ? '/challenge' : '/welcome',
          'set-cookie': 'fixture=' + session + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=3600' }); res.end();
      });
    } else if (url.pathname === '/download') {
      res.setHeader('content-disposition', 'attachment; filename="browser-fixture.txt"'); res.end('synthetic download');
    } else if (url.pathname === '/manual.pdf') {
      res.setHeader('content-type', 'application/pdf');
      res.setHeader('content-disposition', 'attachment; filename="manual.pdf"');
      res.end(pdfFixture());
    } else if (url.pathname === '/challenge') res.end('<h1>MFA required</h1>');
    else if (url.pathname === '/welcome' && req.headers.cookie?.split('; ').includes('fixture=' + session)) {
      res.end('<h1>Signed in to fixture</h1><a id="download" href="/download">Download</a>' +
        '<a id="pdf" href="/manual.pdf">PDF manual</a>' +
        '<input type="file" id="file" oncancel="document.title=\'chooser blocked\'">');
    } else res.end('<form method="POST" action="/login"><label>Username<input name="username" autocomplete="username"></label>' +
        '<label>Password<input type="password" name="password" autocomplete="current-password"></label><button>Log in</button></form>');
  });
  site.on('connect', (_req, socket) => { socket.on('error', () => socket.destroy()); socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); });
  const start = () => connect(fileURLToPath(new URL('./test/native-fixture-mcp.mjs', import.meta.url)), env,
    [runtime, specPath, 'http://127.0.0.1:' + site.address().port]);
  const call = async (name, args = {}) => {
    const reply = await mcp.call('agent_browser_' + name, args);
    assert.ok(!JSON.stringify(reply).includes(password), 'Synthetic password leaked in an MCP result');
    assert.ok(!reply.error && !reply.result?.isError, name + ' failed: ' + JSON.stringify(reply.result?.content).slice(0,500));
    return reply.result;
  };
  const close = async () => { await mcp?.close(); mcp = undefined; stop(); };
  try {
    for (const server of [target,site]) { server.listen(0, '127.0.0.1'); await once(server, 'listening'); }
    mcp = await connect(join(runtime, 'launch.mjs'), env, [specPath]);
    console.log('Checking stock attachment to the host browser');
    await call('get_title');
    for (const name of ['open','read']) {
      console.log('Checking native private-network denial:', name);
      const result = await mcp.call('agent_browser_' + name, { url: 'http://127.0.0.1:' + target.address().port + '/' });
      assert.ok(result.result?.isError, name + ' must deny a local URL');
    }
    assert.equal(directHits, 0);
    await assertNativeSandbox(spec);
    console.log('Verified native Chrome sandbox and effective launch arguments');
    const file = await mcp.call('agent_browser_open', {url:pathToFileURL(specPath).href});
    assert.ok(file.error || file.result?.isError, 'Local file navigation must be denied');
    await close();
    mkdirSync(env.HOME, { recursive: true, mode: 0o700 });
    execFileSync(process.execPath, [cli,'--json','auth','save','fixture','--url',origin + '/login',
      '--username','fixture','--password-stdin'], { cwd: spec.stateDir, env: { ...env, AGENT_BROWSER_SOCKET_DIR:'owner-sockets' },
        input: password + '\n', timeout: 15_000, stdio: ['pipe','pipe','pipe'] });
    mcp = await start();
    console.log('Checking synthetic login navigation');
    await call('open', { url: origin + '/login' });
    await call('auth_login', { name: 'fixture' });
    assert.match(JSON.stringify(await call('eval',{script:'document.body.innerText'})), /Signed in to fixture/);
    const zone = await call('eval', { script:'Intl.DateTimeFormat().resolvedOptions().timeZone' });
    if (spec.timezone) assert.match(JSON.stringify(zone), new RegExp(spec.timezone));
    assert.ok((await call('snapshot')).content.length);
    assert.ok((await call('screenshot')).content.length);
    assert.ok(readdirSync(spec.downloads).some(name => /^screenshot-.*\.png$/.test(name)), 'Missing screenshot in managed downloads');
    await call('click', {selector:'#file'});
    await call('wait_for_text', {text:'Signed in to fixture'});
    assert.match(JSON.stringify(await call('get_title')), /chooser blocked/);
    if (spec.downloadPdfs) {
      console.log('Checking native CDP PDF download and wait without a destination');
      await call('click', {selector:'#pdf'});
      const downloaded = await call('wait_for_download', {waitTimeoutMs:5000, timeoutMs:10000});
      const path = join(spec.downloads, 'manual.pdf');
      for (let i=0; i<300 && !existsSync(path); i++) await new Promise(ok=>setTimeout(ok,50));
      assert.deepEqual(readFileSync(path), pdfFixture(), 'PDF download differs from the website bytes');
      if (inspectPdf) await inspectPdf(path, downloaded);
    } else {
      await call('click', {selector:'#download'});
      for (let i=0; i<100 && !existsSync(join(spec.downloads, 'browser-fixture.txt')); i++) await new Promise(ok=>setTimeout(ok,50));
      assert.equal(readFileSync(join(spec.downloads, 'browser-fixture.txt'), 'utf8'), 'synthetic download');
    }
    await close();
    assert.ok(!readdirSync(join(spec.stateDir,'native-sockets')).some(name=>name.endsWith('.pid')||name.endsWith('.sock')));
    mcp = await start();
    await call('open',{url:origin + '/welcome'});
    assert.match(JSON.stringify(await call('eval',{script:'document.body.innerText'})), /Signed in to fixture/);
    session = 'two';
    await call('open',{url:origin + '/welcome'});
    assert.match(JSON.stringify(await call('eval',{script:'document.body.innerText'})), /Log in/);
    await call('auth_login', { name:'fixture' });
    challenge = true;
    await call('auth_login', { name:'fixture' });
    assert.equal(logins,3);
    assert.match(JSON.stringify(await call('eval',{script:'document.body.innerText'})), /MFA required/);
  } finally {
    try { await close(); } finally {
      for (const server of [target,site]) {
        server.closeAllConnections(); if (server.listening) await new Promise(ok=>server.close(ok));
      }
    }
  }
}
