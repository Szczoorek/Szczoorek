// Gravewood Hunt server: serves the pages and relays messages between one TV and its phones.
// The TV runs the whole game simulation; this process never needs to know the rules.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const THREE_DIR = path.join(ROOT, 'node_modules', 'three');
const MAX_PLAYERS = 8;
const ROOM_GRACE_MS = 10 * 60 * 1000; // keep a room this long after its TV disconnects
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // no I, L or O: they misread on a TV

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.glb': 'model/gltf-binary', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

/** LAN address phones can most likely reach (Wi-Fi/Ethernet before virtual adapters). */
export function lanAddress(interfaces = os.networkInterfaces()) {
  const found = [];
  for (const [name, list] of Object.entries(interfaces)) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      let score = 0;
      if (a.address.startsWith('192.168.')) score += 3;
      else if (a.address.startsWith('10.')) score += 2;
      else if (/^172\.(1[6-9]|2\d|3[01])\./.test(a.address)) score += 1;
      if (/docker|veth|br-|vbox|vmnet|vmware|virtual|vethernet|wsl|tailscale|zt|utun|tun|tap/i.test(name)) score -= 5;
      found.push({ address: a.address, score });
    }
  }
  found.sort((a, b) => b.score - a.score);
  return found[0]?.address ?? null;
}

/** The address phones should open, given how the TV itself reached us. */
export function publicBase(req, port) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || `localhost:${port}`).split(',')[0].trim();
  const name = host.replace(/:\d+$/, '');
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, '');
  if (['localhost', '127.0.0.1', '[::1]'].includes(name)) {
    const ip = lanAddress();
    const p = host.match(/:(\d+)$/)?.[1] ?? String(port);
    return `http://${ip ?? 'localhost'}:${p}`;
  }
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim() === 'https' ? 'https' : 'http';
  return `${proto}://${host}`;
}

function resolveFile(pathname) {
  if (pathname === '/') return path.join(PUBLIC, 'index.html');
  if (pathname === '/pad' || pathname === '/pad/') return path.join(PUBLIC, 'pad.html');
  const vendor = pathname.startsWith('/vendor/three/');
  const base = vendor ? THREE_DIR : PUBLIC;
  const rel = vendor ? pathname.slice('/vendor/three/'.length) : pathname.slice(1);
  if (vendor && !/^(build|examples\/jsm)\//.test(rel)) return null;
  const full = path.resolve(base, rel);
  return full.startsWith(base + path.sep) ? full : null;
}

async function handle(req, res) {
  let url;
  try { url = new URL(req.url, 'http://x'); url.pathname = decodeURIComponent(url.pathname); } catch { res.writeHead(400).end(); return; }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
  if (url.pathname === '/health') { res.writeHead(200).end('ok'); return; }
  if (url.pathname === '/qr.svg') {
    const text = String(url.searchParams.get('d') || '').slice(0, 300);
    const svg = await QRCode.toString(text || ' ', { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#1a1210', light: '#fff4e0' } });
    res.writeHead(200, { 'content-type': MIME['.svg'], 'cache-control': 'no-store' }).end(svg);
    return;
  }
  const file = resolveFile(url.pathname);
  let stat;
  try { stat = file && fs.statSync(file); } catch { /* 404 below */ }
  if (!stat?.isFile()) { res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found'); return; }
  const etag = `"${stat.size.toString(36)}-${stat.mtimeMs.toString(36)}"`;
  const headers = { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache', etag };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers).end(); return; }
  res.writeHead(200, { ...headers, 'content-length': stat.size });
  if (req.method === 'HEAD') { res.end(); return; }
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

export function createServer() {
  /** @type {Map<string, {code:string,key:string,host:any,url:string,pads:Map<number,{ws:any,token:string,name:string,hero:string}>,timer:any}>} */
  const rooms = new Map();
  const server = http.createServer((req, res) => { handle(req, res).catch(() => { if (!res.headersSent) res.writeHead(500); res.end(); }); });
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 32 * 1024 });
  const send = (ws, m) => { if (ws && ws.readyState === 1) ws.send(typeof m === 'string' ? m : JSON.stringify(m)); };

  function newCode() {
    for (;;) {
      let c = '';
      for (let i = 0; i < 4; i++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
      if (!rooms.has(c)) return c;
    }
  }

  function host(ws, m, req) {
    let room = rooms.get(String(m.room || ''));
    if (!room || room.key !== m.key) {
      if (rooms.size >= 500) { send(ws, { t: 'err', why: 'Server is full.' }); return; }
      const code = newCode();
      room = { code, key: crypto.randomBytes(16).toString('hex'), host: null, url: '', pads: new Map(), timer: null };
      rooms.set(code, room);
    }
    clearTimeout(room.timer);
    if (room.host && room.host !== ws) { room.host.room = null; room.host.close(4001, 'replaced'); }
    room.host = ws; ws.room = room; ws.role = 'host';
    const { port } = server.address();
    room.url = `${publicBase(req, port)}/pad?r=${room.code}`;
    send(ws, { t: 'hosted', room: room.code, key: room.key, url: room.url });
    for (const [pid, p] of room.pads) {
      if (p.ws) { send(ws, { t: 'join', p: pid, name: p.name, hero: p.hero }); send(p.ws, { t: 'tv', on: true }); }
    }
  }

  function join(ws, m) {
    const room = rooms.get(String(m.room || '').toUpperCase());
    if (!room) { send(ws, { t: 'err', why: 'No game with that code. Check the TV.', code: 'room' }); return; }
    const token = String(m.token || '').slice(0, 64);
    const name = String(m.name || 'Hunter').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 12) || 'Hunter';
    const hero = String(m.hero || 'knight').slice(0, 16);
    let pid = null;
    if (token) for (const [k, p] of room.pads) if (p.token === token) pid = k;
    if (pid === null) {
      if (room.pads.size >= MAX_PLAYERS) {
        // A slot whose phone is gone can be reused; a connected one can't.
        const gone = [...room.pads].find(([, p]) => !p.ws);
        if (!gone) { send(ws, { t: 'err', why: `This hunt is full (${MAX_PLAYERS} players).`, code: 'full' }); return; }
        room.pads.delete(gone[0]);
        send(room.host, { t: 'drop', p: gone[0] });
      }
      pid = 0;
      while (room.pads.has(pid)) pid++;
    }
    const old = room.pads.get(pid)?.ws;
    if (old && old !== ws) { old.room = null; old.close(4001, 'replaced'); }
    room.pads.set(pid, { ws, token, name, hero });
    ws.room = room; ws.role = 'pad'; ws.pid = pid;
    send(ws, { t: 'joined', p: pid, room: room.code, tv: !!room.host });
    send(room.host, { t: 'join', p: pid, name, hero });
  }

  wss.on('connection', (ws, req) => {
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => {});
    ws.on('message', (data) => {
      ws.alive = true;
      let m;
      try { m = JSON.parse(data); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (!ws.role) {
        if (m.t === 'host') host(ws, m, req);
        else if (m.t === 'join') join(ws, m);
        return;
      }
      const room = ws.room;
      if (!room) return;
      if (ws.role === 'host') {
        if (m.t === 'to') send(room.pads.get(m.p)?.ws, m.m);
        else if (m.t === 'all') { const s = JSON.stringify(m.m); for (const p of room.pads.values()) send(p.ws, s); }
      } else if (m.t === 'leave') {
        room.pads.delete(ws.pid); send(room.host, { t: 'drop', p: ws.pid }); ws.room = null; ws.close();
      } else {
        // The phone's id always comes from its connection, never from the message.
        if (m.t === 'join' || m.t === 'drop' || m.t === 'away') return;
        if (m.t === 'hero') room.pads.get(ws.pid).hero = String(m.hero).slice(0, 16);
        m.p = ws.pid;
        send(room.host, m);
      }
    });
    ws.on('close', () => {
      const room = ws.room;
      if (!room) return;
      if (ws.role === 'host' && room.host === ws) {
        room.host = null;
        for (const p of room.pads.values()) send(p.ws, { t: 'tv', on: false });
        room.timer = setTimeout(() => { for (const p of room.pads.values()) p.ws?.close(4002, 'ended'); rooms.delete(room.code); }, ROOM_GRACE_MS);
        room.timer.unref?.();
      } else if (ws.role === 'pad') {
        const p = room.pads.get(ws.pid);
        if (p && p.ws === ws) { p.ws = null; send(room.host, { t: 'away', p: ws.pid }); }
      }
    });
  });

  const beat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) { ws.terminate(); continue; }
      ws.alive = false; ws.ping();
    }
  }, 5000);
  server.on('close', () => clearInterval(beat));
  server.rooms = rooms;
  server.wss = wss;
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000;
  const server = createServer();
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Try: PORT=3001 npm start` : e.message);
    process.exit(1);
  });
  server.listen(port, () => {
    const ip = lanAddress();
    console.log('\n  GRAVEWOOD HUNT is running\n');
    console.log(`  TV on this computer:   http://localhost:${port}`);
    if (ip) console.log(`  TV on another device:  http://${ip}:${port}`);
    console.log('\n  Phones join by scanning the QR code on the TV (same Wi-Fi).\n');
  });
}
