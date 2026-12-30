// Solid shapes for machines and site objects: oriented boxes and cylinders.
// A shape collides exactly against spheres. Shape against shape is done with
// sample points spread over the surface of each, tested against the other.
import { Vector3, Matrix4 } from '../vendor/three.module.min.js';

const _q = new Vector3();
export const BOX = 0, CYL = 1;

export class Shape {
  // Box: h = half sizes. Cylinder: h = [radius, radius, half length] around local z.
  constructor(type, local, h, o = {}) {
    this.type = type; this.lm = local; this.h = h; this.mat = new Matrix4(); this.c = new Vector3(); this.lk = null; this.ground = o.ground ?? true; this.tool = !!o.tool; this.wheel = !!o.wheel;
    this.R = type === BOX ? Math.hypot(...h) : Math.hypot(h[0], h[2]);
    this.pts = type === BOX ? boxPoints(h, o.gap ?? 0.32) : cylPoints(h, o.gap ?? 0.3); this.pr = this.pts.r;
    this.w = this.pts.p.map(() => new Vector3()); this.fresh = false;
  }
  place(m) { this.mat.multiplyMatrices(m, this.lm); this.c.setFromMatrixPosition(this.mat); this.fresh = false; }
  points() { if (!this.fresh) { this.fresh = true; const p = this.pts.p; for (let i = 0; i < p.length; i++) this.w[i].copy(p[i]).applyMatrix4(this.mat); } return this.w; }
  // Distance along unit direction d before a sphere at p, radius r, touches (cylinders count as their box).
  ray(p, r, d) {
    const e = this.mat.elements, h = this.h, x = p.x - e[12], y = p.y - e[13], z = p.z - e[14]; let lo = -1e9, hi = 1e9;
    for (let k = 0; k < 3; k++) {
      const j = k * 4, o = x * e[j] + y * e[j + 1] + z * e[j + 2], v = d.x * e[j] + d.y * e[j + 1] + d.z * e[j + 2], H = h[k] + r;
      if (Math.abs(v) < 1e-6) { if (Math.abs(o) > H) return 1e9; continue; } const a = (-H - o) / v, b = (H - o) / v; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b));
    }
    return hi < Math.max(0, lo) ? 1e9 : Math.max(0, lo);
  }
  // Sphere at p, radius r. Returns penetration depth (<= 0: none) and writes the outward world normal.
  hit(p, r, n) {
    const e = this.mat.elements, h = this.h, dx = p.x - e[12], dy = p.y - e[13], dz = p.z - e[14];
    const x = dx * e[0] + dy * e[1] + dz * e[2], y = dx * e[4] + dy * e[5] + dz * e[6], z = dx * e[8] + dy * e[9] + dz * e[10];
    let nx = 0, ny = 0, nz = 0, d;
    if (this.type === BOX) {
      const ox = Math.abs(x) - h[0], oy = Math.abs(y) - h[1], oz = Math.abs(z) - h[2];
      if (ox > r || oy > r || oz > r) return 0;
      if (ox <= 0 && oy <= 0 && oz <= 0) { if (ox >= oy && ox >= oz) { nx = x < 0 ? -1 : 1; d = r - ox; } else if (oy >= oz) { ny = y < 0 ? -1 : 1; d = r - oy; } else { nz = z < 0 ? -1 : 1; d = r - oz; } }
      else { nx = ox > 0 ? (x < 0 ? -ox : ox) : 0; ny = oy > 0 ? (y < 0 ? -oy : oy) : 0; nz = oz > 0 ? (z < 0 ? -oz : oz) : 0; const l = Math.hypot(nx, ny, nz); if (l >= r) return 0; d = r - l; nx /= l; ny /= l; nz /= l; }
    } else {
      const q = Math.hypot(x, y), oq = q - h[0], oz = Math.abs(z) - h[2]; if (oq > r || oz > r) return 0; const ux = q > 1e-6 ? x / q : 1, uy = q > 1e-6 ? y / q : 0;
      if (oq <= 0 && oz <= 0) { if (oq >= oz) { nx = ux; ny = uy; d = r - oq; } else { nz = z < 0 ? -1 : 1; d = r - oz; } }
      else { const a = Math.max(0, oq), b = Math.max(0, oz), l = Math.hypot(a, b); if (l >= r) return 0; d = r - l; nx = ux * a / l; ny = uy * a / l; nz = (z < 0 ? -b : b) / l; }
    }
    n.set(nx * e[0] + ny * e[4] + nz * e[8], nx * e[1] + ny * e[5] + nz * e[9], nx * e[2] + ny * e[6] + nz * e[10]); return d;
  }
}
const steps = (h, gap) => { const n = Math.max(1, Math.ceil(2 * h / gap)); return Array.from({ length: n + 1 }, (_, i) => -h + 2 * h * i / n); };
function boxPoints(h, gap) {
  const t = Math.min(...h), p = [], r = Math.min(0.03, t), g = h.map(v => v - r), ax = h.indexOf(t);
  if (t < 0.07) {                              // a plate: one layer of points as thick as the plate
    const g2 = h.map((v, i) => i === ax ? 0 : Math.max(0, v - t)), [a, b] = [0, 1, 2].filter(i => i !== ax);
    for (const u of steps(g2[a], gap)) for (const v of steps(g2[b], gap)) { const q = [0, 0, 0]; q[a] = u; q[b] = v; p.push(new Vector3(...q)); } return { p, r: t };
  }
  const X = steps(g[0], gap), Y = steps(g[1], gap), Z = steps(g[2], gap);
  for (const x of X) for (const y of Y) for (const z of Z) if (Math.abs(x) > g[0] - 1e-6 || Math.abs(y) > g[1] - 1e-6 || Math.abs(z) > g[2] - 1e-6) p.push(new Vector3(x, y, z));
  return { p, r };
}
function cylPoints(h, gap) {
  const p = [], r = Math.min(0.03, h[2]), R = h[0] - r, n = Math.max(8, Math.ceil(R * 6.28 / gap));
  for (const z of steps(h[2] - r, gap)) for (let i = 0; i < n; i++) p.push(new Vector3(Math.cos(i / n * 6.2832) * R, Math.sin(i / n * 6.2832) * R, z)); return { p, r };
}

// ---- builders. Angles are about z (pitch of a machine part).
const at = (x, y, z, a = 0) => new Matrix4().makeRotationZ(a).setPosition(x, y, z);
export const boxAt = (link, x0, x1, y0, y1, z0, z1, o) => ({ link, s: [BOX, at((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2], o] });
export const beam = (link, a, b, hy, hz, z = 0, o) => ({ link, s: [BOX, at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z, Math.atan2(b[1] - a[1], b[0] - a[0])), [Math.hypot(b[0] - a[0], b[1] - a[1]) / 2, hy, hz], o] });
export const wheelAt = (link, x, y, z, r, hw) => ({ link, s: [CYL, at(x, y, z), [r, r, hw], { ground: false, wheel: true }] });
// Plates along a bucket profile, plus its two cheeks. flip: excavator buckets open the other way.
export function bucketShapes(link, prof, width, [ax, ay], cheeks, flip, t = 0.04) {
  const f = ([x, y]) => [ax + x, ay + (flip ? -y : y)], o = { ground: false, tool: true, gap: 0.22 }, out = [];
  for (let i = 0; i + 1 < prof.length; i++) out.push(beam(link, f(prof[i]), f(prof[i + 1]), t, width / 2, 0, o));
  for (const z of [-1, 1]) for (const [x0, x1, y0, y1] of cheeks) { const a = f([x0, y0]), b = f([x1, y1]); out.push(boxAt(link, a[0], b[0], Math.min(a[1], b[1]), Math.max(a[1], b[1]), z * width / 2 - t, z * width / 2 + t, o)); }
  return out;
}
export const local = (s, p) => _q.copy(p).applyMatrix4(new Matrix4().copy(s.mat).invert());
