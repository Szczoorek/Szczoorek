/** Grid rules shared by server and client, so client-side prediction agrees with the server. */
export const CHUNK = 32;
/** World metres per stored height unit. */
export const HEIGHT_UNIT = 0.125;
/** Largest height difference (metres) a creature can step between two tiles. */
export const MAX_CLIMB = 0.95;
export const DIAGONAL = Math.SQRT2;

/** N, NE, E, SE, S, SW, W, NW. x grows east, y grows south. */
export const DX = [0, 1, 1, 1, 0, -1, -1, -1];
export const DY = [-1, -1, 0, 1, 1, 1, 0, -1];

export const dirTo = (dx: number, dy: number) => {
  const sx = Math.sign(dx), sy = Math.sign(dy);
  for (let d = 0; d < 8; d++) if (DX[d] === sx && DY[d] === sy) return d;
  return 4;
};
/** Closest of the 8 directions to an arbitrary vector (unlike dirTo, which only looks at signs). */
export const dirToward = (dx: number, dy: number) =>
  dx || dy ? (Math.round(Math.atan2(dx, -dy) / (Math.PI / 4)) + 8) % 8 : 4;

/** Milliseconds a step takes. `speed` is tiles per second, `ground` the ground's speed multiplier. */
export const stepDuration = (speed: number, ground: number, dir: number) =>
  Math.round((1000 / Math.max(0.2, speed * ground)) * (dir & 1 ? DIAGONAL : 1));

export const chebyshev = (ax: number, ay: number, bx: number, by: number) =>
  Math.max(Math.abs(ax - bx), Math.abs(ay - by));

/** Static terrain as seen by the movement rules. */
export interface Terrain {
  /** Out of bounds, unwalkable ground or a solid object. */
  solid(x: number, y: number, z: number): boolean;
  /** Height of the tile centre in metres. */
  height(x: number, y: number, z: number): number;
}

/** True when terrain alone allows a step. Creatures are checked separately. */
export function terrainAllows(t: Terrain, x: number, y: number, z: number, dir: number): boolean {
  const nx = x + DX[dir], ny = y + DY[dir];
  if (t.solid(nx, ny, z)) return false;
  if (Math.abs(t.height(nx, ny, z) - t.height(x, y, z)) > MAX_CLIMB * (dir & 1 ? DIAGONAL : 1)) return false;
  // No squeezing diagonally past wall corners.
  if (dir & 1 && (t.solid(nx, y, z) || t.solid(x, ny, z))) return false;
  return true;
}

/** Bresenham line of sight between tile centres; endpoints are ignored. */
export function lineOfSight(blocks: (x: number, y: number) => boolean, x0: number, y0: number, x1: number, y1: number) {
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0), sx = Math.sign(x1 - x0), sy = Math.sign(y1 - y0);
  let err = dx - dy, x = x0, y = y0;
  for (;;) {
    const e2 = err * 2;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
    if (x === x1 && y === y1) return true;
    if (blocks(x, y)) return false;
  }
}

const MAXN = 64;
/**
 * A* on a bounded window around the start. Returns directions, or null when the goal is unreachable
 * inside the window. Buffers are reused between calls, so a search allocates only its result.
 */
export class PathFinder {
  private g = new Float32Array(MAXN * MAXN);
  private f = new Float32Array(MAXN * MAXN);
  private from = new Int8Array(MAXN * MAXN);
  private mark = new Uint32Array(MAXN * MAXN);
  private closed = new Uint32Array(MAXN * MAXN);
  private heap: number[] = [];
  private stamp = 0;

  find(
    t: Terrain, x: number, y: number, z: number, tx: number, ty: number,
    opts: { reach?: number; blocked?: (x: number, y: number) => boolean; maxNodes?: number } = {},
  ): number[] | null {
    const reach = opts.reach ?? 0, maxNodes = opts.maxNodes ?? 1200;
    if (chebyshev(x, y, tx, ty) <= reach) return [];
    const ox = x - (MAXN >> 1), oy = y - (MAXN >> 1);
    const s = ++this.stamp, { g, f, from, mark, closed, heap } = this;
    const h = (px: number, py: number) => {
      const a = Math.abs(px - tx), b = Math.abs(py - ty);
      return Math.max(a, b) + 0.414 * Math.min(a, b);
    };
    const start = (y - oy) * MAXN + (x - ox);
    heap.length = 0;
    g[start] = 0; f[start] = h(x, y); mark[start] = s; from[start] = -1;
    heap.push(start);
    let nodes = 0;
    while (heap.length) {
      const cur = this.pop();
      if (closed[cur] === s) continue;
      closed[cur] = s;
      const cx = (cur % MAXN) + ox, cy = ((cur / MAXN) | 0) + oy;
      if (chebyshev(cx, cy, tx, ty) <= reach) {
        const path: number[] = [];
        for (let n = cur; from[n] >= 0;) { const d = from[n]; path.push(d); n -= DY[d] * MAXN + DX[d]; }
        return path.reverse();
      }
      if (++nodes > maxNodes) return null;
      for (let d = 0; d < 8; d++) {
        const nx = cx + DX[d], ny = cy + DY[d], lx = nx - ox, ly = ny - oy;
        if (lx < 0 || ly < 0 || lx >= MAXN || ly >= MAXN) continue;
        const n = ly * MAXN + lx;
        if (closed[n] === s || !terrainAllows(t, cx, cy, z, d)) continue;
        if (opts.blocked && !(nx === tx && ny === ty) && opts.blocked(nx, ny)) continue;
        const ng = g[cur] + (d & 1 ? DIAGONAL : 1);
        if (mark[n] === s && ng >= g[n]) continue;
        mark[n] = s; g[n] = ng; f[n] = ng + h(nx, ny); from[n] = d;
        this.push(n);
      }
    }
    return null;
  }
  private push(n: number) {
    const { heap, f } = this;
    let i = heap.push(n) - 1;
    while (i) {
      const p = (i - 1) >> 1;
      if (f[heap[p]] <= f[n]) break;
      heap[i] = heap[p]; i = p;
    }
    heap[i] = n;
  }
  private pop() {
    const { heap, f } = this, top = heap[0], n = heap.pop()!;
    if (heap.length) {
      let i = 0;
      for (;;) {
        let c = i * 2 + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && f[heap[c + 1]] < f[heap[c]]) c++;
        if (f[heap[c]] >= f[n]) break;
        heap[i] = heap[c]; i = c;
      }
      heap[i] = n;
    }
    return top;
  }
}
