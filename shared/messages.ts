/** Client side of the protocol: decodes server packets into calls and encodes commands. */
import { Reader, Writer } from './bytes.ts';
import { CHUNK } from './grid.ts';
import { C, KIND, PROTOCOL, S, SKILLS, SLOTS, type Outfit, type Worn } from './protocol.ts';

export type Stack = { id: number; count: number } | null;
export interface Appearance { outfit: Outfit; worn: Worn; }
export interface CreatureInfo { id: number; kind: number; x: number; y: number; z: number; dir: number; hp: number; def: number; name: string; level: number; look: Appearance | null; }
export interface ChunkData { cx: number; cy: number; z: number; heights: Uint8Array; grounds: Uint8Array; flags: Uint8Array; objects: Uint16Array; roofs: RoofData[]; }
export interface RoofData { x: number; y: number; w: number; h: number; base: number; style: string; color: number; }
export interface Stats { hp: number; maxHp: number; mana: number; maxMana: number; level: number; exp: number; expFrom: number; expTo: number; load: number; capacity: number; food: number; speed: number; armor: number; defense: number; }
export interface EnterInfo { id: number; x: number; y: number; z: number; dir: number; epoch: number; name: string; voc: number; admin: boolean; size: number; sea: number; }

export interface Handlers {
  hello(protocol: number): void; content(c: any): void; auth(a: { characters: { name: string; level: number; vocation: string; outfit: Outfit }[] }): void;
  error(text: string): void; enter(e: EnterInfo): void; left(): void; pong(t: number): void; time(t: number): void;
  chunk(c: ChunkData): void; chunkDrop(cx: number, cy: number, z: number): void; tile(x: number, y: number, z: number, ground: number, object: number): void; tileItems(x: number, y: number, z: number, items: Stack[]): void;
  add(c: CreatureInfo): void; remove(id: number, died: boolean): void; step(id: number, x: number, y: number, ms: number): void; teleport(id: number, x: number, y: number): void; turn(id: number, dir: number): void;
  health(id: number, hp: number): void; anim(id: number, kind: number, dir: number): void; appear(id: number, level: number, look: Appearance): void;
  walkCancel(epoch: number, x: number, y: number, z: number, dir: number, moved: boolean): void; target(id: number): void;
  effect(kind: number, x: number, y: number): void; projectile(kind: number, x0: number, y0: number, x1: number, y1: number): void; float(kind: number, id: number, amount: number, element: number): void;
  stats(s: Stats): void; skills(s: [number, number][]): void; inventory(equip: Stack[], bag: Stack[]): void; container(title: string, depot: boolean, x: number, y: number, items: Stack[]): void; containerClose(): void;
  cooldown(spell: number, ms: number): void; conditions(c: [string, number][]): void; quests(q: any): void;
  chat(channel: number, id: number, from: string, text: string): void; notice(tone: string, text: string): void;
  dialog(d: any): void; shop(s: any): void; dialogClose(): void; zone(name: string, safe: boolean): void;
}

const stack = (r: Reader): Stack => { const id = r.uint(); return id ? { id, count: r.uint() } : null; };
const stacks = (r: Reader, n: number) => Array.from({ length: n }, () => stack(r));
const look = (r: Reader): Appearance => ({
  outfit: { skin: r.u32(), hair: r.u32(), style: r.u8(), shirt: r.u32(), pants: r.u32(), boots: r.u32() },
  worn: { hand: r.uint(), offhand: r.uint(), head: r.uint(), body: r.uint() },
});

function chunk(r: Reader): ChunkData {
  const cx = r.u8(), cy = r.u8(), z = r.u8(), H = CHUNK + 3, G = CHUNK + 2;
  const heights = r.rle(H * H);
  for (let i = 1; i < heights.length; i++) heights[i] = heights[i] + heights[i - 1];
  const grounds = r.rle(G * G), flags = r.rle(CHUNK * CHUNK), objects = new Uint16Array(CHUNK * CHUNK);
  for (let n = r.uint(), at = 0; n > 0; n--) { at += r.uint(); objects[at] = r.uint(); }
  const roofs = Array.from({ length: r.uint() }, () => ({ x: r.u16(), y: r.u16(), w: r.u8(), h: r.u8(), base: r.u8(), style: r.str(), color: r.u32() }));
  return { cx, cy, z, heights, grounds, flags, objects, roofs };
}

export function decode(data: Uint8Array, h: Partial<Handlers>) {
  const r = new Reader(data);
  while (!r.done) {
    const op = r.u8();
    switch (op) {
      case S.HELLO: { const v = r.u16(); h.hello?.(v); break; }
      case S.CONTENT: { const v = r.json(); h.content?.(v); break; }
      case S.AUTH: { const v = r.json(); h.auth?.(v); break; }
      case S.ERROR: { const v = r.str(); h.error?.(v); break; }
      case S.ENTER: { const e = { id: r.uint(), x: r.u16(), y: r.u16(), z: r.u8(), dir: r.u8(), epoch: r.u8(), name: r.str(), voc: r.u8(), admin: !!r.u8(), size: r.u16(), sea: r.u8() / 8 }; h.enter?.(e); break; }
      case S.LEFT: h.left?.(); break;
      case S.PONG: { const t = r.f64(); h.pong?.(t); break; }
      case S.TIME: { const t = r.u16() / 65535; h.time?.(t); break; }
      case S.CHUNK: { const c = chunk(r); h.chunk?.(c); break; }
      case S.CHUNK_DROP: { const a = r.u8(), b = r.u8(), z = r.u8(); h.chunkDrop?.(a, b, z); break; }
      case S.TILE: { const x = r.u16(), y = r.u16(), z = r.u8(), g = r.u8(), o = r.uint(); h.tile?.(x, y, z, g, o); break; }
      case S.TILE_ITEMS: { const x = r.u16(), y = r.u16(), z = r.u8(), l = stacks(r, r.u8()); h.tileItems?.(x, y, z, l); break; }
      case S.ADD: {
        const c: CreatureInfo = { id: r.uint(), kind: r.u8(), x: r.u16(), y: r.u16(), z: r.u8(), dir: r.u8(), hp: r.u8() / 255, def: 0, name: '', level: 0, look: null };
        if (c.kind === KIND.PLAYER) { c.name = r.str(); c.level = r.uint(); c.look = look(r); } else c.def = r.uint();
        h.add?.(c); break;
      }
      case S.REMOVE: { const id = r.uint(), d = r.u8(); h.remove?.(id, !!d); break; }
      case S.STEP: { const id = r.uint(), x = r.u16(), y = r.u16(), ms = r.u16(); h.step?.(id, x, y, ms); break; }
      case S.TELEPORT: { const id = r.uint(), x = r.u16(), y = r.u16(); h.teleport?.(id, x, y); break; }
      case S.TURN: { const id = r.uint(), d = r.u8(); h.turn?.(id, d); break; }
      case S.HEALTH: { const id = r.uint(), v = r.u8() / 255; h.health?.(id, v); break; }
      case S.ANIM: { const id = r.uint(), k = r.u8(), d = r.u8(); h.anim?.(id, k, d); break; }
      case S.APPEAR: { const id = r.uint(), l = r.uint(), a = look(r); h.appear?.(id, l, a); break; }
      case S.WALK_CANCEL: { const e = r.u8(), x = r.u16(), y = r.u16(), z = r.u8(), d = r.u8(), m = r.u8(); h.walkCancel?.(e, x, y, z, d, !!m); break; }
      case S.TARGET: { const id = r.uint(); h.target?.(id); break; }
      case S.EFFECT: { const k = r.u8(), x = r.u16(), y = r.u16(); h.effect?.(k, x, y); break; }
      case S.PROJECTILE: { const k = r.u8(), a = r.u16(), b = r.u16(), c = r.u16(), d = r.u16(); h.projectile?.(k, a, b, c, d); break; }
      case S.FLOAT: { const k = r.u8(), id = r.uint(), n = r.uint(), e = r.u8(); h.float?.(k, id, n, e); break; }
      case S.STATS: { const s = { hp: r.uint(), maxHp: r.uint(), mana: r.uint(), maxMana: r.uint(), level: r.uint(), exp: r.uint(), expFrom: r.uint(), expTo: r.uint(), load: r.uint(), capacity: r.uint(), food: r.uint(), speed: r.uint() / 1000, armor: r.uint(), defense: r.uint() }; h.stats?.(s); break; }
      case S.SKILLS: { const s = SKILLS.map((): [number, number] => [r.uint(), r.u8()]); h.skills?.(s); break; }
      case S.INVENTORY: { const e = stacks(r, SLOTS.length), b = stacks(r, r.uint()); h.inventory?.(e, b); break; }
      case S.CONTAINER: { const t = r.str(), d = !!r.u8(), x = r.u16(), y = r.u16(), l = stacks(r, r.uint()); h.container?.(t, d, x, y, l); break; }
      case S.CONTAINER_CLOSE: h.containerClose?.(); break;
      case S.COOLDOWN: { const s = r.uint(), ms = r.uint(); h.cooldown?.(s, ms); break; }
      case S.CONDITIONS: { const v = r.json(); h.conditions?.(v); break; }
      case S.QUESTS: { const v = r.json(); h.quests?.(v); break; }
      case S.CHAT: { const c = r.u8(), id = r.uint(), f = r.str(), t = r.str(); h.chat?.(c, id, f, t); break; }
      case S.NOTICE: { const t = r.str(), m = r.str(); h.notice?.(t, m); break; }
      case S.DIALOG: { const v = r.json(); h.dialog?.(v); break; }
      case S.SHOP: { const v = r.json(); h.shop?.(v); break; }
      case S.DIALOG_CLOSE: h.dialogClose?.(); break;
      case S.ZONE: { const n = r.str(), s = r.u8(); h.zone?.(n, !!s); break; }
      default: throw new RangeError(`Unknown packet ${op}`);
    }
  }
}

export interface Place { t: number; i?: number; x?: number; y?: number; }
/** Encodes commands and passes each one to `send`. */
export class Commands {
  private send: (d: Uint8Array) => void;
  private w = new Writer(256);
  constructor(send: (d: Uint8Array) => void) { this.send = send; }
  private go(f: (w: Writer) => void) { this.w.pos = 0; f(this.w); this.send(this.w.take()); }
  private place(w: Writer, p: Place) { w.u8(p.t); if (p.t === 3) w.u16(p.x!).u16(p.y!); else w.u8(p.i!); }
  hello() { this.go(w => w.u8(C.HELLO).u16(PROTOCOL)); }
  login(name: string, pass: string) { this.go(w => w.u8(C.LOGIN).str(name).str(pass)); }
  register(name: string, pass: string) { this.go(w => w.u8(C.REGISTER).str(name).str(pass)); }
  create(name: string, voc: string, outfit: Partial<Outfit>) { this.go(w => w.u8(C.CREATE_CHAR).str(name).str(voc).json(outfit)); }
  enter(name: string) { this.go(w => w.u8(C.ENTER).str(name)); }
  logout() { this.go(w => w.u8(C.LOGOUT)); }
  ping(t: number) { this.go(w => w.u8(C.PING).f64(t)); }
  walk(epoch: number, dir: number) { this.go(w => w.u8(C.WALK).u8(epoch).u8(dir)); }
  turn(dir: number) { this.go(w => w.u8(C.TURN).u8(dir)); }
  attack(id: number) { this.go(w => w.u8(C.ATTACK).uint(id)); }
  cast(id: number) { this.go(w => w.u8(C.CAST).uint(id)); }
  say(channel: number, text: string, to = '') { this.go(w => w.u8(C.SAY).u8(channel).str(to).str(text)); }
  use(p: Place) { this.go(w => { w.u8(C.USE_ITEM); this.place(w, p); }); }
  useTile(x: number, y: number) { this.go(w => w.u8(C.USE_TILE).u16(x).u16(y)); }
  move(from: Place, to: Place, count: number) { this.go(w => { w.u8(C.MOVE_ITEM); this.place(w, from); this.place(w, to); w.uint(count); }); }
  closeContainer() { this.go(w => w.u8(C.CLOSE_CONTAINER)); }
  talk(id: number) { this.go(w => w.u8(C.TALK).uint(id)); }
  topic(key: string) { this.go(w => w.u8(C.TOPIC).str(key)); }
  buy(item: number, n: number) { this.go(w => w.u8(C.BUY).uint(item).uint(n)); }
  sell(item: number, n: number) { this.go(w => w.u8(C.SELL).uint(item).uint(n)); }
  endTalk() { this.go(w => w.u8(C.END_TALK)); }
}
