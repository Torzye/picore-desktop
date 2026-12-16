import http from 'node:http';
import { lookup } from 'node:dns/promises';
import { BlockList, connect } from 'node:net';

const excluded = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 3],
]) excluded.addSubnet(network, prefix);
for (const [network, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]])
  excluded.addSubnet(network, prefix, 'ipv6');
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');

export async function publicAddress(url) {
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      (url.port && !['80', '443'].includes(url.port))) throw Error('仅允许访问公开 HTTP(S) 网站');
  const records = await lookup(url.hostname.replace(/^\[|\]$/gu, ''), { all: true });
  if (!records.length || records.some(({ address, family }) => family === 4
    ? excluded.check(address)
    : !globalV6.check(address, 'ipv6') || excluded.check(address, 'ipv6')))
    throw Error('后台浏览器仅允许公开互联网地址');
  return records[0];
}

// Resolve and connect to the same IP. Browser redirects and subresources pass through this proxy too.
export async function openBrowserProxy() {
  const sockets = new Set();
  const track = (socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  };
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url);
      if (url.protocol !== 'http:') throw Error('Invalid proxy request');
      const { address, family } = await publicAddress(url);
      if (res.destroyed) return;
      const headers = { ...req.headers, host: url.host };
      delete headers['proxy-connection'];
      delete headers['proxy-authorization'];
      const upstream = http.request({
        hostname: address, family, port: url.port || 80, path: url.pathname + url.search,
        method: req.method, headers, agent: false, timeout: 30000,
      }, (reply) => { res.writeHead(reply.statusCode, reply.headers); reply.pipe(res); });
      upstream.on('socket', track);
      upstream.on('timeout', () => upstream.destroy());
      upstream.on('error', () => {
        if (!res.headersSent) res.writeHead(502);
        res.end();
      });
      res.once('close', () => upstream.destroy());
      req.pipe(upstream);
    } catch {
      res.writeHead(403).end();
    }
  });
  server.on('connect', async (req, client, head) => {
    client.on('error', () => client.destroy());
    try {
      const url = new URL('https://' + req.url);
      const { address, family } = await publicAddress(url);
      if (client.destroyed) return;
      const upstream = connect({ host: address, family, port: Number(url.port || 443) });
      track(upstream);
      upstream.setTimeout(45000, () => upstream.destroy());
      upstream.once('connect', () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length) upstream.write(head);
        upstream.pipe(client);
        client.pipe(upstream);
      });
      upstream.on('error', () => client.destroy());
      upstream.once('close', () => client.destroy());
      client.once('close', () => upstream.destroy());
    } catch {
      client.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    }
  });
  server.on('connection', track);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    url: 'http://127.0.0.1:' + server.address().port,
    close: () => new Promise((resolve) => {
      server.close(resolve);
      for (const socket of sockets) socket.destroy();
    }),
  };
}
