// Rigid bodies: compound-sphere shapes, full inertia tensors, sequential-impulse
// contacts with Coulomb friction, buoyancy and drag from the simulated water, and
// two-way contact with the deformable ground.
import { Vector3, Quaternion, Matrix3, Matrix4 } from '../vendor/three.module.min.js';
import { CELL } from './soil.js';

const v1 = new Vector3(), v2 = new Vector3(), v3 = new Vector3(), n = new Vector3(), q1 = new Quaternion(), m3 = new Matrix3(), fl = { x: 0, z: 0 };
const G = 9.81;

export class Body {
  // spheres: { p:Vector3 (relative to centre of mass), r, ground=true }
  constructor(o) {
    this.pos = o.pos.clone(); this.quat = (o.quat || new Quaternion()).clone(); this.vel = new Vector3(); this.ang = new Vector3();
    this.mass = o.mass; this.im = 1 / o.mass; this.spheres = o.spheres || []; this.mu = o.mu ?? 0.7; this.roll = o.roll ?? 0.02;
    this.I = new Matrix3(); this.iIl = new Matrix3(); this.iI = new Matrix3(); this.R = new Matrix3(); this.force = new Vector3(); this.torque = new Vector3();
    if (o.inertia) this.setInertia(o.inertia.x, o.inertia.y, o.inertia.z);
    this.solid = o.solid ?? 1;                // fraction of the sphere volume that displaces water
    this.radius = 0; for (const s of this.spheres) this.radius = Math.max(this.radius, s.p.length() + s.r);
    this.sleep = 0; this.type = o.type || ''; this.machine = null; this.wetness = 0; this.contacts = 0; this.update();
  }
  setInertia(x, y, z) { this.I.set(x, 0, 0, 0, y, 0, 0, 0, z); this.iIl.copy(this.I).invert(); }
  update() {
    const m = new Matrix4().makeRotationFromQuaternion(this.quat); this.R.setFromMatrix4(m);
    m3.copy(this.R).transpose(); this.iI.copy(this.R).multiply(this.iIl).multiply(m3);
    for (const s of this.spheres) { if (!s.w) { s.w = new Vector3(); s.v = new Vector3(); } s.w.copy(s.p).applyMatrix3(this.R).add(this.pos); }
  }
  pointVel(p, out) { v3.subVectors(p, this.pos); return out.crossVectors(this.ang, v3).add(this.vel); }
  applyForce(f, p) { this.force.add(f); v3.subVectors(p, this.pos); this.torque.add(v2.crossVectors(v3, f)); }
  impulse(j, p) { this.vel.addScaledVector(j, this.im); v3.subVectors(p, this.pos); this.ang.add(v2.crossVectors(v3, j).applyMatrix3(this.iI)); }
  invEff(p, d) { v3.subVectors(p, this.pos); v2.crossVectors(v3, d); v1.copy(v2).applyMatrix3(this.iI); return this.im + v1.dot(v2); }
}

export class World {
  constructor(soil, water, grains) { this.soil = soil; this.water = water; this.grains = grains; this.bodies = []; this.con = []; this.pool = []; this.hits = 0; }
  add(b) { this.bodies.push(b); return b; }
  contact(a, b, p, nrm, depth, mu, soft = 1) {
    const c = this.pool.pop() || { p: new Vector3(), n: new Vector3(), t: new Vector3(), u: new Vector3(), rv: new Vector3() };
    c.a = a; c.b = b; c.p.copy(p); c.n.copy(nrm); c.depth = depth; c.mu = mu; c.jn = c.jt = c.ju = 0; c.soft = soft; c.rv.set(0, 0, 0); this.con.push(c); return c;
  }
  step(dt) {
    const { soil, water, bodies, grains } = this;
    for (const c of this.con) this.pool.push(c); this.con.length = 0;
    for (const b of bodies) {
      b.contacts = 0;
      if (b.sleep > 60 && !b.machine) { this.checkWake(b); if (b.sleep > 60) continue; }
      b.vel.addScaledVector(b.force, dt * b.im); b.vel.y -= G * dt;
      b.ang.add(v1.copy(b.torque).multiplyScalar(dt).applyMatrix3(b.iI));
      b.force.set(0, 0, 0); b.torque.set(0, 0, 0);
      this.fluid(b, dt); this.ground(b);
    }
    this.pairs();
    this.solve(dt);
    for (const b of bodies) {
      if (b.sleep > 60 && !b.machine) continue;
      const sp = b.vel.length(); if (sp > 45) b.vel.multiplyScalar(45 / sp); const lim = b.ang.length(); if (lim > 14) b.ang.multiplyScalar(14 / lim);
      b.pos.addScaledVector(b.vel, dt);
      q1.set(b.ang.x * dt / 2, b.ang.y * dt / 2, b.ang.z * dt / 2, 0).multiply(b.quat); b.quat.x += q1.x; b.quat.y += q1.y; b.quat.z += q1.z; b.quat.w += q1.w; b.quat.normalize();
      b.ang.multiplyScalar(1 - 0.15 * dt);
      if (!b.machine) {
        const e = b.vel.lengthSq() + b.ang.lengthSq() * 0.3;
        b.sleep = e < 0.006 && b.contacts > 0 && b.wetness === 0 ? b.sleep + 1 : 0;
        if (b.sleep > 60) { b.vel.set(0, 0, 0); b.ang.set(0, 0, 0); b.restH = soil.heightAt(b.pos.x, b.pos.z); }
        for (const k of ['x', 'z']) if (Math.abs(b.pos[k]) > 50) { b.pos[k] = Math.sign(b.pos[k]) * 50; b.vel[k] *= -0.3; }
      }
      b.update();
    }
  }
  checkWake(b) { const i = this.soil.idx(b.pos.x, b.pos.z); if (i >= 0 && (Math.abs(this.soil.heightAt(b.pos.x, b.pos.z) - b.restH) > 0.03 || (this.water.W[i] > 0.12 && b.wetness === 0 && !b.drowned))) { b.sleep = 0; } }

  fluid(b, dt) {                               // Archimedes per sphere, quadratic drag to the local current
    const { water, soil, grains } = this; let wet = 0;
    for (const s of b.spheres) {
      if (s.dry) continue;
      const i = soil.idx(s.w.x, s.w.z); if (i < 0) continue;
      const w = water.W[i]; if (w < 0.02) { s.in = 0; continue; }
      const lv = soil.H[i] + w, d = lv - (s.w.y - s.r); if (d <= 0) { s.in = 0; continue; }
      const h = Math.min(d, 2 * s.r), vol = Math.PI * h * h * (s.r - h / 3) * b.solid * (s.vol ?? 1); wet++;
      b.pointVel(s.w, s.v); water.vel(i, fl);
      const rx = fl.x - s.v.x, ry = -s.v.y, rz = fl.z - s.v.z, sp = Math.hypot(rx, ry, rz), area = Math.PI * s.r * s.r * (h / (2 * s.r));
      const k = Math.min(500 * 0.9 * area * sp + 120 * area, b.mass * 0.25 / dt / Math.max(1, b.spheres.length * 0.4));
      n.set(rx * k * dt, (1000 * G * vol + ry * k) * dt, rz * k * dt); b.impulse(n, s.w);
      water.push(i, s.v.x, s.v.z, 0.08 * Math.min(1, area / CELL));
      water.displace(i, Math.min(h, w) * Math.min(1, area * 0.8 / CELL) * 0.5);
      if (!s.in && Math.hypot(s.v.x, s.v.y, s.v.z) > 1.1 && s.r > 0.07) { grains.burst(i, s.w.x, s.w.z, 5, Math.min(4, 0.9 * sp), s.v.x, s.v.z); }
      else if (h < 2 * s.r && sp > 1.4 && Math.random() < 0.12) grains.burst(i, s.w.x, s.w.z, 1, sp * 0.7, s.v.x, s.v.z);
      s.in = 1;
    }
    if (wet) b.sleep = Math.min(b.sleep, 30);
    b.drowned = wet > 0; b.wetness = wet;
  }
  ground(b) {
    const soil = this.soil;
    for (const s of b.spheres) {
      if (s.ground === false) continue;
      const g = soil.heightAt(s.w.x, s.w.z); if (s.w.y - s.r > g + 0.05) continue;
      soil.normalAt(s.w.x, s.w.z, n); const d = s.r - (s.w.y - g) * n.y; if (d <= 0) continue;
      b.contacts++;
      const i = soil.idx(s.w.x, s.w.z); if (i < 0) continue;
      b.pointVel(s.w, s.v); const vn = s.v.dot(n);
      // Heavy, fast impacts dent loose soil.
      if (vn < -1.2 && soil.L[i] > 0.02) { const a = Math.min(soil.L[i] * 0.3, -vn * 0.004 * Math.min(4, b.mass / 300)); soil.compact(i, a); soil.touch(i); }
      if (vn < -1.5 && soil.M[i] < 0.35 && Math.random() < 0.3) this.grains.dust(s.w.x, g, s.w.z, 0.8, soil.E[i], soil.K[i]);
      if (vn < -1) this.hits += -vn * Math.min(1, b.mass / 800);
      v1.copy(s.w).addScaledVector(n, -s.r); this.contact(b, null, v1, n, d, b.mu, 0.6);
    }
  }
  pairs() {
    const B = this.bodies;
    for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) {
      const a = B[i], b = B[j]; if (a.sleep > 60 && b.sleep > 60) continue;
      const R = a.radius + b.radius; if (a.pos.distanceToSquared(b.pos) > R * R) continue;
      for (const s of a.spheres) {
        if (s.w.distanceToSquared(b.pos) > (s.r + b.radius) ** 2) continue;
        for (const t of b.spheres) {
          const r = s.r + t.r, d2 = s.w.distanceToSquared(t.w); if (d2 >= r * r || d2 < 1e-9) continue;
          const d = Math.sqrt(d2); n.subVectors(s.w, t.w).divideScalar(d); v1.copy(t.w).addScaledVector(n, t.r - (r - d) / 2);
          const c = this.contact(a, b, v1, n, r - d, 0.55, 0.5);
          if (s.mv) c.rv.add(s.mv); if (t.mv) c.rv.sub(t.mv); // extra velocity of driven parts such as buckets
          a.contacts++; b.contacts++; a.sleep = Math.min(a.sleep, 20); b.sleep = Math.min(b.sleep, 20);
        }
      }
    }
  }
  solve(dt) {
    const con = this.con;
    for (const c of con) {
      c.t.set(1, 0, 0); if (Math.abs(c.n.x) > 0.7) c.t.set(0, 0, 1);
      c.t.addScaledVector(c.n, -c.t.dot(c.n)).normalize(); c.u.crossVectors(c.n, c.t);
      const K = d => 1 / (c.a.invEff(c.p, d) + (c.b ? c.b.invEff(c.p, d) : 0));
      c.kn = K(c.n); c.kt = K(c.t); c.ku = K(c.u);
      this.rel(c); const vn = this.r.dot(c.n);
      c.bias = Math.min(2.5, 0.18 / dt * Math.max(0, c.depth - 0.008)) + (vn < -1.2 ? -vn * 0.12 : 0);
    }
    for (let it = 0; it < 8; it++) for (const c of con) {
      this.rel(c); let j = (c.bias - this.r.dot(c.n)) * c.kn; const o = c.jn; c.jn = Math.max(0, o + j); this.apply(c, c.n, c.jn - o);
      const m = c.mu * c.jn;
      this.rel(c); j = -this.r.dot(c.t) * c.kt; let p = c.jt; c.jt = Math.max(-m, Math.min(m, p + j)); this.apply(c, c.t, c.jt - p);
      this.rel(c); j = -this.r.dot(c.u) * c.ku; p = c.ju; c.ju = Math.max(-m, Math.min(m, p + j)); this.apply(c, c.u, c.ju - p);
    }
    for (const c of con) if (!c.b) c.a.ang.multiplyScalar(1 - Math.min(0.2, c.a.roll)); // rolling resistance
  }
  r = new Vector3();
  rel(c) { c.a.pointVel(c.p, this.r); if (c.b) { c.b.pointVel(c.p, v1); this.r.sub(v1); } this.r.add(c.rv); }
  apply(c, d, j) { n.copy(d).multiplyScalar(j); c.a.impulse(n, c.p); if (c.b) { n.negate(); c.b.impulse(n, c.p); } }
}
