import http from 'node:http';
import net from 'node:net';
import { networkInterfaces } from 'node:os';

// Every new connection dials the address checked by the gateway's SSRF policy.
// CONNECT carries encrypted requests. Redirects to a different authority must
// establish another tunnel and pass the same check.
export async function startBrowserProxy(resolvePublic) {
  const sockets = new Set();
  const track = socket => {
    sockets.add(socket);
    socket.on('error', () => socket.destroy());
    socket.once('close', () => sockets.delete(socket));
    socket.setTimeout(120_000, () => socket.destroy());
    return socket;
  };
  async function destination(url) {
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
      throw new Error('Public web destination required');
    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    const { addresses } = await resolvePublic(hostname);
    const local = Object.values(networkInterfaces()).flat().map(i => i.address);
    if (!addresses?.length || addresses.some(ip => !net.isIP(ip) || local.includes(ip)))
      throw new Error('Destination is on this host');
    return { host: addresses[0], port: Number(url.port || (url.protocol === 'https:' ? 443 : 80)) };
  }
  const server = http.createServer({ headersTimeout: 15_000 }, async (req, res) => {
    let remote;
    try {
      const url = new URL(req.url);
      if (url.protocol !== 'http:') throw new Error('Expected HTTP proxy request');
      const target = await destination(url);
      if (res.destroyed) return;
      const headers = { ...req.headers, host: url.host };
      for (const header of ['proxy-authorization','proxy-connection','connection','upgrade',...(headers.connection ?? '').split(',')])
        delete headers[header.trim().toLowerCase()];
      remote = http.request({ ...target, method: req.method, headers, path: url.pathname + url.search, agent: false }, upstream => {
        res.writeHead(upstream.statusCode, upstream.headers);
        upstream.on('error', () => res.destroy());
        upstream.pipe(res);
      });
      remote.once('socket', track);
      remote.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
      res.on('close', () => remote.destroy());
      req.pipe(remote);
    } catch { remote?.destroy(); res.writeHead(403); res.end(); }
  });
  server.on('connection', track);
  server.on('connect', async (req, client, head) => {
    try {
      if (!/^(?:\[[a-f\d:]+\]|[\w.-]+):\d+$/i.test(req.url)) throw new Error('Invalid CONNECT authority');
      const target = await destination(new URL('https://' + req.url));
      if (client.destroyed) return;
      const peer = track(net.connect(target));
      client.on('close', () => peer.destroy());
      peer.on('close', () => client.destroy());
      peer.once('error', () => client.destroy());
      peer.once('connect', () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length) peer.write(head);
        peer.pipe(client).pipe(peer);
      });
    } catch { client.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n'); }
  });
  await new Promise((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok); });
  return { url: 'http://127.0.0.1:' + server.address().port, close() {
    for (const socket of sockets) socket.destroy();
    return new Promise(ok => server.close(ok));
  } };
}
