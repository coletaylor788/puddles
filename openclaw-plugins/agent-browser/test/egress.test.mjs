import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import net from 'node:net';
import test from 'node:test';
import { resolvePinnedHostnameWithPolicy } from 'openclaw/plugin-sdk/ssrf-runtime';
import { startBrowserProxy } from '../../../packages/agent-browser/egress.mjs';

test('normal requests and encrypted tunnels apply OpenClaw private address policy before dialing', async t => {
  let hits = 0;
  const target = http.createServer((_req,res)=>{hits++;res.end();});
  target.listen(0,'127.0.0.1'); await once(target, 'listening'); t.after(()=>target.close());
  const proxy = await startBrowserProxy(host=>resolvePinnedHostnameWithPolicy(host, { lookupFn: async name => {
    if(name === 'mixed.example.org') return [{address:'8.8.8.8',family:4},{address:'127.0.0.1',family:4}];
    return [{address:name,family:net.isIP(name)}];
  } }));
  t.after(()=>proxy.close());
  const endpoint = new URL(proxy.url);
  for (const host of ['127.0.0.1','[::1]','192.168.10.1','169.254.169.254','100.64.0.9','[fd00::1]','mixed.example.org']) {
    const authority = host + ':' + target.address().port;
    const result = await new Promise((ok,fail)=>{
      const req = http.get({host:endpoint.hostname,port:endpoint.port,path:'http://' + authority + '/'},res=>{res.resume();ok(res.statusCode);});
      req.on('error',fail);
    });
    assert.equal(result,403,host);
    const socket=net.connect(Number(endpoint.port),endpoint.hostname);
    try {
      socket.write('CONNECT '+authority+' HTTP/1.1\r\nHost: '+authority+'\r\n\r\n');
      const [response]=await once(socket,'data');assert.match(response.toString(),/^HTTP\/1.1 403/,host);
    } finally {socket.destroy();}
  }
  assert.equal(hits,0);
});
