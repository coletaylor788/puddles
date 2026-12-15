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

test('HTTP proxy dials the pinned address and rejects a private redirect target', async t=>{
  let reachedPrivate=0;
  const privateSite=http.createServer((_req,res)=>{reachedPrivate++;res.end();});
  privateSite.listen(0,'127.0.0.1');await once(privateSite,'listening');t.after(()=>privateSite.close());
  const redirect='http://127.0.0.1:'+privateSite.address().port+'/private';
  const site=http.createServer((_req,res)=>{res.writeHead(302,{location:redirect});res.end();});
  site.listen(0,'127.0.0.1');await once(site,'listening');t.after(()=>site.close());
  // Redirect a public-address dial to the disposable HTTP server at transport
  // level. The production resolver and the address it hands to HTTP stay visible.
  const realRequest=http.request;
  let publicDials=0;
  t.mock.method(http,'request',function(options,...rest){
    if(options.host==='8.8.8.8'){publicDials++;return realRequest({...options,host:'127.0.0.1',port:site.address().port},...rest);}
    return realRequest(options,...rest);
  });
  const proxy=await startBrowserProxy(host=>resolvePinnedHostnameWithPolicy(host, {lookupFn:async name=>
    [{address:name==='public.example.org'?'8.8.8.8':name,family:4}]}));
  t.after(()=>proxy.close());
  const port=new URL(proxy.url).port;
  const get=path=>new Promise((ok,fail)=>{
    http.get({host:'127.0.0.1',port,path},res=>{res.resume();ok(res);}).on('error',fail);
  });
  const first=await get('http://public.example.org/test');
  assert.equal(first.statusCode,302);assert.equal(first.headers.location,redirect);
  assert.equal((await get(first.headers.location)).statusCode,403);
  assert.equal(publicDials,1);assert.equal(reachedPrivate,0);
});
