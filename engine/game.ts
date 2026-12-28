/** The authoritative simulation: owns the world, moves creatures, decides who sees what and runs the tick. */
import { CHUNK, DX, DY, PathFinder, stepDuration, terrainAllows } from '../shared/grid.ts';
import { CHAT, EFFECTS, PROJECTILES, S, type Effect, type Projectile } from '../shared/protocol.ts';
import type { Writer } from '../shared/bytes.ts';
import { Combat } from './combat.ts';
import { Content, type ItemDef, type RawPack } from './content.ts';
import { Creature, Monster, Npc } from './creature.ts';
import { Inventory } from './inventory.ts';
import { Mind } from './monsters.ts';
import { Npcs } from './npcs.ts';
import { Player, writeItem } from './player.ts';
import { Quests } from './quests.ts';
import { Scripts } from './scripting.ts';
import type { Storage } from './storage.ts';
import { generateWorld, type SpawnPoint, type World } from './world/generate.ts';
import type { Item, Pos, WorldMap } from './world/map.ts';

const CELL = 8;
interface Cell { all: Set<Creature>; players: Set<Player>; }
interface Timer { at: number; run: () => void; }

export interface GameOptions { storage: Storage; log?: (m: string) => void; now?: number; }

export class Game {
  content: Content;
  storage: Storage;
  log: (m: string) => void;
  world: World;
  map: WorldMap;
  now: number;
  creatures = new Map<number, Creature>();
  players = new Map<string, Player>();
  paths = new PathFinder();
  combat = new Combat(this);
  inventory = new Inventory(this);
  mind = new Mind(this);
  npcs = new Npcs(this);
  quests = new Quests(this);
  scripts = new Scripts(this);
  /** Rolling figures for /status and the load test. */
  metrics = { tickMs: 0, tickMax: 0, ticks: 0, late: 0 };
  /** World clock: 0..1, 0 = midnight. */
  dayOffset: number;
  private cells = new Map<number, Cell>();
  private watchers = new Map<number, Set<Player>>();
  private timers: Timer[] = [];
  private nextSecond = 0;
  private nextTime = 0;

  constructor(raw: RawPack, opts: GameOptions) {
    this.content = new Content(raw);
    this.storage = opts.storage;
    this.log = opts.log ?? (() => {});
    this.now = opts.now ?? Date.now();
    this.dayOffset = this.content.config.world.startHour / 24 - this.now / this.dayMs;
    this.world = generateWorld(this.content, this.log);
    this.map = this.world.map;
    for (const e of this.storage.mapEdits()) this.applyEdit(e);
    this.scripts.load(raw.scripts);
    for (const s of this.world.spawns) this.spawnMonster(s);
    for (const n of this.world.npcs) this.npcs.spawn(n);
  }

  // --- time -------------------------------------------------------------------------------------------
  get dayMs() { return this.content.config.world.dayMinutes * 60_000; }
  get timeOfDay() { const t = (this.now / this.dayMs + this.dayOffset) % 1; return t < 0 ? t + 1 : t; }

  /** Runs `fn` after `ms`, on the tick. */
  later(ms: number, run: () => void) {
    const t = { at: this.now + ms, run }, h = this.timers;
    let i = h.push(t) - 1;
    while (i) { const p = (i - 1) >> 1; if (h[p].at <= t.at) break; h[i] = h[p]; i = p; }
    h[i] = t;
    return t;
  }
  private runTimers() {
    const h = this.timers;
    while (h.length && h[0].at <= this.now) {
      const top = h[0], last = h.pop()!;
      if (h.length) {
        let i = 0;
        for (;;) { let c = i * 2 + 1; if (c >= h.length) break; if (c + 1 < h.length && h[c + 1].at < h[c].at) c++; if (h[c].at >= last.at) break; h[i] = h[c]; i = c; }
        h[i] = last;
      }
      this.guard('timer', top.run);
    }
  }
  /** One broken handler must never take the server down. */
  guard<T>(what: string, fn: () => T): T | undefined {
    try { return fn(); } catch (e) { this.log(`[error] ${what}: ${(e as Error)?.stack ?? e}`); return undefined; }
  }

  update(now: number) {
    const started = performance.now();
    this.now = now;
    this.runTimers();
    for (const p of this.players.values()) this.guard(`player ${p.name}`, () => { this.processWalks(p); this.combat.playerTick(p); });
    this.mind.tick();
    if (now >= this.nextSecond) { this.nextSecond = now + 1000; this.second(); }
    if (now >= this.nextTime) { this.nextTime = now + 20_000; for (const p of this.players.values()) this.sendTime(p); }
    for (const p of this.players.values()) this.guard(`flush ${p.name}`, () => { this.sendChunks(p); p.flushState(now); });
    const ms = performance.now() - started, m = this.metrics;
    m.ticks++;
    m.tickMs += (ms - m.tickMs) * 0.02;
    m.tickMax = Math.max(m.tickMax * 0.999, ms);
  }

  private second() {
    for (const p of [...this.players.values()]) {
      p.chatTokens = Math.min(6, p.chatTokens + 0.8);
      this.combat.regenerate(p);
      if (!p.online && this.now > p.fightUntil) this.removePlayer(p);
    }
  }
  sendTime(p: Player) { p.out.u8(S.TIME).u16(Math.round(this.timeOfDay * 65535)); }

  // --- spatial index --------------------------------------------------------------------------------------
  private cell(x: number, y: number, z: number, make = false) {
    const k = (z * 1024 + (y >> 3)) * 1024 + (x >> 3);
    let c = this.cells.get(k);
    if (!c && make) this.cells.set(k, (c = { all: new Set(), players: new Set() }));
    return c;
  }
  private enterCell(c: Creature) { const cell = this.cell(c.x, c.y, c.z, true)!; cell.all.add(c); if (c instanceof Player) cell.players.add(c); this.map.addCrowd(c.x, c.y, c.z, 1); }
  private leaveCell(c: Creature) { const cell = this.cell(c.x, c.y, c.z); cell?.all.delete(c); if (c instanceof Player) cell?.players.delete(c); this.map.addCrowd(c.x, c.y, c.z, -1); }

  /** Everyone within `r` tiles (square distance, as tiles are counted in the game). */
  near(x: number, y: number, z: number, r: number): Creature[] {
    const out: Creature[] = [];
    for (let cy = (y - r) >> 3; cy <= (y + r) >> 3; cy++) for (let cx = (x - r) >> 3; cx <= (x + r) >> 3; cx++) {
      if (cx < 0 || cy < 0) continue;
      const c = this.cell(cx * CELL, cy * CELL, z);
      if (c) for (const e of c.all) if (Math.abs(e.x - x) <= r && Math.abs(e.y - y) <= r) out.push(e);
    }
    return out;
  }
  playersNear(x: number, y: number, z: number, r: number): Player[] {
    const out: Player[] = [];
    for (let cy = (y - r) >> 3; cy <= (y + r) >> 3; cy++) for (let cx = (x - r) >> 3; cx <= (x + r) >> 3; cx++) {
      if (cx < 0 || cy < 0) continue;
      const c = this.cell(cx * CELL, cy * CELL, z);
      if (c) for (const e of c.players) if (Math.abs(e.x - x) <= r && Math.abs(e.y - y) <= r) out.push(e);
    }
    return out;
  }
  creatureAt(x: number, y: number, z: number) { for (const c of this.cell(x, y, z)?.all ?? []) if (c.x === x && c.y === y) return c; return null; }

  // --- broadcasting ----------------------------------------------------------------------------------------
  get view() { return this.content.config.view.creatures; }
  viewers(c: Creature, write: (w: Writer, p: Player) => void) { for (const p of this.playersNear(c.x, c.y, c.z, this.view)) if (p.known.has(c.id)) write(p.out, p); }
  around(x: number, y: number, z: number, write: (w: Writer, p: Player) => void, r = this.view) { for (const p of this.playersNear(x, y, z, r)) write(p.out, p); }
  effect(e: Effect, x: number, y: number, z: number) { const id = EFFECTS.indexOf(e); this.around(x, y, z, w => w.u8(S.EFFECT).u8(id).u16(x).u16(y)); }
  projectile(k: Projectile, a: Pos, b: Pos) { const id = PROJECTILES.indexOf(k); this.around(b.x, b.y, b.z, w => w.u8(S.PROJECTILE).u8(id).u16(a.x).u16(a.y).u16(b.x).u16(b.y)); }
  float(kind: number, c: Creature, amount: number, element = 0) { this.viewers(c, w => w.u8(S.FLOAT).u8(kind).uint(c.id).uint(amount).u8(element)); }
  health(c: Creature) { const v = Math.ceil((Math.max(0, c.hp) / c.maxHp) * 255); this.viewers(c, w => w.u8(S.HEALTH).uint(c.id).u8(v)); }
  anim(c: Creature, kind: number, at?: Pos) {
    if (at && (at.x !== c.x || at.y !== c.y)) c.dir = (Math.round(Math.atan2(at.x - c.x, c.y - at.y) / (Math.PI / 4)) + 8) % 8;
    this.viewers(c, w => w.u8(S.ANIM).uint(c.id).u8(kind).u8(c.dir));
  }
  announce(text: string, tone = 'big') { for (const p of this.players.values()) p.notice(text, tone as 'big'); }

  private writeCreature(w: Writer, c: Creature) {
    w.u8(S.ADD).uint(c.id).u8(c.kind).u16(c.x).u16(c.y).u8(c.z).u8(c.dir).u8(Math.ceil((c.hp / c.maxHp) * 255));
    if (c instanceof Monster) w.uint(c.def.id);
    else if (c instanceof Npc) w.uint(c.def.id);
    else if (c instanceof Player) { w.str(c.name).uint(c.level); this.writeAppearance(w, c); }
  }
  private writeAppearance(w: Writer, p: Player) {
    const o = p.outfit, e = p.equip;
    w.u32(o.skin).u32(o.hair).u8(o.style).u32(o.shirt).u32(o.pants).u32(o.boots);
    w.uint(e.hand?.def.id ?? 0).uint(e.offhand?.def.id ?? 0).uint(e.head?.def.id ?? 0).uint(e.body?.def.id ?? 0);
  }
  sendAppearance(p: Player) { this.viewers(p, w => { w.u8(S.APPEAR).uint(p.id).uint(p.level); this.writeAppearance(w, p); }); }

  // --- adding, removing, moving --------------------------------------------------------------------------------
  add(c: Creature) {
    c.removed = false;
    this.creatures.set(c.id, c);
    this.enterCell(c);
    if (c instanceof Player) { this.queueChunks(c); this.refreshView(c); }
    for (const p of this.playersNear(c.x, c.y, c.z, this.view)) if (!p.known.has(c.id)) { p.known.add(c.id); this.writeCreature(p.out, c); }
  }
  remove(c: Creature, died = false) {
    if (c.removed) return;
    c.removed = true;
    this.creatures.delete(c.id);
    this.leaveCell(c);
    for (const p of this.playersNear(c.x, c.y, c.z, this.view + 1)) if (p.known.delete(c.id)) p.out.u8(S.REMOVE).uint(c.id).u8(+died);
    if (c instanceof Monster && c.master) c.master.minions--;
  }
  private inView(p: Player, c: Pos) { const v = this.view; return p.z === c.z && Math.abs(p.x - c.x) <= v && Math.abs(p.y - c.y) <= v; }

  /** Rebuilds what a player can see after they moved. */
  private refreshView(p: Player) {
    for (const id of p.known) { const c = this.creatures.get(id); if (!c || !this.inView(p, c)) { p.known.delete(id); p.out.u8(S.REMOVE).uint(id).u8(0); } }
    for (const c of this.near(p.x, p.y, p.z, this.view)) if (!p.known.has(c.id)) { p.known.add(c.id); this.writeCreature(p.out, c); }
    const zone = this.map.zone(p.x, p.y, p.z);
    if (zone !== p.zone) { p.zone = zone; p.out.u8(S.ZONE).str(zone).u8(+this.map.safe(p.x, p.y, p.z)); }
  }

  canStand(c: Creature, x: number, y: number, z: number) {
    if (this.map.solid(x, y, z)) return false;
    const safe = this.map.safe(x, y, z);
    if (c instanceof Monster && (safe || this.map.portals.has(this.map.key(x, y, z)))) return false;
    // Players may pass through each other in safe zones, so crowds cannot block doorways.
    if (this.map.crowd(x, y, z)) return c instanceof Player && safe && [...this.cell(x, y, z)!.all].every(o => o.x !== x || o.y !== y || o instanceof Player);
    return true;
  }
  canStep(c: Creature, dir: number) { return terrainAllows(this.map, c.x, c.y, c.z, dir) && this.canStand(c, c.x + DX[dir], c.y + DY[dir], c.z); }

  step(c: Creature, dir: number): boolean {
    c.dir = dir;
    if (!this.canStep(c, dir)) return false;
    const ox = c.x, oy = c.y, nx = ox + DX[dir], ny = oy + DY[dir], z = c.z;
    const dur = stepDuration(c.speed, this.map.ground(nx, ny, z).speed, dir);
    // Continue from the planned time when only slightly late, so tick rounding does not slow walking down.
    c.nextStep = (this.now - c.nextStep < 120 ? c.nextStep : this.now) + dur;
    this.leaveCell(c);
    c.x = nx; c.y = ny;
    this.enterCell(c);
    for (const p of this.playersNear(nx, ny, z, this.view + 1)) {
      if (p === c) continue;
      const knew = p.known.has(c.id), sees = this.inView(p, c);
      if (knew && sees) p.out.u8(S.STEP).uint(c.id).u16(nx).u16(ny).u16(dur);
      else if (sees) { p.known.add(c.id); this.writeCreature(p.out, c); }
      else if (knew) { p.known.delete(c.id); p.out.u8(S.REMOVE).uint(c.id).u8(0); }
    }
    if (c instanceof Player) {
      if (nx >> 5 !== ox >> 5 || ny >> 5 !== oy >> 5) this.queueChunks(c);
      this.refreshView(c);
      if (c.open && c.distance(c.open) > 1) this.inventory.close(c);
      if (c.talking && c.distance(c.talking) > 5) this.npcs.end(c);
      this.scripts.stepped(c);
    }
    const portal = this.map.portals.get(this.map.key(nx, ny, z));
    if (portal && !c.removed && c.x === nx && c.y === ny) this.teleport(c, portal);
    return true;
  }

  teleport(c: Creature, to: Pos, effect = false) {
    const spot = this.freeSpot(c, to);
    if (effect) this.effect('teleport', c.x, c.y, c.z);
    this.leaveCell(c);
    for (const p of this.playersNear(c.x, c.y, c.z, this.view + 1)) if (p !== c && p.known.has(c.id) && !this.inView(p, spot)) { p.known.delete(c.id); p.out.u8(S.REMOVE).uint(c.id).u8(0); }
    c.x = spot.x; c.y = spot.y; c.z = spot.z;
    this.enterCell(c);
    if (c instanceof Player) {
      c.walks.length = 0;
      c.epoch = (c.epoch + 1) & 255;
      c.out.u8(S.WALK_CANCEL).u8(c.epoch).u16(c.x).u16(c.y).u8(c.z).u8(c.dir).u8(1);
      this.inventory.close(c); this.npcs.end(c);
      this.queueChunks(c); this.refreshView(c);
    }
    for (const p of this.playersNear(c.x, c.y, c.z, this.view)) {
      if (p === c) continue;
      if (p.known.has(c.id)) p.out.u8(S.TELEPORT).uint(c.id).u16(c.x).u16(c.y);
      else { p.known.add(c.id); this.writeCreature(p.out, c); }
    }
    if (effect) this.effect('teleport', c.x, c.y, c.z);
  }
  /** Nearest standable tile, searching outwards in rings. */
  freeSpot(c: Creature, to: Pos, max = 8): Pos {
    for (let r = 0; r <= max; r++) for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++)
      if (Math.max(Math.abs(x), Math.abs(y)) === r && this.map.inside(to.x + x, to.y + y, to.z) && this.canStand(c, to.x + x, to.y + y, to.z) && !this.map.portals.has(this.map.key(to.x + x, to.y + y, to.z))) return { x: to.x + x, y: to.y + y, z: to.z };
    return to;
  }

  // --- player walking -------------------------------------------------------------------------------------------
  queueWalk(p: Player, epoch: number, dir: number) {
    if (epoch !== p.epoch || p.dead) return;
    // The client may run slightly ahead of us; more than a few queued steps means it is misbehaving.
    if (p.walks.length >= 5) return this.cancelWalk(p);
    p.walks.push(dir);
    this.processWalks(p);
  }
  private processWalks(p: Player) {
    while (p.walks.length && this.now >= p.nextStep) if (!this.step(p, p.walks.shift()!)) return this.cancelWalk(p);
  }
  cancelWalk(p: Player) {
    p.walks.length = 0;
    p.epoch = (p.epoch + 1) & 255;
    p.out.u8(S.WALK_CANCEL).u8(p.epoch).u16(p.x).u16(p.y).u8(p.z).u8(p.dir).u8(0);
  }

  // --- chunk streaming ---------------------------------------------------------------------------------------------
  private queueChunks(p: Player) {
    const r = this.content.config.view.chunks, cx = p.x >> 5, cy = p.y >> 5, n = this.map.chunks;
    for (const k of p.chunks) {
      const kx = (k % 4096) - 1, ky = (Math.floor(k / 4096) % 4096) - 1, kz = Math.floor(k / 4096 / 4096);
      if (kz !== p.z || Math.abs(kx - cx) > r + 1 || Math.abs(ky - cy) > r + 1) {
        p.chunks.delete(k); this.watchers.get(k)?.delete(p);
        p.out.u8(S.CHUNK_DROP).u8(kx).u8(ky).u8(kz);
      }
    }
    p.chunkQueue = [];
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++)
      if (x >= 0 && y >= 0 && x < n && y < n && !p.chunks.has(this.map.chunkKey(x, y, p.z))) p.chunkQueue.push([x, y, p.z]);
    const d = (c: [number, number, number]) => Math.hypot(c[0] * CHUNK + 16 - p.x, c[1] * CHUNK + 16 - p.y);
    p.chunkQueue.sort((a, b) => d(a) - d(b));
  }
  private sendChunks(p: Player) {
    for (let i = 0; i < 5 && p.chunkQueue.length; i++) {
      const [cx, cy, z] = p.chunkQueue.shift()!, k = this.map.chunkKey(cx, cy, z);
      p.chunks.add(k);
      let set = this.watchers.get(k);
      if (!set) this.watchers.set(k, (set = new Set()));
      set.add(p);
      p.out.bytes(this.map.chunkPacket(cx, cy, z));
      if (this.map.items.size) for (let y = 0; y < CHUNK; y++) for (let x = 0; x < CHUNK; x++) {
        const list = this.map.items.get(this.map.key(cx * CHUNK + x, cy * CHUNK + y, z));
        if (list) this.writeTileItems(p.out, cx * CHUNK + x, cy * CHUNK + y, z, list);
      }
    }
  }
  private watching(x: number, y: number, z: number) { return this.watchers.get(this.map.chunkKey(x >> 5, y >> 5, z)) ?? []; }
  private writeTileItems(w: Writer, x: number, y: number, z: number, list: Item[]) {
    const top = list.slice(-6);
    w.u8(S.TILE_ITEMS).u16(x).u16(y).u8(z).u8(top.length);
    for (const i of top) writeItem(w, i);
  }
  private dropWatches(p: Player) { for (const k of p.chunks) this.watchers.get(k)?.delete(p); p.chunks.clear(); }

  // --- tiles and ground items --------------------------------------------------------------------------------------------
  setObject(x: number, y: number, z: number, key: string) { this.map.setObject(x, y, z, key ? this.content.objects.must(key).id : 0); this.sendTile(x, y, z); }
  setGround(x: number, y: number, z: number, key: string) { this.map.setGround(x, y, z, this.content.grounds.must(key).id); this.sendTile(x, y, z); }
  applyEdit(e: { x: number; y: number; z: number; ground?: string; object?: string }) {
    if (!this.map.inside(e.x, e.y, e.z)) return;
    if (e.ground && this.content.grounds.get(e.ground)) this.setGround(e.x, e.y, e.z, e.ground);
    if (e.object !== undefined && (!e.object || this.content.objects.get(e.object))) this.setObject(e.x, e.y, e.z, e.object);
  }
  private sendTile(x: number, y: number, z: number) {
    const l = this.map.layers[z], i = y * this.map.size + x;
    // A change on a chunk edge also shows in the neighbour's border.
    const seen = new Set<Player>();
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) for (const p of this.watching(x + dx, y + dy, z)) seen.add(p);
    for (const p of seen) p.out.u8(S.TILE).u16(x).u16(y).u8(z).u8(l.ground[i]).uint(l.object[i]);
  }
  itemsChanged(x: number, y: number, z: number) {
    const k = this.map.key(x, y, z), list = this.map.items.get(k) ?? [];
    if (!list.length) this.map.items.delete(k);
    for (const p of this.watching(x, y, z)) this.writeTileItems(p.out, x, y, z, list);
  }
  dropItem(item: Item, x: number, y: number, z: number) {
    const k = this.map.key(x, y, z);
    let list = this.map.items.get(k);
    if (!list) this.map.items.set(k, (list = []));
    const top = list.at(-1);
    if (top && top.def === item.def && item.def.stack && top.count + item.count <= 1000) top.count += item.count;
    else {
      list.push(item);
      this.later((item.def.decay || this.content.config.world.itemSeconds) * 1000, () => {
        const l = this.map.items.get(k), i = l?.indexOf(item) ?? -1;
        if (i < 0) return;
        l!.splice(i, 1);
        this.itemsChanged(x, y, z);
        this.inventory.closeSource(item);
      });
    }
    this.itemsChanged(x, y, z);
  }
  makeItem(def: ItemDef, count = 1): Item { return { def, count }; }

  // --- spawning --------------------------------------------------------------------------------------------------------------
  spawnMonster(s: SpawnPoint) {
    const m = new Monster(this.content.monsters.must(s.monster), s);
    let spot: Pos | null = null;
    for (let i = 0; i < 12 && !spot; i++) {
      const r = i < 10 ? s.radius : 0, x = s.x + Math.round((Math.random() * 2 - 1) * r), y = s.y + Math.round((Math.random() * 2 - 1) * r);
      if (this.map.inside(x, y, s.z) && this.canStand(m, x, y, s.z)) spot = { x, y, z: s.z };
    }
    if (!spot) return null;
    Object.assign(m, spot);
    m.dir = Math.floor(Math.random() * 4) * 2;
    this.add(m);
    return m;
  }
  scheduleRespawn(s: SpawnPoint) {
    const ms = (s.respawn * 1000 * (0.8 + Math.random() * 0.4)) / this.content.config.rates.respawn;
    const attempt = () => {
      // Monsters do not pop up in front of players.
      if (this.playersNear(s.x, s.y, s.z, 9).length || !this.spawnMonster(s)) this.later(8000, attempt);
    };
    this.later(ms, attempt);
  }
  summon(key: string, at: Pos) {
    const def = this.content.monsters.get(key);
    if (!def) return null;
    const m = new Monster(def, null);
    Object.assign(m, this.freeSpot(m, at));
    this.add(m);
    this.effect('teleport', m.x, m.y, m.z);
    return m;
  }

  // --- players ------------------------------------------------------------------------------------------------------------------
  addPlayer(p: Player) {
    this.players.set(p.name.toLowerCase(), p);
    Object.assign(p, this.map.inside(p.x, p.y, p.z) ? this.freeSpot(p, p) : this.world.start);
    this.introduce(p);
    this.add(p);
    this.scripts.emit('login', { player: p });
  }
  /** Initial state for a fresh connection, also used when a player takes over a lingering character. */
  introduce(p: Player) {
    p.online = true;
    p.lastInput = this.now;
    p.walks.length = 0;
    p.out.u8(S.ENTER).uint(p.id).u16(p.x).u16(p.y).u8(p.z).u8(p.dir).u8(p.epoch).str(p.name).u8(p.voc.id).u8(+p.admin).u16(this.map.size).u8(Math.round(this.map.seaLevel * 8));
    this.sendTime(p);
    Object.assign(p.dirty, { stats: true, skills: true, inventory: true, conditions: true, quests: true });
  }
  resume(p: Player) {
    this.dropWatches(p);
    p.known.clear();
    p.zone = '';
    p.open = null; p.talking = null;
    this.introduce(p);
    this.queueChunks(p);
    this.refreshView(p);
    p.out.u8(S.TARGET).uint(p.target?.id ?? 0);
  }
  removePlayer(p: Player) {
    if (!this.players.delete(p.name.toLowerCase())) return;
    this.scripts.emit('logout', { player: p });
    this.dropWatches(p);
    this.remove(p);
    this.guard(`save ${p.name}`, () => this.storage.save([p.save()]));
  }
  saveAll() { const list = [...this.players.values()].map(p => p.save()); if (list.length) this.guard('autosave', () => this.storage.save(list)); return list.length; }

  // --- chat ------------------------------------------------------------------------------------------------------------------------
  say(c: Creature, channel: number, text: string, range = this.view) {
    for (const p of this.playersNear(c.x, c.y, c.z, range)) p.out.u8(S.CHAT).u8(channel).uint(c.id).str(c.name).str(text);
  }
  playerSays(p: Player, channel: number, to: string, text: string) {
    text = text.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]/g, '').trim().slice(0, 200);
    if (!text) return;
    if (text[0] === '/') { this.scripts.command(p, text.slice(1)); return; }
    if (channel === CHAT.SAY && this.combat.castWords(p, text)) return;
    if (this.now < p.mutedUntil) return p.notice('You are muted.', 'bad');
    if (p.chatTokens < 1) return p.notice('You are talking too fast.', 'bad');
    p.chatTokens--;
    if (this.scripts.emit('say', { player: p, channel, text }) === false) return;
    if (channel === CHAT.GLOBAL) { for (const o of this.players.values()) o.tell(CHAT.GLOBAL, p.name, text); return; }
    if (channel === CHAT.PRIVATE) {
      const o = this.players.get(to.toLowerCase());
      if (!o) return p.notice(`${to || 'That player'} is not online.`, 'bad');
      o.tell(CHAT.PRIVATE, p.name, text); o.lastPm = p.name;
      if (o !== p) p.tell(CHAT.PRIVATE, `to ${o.name}`, text);
      return;
    }
    if (channel === CHAT.YELL) return this.say(p, CHAT.YELL, text.toUpperCase(), 40);
    this.say(p, CHAT.SAY, text, 12);
    this.npcs.heard(p, text);
  }
}
