/** Tile storage. Everything lives in flat typed arrays, so a 1024x1024 layer costs about 9 MB. */
import { CHUNK, HEIGHT_UNIT, type Terrain } from '../../shared/grid.ts';
import { Writer } from '../../shared/bytes.ts';
import { S, TILE } from '../../shared/protocol.ts';
import type { Content, ItemDef } from '../content.ts';

export interface Item { def: ItemDef; count: number; contents?: Item[]; /** Only this player may take it, until `ownerUntil`. */ owner?: number; ownerUntil?: number; label?: string; }
export interface Roof { x: number; y: number; w: number; h: number; z: number; base: number; style: string; color: number; }
export interface Pos { x: number; y: number; z: number; }

export class Layer {
  ground: Uint8Array;
  object: Uint16Array;
  corner: Uint8Array;
  flags: Uint8Array;
  zone: Uint8Array;
  /** Number of creatures standing on a tile. */
  crowd: Uint8Array;
  constructor(size: number) {
    this.ground = new Uint8Array(size * size);
    this.object = new Uint16Array(size * size);
    this.corner = new Uint8Array((size + 1) * (size + 1));
    this.flags = new Uint8Array(size * size);
    this.zone = new Uint8Array(size * size);
    this.crowd = new Uint8Array(size * size);
  }
}

export class WorldMap implements Terrain {
  size: number;
  seaLevel = 4;
  layers: Layer[];
  roofs: Roof[] = [];
  zones: string[] = [''];
  /** Tiles that move whoever steps on them. */
  portals = new Map<number, Pos>();
  items = new Map<number, Item[]>();
  private content: Content;
  private blockGround: Uint8Array;
  private blockObject: Uint8Array;
  private sightObject: Uint8Array;
  private cache = new Map<number, Uint8Array>();

  constructor(content: Content, size: number, layers: number) {
    this.content = content;
    this.size = size;
    this.layers = Array.from({ length: layers }, () => new Layer(size));
    this.blockGround = Uint8Array.from({ length: 256 }, (_, i) => +!(content.grounds.list[i]?.walkable ?? false));
    this.blockObject = Uint8Array.from(content.objects.list, o => +o.solid);
    this.sightObject = Uint8Array.from(content.objects.list, o => +o.sight);
  }
  key(x: number, y: number, z: number) { return (z * this.size + y) * this.size + x; }
  inside(x: number, y: number, z: number) { return x >= 0 && y >= 0 && x < this.size && y < this.size && z >= 0 && z < this.layers.length; }

  solid(x: number, y: number, z: number) {
    if (!this.inside(x, y, z)) return true;
    const l = this.layers[z], i = y * this.size + x;
    return !!(this.blockGround[l.ground[i]] | this.blockObject[l.object[i]]);
  }
  height(x: number, y: number, z: number) {
    const w = this.size + 1, c = this.layers[z].corner, i = y * w + x;
    return (c[i] + c[i + 1] + c[i + w] + c[i + w + 1]) * 0.25 * HEIGHT_UNIT;
  }
  blocksSight(x: number, y: number, z: number) {
    if (!this.inside(x, y, z)) return true;
    const l = this.layers[z], i = y * this.size + x;
    // Underground, unwalkable ground is solid rock; on the surface it is water you can shoot across.
    return !!this.sightObject[l.object[i]] || (z > 0 && !!this.blockGround[l.ground[i]]);
  }
  ground(x: number, y: number, z: number) { return this.content.grounds.list[this.layers[z].ground[y * this.size + x]]; }
  object(x: number, y: number, z: number) { return this.content.objects.list[this.layers[z].object[y * this.size + x]]; }
  safe(x: number, y: number, z: number) { return !!(this.layers[z].flags[y * this.size + x] & TILE.SAFE); }
  zone(x: number, y: number, z: number) { return this.zones[this.layers[z].zone[y * this.size + x]]; }
  crowd(x: number, y: number, z: number) { return this.layers[z].crowd[y * this.size + x]; }
  addCrowd(x: number, y: number, z: number, n: number) { this.layers[z].crowd[y * this.size + x] += n; }

  setGround(x: number, y: number, z: number, id: number) { this.layers[z].ground[y * this.size + x] = id; this.invalidate(x, y, z); }
  setObject(x: number, y: number, z: number, id: number) { this.layers[z].object[y * this.size + x] = id; this.invalidate(x, y, z); }
  /** Neighbour chunks include a one-tile border, so they are dropped too. */
  private invalidate(x: number, y: number, z: number) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) this.cache.delete(this.chunkKey((x + dx) >> 5, (y + dy) >> 5, z));
  }
  chunkKey(cx: number, cy: number, z: number) { return (z * 4096 + cy + 1) * 4096 + cx + 1; }
  get chunks() { return Math.ceil(this.size / CHUNK); }

  /**
   * Encoded chunk packet: heights with a border (for seamless normals), grounds with a border (for
   * texture blending), flags, sparse objects and roofs. Cached until a tile in it changes.
   */
  chunkPacket(cx: number, cy: number, z: number): Uint8Array {
    const key = this.chunkKey(cx, cy, z);
    const hit = this.cache.get(key);
    if (hit) return hit;
    const { size } = this, l = this.layers[z], x0 = cx * CHUNK, y0 = cy * CHUNK, w = new Writer(4096);
    const clamp = (v: number, m: number) => (v < 0 ? 0 : v > m ? m : v);
    w.u8(S.CHUNK).u8(cx).u8(cy).u8(z);
    const H = CHUNK + 3, heights = new Uint8Array(H * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < H; x++) heights[y * H + x] = l.corner[clamp(y0 + y - 1, size) * (size + 1) + clamp(x0 + x - 1, size)];
    // Delta coding turns flat areas into long runs.
    for (let i = heights.length - 1; i > 0; i--) heights[i] = heights[i] - heights[i - 1];
    w.rle(heights);
    const G = CHUNK + 2, grounds = new Uint8Array(G * G);
    for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) grounds[y * G + x] = l.ground[clamp(y0 + y - 1, size - 1) * size + clamp(x0 + x - 1, size - 1)];
    w.rle(grounds);
    const flags = new Uint8Array(CHUNK * CHUNK), objs: [number, number][] = [];
    for (let y = 0; y < CHUNK; y++) for (let x = 0; x < CHUNK; x++) {
      const i = (y0 + y) * size + x0 + x;
      flags[y * CHUNK + x] = l.flags[i];
      if (l.object[i]) objs.push([y * CHUNK + x, l.object[i]]);
    }
    w.rle(flags);
    w.uint(objs.length);
    let last = 0;
    for (const [i, id] of objs) { w.uint(i - last).uint(id); last = i; }
    const roofs = this.roofs.filter(r => r.z === z && r.x >> 5 === cx && r.y >> 5 === cy);
    w.uint(roofs.length);
    for (const r of roofs) w.u16(r.x).u16(r.y).u8(r.w).u8(r.h).u8(Math.round(r.base / HEIGHT_UNIT)).str(r.style).u32(r.color);
    const out = w.take();
    this.cache.set(key, out);
    return out;
  }
}
