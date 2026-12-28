/** Small modelling kit: everything visible in the game is assembled from these primitives at load time. */
import * as THREE from 'three';

export type V3 = [number, number, number];
export interface Opts {
  p?: V3; r?: V3; s?: number | V3;
  /** Smooth normals instead of facets. */
  smooth?: boolean;
  /** Random per-face brightness, 0..1. */
  jitter?: number;
  /** Colour multiplier at the bottom and top of the piece: cheap ambient occlusion. */
  grad?: [number, number];
  glow?: number;
  /** Props: how much wind moves this piece. */
  sway?: number;
  /** Creatures: bone index, tint slot (0 = own colour) and variant bit (0 = always visible). */
  bone?: number; slot?: number; variant?: number;
  /** Displaces vertices for an organic look. */
  rough?: number; seed?: number;
}
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S3 = new THREE.Vector3(), V = new THREE.Vector3(), C = new THREE.Color();
export const hash = (x: number, y = 0, z = 0) => { const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return h - Math.floor(h); };
export const shade = (hex: number, k: number) => { const f = (s: number) => Math.max(0, Math.min(255, Math.round(((hex >> s) & 255) * k))); return (f(16) << 16) | (f(8) << 8) | f(0); };
export const mix = (a: number, b: number, t: number) => { const f = (s: number) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t); return (f(16) << 16) | (f(8) << 8) | f(0); };

export class Mesher {
  pos: number[] = []; nor: number[] = []; col: number[] = []; aux: number[] = [];
  /** Defaults merged into every add(). */
  base: Opts;
  constructor(base: Opts = {}) { this.base = base; }

  add(geo: THREE.BufferGeometry, color: number, o: Opts = {}) {
    o = { ...this.base, ...o };
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.getAttribute('position'), n = g.getAttribute('normal');
    const s = o.s ?? 1, sv: V3 = typeof s === 'number' ? [s, s, s] : s;
    M.compose(P.set(...(o.p ?? [0, 0, 0])), Q.setFromEuler(E.set(...(o.r ?? [0, 0, 0]))), S3.set(...sv));
    const nm = new THREE.Matrix3().getNormalMatrix(M);
    const pts: number[] = [];
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < p.count; i++) {
      V.fromBufferAttribute(p, i);
      if (o.rough) { const k = 1 + (hash(Math.round(V.x * 50) + (o.seed ?? 0), Math.round(V.y * 50), Math.round(V.z * 50)) - 0.5) * 2 * o.rough; V.multiplyScalar(k); }
      V.applyMatrix4(M);
      pts.push(V.x, V.y, V.z);
      lo = Math.min(lo, V.y); hi = Math.max(hi, V.y);
    }
    C.setHex(color);
    const [g0, g1] = o.grad ?? [1, 1], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let i = 0; i < p.count; i += 3) {
      const k = 1 + (hash(i, p.count, (o.seed ?? 0) + this.pos.length) - 0.5) * 2 * (o.jitter ?? 0);
      a.fromArray(pts, i * 3); b.fromArray(pts, i * 3 + 3); c.fromArray(pts, i * 3 + 6);
      const face = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
      for (let j = 0; j < 3; j++) {
        const q = (i + j) * 3, y = pts[q + 1], t = hi > lo ? (y - lo) / (hi - lo) : 1, m = k * (g0 + (g1 - g0) * t);
        this.pos.push(pts[q], y, pts[q + 2]);
        if (o.smooth) { V.fromBufferAttribute(n, i + j).applyMatrix3(nm).normalize(); this.nor.push(V.x, V.y, V.z); } else this.nor.push(face.x, face.y, face.z);
        this.col.push(C.r * m, C.g * m, C.b * m);
        this.aux.push(o.bone ?? (o.sway ? o.sway * t : 0), o.glow ?? 0, o.slot ?? 0, o.variant ?? 0);
      }
    }
    return this;
  }
  box(w: number, h: number, d: number, color: number, o: Opts = {}, bevel = Math.min(w, h, d) * 0.12) { return this.add(chamferBox(w, h, d, bevel), color, o); }
  cyl(top: number, bottom: number, h: number, color: number, o: Opts = {}, seg = 8) { return this.add(new THREE.CylinderGeometry(top, bottom, h, seg), color, o); }
  cone(r: number, h: number, color: number, o: Opts = {}, seg = 7) { return this.add(new THREE.ConeGeometry(r, h, seg), color, o); }
  ball(r: number, color: number, o: Opts = {}, detail = 1) { return this.add(new THREE.IcosahedronGeometry(r, detail), color, o); }
  sphere(r: number, color: number, o: Opts = {}) { return this.add(new THREE.SphereGeometry(r, 12, 9), color, { smooth: true, ...o }); }
  capsule(r: number, h: number, color: number, o: Opts = {}) { return this.add(new THREE.CapsuleGeometry(r, h, 3, 8), color, { smooth: true, ...o }); }
  ring(r: number, tube: number, color: number, o: Opts = {}, seg = 14, arc = Math.PI * 2) { return this.add(new THREE.TorusGeometry(r, tube, 5, seg, arc), color, o); }
  lathe(points: [number, number][], color: number, o: Opts = {}, seg = 10) { return this.add(new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), seg), color, o); }
  /** Flat polygon given as points in the XY plane, extruded by `d`. */
  slab(points: [number, number][], d: number, color: number, o: Opts = {}) {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))), { depth: d, bevelEnabled: false });
    g.translate(0, 0, -d / 2);
    return this.add(g, color, o);
  }
  /** Double-sided triangle fan or blade from explicit points. */
  tri(a: V3, b: V3, c: V3, color: number, o: Opts = {}) {
    for (const t of [[a, b, c], [a, c, b]]) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(t.flat(), 3)); g.computeVertexNormals(); this.add(g, color, o); }
    return this;
  }
  /** Copies another mesh in, moved and optionally rebound to a bone or variant. */
  merge(o: Mesher, t: { p?: V3; r?: V3; s?: number | V3; bone?: number; variant?: number } = {}) {
    const s = t.s ?? 1;
    M.compose(P.set(...(t.p ?? [0, 0, 0])), Q.setFromEuler(E.set(...(t.r ?? [0, 0, 0]))), typeof s === 'number' ? S3.setScalar(s) : S3.set(...s));
    const nm = new THREE.Matrix3().getNormalMatrix(M);
    for (let i = 0; i < o.pos.length; i += 3) { V.fromArray(o.pos, i).applyMatrix4(M); this.pos.push(V.x, V.y, V.z); V.fromArray(o.nor, i).applyMatrix3(nm).normalize(); this.nor.push(V.x, V.y, V.z); }
    this.col.push(...o.col);
    for (let i = 0; i < o.aux.length; i += 4) this.aux.push(t.bone ?? o.aux[i], o.aux[i + 1], o.aux[i + 2], t.variant ?? o.aux[i + 3]);
    return this;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aux', new THREE.Float32BufferAttribute(this.aux, 4));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

/** A box with cut edges, which catch light far better than sharp ones. */
export function chamferBox(w: number, h: number, d: number, b: number) {
  const x = w / 2, y = h / 2, z = d / 2, v: number[] = [], c = (sx: number, sy: number, sz: number, axis: number): V3 => [sx * (axis === 0 ? x : x - b), sy * (axis === 1 ? y : y - b), sz * (axis === 2 ? z : z - b)];
  const tri = (p: V3, q: V3, r: V3) => {
    // Orient every face outwards.
    const nx = (q[1] - p[1]) * (r[2] - p[2]) - (q[2] - p[2]) * (r[1] - p[1]), ny = (q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2]), nz = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    const out = nx * (p[0] + q[0] + r[0]) + ny * (p[1] + q[1] + r[1]) + nz * (p[2] + q[2] + r[2]);
    if (out >= 0) v.push(...p, ...q, ...r); else v.push(...p, ...r, ...q);
  };
  const quad = (p: V3, q: V3, r: V3, s: V3) => { tri(p, q, r); tri(p, r, s); };
  const pm = [-1, 1];
  for (const s of pm) {
    quad(c(s, -1, -1, 0), c(s, 1, -1, 0), c(s, 1, 1, 0), c(s, -1, 1, 0));
    quad(c(-1, s, -1, 1), c(1, s, -1, 1), c(1, s, 1, 1), c(-1, s, 1, 1));
    quad(c(-1, -1, s, 2), c(1, -1, s, 2), c(1, 1, s, 2), c(-1, 1, s, 2));
  }
  if (b > 0) {
    for (const s of pm) for (const t of pm) {
      quad(c(s, t, -1, 0), c(s, t, 1, 0), c(s, t, 1, 1), c(s, t, -1, 1));
      quad(c(s, -1, t, 0), c(s, 1, t, 0), c(s, 1, t, 2), c(s, -1, t, 2));
      quad(c(-1, s, t, 1), c(1, s, t, 1), c(1, s, t, 2), c(-1, s, t, 2));
    }
    for (const sx of pm) for (const sy of pm) for (const sz of pm) tri(c(sx, sy, sz, 0), c(sx, sy, sz, 1), c(sx, sy, sz, 2));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}
