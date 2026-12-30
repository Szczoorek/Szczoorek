// Soil and water in free flight, plus dust, smoke and spray. Soil and water parcels
// carry real volume: they fall under gravity and drag, bounce, roll and then hand
// their mass to whatever they land in.
import { Vector3 } from '../vendor/three.module.min.js';
import { N } from './soil.js';
import { clamp } from './noise.js';

const MAX = 7000, PUFFS = 700, _l = new Vector3(), _n = new Vector3(), _p = new Vector3();
const SOIL = 1, WATER = 2;

export class Grains {
  constructor(soil, water) {
    this.soil = soil; this.water = water; this.count = 0; this.containers = []; this.solids = []; this.loose = []; this.near = [];
    const f = k => new Float32Array(MAX * k);
    this.kind = new Uint8Array(MAX); this.p = f(3); this.v = f(3); this.vol = f(1); this.mix = f(4); this.age = f(1); this.seed = f(1); this.size = f(1);
    this.puffs = Array.from({ length: PUFFS }, () => ({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s: 0, gs: 0, r: 0, g: 0, b: 0, a: 0 })); this.pn = 0;
    this.flying = 0; this.landed = 0; this.splash = 0; this.tray = 0; this.trayFill = 0; this.trayG = 0;
  }
  spawn(kind, x, y, z, vx, vy, vz, vol, e = 0, k = 0, g = 0, m = 0) {
    if (this.count >= MAX) {                  // out of slots: hand the mass over directly
      if (vol > 0) this.settle(kind, x, z, vol, e, k, g, m);
      return;
    }
    const i = this.count++, a = i * 3, b = i * 4;
    this.kind[i] = kind; this.p[a] = x; this.p[a + 1] = y; this.p[a + 2] = z; this.v[a] = vx; this.v[a + 1] = vy; this.v[a + 2] = vz;
    this.vol[i] = vol; this.mix[b] = e; this.mix[b + 1] = k; this.mix[b + 2] = g; this.mix[b + 3] = m; this.age[i] = 0; this.seed[i] = Math.random();
    this.size[i] = Math.cbrt(Math.max(vol, 2e-6));
  }
  settle(kind, x, z, vol, e, k, g, m) {
    const i = this.soil.idx(x, z); if (i < 0) return;
    if (kind === WATER) this.water.add(i, vol);
    else { this.soil.addAt(x, z, vol, e, k, g, m); this.landed += vol; if (m < 0.27 && Math.random() < 0.05) this.dust(x, this.soil.H[i], z, 0.45, e, k); }
  }
  // Soil leaving a container, spread along the edge it pours over (vector w).
  pour(p, v, vol, e, k, g, m, w) {
    const unit = this.count > MAX * 0.6 ? 0.006 : 0.0013, n = Math.min(5, Math.ceil(vol / unit));
    for (let q = 0; q < n; q++) { const r = Math.random() - 0.5; this.spawn(SOIL, p.x + w.x * r, p.y + w.y * r - Math.random() * 0.04, p.z + w.z * r, v.x + (Math.random() - 0.5) * 0.25, v.y - Math.random() * 0.25, v.z + (Math.random() - 0.5) * 0.25, vol / n, e, k, g, m); }
  }
  drop(p, v, vol, s = 0.4) { this.spawn(WATER, p.x + (Math.random() - 0.5) * 0.1, p.y, p.z + (Math.random() - 0.5) * 0.1, v.x + (Math.random() - 0.5) * s, v.y + (Math.random() - 0.3) * s, v.z + (Math.random() - 0.5) * s, vol); }
  // Splash: takes real water out of the cell and throws it.
  burst(i, x, z, n, speed, vx = 0, vz = 0) {
    const w = this.water; if (i < 0 || w.W[i] < 0.03) return; this.splash += n * speed * 0.02;
    const y = this.soil.H[i] + w.W[i];
    for (let q = 0; q < n; q++) {
      const vol = w.take(i, 0.0015 / n + 0.0004), a = Math.random() * 6.283, s = speed * (0.3 + 0.7 * Math.random());
      this.spawn(WATER, x + Math.cos(a) * 0.12, y + 0.02, z + Math.sin(a) * 0.12, vx * 0.5 + Math.cos(a) * s * 0.5, s, vz * 0.5 + Math.sin(a) * s * 0.5, vol);
    }
    w.foam[i] = Math.min(w.W[i], w.foam[i] + 0.04 * speed);
  }
  puff(x, y, z, vx, vy, vz, size, grow, life, r, g, b, a) {
    const q = this.puffs[this.pn = (this.pn + 1) % PUFFS];
    q.x = x; q.y = y; q.z = z; q.vx = vx; q.vy = vy; q.vz = vz; q.s = size; q.gs = grow; q.life = q.max = life; q.r = r; q.g = g; q.b = b; q.a = a; q.seed = Math.random();
  }
  dust(x, y, z, s, e = 0, k = 0) {              // thin haze, never a wall of fog
    const d = 0.8 + Math.random() * 0.2;
    this.puff(x + (Math.random() - 0.5) * s, y + 0.05, z + (Math.random() - 0.5) * s, (Math.random() - 0.3) * 0.6, 0.12 + Math.random() * 0.3, (Math.random() - 0.5) * 0.6, 0.2 * s + 0.1, 0.55, 1.1 + Math.random() * 1.3, (0.62 - 0.26 * e) * d, (0.5 - 0.22 * e - 0.08 * k) * d, (0.34 - 0.16 * e - 0.08 * k) * d, 0.05);
  }
  // The solid things that anything in the air could touch in this step
  reach() {
    const p = this.p, N = this.near; N.length = 0; if (!this.count) return; const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < this.count * 3; i += 3) for (let k = 0; k < 3; k++) { const q = p[i + k]; if (q < lo[k]) lo[k] = q; if (q > hi[k]) hi[k] = q; }
    for (const L of [this.solids, this.loose]) for (const b of L) { const r = b.radius + 0.6, q = b.pos; if (q.x > lo[0] - r && q.x < hi[0] + r && q.y > lo[1] - r && q.y < hi[1] + r && q.z > lo[2] - r && q.z < hi[2] + r) N.push(b); }
  }
  // Falling soil and spray slide off cabs, booms, wheel arches and loose objects.
  deflect(i, a) {
    const { p, v } = this; _p.set(p[a], p[a + 1], p[a + 2]);
    for (const b of this.near) {
      if (b.pos.distanceToSquared(_p) > b.radius * b.radius) continue;
      if (!b.shapes.length) { // boulders
        for (const s of b.spheres) { const d = s.r + 0.02 - s.w.distanceTo(_p); if (d > 0) { _n.subVectors(_p, s.w).normalize(); this.glance(b, a, d); return; } } continue;
      }
      for (const h of b.shapes) {
        if (h.tool || (h.lk && h.lk.id === 'bed') || h.c.distanceToSquared(_p) > h.R * h.R) continue; const d = h.hit(_p, 0.02, _n); if (d <= 0 || d > 0.35) continue;
        this.glance(b, a, d); return;
      }
    }
  }
  glance(b, a, d) {
    const { p, v } = this; p[a] += _n.x * d; p[a + 1] += _n.y * d; p[a + 2] += _n.z * d; b.pointVel(_p, _l);
    const vn = (v[a] - _l.x) * _n.x + (v[a + 1] - _l.y) * _n.y + (v[a + 2] - _l.z) * _n.z; if (vn < 0) { v[a] -= _n.x * vn * 1.15; v[a + 1] -= _n.y * vn * 1.15; v[a + 2] -= _n.z * vn * 1.15; v[a] += (Math.random() - 0.5) * 0.3; v[a + 2] += (Math.random() - 0.5) * 0.3; }
  }

  step(dt) {
    const { soil, water, p, v, kind, vol, mix, age } = this; this.landed *= 0.9; this.tray *= 0.9; this.splash *= 0.93;
    this.reach();
    for (let i = this.count - 1; i >= 0; i--) {
      const a = i * 3, b = i * 4, wet = kind[i] === WATER;
      const sp = Math.hypot(v[a], v[a + 1], v[a + 2]), drag = 1 - Math.min(0.5, dt * sp * (wet ? 0.05 : 0.012));
      const oy = p[a + 1];
      v[a] *= drag; v[a + 1] = v[a + 1] * drag - 9.81 * dt; v[a + 2] *= drag;
      p[a] += v[a] * dt; p[a + 1] += v[a + 1] * dt; p[a + 2] += v[a + 2] * dt; age[i] += dt;
      if (this.near.length && age[i] < 6) this.deflect(i, a);
      const x = p[a], y = p[a + 1], z = p[a + 2];
      let gone = false;
      for (const c of this.containers) {
        const dx = x - c.center.x, dy = y - c.center.y, dz = z - c.center.z;
        if (dx * dx + dy * dy + dz * dz > c.radius * c.radius) continue;
        _l.set(x, y, z).applyMatrix4(c.inv);
        if (!c.contains(_l)) continue;
        const s = c.surface(_l.x, _l.z); if (_l.y > s + 0.02 || _l.y < s - 0.6) continue;
        _n.set(0, 1, 0).transformDirection(c.mat);
        if (_n.y < 0.15 || (v[a] - c.vel.x) * _n.x + (v[a + 1] - c.vel.y) * _n.y + (v[a + 2] - c.vel.z) * _n.z > 0.1) continue;
        if (wet) c.water += vol[i]; else { this.tray += vol[i]; this.trayG += (mix[b + 2] - this.trayG) * 0.05; this.trayFill = c.vol / c.capacity * 2; c.add(_l.x, _l.z, vol[i], mix[b], mix[b + 1], mix[b + 2], mix[b + 3]); }
        gone = true; break;
      }
      if (!gone) {
        const q = soil.idx(x, z);
        if (q < 0) gone = y < -6 || age[i] > 6;
        else {
          const g = soil.heightAt(x, z), w = water.W[q];
          if (w > 0.05 && y < g + w) {         // into the water
            if (wet) { water.add(q, vol[i]); gone = true; }
            else {
              if (oy >= g + w - 0.02 && sp > 1.5) { if (Math.random() < 0.3) this.burst(q, x, z, 1, sp * 0.35); else water.foam[q] += 0.01; }
              v[a] *= 0.9; v[a + 2] *= 0.9; if (v[a + 1] < -1.1) v[a + 1] += (-1.1 - v[a + 1]) * 0.35;
              mix[b + 3] = 1; water.S[q] += vol[i] * 0.12 * dt / 0.04;  // clouding
            }
          }
          if (!gone && y < g) {
            if (wet) { if (sp > 3 && Math.random() < 0.25) this.puff(x, g + 0.05, z, v[a] * 0.1, 0.5, v[a + 2] * 0.1, 0.1, 0.5, 0.4, 0.9, 0.94, 0.97, 0.12); this.settle(WATER, x, z, vol[i]); gone = true; }
            else {
              soil.normalAt(x, z, _n); const vn = v[a] * _n.x + v[a + 1] * _n.y + v[a + 2] * _n.z;
              p[a + 1] = g + 0.005;
              const rough = 0.45 + 0.2 * mix[b + 2], bounce = vn < 0 ? -vn * (1.08 + 0.12 * mix[b + 2]) : 0;
              v[a] = (v[a] + _n.x * bounce) * rough; v[a + 1] = (v[a + 1] + _n.y * bounce) * rough; v[a + 2] = (v[a + 2] + _n.z * bounce) * rough;
              if (Math.hypot(v[a], v[a + 1], v[a + 2]) < 0.8 || age[i] > 4) { this.settle(SOIL, x, z, vol[i], mix[b], mix[b + 1], mix[b + 2], mix[b + 3]); gone = true; }
            }
          }
        }
      }
      if (gone) this.kill(i);
    }
    this.flying = this.count;
    for (const q of this.puffs) if (q.life > 0) {
      q.life -= dt; q.x += (q.vx + 0.5) * dt; q.y += q.vy * dt; q.z += (q.vz + 0.15) * dt; const d = 1 - dt * 1.1; q.vx *= d; q.vy *= d; q.vz *= d; q.s += q.gs * dt;
    }
    for (const i of water.falls) if (Math.random() < 0.18) {
      const x = (i % N + 0.5) * 0.2 - 51.2, z = ((i / N | 0) + 0.5) * 0.2 - 51.2; water.vel(i, _l);
      this.spawn(WATER, x, soil.H[i] + water.W[i] + 0.03, z, _l.x * 0.8 + (Math.random() - 0.5), 0.6 + Math.random() * 1.2, _l.z * 0.8 + (Math.random() - 0.5), water.take(i, 0.002));
    }
  }
  kill(i) {
    const l = --this.count; if (i === l) return;
    this.kind[i] = this.kind[l]; this.vol[i] = this.vol[l]; this.age[i] = this.age[l]; this.seed[i] = this.seed[l]; this.size[i] = this.size[l];
    for (let k = 0; k < 3; k++) { this.p[i * 3 + k] = this.p[l * 3 + k]; this.v[i * 3 + k] = this.v[l * 3 + k]; }
    for (let k = 0; k < 4; k++) this.mix[i * 4 + k] = this.mix[l * 4 + k];
  }
  volume(kind) { let v = 0; for (let i = 0; i < this.count; i++) if (this.kind[i] === kind) v += this.vol[i]; return v; }
}
export { MAX as MAX_GRAINS, PUFFS, SOIL, WATER, clamp };
