/** The part of the world the client knows about. Implements the same terrain rules as the server. */
import { CHUNK, HEIGHT_UNIT, type Terrain } from '../../shared/grid.ts';
import type { ChunkData, Stack } from '../../shared/messages.ts';

export interface GroundDef { id: number; key: string; walkable: boolean; speed: number; texture: string; color: number; map: number; hard: boolean; grass: number; water: boolean; }
export interface ObjectDef { id: number; key: string; name: string; solid: boolean; sight: boolean; model: string; color: number; color2: number; scale: number; height: number; light: number; use: boolean; map: number; }
export const ckey = (cx: number, cy: number) => cy * 4096 + cx;
const H = CHUNK + 3, G = CHUNK + 2;

export class ClientWorld implements Terrain {
  grounds: GroundDef[] = [];
  objects: ObjectDef[] = [];
  chunks = new Map<number, ChunkData>();
  items = new Map<string, Stack[]>();
  z = 0;
  sea = 4;
  size = 1024;
  onChunk: (c: ChunkData) => void = () => {};
  onDrop: (c: ChunkData) => void = () => {};
  onTile: (x: number, y: number) => void = () => {};
  onItems: (x: number, y: number, list: Stack[]) => void = () => {};

  clear() { for (const c of [...this.chunks.values()]) this.drop(c.cx, c.cy, c.z); }
  add(c: ChunkData) {
    if (c.z !== this.z) { this.clear(); this.z = c.z; }
    this.chunks.set(ckey(c.cx, c.cy), c);
    this.onChunk(c);
  }
  drop(cx: number, cy: number, z: number) {
    const c = this.chunks.get(ckey(cx, cy));
    if (!c || c.z !== z) return;
    this.chunks.delete(ckey(cx, cy));
    for (const k of this.items.keys()) { const [x, y] = k.split(',').map(Number); if (x >> 5 === cx && y >> 5 === cy) this.setItems(x, y, []); }
    this.onDrop(c);
  }
  tile(x: number, y: number, ground: number, object: number) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const cx = (x + dx) >> 5, cy = (y + dy) >> 5, c = this.chunks.get(ckey(cx, cy));
      if (!c) continue;
      const gx = x - cx * CHUNK + 1, gy = y - cy * CHUNK + 1;
      if (gx >= 0 && gy >= 0 && gx < G && gy < G) c.grounds[gy * G + gx] = ground;
    }
    const c = this.chunks.get(ckey(x >> 5, y >> 5));
    if (c) { c.objects[(y & 31) * CHUNK + (x & 31)] = object; this.onTile(x, y); }
  }
  setItems(x: number, y: number, list: Stack[]) {
    const k = `${x},${y}`;
    if (list.length) this.items.set(k, list); else this.items.delete(k);
    this.onItems(x, y, list);
  }
  itemsAt(x: number, y: number) { return this.items.get(`${x},${y}`) ?? []; }

  chunkAt(x: number, y: number) { return this.chunks.get(ckey(x >> 5, y >> 5)); }
  groundAt(x: number, y: number): GroundDef | null { const c = this.chunkAt(x, y); return c ? this.grounds[c.grounds[((y & 31) + 1) * G + (x & 31) + 1]] : null; }
  objectAt(x: number, y: number): ObjectDef | null { const c = this.chunkAt(x, y), id = c?.objects[(y & 31) * CHUNK + (x & 31)]; return id ? this.objects[id] : null; }
  safeAt(x: number, y: number) { const c = this.chunkAt(x, y); return !!c && !!(c.flags[(y & 31) * CHUNK + (x & 31)] & 1); }
  solid(x: number, y: number) { const g = this.groundAt(x, y); return !g || !g.walkable || !!this.objectAt(x, y)?.solid; }
  /** Corner height in metres. */
  corner(x: number, y: number) {
    let c = this.chunkAt(x, y), lx = x & 31, ly = y & 31;
    // Corners on a chunk's far edge also belong to its neighbour.
    if (!c) { c = this.chunkAt(x - 1, y); lx = ((x - 1) & 31) + 1; if (!c) { c = this.chunkAt(x, y - 1); lx = x & 31; ly = ((y - 1) & 31) + 1; } }
    return c ? c.heights[(ly + 1) * H + lx + 1] * HEIGHT_UNIT : this.sea;
  }
  height(x: number, y: number) { return (this.corner(x, y) + this.corner(x + 1, y) + this.corner(x, y + 1) + this.corner(x + 1, y + 1)) / 4; }
  /** Smooth height at any world position (tile centres are at .5). */
  heightAt(wx: number, wz: number) {
    const x = Math.floor(wx), y = Math.floor(wz), fx = wx - x, fy = wz - y;
    const a = this.corner(x, y), b = this.corner(x + 1, y), c = this.corner(x, y + 1), d = this.corner(x + 1, y + 1);
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  }
  roofOver(x: number, y: number) { for (const c of this.chunks.values()) for (const r of c.roofs) if (x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h) return r; return null; }
}
