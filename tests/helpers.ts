import { WebSocket } from 'ws';
import type { RawPack } from '../engine/content.ts';
import { MemoryStorage } from '../engine/storage.ts';
import { startHost } from '../server/host.ts';
import { loadPack } from '../server/loader.ts';
import { Commands, decode, type CreatureInfo, type EnterInfo, type Handlers, type Stack, type Stats } from '../shared/messages.ts';

/** The real datapack on a small, quiet world, so tests start fast and nothing wanders in uninvited. */
export async function testPack(change?: (p: any) => void): Promise<RawPack> {
  const p = await loadPack('data', () => {}) as any;
  p.world = { ...p.world, size: 256, places: [{ prefab: 'temple', at: [120, 100] }, { prefab: 'plaza', at: [120, 120] }, { name: 'Pit', prefab: 'cellar_entrance', at: [150, 150] }],
    areas: [{ name: 'Town', at: [128, 118], radius: 24, safe: true, flatten: true }], roads: [], spawns: [], dungeons: [{ name: 'Pit', place: 'Pit', radius: 16, monsters: [], density: 0 }],
    biomes: { plain: { ground: 'grass' } } };
  p.config = { ...p.config, server: { ...p.config.server, admins: ['Tester'], maxPerIp: 1000 } };
  change?.(p);
  return p;
}
export async function testHost(change?: (p: any) => void, storage = new MemoryStorage(), extra: Partial<Parameters<typeof startHost>[0]> = {}) {
  const errors: string[] = [];
  const host = await startHost({ pack: await testPack(change), storage, port: 0, host: '127.0.0.1', log: m => { if (m.startsWith('[error]')) errors.push(m); }, ...extra });
  return { ...host, errors, storage };
}

/** A headless client that mirrors the state the server sends. */
export class Bot {
  ws: WebSocket;
  cmd: Commands;
  content: any; me: EnterInfo | null = null; stats: Stats | null = null; bag: Stack[] = []; equip: Stack[] = []; container: { title: string; items: Stack[] } | null = null;
  creatures = new Map<number, CreatureInfo>(); characters: any[] = []; errors: string[] = []; notices: string[] = []; chat: string[] = []; chunks = 0; dialog: any = null; items = new Map<string, Stack[]>(); quests: any = {};
  bytes = 0; closed = false;
  hooks: Partial<Handlers> = {};
  constructor(port: number) {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}`);
    this.ws.binaryType = 'nodebuffer';
    this.cmd = new Commands(d => { if (this.ws.readyState === 1) this.ws.send(d); });
    const h: Partial<Handlers> = {
      content: c => { this.content = c; }, auth: a => { this.characters = a.characters; this.authed = true; }, error: t => { this.errors.push(t); }, enter: e => { this.me = e; this.creatures.clear(); },
      chunk: () => { this.chunks++; }, add: c => { this.creatures.set(c.id, c); }, remove: id => { this.creatures.delete(id); },
      step: (id, x, y) => { const c = this.creatures.get(id); if (c) { c.x = x; c.y = y; } else throw new Error(`step for unknown creature ${id}`); },
      teleport: (id, x, y) => { const c = this.creatures.get(id); if (c) { c.x = x; c.y = y; } }, health: (id, v) => { const c = this.creatures.get(id); if (c) c.hp = v; },
      walkCancel: (e, x, y, z, d) => { Object.assign(this.me!, { epoch: e, x, y, z, dir: d }); this.cancels++; }, stats: s => { this.stats = s; }, inventory: (e, b) => { this.equip = e; this.bag = b; },
      container: (title, _d, _x, _y, items) => { this.container = { title, items }; }, containerClose: () => { this.container = null; }, tileItems: (x, y, _z, l) => { this.items.set(`${x},${y}`, l); },
      notice: (_t, m) => { this.notices.push(m); }, chat: (_c, _i, f, t) => { this.chat.push(`${f}: ${t}`); }, dialog: d => { this.dialog = d; }, quests: q => { this.quests = q; }, left: () => { this.me = null; },
    };
    this.ws.on('message', (d: Buffer) => { this.bytes += d.length; decode(d, h); decode(d, this.hooks); });
    this.ws.on('open', () => this.cmd.hello());
    this.ws.on('close', () => { this.closed = true; });
    this.ws.on('error', () => { this.closed = true; });
  }
  authed = false; cancels = 0;
  async until<T>(what: string, f: () => T, ms = 4000): Promise<NonNullable<T>> {
    const end = Date.now() + ms;
    for (;;) { const v = f(); if (v) return v as NonNullable<T>; if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`); await sleep(10); }
  }
  async join(name: string, voc = 'knight') {
    await this.until('content', () => this.content);
    this.cmd.register(name.replace(/\W/g, '') + '.acc', 'secret-pass');
    await this.until('auth', () => this.authed);
    this.cmd.create(name, voc, {});
    await this.until('character', () => this.characters.length);
    this.cmd.enter(name);
    await this.until('world', () => this.me && this.stats && this.chunks > 0);
    return this;
  }
  itemId(key: string) { return this.content.items.find((i: any) => i.key === key).id; }
  count(key: string) { const id = this.itemId(key); return this.bag.reduce((n, i) => n + (i && i.id === id ? i.count : 0), 0); }
  close() { this.ws.close(); }
}
export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
