/**
 * Real WebSocket players that wander and fight against a server in another process.
 *   npm run loadtest -- [players=300] [seconds=20]
 */
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { Commands, decode } from '../shared/messages.ts';
import { KIND } from '../shared/protocol.ts';

const [players, seconds] = [Number(process.argv[2] ?? 300), Number(process.argv[3] ?? 20)];
const root = fileURLToPath(new URL('..', import.meta.url)), tmp = mkdtempSync(join(tmpdir(), 'isoria-load-')), port = 7900 + Math.floor(Math.random() * 90);
cpSync(`${root}data`, `${tmp}/data`, { recursive: true });
const cfg = readFileSync(`${tmp}/data/config.yml`, 'utf8').replace(/maxPerIp: \d+/, 'maxPerIp: 100000').replace(/maxPlayers: \d+/, 'maxPlayers: 100000');
writeFileSync(`${tmp}/data/config.yml`, cfg);
const server = spawn(process.execPath, ['server/main.ts', '--data', `${tmp}/data`, '--save', `${tmp}/save`, '--port', String(port)], { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] });
const status = async () => (await (await fetch(`http://127.0.0.1:${port}/status`)).json()) as any;
for (let i = 0; i < 100; i++) { try { await status(); break; } catch { await new Promise(r => setTimeout(r, 100)); } }

let bytes = 0, packets = 0, inside = 0, walks = 0, corrections = 0;
const pings: number[] = [];
const letters = (n: number) => { let s = ''; for (let i = 0; i < 4; i++) { s += String.fromCharCode(97 + (n % 26)); n = Math.floor(n / 26); } return s; };
class Bot {
  ws = new WebSocket(`ws://127.0.0.1:${port}`, { perMessageDeflate: false });
  cmd = new Commands(d => { if (this.ws.readyState === 1) this.ws.send(d); });
  epoch = 0; dir = Math.floor(Math.random() * 8); monsters = new Set<number>(); target = 0; name: string; timers: NodeJS.Timeout[] = [];
  constructor(i: number) {
    this.name = `Bot ${letters(i)}x`;
    this.ws.on('open', () => this.cmd.hello());
    this.ws.on('message', (d: Buffer) => {
      bytes += d.length; packets++;
      decode(d, {
        content: () => this.cmd.register(`bot_${i}`, 'loadtest'),
        auth: a => { if (a.characters.length) this.cmd.enter(this.name); else this.cmd.create(this.name, ['knight', 'ranger', 'mage', 'druid'][i % 4], {}); },
        enter: e => { this.epoch = e.epoch; inside++; this.play(); },
        walkCancel: e => { this.epoch = e; corrections++; this.dir = Math.floor(Math.random() * 8); },
        add: c => { if (c.kind === KIND.MONSTER) this.monsters.add(c.id); }, remove: id => { this.monsters.delete(id); if (id === this.target) this.target = 0; },
        pong: t => { pings.push(performance.now() - t); },
      });
    });
    this.ws.on('error', () => {});
  }
  play() {
    this.timers.push(
      setInterval(() => { walks++; if (Math.random() < 0.06) this.dir = Math.floor(Math.random() * 8); this.cmd.walk(this.epoch, this.dir); }, 330),
      setInterval(() => { if (!this.target && this.monsters.size) { this.target = [...this.monsters][Math.floor(Math.random() * this.monsters.size)]; this.cmd.attack(this.target); } }, 1500),
      setInterval(() => this.cmd.ping(performance.now()), 2000),
    );
  }
  stop() { this.timers.forEach(clearInterval); this.ws.terminate(); }
}
console.log(`Connecting ${players} players...`);
const bots: Bot[] = [];
for (let i = 0; i < players; i++) { bots.push(new Bot(i)); if (i % 10 === 9) await new Promise(r => setTimeout(r, 60)); }
for (let i = 0; i < 300 && inside < players; i++) await new Promise(r => setTimeout(r, 100));
// Spread out for a moment before measuring.
await new Promise(r => setTimeout(r, 4000));
bytes = packets = walks = corrections = 0; pings.length = 0;
const cpu = () => { try { const f = readFileSync(`/proc/${server.pid}/stat`, 'utf8').split(' '); return (Number(f[13]) + Number(f[14])) / 100; } catch { return NaN; } };
const c0 = cpu();
await new Promise(r => setTimeout(r, seconds * 1000));
const s = await status(), used = (cpu() - c0) / seconds;
pings.sort((a, b) => a - b);
const p = (q: number) => pings[Math.floor(pings.length * q)]?.toFixed(1);
console.log(`Players online     ${s.players.online} of ${players}
Monsters           ${s.monsters}
Server tick        ${s.tick.averageMs} ms average, ${s.tick.peakMs} ms peak, ${s.tick.late} late (budget 50 ms)
Server CPU         ${Number.isNaN(used) ? 'n/a' : `${Math.round(used * 100)}% of one core`}
Server memory      ${s.memoryMb} MB
Ping               ${p(0.5)} ms median, ${p(0.99)} ms 99th percentile
Traffic per player ${(bytes / seconds / players / 1024).toFixed(2)} KB/s down, ${(packets / seconds / players).toFixed(1)} packets/s
Walk requests      ${walks}, ${corrections} rejected (bots walk into walls)`);
bots.forEach(b => b.stop());
server.kill('SIGTERM');
await new Promise(r => server.once('exit', r));
rmSync(tmp, { recursive: true, force: true });
process.exit(0);
