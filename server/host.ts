/** Runs a Game behind HTTP and WebSocket. Used by the server, the tests and the load test. */
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize, sep } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import type { RawPack } from '../engine/content.ts';
import { Game } from '../engine/game.ts';
import { Sessions, type Passwords } from '../engine/session.ts';
import type { Storage } from '../engine/storage.ts';

const derive = (password: string, salt: Buffer) => new Promise<Buffer>((ok, no) => scrypt(password.normalize('NFKC'), salt, 32, (e, k) => (e ? no(e) : ok(k))));
export const passwords: Passwords = {
  async hash(password) { const salt = randomBytes(16); return `s1$${salt.toString('base64')}$${(await derive(password, salt)).toString('base64')}`; },
  async verify(password, hash) {
    const [, salt, key] = hash.split('$'), want = Buffer.from(key, 'base64');
    return timingSafeEqual(await derive(password, Buffer.from(salt, 'base64')), want);
  },
};

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.png': 'image/png', '.map': 'application/json', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary' };

export interface HostOptions { pack: RawPack; storage: Storage; port?: number; host?: string; webRoot?: string; /** Folder with the datapack's .glb models. */ modelRoot?: string; log?: (m: string) => void; }

export async function startHost(o: HostOptions) {
  const log = o.log ?? (() => {});
  const game = new Game(o.pack, { storage: o.storage, log });
  const sessions = new Sessions(game, passwords);
  const c = game.content.config.server;
  const started = Date.now();

  const status = () => ({
    server: c.name, motd: c.motd, uptimeSeconds: Math.round((Date.now() - started) / 1000), players: { online: game.players.size, max: c.maxPlayers },
    monsters: game.creatures.size - game.players.size, tick: { averageMs: +game.metrics.tickMs.toFixed(3), peakMs: +game.metrics.tickMax.toFixed(2), late: game.metrics.late }, memoryMb: Math.round(process.memoryUsage().rss / 1048576),
  });

  const http = createServer((req, res) => {
    const path = decodeURIComponentSafe(new URL(req.url ?? '/', 'http://x').pathname);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
    if (path === '/status') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(status())); return; }
    if (path === '/highscores') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(o.storage.highscores(50).map(({ name, level, vocation }) => ({ name, level, vocation })))); return; }
    const model = /^\/models\/([^/\\]+\.glb)$/i.exec(path)?.[1];
    if (model && o.modelRoot && o.pack.models?.includes(model)) { res.writeHead(200, { 'content-type': TYPES['.glb'], 'cache-control': 'no-cache' }); createReadStream(join(o.modelRoot, model)).pipe(res); return; }
    if (!path || !o.webRoot) { res.writeHead(404).end(); return; }
    const file = normalize(join(o.webRoot, path.endsWith('/') ? `${path}index.html` : path));
    if (!file.startsWith(normalize(o.webRoot) + sep) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found'); return; }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' });
    createReadStream(file).pipe(res);
  });

  // Packets are already compact, so per-message deflate would cost more CPU than it saves.
  const wss = new WebSocketServer({ server: http, maxPayload: 4096, perMessageDeflate: false });
  const ipOf = (req: IncomingMessage) => (c.trustProxy && String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim()) || req.socket.remoteAddress || '?';
  wss.on('connection', (ws: WebSocket, req) => {
    ws.binaryType = 'nodebuffer';
    req.socket.setNoDelay(true);
    const s = sessions.connect({ ip: ipOf(req), send: d => { if (ws.readyState === ws.OPEN) ws.send(d); }, close: r => ws.close(4000, r.slice(0, 100)), backlog: () => ws.bufferedAmount });
    if (!s) return;
    let alive = true;
    const beat = setInterval(() => { if (!alive) return ws.terminate(); alive = false; ws.ping(); }, 30_000);
    ws.on('pong', () => { alive = true; });
    ws.on('message', (d: Buffer, binary) => { if (binary) s.receive(d); else s.kick('Malformed message.'); });
    ws.on('close', () => { clearInterval(beat); s.disconnected(); });
    ws.on('error', () => ws.terminate());
  });

  // Fixed-rate loop that corrects its own drift.
  let next = performance.now(), stopped = false, timer: NodeJS.Timeout;
  const loop = () => {
    if (stopped) return;
    game.update(Date.now());
    sessions.flush();
    next += c.tickMs;
    const now = performance.now();
    if (now - next > 1000) { game.metrics.late++; next = now; }
    timer = setTimeout(loop, Math.max(0, next - now));
  };
  loop();
  const save = setInterval(() => game.saveAll(), c.saveEverySeconds * 1000);

  await new Promise<void>((ok, no) => { http.once('error', no); http.listen(o.port ?? c.port, o.host ?? c.host, ok); });
  return {
    game, sessions, status, port: (http.address() as AddressInfo).port,
    async stop() {
      stopped = true;
      clearTimeout(timer); clearInterval(save);
      game.saveAll();
      for (const s of [...sessions.all]) s.kick('The server is restarting. Come back in a moment.');
      wss.close();
      http.closeAllConnections();
      await new Promise<void>(ok => http.close(() => ok()));
      o.storage.close();
    },
  };
}
function decodeURIComponentSafe(s: string) { try { return decodeURIComponent(s); } catch { return ''; } }
