// Collision and pathfinding on the ground plane. No rendering, so it can be unit tested.
export const HALF = 124;           // playable half-size of the map
const CELL = 2, N = (HALF * 2) / CELL;

export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export class Nav {
  constructor() {
    this.circles = []; this.boxes = []; this.hash = new Map();
    this.blocked = new Uint8Array(N * N); this.dist = new Uint16Array(N * N); this.queue = new Int32Array(N * N);
    this.wallE = new Uint8Array(N * N); this.wallS = new Uint8Array(N * N); // thin walls between a cell and its east / south neighbour
    this.wet = () => false; // set by the world: true where water is too deep
  }
  _add(shape, x0, z0, x1, z1) {
    for (let i = Math.floor(x0 / 8); i <= Math.floor(x1 / 8); i++) for (let j = Math.floor(z0 / 8); j <= Math.floor(z1 / 8); j++) {
      const k = i * 4096 + j; let l = this.hash.get(k); if (!l) this.hash.set(k, l = []); l.push(shape);
    }
  }
  circle(x, z, r, low = false) { const s = { c: 1, x, z, r, low, id: 0 }; this._add(s, x - r, z - r, x + r, z + r); this.circles.push(s); return s; }
  box(x, z, hx, hz, rot, low = false) {
    const c = Math.cos(rot), s = Math.sin(rot), R = Math.hypot(hx, hz), b = { c: 0, x, z, hx, hz, cos: c, sin: s, low, id: 0 };
    this._add(b, x - R, z - R, x + R, z + R); this.boxes.push(b); return b;
  }
  near(x, z) { return this.hash.get(Math.floor(x / 8) * 4096 + Math.floor(z / 8)) || NONE; }

  /** Pushes a circle out of everything solid. Mutates and returns p ({x,z}). */
  resolve(p, r) {
    for (let pass = 0; pass < 2; pass++) {
      for (let gx = -1; gx <= 1; gx += 2) for (let gz = -1; gz <= 1; gz += 2) {
        const list = this.near(p.x + gx * r, p.z + gz * r);
        for (const s of list) this._push(p, r, s);
      }
    }
    const lim = HALF - r; p.x = Math.max(-lim, Math.min(lim, p.x)); p.z = Math.max(-lim, Math.min(lim, p.z));
    return p;
  }
  _push(p, r, s) {
    if (s.c) {
      const dx = p.x - s.x, dz = p.z - s.z, R = r + s.r, d2 = dx * dx + dz * dz;
      if (d2 >= R * R) return;
      const d = Math.sqrt(d2) || 1e-4; p.x = s.x + (dx / d) * R; p.z = s.z + (dz / d) * R; return;
    }
    const dx = p.x - s.x, dz = p.z - s.z, lx = dx * s.cos - dz * s.sin, lz = dx * s.sin + dz * s.cos;
    const cx = Math.max(-s.hx, Math.min(s.hx, lx)), cz = Math.max(-s.hz, Math.min(s.hz, lz));
    let nx = lx - cx, nz = lz - cz; const d2 = nx * nx + nz * nz;
    if (d2 >= r * r) return;
    let ox, oz;
    if (d2 > 1e-8) { const d = Math.sqrt(d2); ox = cx + (nx / d) * r; oz = cz + (nz / d) * r; }
    else { // centre is inside: leave by the nearest side
      const px = s.hx - Math.abs(lx), pz = s.hz - Math.abs(lz);
      if (px < pz) { ox = Math.sign(lx || 1) * (s.hx + r); oz = lz; } else { ox = lx; oz = Math.sign(lz || 1) * (s.hz + r); }
    }
    p.x = s.x + ox * s.cos + oz * s.sin; p.z = s.z - ox * s.sin + oz * s.cos;
  }
  /** True if a shot passing through (x,z) hits something tall. */
  hits(x, z, r = 0.1) {
    for (const s of this.near(x, z)) {
      if (s.low) continue;
      const dx = x - s.x, dz = z - s.z;
      if (s.c) { if (dx * dx + dz * dz < (s.r + r) ** 2) return true; continue; }
      if (Math.abs(dx * s.cos - dz * s.sin) < s.hx + r && Math.abs(dx * s.sin + dz * s.cos) < s.hz + r) return true;
    }
    return false;
  }

  cell(x, z) { const i = Math.floor((x + HALF) / CELL), j = Math.floor((z + HALF) / CELL); return i < 0 || j < 0 || i >= N || j >= N ? -1 : j * N + i; }
  bake() {
    const p = { x: 0, z: 0 };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = (i + 0.5) * CELL - HALF, z = (j + 0.5) * CELL - HALF;
      p.x = x; p.z = z; this.resolve(p, 0.55);
      this.blocked[j * N + i] = Math.hypot(p.x - x, p.z - z) > 0.45 || this.wet(x, z) ? 1 : 0;
    }
    // A fence can run exactly between two cells, so test the step across every shared edge too.
    const step = (x, z, dx, dz) => { p.x = x; p.z = z; for (let k = 0; k < 8; k++) { p.x += dx * CELL / 8; p.z += dz * CELL / 8; this.resolve(p, 0.55); } return Math.hypot(p.x - x - dx * CELL, p.z - z - dz * CELL) > 0.6 ? 1 : 0; };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, x = (i + 0.5) * CELL - HALF, z = (j + 0.5) * CELL - HALF; if (this.blocked[k]) continue;
      if (i < N - 1 && !this.blocked[k + 1]) this.wallE[k] = step(x, z, 1, 0); if (j < N - 1 && !this.blocked[k + N]) this.wallS[k] = step(x, z, 0, 1);
    }
    // Keep only ground reachable from the camp, so nothing spawns inside a sealed ruin.
    this.flood([{ x: 0, z: 6 }]);
    for (let k = 0; k < N * N; k++) if (this.dist[k] === 65535) this.blocked[k] = 1;
  }
  free(x, z) { const c = this.cell(x, z); return c >= 0 && !this.blocked[c]; }
  /** Breadth-first distance from every target; monsters walk downhill on it. */
  flood(targets) {
    const { dist, queue: q, blocked, wallE, wallS } = this; dist.fill(65535); let head = 0, tail = 0;
    for (const t of targets) {
      let c = this.cell(t.x, t.z); if (c < 0) continue;
      if (blocked[c]) { const n = this.nearestFree(t.x, t.z, 6); if (n) c = this.cell(n.x, n.z); }
      if (dist[c] !== 0) { dist[c] = 0; q[tail++] = c; }
    }
    while (head < tail) {
      const c = q[head++], i = c % N, d = dist[c] + 1;
      if (i > 0) { const n = c - 1; if (!blocked[n] && !wallE[n] && dist[n] > d) { dist[n] = d; q[tail++] = n; } }
      if (i < N - 1) { const n = c + 1; if (!blocked[n] && !wallE[c] && dist[n] > d) { dist[n] = d; q[tail++] = n; } }
      if (c >= N) { const n = c - N; if (!blocked[n] && !wallS[n] && dist[n] > d) { dist[n] = d; q[tail++] = n; } }
      if (c < N * (N - 1)) { const n = c + N; if (!blocked[n] && !wallS[c] && dist[n] > d) { dist[n] = d; q[tail++] = n; } }
    }
  }
  /** Direction towards the closest target along the flood field, or null if there is none. */
  steer(x, z, out) {
    const c = this.cell(x, z); if (c < 0) { out.x = -x; out.z = -z; const l = Math.hypot(x, z); out.x /= l; out.z /= l; return out; }
    const i = c % N, j = (c / N) | 0; let best = this.dist[c], bi = -1, bj = -1;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue; const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= N || b >= N) continue;
      const k = b * N + a; if (this.blocked[k] && this.dist[c] !== 65535) continue;
      const side = j * N + a, vert = b * N + i;
      if (di && dj && (this.blocked[side] || this.blocked[vert] || this._wall(c, di, 0) || this._wall(c, 0, dj) || this._wall(side, 0, dj) || this._wall(vert, di, 0))) continue;
      if (!(di && dj) && this._wall(c, di, dj)) continue;
      if (this.dist[k] < best) { best = this.dist[k]; bi = a; bj = b; }
    }
    if (bi < 0) return null;
    out.x = (bi + 0.5) * CELL - HALF - x; out.z = (bj + 0.5) * CELL - HALF - z; const l = Math.hypot(out.x, out.z) || 1; out.x /= l; out.z /= l; return out;
  }
  /** Is there a thin wall on the edge you cross when leaving cell c in direction (di, dj)? */
  _wall(c, di, dj) { return di ? this.wallE[di > 0 ? c : c - 1] : this.wallS[dj > 0 ? c : c - N]; }
  /** Is a walker of radius r touching anything solid here? */
  touches(x, z, r) {
    for (const s of this.near(x, z)) {
      const dx = x - s.x, dz = z - s.z; if (s.c) { if (dx * dx + dz * dz < (s.r + r) ** 2) return true; continue; }
      if (Math.abs(dx * s.cos - dz * s.sin) < s.hx + r && Math.abs(dx * s.sin + dz * s.cos) < s.hz + r) return true;
    }
    return false;
  }
  /** Can something walk (or hit) straight from a to b? */
  sight(ax, az, bx, bz) {
    const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / 0.7);
    for (let k = 1; k < n; k++) { const t = k / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t; if (this.wet(x, z) || this.touches(x, z, 0.4)) return false; }
    return true;
  }
  nearestFree(x, z, max = 14) {
    if (this.free(x, z)) return { x, z };
    for (let r = CELL; r <= max; r += CELL) for (let a = 0; a < 12; a++) { const px = x + Math.cos(a * 0.5236) * r, pz = z + Math.sin(a * 0.5236) * r; if (this.free(px, pz)) return { x: px, z: pz }; }
    return null;
  }
}
const NONE = [];
