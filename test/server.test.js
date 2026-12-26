import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WebSocket } from 'ws';
import { createServer, lanAddress, publicBase } from '../server.js';

const listen = async () => { const s = createServer(); const srv = s.server ?? s; await new Promise((r) => srv.listen(0, '127.0.0.1', r)); return { srv, port: srv.address().port }; };
const client = async (port) => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`), seen = [], waits = [];
  ws.on('message', (d) => { const m = JSON.parse(d); const i = waits.findIndex((w) => w.t === m.t); if (i >= 0) waits.splice(i, 1)[0].ok(m); else seen.push(m); });
  await new Promise((r) => ws.on('open', r));
  return { ws, send: (m) => ws.send(JSON.stringify(m)), next: (t) => { const i = seen.findIndex((m) => m.t === t); if (i >= 0) return Promise.resolve(seen.splice(i, 1)[0]); return new Promise((ok, no) => { const timer = setTimeout(() => no(new Error(`no "${t}" message`)), 2000); waits.push({ t, ok: (m) => { clearTimeout(timer); ok(m); } }); }); } };
};
const raw = (port, path) => new Promise((ok, no) => http.get({ port, host: '127.0.0.1', path }, (r) => { r.resume(); ok(r.statusCode); }).on('error', no));

test('pages and libraries are served, nothing outside the public folder is', async () => {
  const { srv, port } = await listen();
  for (const p of ['/', '/pad', '/js/main.js', '/vendor/three/build/three.module.js', '/qr.svg?d=hi']) assert.equal(await raw(port, p), 200, p);
  for (const p of ['/../package.json', '/%2e%2e/package.json', '/..%2fserver.js', '/%252e%252e%252fserver.js', '/vendor/three/package.json', '/vendor/three/build/%2e%2e%2f%2e%2e%2fws/package.json', '/nope']) assert.equal(await raw(port, p), 404, p);
  srv.close(); srv.closeAllConnections();
});

test('a phone joins, plays, drops out and gets its place back; so does the TV', async () => {
  const { srv, port } = await listen(); const tv = await client(port); tv.send({ t: 'host' }); const room = await tv.next('hosted'); assert.match(room.room, /^[A-Z]{4}$/); assert.ok(room.url.endsWith(`/pad?r=${room.room}`));
  const pad = await client(port); pad.send({ t: 'join', room: room.room, token: 'a'.repeat(24), name: 'Ala', hero: 'mage' }); await pad.next('joined'); const j = await tv.next('join'); assert.equal(j.name, 'Ala');
  pad.send({ t: 'i', m: [1, 0], a: [0, 0], f: 1, p: 99 }); const i = await tv.next('i'); assert.equal(i.p, j.p, 'a phone cannot speak for someone else'); assert.deepEqual(i.m, [1, 0]);
  pad.ws.close(); await tv.next('away'); const back = await client(port); back.send({ t: 'join', room: room.room, token: 'a'.repeat(24), name: 'Ala', hero: 'mage' }); assert.equal((await tv.next('join')).p, j.p);
  tv.ws.close(); await back.next('tv').then((m) => m.on && back.next('tv')); const tv2 = await client(port); tv2.send({ t: 'host', room: room.room, key: room.key }); assert.equal((await tv2.next('hosted')).room, room.room); assert.equal((await tv2.next('join')).p, j.p);
  const thief = await client(port); thief.send({ t: 'host', room: room.room, key: 'wrong' }); assert.notEqual((await thief.next('hosted')).room, room.room);
  const lost = await client(port); lost.send({ t: 'join', room: 'QQQQ', token: 'b'.repeat(24), name: 'x', hero: 'mage' }); assert.equal((await lost.next('err')).code, 'room');
  for (const c of [back, tv2, thief, lost]) c.ws.terminate(); srv.close(); srv.closeAllConnections();
});

test('a ninth phone is turned away', async () => {
  const { srv, port } = await listen(); const tv = await client(port); tv.send({ t: 'host' }); const { room } = await tv.next('hosted'); const all = [tv];
  for (let k = 0; k < 9; k++) { const c = await client(port); all.push(c); c.send({ t: 'join', room, token: String(k).repeat(24), name: 'p' + k, hero: 'knight' }); await c.next(k < 8 ? 'joined' : 'err'); }
  for (const c of all) c.ws.terminate(); srv.close(); srv.closeAllConnections();
});

test('the QR code points at an address phones can reach', () => {
  const v4 = (address) => [{ family: 'IPv4', internal: false, address }];
  assert.equal(lanAddress({ docker0: v4('172.17.0.1'), en0: v4('192.168.1.20'), vEthernet: v4('192.168.99.1') }), '192.168.1.20');
  assert.equal(publicBase({ headers: { host: '192.168.1.20:3000' } }, 3000), 'http://192.168.1.20:3000');
  assert.equal(publicBase({ headers: { host: 'game.example', 'x-forwarded-proto': 'https' } }, 3000), 'https://game.example');
  assert.ok(!publicBase({ headers: { host: 'localhost:3000' } }, 3000).includes('127.0.0.1'));
});
