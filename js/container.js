// Soil (and water) held in a bucket or truck bed.
//
// The load is its own little granular heightfield living in the container's frame.
// It feels gravity plus the container's acceleration, so it slumps, heaps, slides
// when tipped and pours over whichever rim is lowest. Whatever leaves becomes
// flying grains that land back in the terrain, the water or another container.
import { Vector3, Matrix4 } from '../vendor/three.module.min.js';
import { RHO } from './soil.js';
import { clamp } from './noise.js';

const _g = new Vector3(), _p = new Vector3(), _v = new Vector3(), _a = new Vector3();

export class Container {
  // o: { nx, nz, dx, dz, floor(x,z), rim(side,x,z) } in local space, y up through the opening.
  // Sides: 0 = -x, 1 = +x, 2 = -z, 3 = +z.
  constructor(o) {
    Object.assign(this, o);
    const n = this.n = o.nx * o.nz;
    this.f = new Float32Array(n); this.s = new Float32Array(n);
    this.area = o.dx * o.dz; this.x0 = -o.nx * o.dx / 2; this.z0 = -o.nz * o.dz / 2;
    for (let i = 0; i < n; i++) this.f[i] = o.floor(this.px(i), this.pz(i));
    this.top = o.top ?? 0;                    // height of the opening plane
    this.e = 0.2; this.k = 0; this.g = 0; this.m = 0.2;
    this.vol = 0; this.water = 0; this.waterLevel = -9;
    this.mat = new Matrix4(); this.inv = new Matrix4(); this.vel = new Vector3(); this.last = new Vector3(); this.acc = new Vector3(); this.lv = new Vector3();
    this.radius = Math.hypot(o.nx * o.dx, o.nz * o.dz) / 2 + 1.2;
    this.center = new Vector3(); this.first = true; this.settle = o.settle ?? 0; this.reach = this.fits = 9; this.calm = 0; this.version = 0; this.spill = 0;
    this.struck = 0; for (let i = 0; i < n; i++) this.struck += Math.max(0, (o.strike ? o.strike(this.px(i)) : this.top) - this.f[i]) * this.area;
    this.capacity = this.struck * (o.heap ?? 1.22);
  }
  px(i) { return this.x0 + (i % this.nx + 0.5) * this.dx; }
  pz(i) { return this.z0 + ((i / this.nx | 0) + 0.5) * this.dz; }
  mass() { return this.vol * RHO * (1 + 0.15 * this.m) + this.water * 1000; }
  fill() { return this.vol / this.capacity; }

  setPose(m, dt) {
    this.mat.copy(m); this.inv.copy(m).invert(); this.center.setFromMatrixPosition(m);
    if (this.first) { this.first = false; this.last.copy(this.center); this.lv.set(0, 0, 0); }
    this.vel.subVectors(this.center, this.last).divideScalar(dt);
    if (this.vel.lengthSq() > 900) this.vel.set(0, 0, 0);
    this.acc.lerp(_a.subVectors(this.vel, this.lv).divideScalar(dt).clampLength(0, 6), 0.08);
    this.last.copy(this.center); this.lv.copy(this.vel);
  }
  tint(v, e, k, g, m) {
    const w = v / (this.vol + v + 1e-6);
    this.e += (e - this.e) * w; this.k += (k - this.k) * w; this.g += (g - this.g) * w; this.m += (m - this.m) * w;
  }
  add(x, z, v, e, k, g, m) {                   // local position
    if (v <= 0) return;
    this.tint(v, e, k, g, m); this.vol += v;
    const a = clamp(Math.floor((x - this.x0) / this.dx), 0, this.nx - 1), b = clamp(Math.floor((z - this.z0) / this.dz), 0, this.nz - 1);
    this.s[b * this.nx + a] += v / this.area; this.version++; this.calm = 0;
  }
  contains(p) {                                // local point within the plan of the opening
    return p.x > this.x0 && p.x < -this.x0 && p.z > this.z0 && p.z < -this.z0;
  }
  surface(x, z) {
    const a = clamp(Math.floor((x - this.x0) / this.dx), 0, this.nx - 1), b = clamp(Math.floor((z - this.z0) / this.dz), 0, this.nz - 1), i = b * this.nx + a;
    return this.f[i] + this.s[i];
  }

  // Granular relaxation in the tilted, accelerating frame.
  step(dt, grains) {
    this.spill = 0;
    if (this.vol > 1e-5) {
      // While the mouth is buried the ground itself keeps the load in, whatever the angle.
      const held = this.held > 0; if (held) { this.held -= dt; _g.set(0, -1, 0); } else _g.set(-this.acc.x, -9.81 - this.acc.y, -this.acc.z).transformDirection(this.inv);
      const gx = _g.x, gy = _g.y, gz = _g.z, { nx, nz, dx, dz, f, s } = this;
      // A load that has come to rest stands steeper before it moves again than one still being poured.
      if (this.settle) this.calm = this.open ? 0 : Math.min(1, this.calm + dt * 0.8);
      const m = this.m, tan = (1 + this.settle * this.calm) * (0.62 + 0.14 * this.e + 0.18 * this.k) * (m < 0.45 ? 1 + 0.5 * m : m < 0.8 ? 1.2 : 0.6);
      const flow = (d, x, z, da, dist) => {    // d: drop along gravity between two surface points
        const h2 = da * da + dist * dist - d * d, h = h2 > 0 ? Math.sqrt(h2) : 0;
        return d - tan * h;
      };
      for (let it = 0; it < 4; it++) {
        const flip = (this.version + it) & 1;
        for (let q = 0; q < this.n; q++) {
          const i = flip ? this.n - 1 - q : q, a = i % nx, b = i / nx | 0;
          for (let o = 0; o < 2; o++) {
            if (o ? b === nz - 1 : a === nx - 1) continue;
            const j = o ? i + nx : i + 1, dist = o ? dz : dx, da = f[i] + s[i] - f[j] - s[j];
            const d = -(gy * da + (o ? -gz * dz : -gx * dx)); // >0: i is higher than j
            const src = d > 0 ? i : j, dst = d > 0 ? j : i;
            if (s[src] <= 0) continue;
            const x = flow(Math.abs(d), 0, 0, da, dist);
            if (x > 0) { let t = x * 0.24; if (t > s[src]) t = s[src]; if (t > 0.09) t = 0.09; s[src] -= t; s[dst] += t; }
          }
        }
      }
      if (held) this.pack();
      // Over the rims.
      if (!held) {
      for (let b = 0; b < nz; b++) { this.over(b * nx, 0, gx, gy, gz, tan, grains, dt); this.over(b * nx + nx - 1, 1, gx, gy, gz, tan, grains, dt); }
      for (let a = 0; a < nx; a++) { this.over(a, 2, gx, gy, gz, tan, grains, dt); this.over((nz - 1) * nx + a, 3, gx, gy, gz, tan, grains, dt); }
      }
      if (gy > -0.12) for (let i = 0; i < this.n; i++) { // upside down: everything drops out
        const t = Math.min(s[i], (gy + 0.16) * 6 * dt + 0.004);
        this.emit(i, t, this.px(i), f[i] + s[i], this.pz(i), 0, 0.3, 0, grains);
      }
      this.version++;
      if (this.vol < 2e-4) { this.vol = 0; this.s.fill(0); }
    }
    this.stepWater(dt, grains);
  }
  // With the mouth in the ground, new soil shoves the load towards the back instead of piling up at the edge,
  // but only as far in as the bucket has been dragged (reach, metres from the edge). `fits` is the space there.
  pack() {
    const { n, f, s } = this, x1 = -this.x0 - Math.max(0.3, this.reach), lid = i => (this.strike ? this.strike(this.px(i)) : this.top) + 0.28; let extra = 0, room = 0, m = 0, fits = 0;
    for (let i = 0; i < n; i++) { const o = f[i] + s[i] - lid(i), near = this.px(i) > x1; if (near) { m++; fits += Math.max(0, lid(i) - f[i]); } if (o > 0) { const t = Math.min(o, s[i]); s[i] -= t; extra += t; } else if (near) room -= o; }
    this.fits = fits * this.area; if (extra <= 0) return;
    const k = extra / Math.max(room, extra), rest = (extra - k * room) / m; for (let i = 0; i < n; i++) if (this.px(i) > x1) s[i] += k * Math.max(0, lid(i) - f[i] - s[i]) + rest;
  }
  over(i, side, gx, gy, gz, tan, grains, dt) {
    const s = this.s[i]; if (s <= 1e-5) return;
    const x = this.px(i), z = this.pz(i), top = this.f[i] + s, rim = Math.max(this.rim(side, x, z), this.f[i]);
    const ox = side === 0 ? -1 : side === 1 ? 1 : 0, oz = side === 2 ? -1 : side === 3 ? 1 : 0, dist = side < 2 ? this.dx : this.dz;
    const head = top - rim; if (head <= 0) return;
    const d = -(gy * head - (gx * ox + gz * oz) * dist), h2 = head * head + dist * dist - d * d;
    const x1 = d - tan * 0.95 * Math.sqrt(Math.max(0, h2));
    if (x1 <= 0) return;
    const t = Math.min(x1 * 0.3 + 0.002, s, head, 1.6 * dt + 0.02);
    this.emit(i, t, x + ox * (dist * 0.5 + 0.05), Math.max(rim, top - t * 0.5), z + oz * (dist * 0.5 + 0.05), ox * 0.5, 0, oz * 0.5, grains, side < 2 ? 0 : this.dx, side < 2 ? this.dz : 0);
  }
  emit(i, t, x, y, z, vx, vy, vz, grains, sx = this.dx, sz = this.dz) {
    if (t <= 1e-6) return;
    this.s[i] -= t; const v = t * this.area; this.vol = Math.max(0, this.vol - v); this.spill += v;
    _p.set(x, y, z).applyMatrix4(this.mat); _v.set(vx, vy, vz).transformDirection(this.mat).multiplyScalar(Math.hypot(vx, vy, vz)).add(this.vel);
    _a.set(sx, 0, sz).transformDirection(this.mat).multiplyScalar(Math.hypot(sx, sz)); grains.pour(_p, _v, v, this.e, this.k, this.g, this.m, _a);
  }

  // Water sits level in the shell and runs out over the lowest rim.
  stepWater(dt, grains) {
    if (this.water < 1e-5) { this.water = 0; this.waterLevel = -9; return; }
    _g.set(0, -1, 0).transformDirection(this.inv);
    const { nx, nz } = this, up = (x, y, z) => -(_g.x * x + _g.y * y + _g.z * z);
    let low = 1e9, lx = 0, ly = 0, lz = 0;
    for (let b = 0; b < nz; b++) for (const sd of [0, 1]) { const i = b * nx + (sd ? nx - 1 : 0), x = this.px(i) + (sd ? 0.5 : -0.5) * this.dx, z = this.pz(i), y = Math.max(this.f[i], this.rim(sd, this.px(i), z)), u = up(x, y, z); if (u < low) { low = u; lx = x; ly = y; lz = z; } }
    for (let a = 0; a < nx; a++) for (const sd of [2, 3]) { const i = a + (sd === 3 ? (nz - 1) * nx : 0), x = this.px(i), z = this.pz(i) + (sd === 3 ? 0.5 : -0.5) * this.dz, y = Math.max(this.f[i], this.rim(sd, x, this.pz(i))), u = up(x, y, z); if (u < low) { low = u; lx = x; ly = y; lz = z; } }
    let lo = low - 2.5, hi = low + 0.6;
    const volAt = l => { let v = 0; for (let i = 0; i < this.n; i++) { const d = l - up(this.px(i), this.f[i] + this.s[i], this.pz(i)); if (d > 0) v += Math.min(d / Math.max(0.25, -_g.y), 1.5); } return v * this.area; };
    for (let k = 0; k < 14; k++) { const mid = (lo + hi) / 2; if (volAt(mid) < this.water) lo = mid; else hi = mid; }
    this.waterLevel = Math.min(hi, low + 0.05);
    const excess = _g.y > -0.1 ? this.water : this.water - volAt(low);
    if (excess > 0) {
      const v = Math.min(this.water, excess * 0.35 + 0.0004); this.water -= v;
      for (let k = 0; k < 4; k++) {
        const side = Math.abs(lx) > Math.abs(this.x0) * 0.98;
        _p.set(lx + (side ? 0 : (Math.random() - 0.5) * this.dx * nx * 0.8), ly + 0.02, lz + (side ? (Math.random() - 0.5) * this.dz * nz * 0.8 : 0)).applyMatrix4(this.mat);
        grains.drop(_p, this.vel, v / 4);
      }
    }
    if (this.vol > 0.01) this.m += (0.95 - this.m) * 0.02;
  }
}

// Floor height under the opening for a bucket whose side profile is a polyline [x,y][].
export function floorFromProfile(pts) {
  return x => {
    let y = 1e9;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], lo = Math.min(x0, x1), hi = Math.max(x0, x1);
      if (x >= lo && x <= hi && hi > lo) y = Math.min(y, y0 + (y1 - y0) * (x - x0) / (x1 - x0));
    }
    return y > 1e8 ? 0 : y;
  };
}
