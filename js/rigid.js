// Rigid bodies built from spheres and solid shapes, solved with sequential impulses.
// Used for loose objects (rocks, logs, barrels), for the machines and for the site.
// Overlap is corrected with separate pseudo-velocities, so it never adds energy.
import { Vector3, Quaternion, Matrix3, Matrix4 } from '../vendor/three.module.min.js';
import { CELL, DX, HALF, RHO } from './soil.js';
import { BOX } from './shapes.js';

const v1 = new Vector3(), v2 = new Vector3(), v3 = new Vector3(), n = new Vector3(), q1 = new Quaternion(), m3 = new Matrix3(), fl = new Vector3(), rl = new Vector3(), pa = new Vector3(), pb = new Vector3();
const G = 9.81;
// What things are made of. Friction and bounce depend on the pair that touches.
export const MAT = { rock: 'stone', log: 'wood', crate: 'wood', barrel: 'drum', cone: 'rubber' };
const FRICTION = { 'steel steel': 0.35, 'steel stone': 0.45, 'steel wood': 0.4, 'drum steel': 0.35, 'drum drum': 0.35, 'drum stone': 0.45, 'drum wood': 0.4, 'stone stone': 0.62, 'stone wood': 0.55, 'wood wood': 0.5, 'rubber *': 0.75, 'tyre *': 0.7 };
const BOUNCE = { stone: 0.32, steel: 0.22, drum: 0.3, wood: 0.24, rubber: 0.4, tyre: 0.35 };
const PAIR = new Map(), pair = (a, b) => { const k = a < b ? a + ' ' + b : b + ' ' + a; let v = PAIR.get(k); if (!v) { const soft = [a, b].find(m => m === 'tyre' || m === 'rubber'); PAIR.set(k, v = { mu: FRICTION[k] ?? (soft ? FRICTION[soft + ' *'] : 0.5), e: soft ? BOUNCE[soft] : Math.sqrt((BOUNCE[a] || 0.2) * (BOUNCE[b] || 0.2)) }); } return v; };
export const FENCE = 52.2;

export class Body {
  // spheres: { p:Vector3 (relative to centre of mass), r, ground=true }; shapes: Shape[] placed in the body frame
  constructor(o) {
    this.pos = o.pos.clone(); this.quat = (o.quat || new Quaternion()).clone(); this.vel = new Vector3(); this.ang = new Vector3(); this.pv = new Vector3(); this.pw = new Vector3();
    this.mass = o.mass; this.fixed = !!o.fixed; this.im = this.fixed ? 0 : 1 / o.mass; this.spheres = o.spheres || []; this.shapes = o.shapes || []; this.mu = o.mu ?? 0.7; this.roll = o.roll ?? 0.02;
    this.I = new Matrix3(); this.iIl = new Matrix3(); this.iI = new Matrix3(); this.R = new Matrix3(); this.force = new Vector3(); this.torque = new Vector3();
    if (this.fixed) this.iIl.set(0, 0, 0, 0, 0, 0, 0, 0, 0); else if (o.inertia) this.setInertia(o.inertia.x, o.inertia.y, o.inertia.z);
    this.solid = o.solid ?? 1;                // fraction of the sphere volume that displaces water
    this.radius = 0; for (const s of this.spheres) this.radius = Math.max(this.radius, s.p.length() + s.r);
    this.kind = o.kind || null; this.frame = new Matrix4(); this.sleep = 0; this.type = o.type || ''; this.machine = null; this.wetness = 0; this.contacts = 0; this.sand = 0; this.bed = null; this.update();
    for (const s of this.shapes) this.radius = Math.max(this.radius, s.c.distanceTo(this.pos) + s.R);
    // Size in plan, half height and footprint, for lying in soil
    this.span = o.span ?? this.radius; this.tall = o.tall ?? this.radius * 0.8; this.flat = Math.PI * this.span * this.span * 0.6;
  }
  get mat() { return MAT[this.kind] || 'steel'; }
  setInertia(x, y, z) { this.I.set(x, 0, 0, 0, y, 0, 0, 0, z); this.iIl.copy(this.I).invert(); }
  update() {
    this.frame.makeRotationFromQuaternion(this.quat); this.R.setFromMatrix4(this.frame);
    m3.copy(this.R).transpose(); this.iI.copy(this.R).multiply(this.iIl).multiply(m3);
    for (const s of this.spheres) { if (!s.w) { s.w = new Vector3(); s.v = new Vector3(); } s.w.copy(s.p).applyMatrix3(this.R).add(this.pos); }
    if (!this.machine) { this.frame.setPosition(this.pos); for (const s of this.shapes) s.place(this.frame); }
  }
  // Lowest point of the object above x, z
  under(x, z) {
    let y = 1e9; const R = this.radius; if ((x - this.pos.x) ** 2 + (z - this.pos.z) ** 2 > R * R) return y;
    for (const s of this.spheres) { if (s.ground === false) continue; const q = s.r * s.r - (x - s.w.x) ** 2 - (z - s.w.z) ** 2; if (q > 0) y = Math.min(y, s.w.y - Math.sqrt(q)); }
    for (const s of this.shapes) {
      const e = s.mat.elements, c = s.c; if (s.type !== BOX && Math.abs(e[9]) < 0.6) { // a cylinder on its side
        const l = Math.hypot(e[8], e[10]), ux = e[8] / l, uz = e[10] / l, a = (x - c.x) * ux + (z - c.z) * uz, o = Math.abs((x - c.x) * uz - (z - c.z) * ux); if (Math.abs(a) < s.h[2] * l && o < s.h[0]) y = Math.min(y, c.y + a * e[9] / l - Math.sqrt(s.h[0] ** 2 - o * o));
      } else { pa.set(x, c.y - 20, z); const t = s.ray(pa, 0, pb.set(0, 1, 0)); if (t < 1e8 && (s.type === BOX || Math.hypot(x - c.x, z - c.z) < s.h[0])) y = Math.min(y, pa.y + t); }
    }
    return y;
  }
  pointVel(p, out) { v3.subVectors(p, this.pos); return out.crossVectors(this.ang, v3).add(this.vel); }
  applyForce(f, p) { this.force.add(f); v3.subVectors(p, this.pos); this.torque.add(v2.crossVectors(v3, f)); }
  impulse(j, p) { this.vel.addScaledVector(j, this.im); v3.subVectors(p, this.pos); this.ang.add(v2.crossVectors(v3, j).applyMatrix3(this.iI)); }
  push(j, p) { this.pv.addScaledVector(j, this.im); v3.subVectors(p, this.pos); this.pw.add(v2.crossVectors(v3, j).applyMatrix3(this.iI)); }
  invEff(p, d) { v3.subVectors(p, this.pos); v2.crossVectors(v3, d); v1.copy(v2).applyMatrix3(this.iI); return this.im + v1.dot(v2); }
}

export class World {
  constructor(soil, water, grains) { this.soil = soil; this.water = water; this.grains = grains; this.bodies = []; this.con = []; this.pool = []; this.hits = []; this.rubs = {}; this.rolls = {}; this.ticks = 0; this.cand = []; }
  add(b) { this.bodies.push(b); return b; }
  // n points from b to a. sa / sb: the machine shapes involved, whose links may be moving.
  contact(a, b, p, nrm, depth, mu, sa = null, sb = null, ma = null, mb = null) {
    const c = this.pool.pop() || { p: new Vector3(), n: new Vector3(), t: new Vector3(), u: new Vector3(), rv: new Vector3() };
    c.a = a; c.b = b; c.p.copy(p); c.n.copy(nrm); c.depth = depth; c.max = 1e9; c.ma = ma || a.mat; c.mb = mb || (b ? b.mat : 'earth'); c.e = 0.1; if (mu === undefined) { const q = pair(c.ma, c.mb); mu = q.mu; c.e = q.e; } c.mu = mu; c.jn = c.jt = c.ju = c.jp = 0; c.rv.set(0, 0, 0); c.sa = sa; c.sb = sb;
    if (sa && a.machine) c.rv.add(a.machine.linkVel(sa, p, rl)); if (sb && b.machine) c.rv.sub(b.machine.linkVel(sb, p, rl));
    this.con.push(c); return c;
  }
  step(dt) {
    const { soil, bodies } = this; this.ticks++;
    for (const c of this.con) this.pool.push(c); this.con.length = 0;
    for (const b of bodies) {
      b.contacts = 0; if (b.fixed) continue;
      if (b.machine) { if (b.machine.asleep) continue; } else if (b.sleep > 60) { this.checkWake(b); if (b.sleep > 60) continue; }
      b.vel.addScaledVector(b.force, dt * b.im); b.vel.y -= G * dt;
      b.ang.add(v1.copy(b.torque).multiplyScalar(dt).applyMatrix3(b.iI));
      b.force.set(0, 0, 0); b.torque.set(0, 0, 0);
      this.fluid(b, dt); if (!b.machine) { this.ground(b, dt); this.onLoad(b); this.roll(b, dt); }
    }
    this.pairs();
    this.solve(dt);
    for (const b of bodies) {
      if (b.fixed || (b.machine ? b.machine.asleep : b.sleep > 60)) { b.pv.set(0, 0, 0); b.pw.set(0, 0, 0); b.vel.set(0, 0, 0); b.ang.set(0, 0, 0); continue; }
      const sp = b.vel.length(); if (sp > 45) b.vel.multiplyScalar(45 / sp); const lim = b.ang.length(); if (lim > 14) b.ang.multiplyScalar(14 / lim);
      b.pos.addScaledVector(b.vel, dt).addScaledVector(b.pv, dt); v1.copy(b.ang).add(b.pw); b.pv.set(0, 0, 0); b.pw.set(0, 0, 0);
      q1.set(v1.x * dt / 2, v1.y * dt / 2, v1.z * dt / 2, 0).multiply(b.quat); b.quat.x += q1.x; b.quat.y += q1.y; b.quat.z += q1.z; b.quat.w += q1.w; b.quat.normalize();
      b.ang.multiplyScalar(1 - 0.15 * dt);
      if (!b.machine) {
        const e = b.vel.lengthSq() + b.ang.lengthSq() * 0.3;
        b.sleep = e < 0.006 && b.contacts > 0 && b.wetness === 0 ? b.sleep + 1 : 0;
        if (b.sleep > 60) { b.vel.set(0, 0, 0); b.ang.set(0, 0, 0); b.restH = soil.heightAt(b.pos.x, b.pos.z); }
        for (const k of ['x', 'z']) if (Math.abs(b.pos[k]) > 50) { b.pos[k] = Math.sign(b.pos[k]) * 50; b.vel[k] *= -0.3; }
      }
      b.update(); if (b.sand && !b.machine) this.displace(b);
    }
  }
  // Blows and scrapes since the last frame, for the sound: where, how fast, how heavy and between which materials.
  // Blows of one body in the same moment count as one.
  hit(p, v, m, a, b, body) {
    const H = this.hits, e = v * v * m; for (const h of H) if (h.body === body && (h.b === b || h.v > v * 3)) { if (e > h.e) { h.e = e; h.v = v; h.m = m; h.a = a; h.b = b; h.x = p.x; h.y = p.y; h.z = p.z; } return; }
    if (H.length < 24) H.push({ body, v, m, e, a, b, x: p.x, y: p.y, z: p.z });
  }
  // Rolling: the noise of the lumps and rims that hit the ground in turn
  roll(b, dt) {
    const v = b.vel.length(); if (b.machine || b.type === 'site' || !b.contacts || v < 0.35 || b.ang.length() * b.span < 0.4 * v) return; const E = this.soil.roar.ear, w = b.mass * v ** 3 / Math.max(0.2, b.span) / (E ? 1 + ((E.x - b.pos.x) ** 2 + (E.z - b.pos.z) ** 2) / 300 : 1), r = this.rolls[b.mat] || (this.rolls[b.mat] = { w: 0, v: 0, m: 0, spin: 0, x: 0, y: 0, z: 0 }); if (w > r.w) Object.assign(r, { w, v, m: b.mass, spin: b.ang.length(), x: b.pos.x, y: b.pos.y, z: b.pos.z });
  }
  rub(p, w, v, a, b) { const k = a < b ? a + ' ' + b : b + ' ' + a, r = this.rubs[k] || (this.rubs[k] = { w: 0, v: 0, x: 0, y: 0, z: 0 }); r.w += w; if (w >= r.w * 0.3) { r.v = v; r.x = p.x; r.y = p.y; r.z = p.z; } }
  checkWake(b) { const i = this.soil.idx(b.pos.x, b.pos.z); if (i >= 0 && (Math.abs(this.soil.heightAt(b.pos.x, b.pos.z) - b.restH) > 0.03 || (this.water.W[i] > 0.12 && b.wetness === 0 && !b.drowned))) { b.sleep = 0; } }

  // Archimedes per sphere (or per upright block of section `col`, for boxes), quadratic drag to the local current
  fluid(b, dt) {
    const { water, soil, grains } = this; let wet = 0;
    for (const s of b.spheres) {
      if (s.dry) continue;
      const i = soil.idx(s.w.x, s.w.z); if (i < 0) continue;
      const w = water.W[i]; if (w < 0.02) { s.in = 0; continue; }
      const lv = soil.H[i] + w, d = lv - (s.w.y - s.r); if (d <= 0) { s.in = 0; continue; }
      const h = Math.min(d, 2 * s.r), vol = s.col ? s.col * h : Math.PI * h * h * (s.r - h / 3) * b.solid * (s.vol ?? 1); wet++;
      b.pointVel(s.w, s.v); water.vel(i, fl);
      const rx = fl.x - s.v.x, ry = -s.v.y, rz = fl.z - s.v.z, sp = Math.hypot(rx, ry, rz), area = Math.PI * s.r * s.r * (h / (2 * s.r));
      const k = Math.min(500 * 0.9 * area * sp + 120 * area, b.mass * 0.25 / dt / Math.max(1, b.spheres.length * 0.4));
      n.set(rx * k * dt, (1000 * G * vol + ry * k) * dt, rz * k * dt); b.impulse(n, s.w);
      water.push(i, s.v.x, s.v.z, rx * k * dt, rz * k * dt);
      water.displace(i, Math.min(h, w) * Math.min(1, area * 0.8 / CELL) * 0.25);
      if (!s.in && Math.hypot(s.v.x, s.v.y, s.v.z) > 1.1 && s.r > 0.07) { this.hit(s.w, Math.hypot(s.v.x, s.v.y, s.v.z), b.mass, b.mat, 'water', b); grains.burst(i, s.w.x, s.w.z, 5, Math.min(4, 0.9 * sp), s.v.x, s.v.z); }
      else if (h < 2 * s.r && sp > 1.4 && Math.random() < 0.12) grains.burst(i, s.w.x, s.w.z, 1, sp * 0.7, s.v.x, s.v.z);
      s.in = 1;
    }
    if (wet) b.sleep = Math.min(b.sleep, 30);
    b.drowned = wet > 0; b.wetness = wet;
  }
  // Loose objects on soil. Firm ground is rigid. Loose soil carries only so much per square metre, more the deeper
  // something has sunk in, so a heavy or fast object digs itself a hole and stops where the soil can hold it.
  ground(b, dt) {
    const soil = this.soil; b.sand = 0; b.bed = null;
    for (const s of b.spheres) {
      if (s.ground === false) continue;
      const x = s.w.x, z = s.w.z, g = soil.heightAt(x, z), low = s.w.y - s.r; if (low > g + 0.05) continue;
      const i = soil.idx(x, z); if (i < 0) continue; const firm = soil.L[i] > 0.008 ? Math.min(g, soil.firmAt(x, z)) : g;
      soil.normalAt(x, z, n); const d = s.r - (s.w.y - firm) * n.y;
      if (d > 0) {
        b.contacts++; b.pointVel(s.w, s.v); const vn = s.v.dot(n);
        // Heavy, fast impacts dent the ground.
        if (vn < -1.2 && soil.L[i] > 0.02) { const a = Math.min(soil.L[i] * 0.3, -vn * 0.004 * Math.min(4, b.mass / 300)); soil.compact(i, a); soil.touch(i); }
        if (vn < -1.5 && soil.M[i] < 0.35 && Math.random() < 0.3) this.grains.dust(x, g, z, 0.8, soil.E[i], soil.K[i]);
        if (vn < -0.7) this.hit(s.w, -vn, b.mass, b.mat, soil.L[i] > 0.03 ? 'sand' : 'earth', b);
        v1.copy(s.w).addScaledVector(n, -s.r); soil.drift(i, this.contact(b, null, v1, n, Math.min(d, 0.25), b.mu).rv);
      } else if (low < g) {
        const B = b.bed || (b.bed = this.bed(b)), sunk = Math.max(0, B.h + B.x * (x - b.pos.x) + B.z * (z - b.pos.z) - low), t = Math.min(s.r, Math.max(0.03, sunk)), A = s.foot || Math.PI * t * (2 * s.r - t) * (s.wide || 1), M = soil.M[i];
        b.contacts++; b.sand++; b.pointVel(s.w, s.v); soil.bear(i, b.mass / b.spheres.length / (A * RHO)); soil.drift(i, s.v, 2 * sunk); const vn = s.v.dot(n), vh = Math.hypot(s.v.x, s.v.z), soft = M > 0.75 ? 1 - (M - 0.75) * 2.8 : 1;
        v1.copy(s.w); v1.y -= s.r; const c = this.contact(b, null, v1, n, 0, b.mu); soil.drift(i, c.rv, 2 * sunk); c.max = A * ((2.5e4 * (1 - 0.85 * Math.min(1, vh * 3)) + 3.5e5 * sunk) * soft + (vn < 0 ? RHO * vn * vn : 0)) * dt;
        // (sliding shears the surface, which then carries less). Soil in front has to be ploughed out of the way.
        if (vh > 0.02) { const w = s.foot ? Math.sqrt(s.foot) : 2 * Math.sqrt(t * (2 * s.r - t)), F = Math.min((6.4e4 * sunk * sunk * w + RHO * w * t * vh * vh) * dt, 0.3 * b.mass * vh / b.spheres.length); fl.set(-s.v.x / vh * F, 0, -s.v.z / vh * F); b.impulse(fl, s.w); }
        if (vn < -1) this.hit(s.w, -vn, b.mass, b.mat, 'sand', b); if (vn < -2.2) { this.kick(i, x, z, -vn, A); }
      }
    }
    // Under a heap, the soil on top holds it down.
    if (b.bed) { const over = b.bed.h - b.pos.y - b.tall; if (over > 0) { b.force.y -= Math.min(over, 2) * RHO * G * b.flat; b.vel.multiplyScalar(1 - Math.min(0.5, 3 * dt)); } }
  }
  // The soil surface around an object: a plane through eight points just outside it.
  bed(b) {
    const r = b.span + 0.25; let h = 0, x = 0, z = 0; for (let k = 0; k < 8; k++) { const c = Math.cos(k * 0.7854), s = Math.sin(k * 0.7854), y = this.soil.heightAt(b.pos.x + c * r, b.pos.z + s * r); h += y / 8; x += y * c / 4 / r; z += y * s / 4 / r; }
    return { h, x, z };
  }
  // Sand thrown up by something landing in it
  kick(i, x, z, v, A) {
    const { soil, grains } = this; if (soil.L[i] < 0.04) return; const m = Math.min(8, 2 + v | 0), t = soil.cut(i, Math.min(soil.L[i] * 0.3, 0.0006 * v * v, 0.03)), r = Math.sqrt(A);
    for (let q = 0; q < m; q++) { const a = Math.random() * 6.283, o = v * (0.12 + 0.22 * Math.random()); grains.spawn(1, x + Math.cos(a) * r, soil.H[i] + 0.05, z + Math.sin(a) * r, Math.cos(a) * o, o * (0.8 + 0.6 * Math.random()), Math.sin(a) * o, t.v / m, t.e, t.k, t.g, t.m); }
    if (t.m < 0.35) grains.dust(x, soil.H[i], z, 0.9, t.e, t.k);
  }
  // An object takes up room in loose soil. What it pushes aside goes to a rim around it, most of it ahead if it is moving.
  displace(b) {
    const soil = this.soil, R = b.span + 0.1, B = b.bed; if (!B || B.h > b.pos.y + b.tall) return; // covered: the soil closes over it
    const x0 = Math.floor((b.pos.x - R + HALF) / DX), x1 = Math.floor((b.pos.x + R + HALF) / DX), z0 = Math.floor((b.pos.z - R + HALF) / DX), z1 = Math.floor((b.pos.z + R + HALF) / DX), vh = Math.hypot(b.vel.x, b.vel.z), k = Math.min(1.5, vh * 2) / (vh + 1e-6);
    for (let j = z0; j <= z1; j++) for (let q = x0; q <= x1; q++) {
      const x = (q + 0.5) * DX - HALF, z = (j + 0.5) * DX - HALF, i = soil.idx(x, z); if (i < 0) continue; const a = Math.min(soil.L[i], soil.H[i] - b.under(x, z) - 0.004); if (a < 0.002) continue;
      let dx = x - b.pos.x, dz = z - b.pos.z; const o = Math.hypot(dx, dz), w = 1 / (o + 0.05); dx = dx * w + b.vel.x * k; dz = dz * w + b.vel.z * k; const l = Math.hypot(dx, dz) || 1, t = soil.cut(i, a);
      soil.shed(x, z, dx / l, dz / l, t.v, t.e, t.k, t.g, t.m, Math.max(0.1, b.span - o) + 0.1);
    }
  }
  // Loose objects rest on the soil inside a bucket or truck body.
  onLoad(b) {
    for (const k of this.grains.containers) {
      if (k.vol < 0.02 || k.center.distanceToSquared(b.pos) > (k.radius + b.radius) ** 2) continue;
      for (const s of b.spheres) {
        v2.copy(s.w).applyMatrix4(k.inv); if (!k.contains(v2)) continue; const d = k.surface(v2.x, v2.z) - (v2.y - s.r); if (d <= 0 || d > 0.8) continue;
        n.set(0, 1, 0).transformDirection(k.mat); v1.copy(s.w).addScaledVector(n, -s.r); b.contacts++; b.sleep = Math.min(b.sleep, 20); this.contact(b, k.link.machine.body, v1, n, Math.min(d, 0.12), 0.8, null, { lk: k.link });
      }
    }
  }
  pairs() {
    const B = this.bodies, idle = b => b.fixed || (b.machine ? b.machine.asleep : b.sleep > 60);
    for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) {
      const a = B[i], b = B[j]; if (idle(a) && idle(b)) continue;
      const R = a.radius + b.radius; if (a.pos.distanceToSquared(b.pos) > R * R) continue;
      const before = this.con.length;
      if (a.shapes.length && b.shapes.length) this.shapeShape(a, b); else if (b.shapes.length) this.sphereShape(a, b); else if (a.shapes.length) this.sphereShape(b, a); else this.sphereSphere(a, b);
      const k = this.con.length - before; if (!k) continue; a.contacts += k; b.contacts += k;
      for (const [p, q] of [[a, b], [b, a]]) { if (p.machine) { if (p.machine.asleep && q.vel.lengthSq() + q.ang.lengthSq() > 0.004) p.machine.wake(); } else p.sleep = Math.min(p.sleep, q.machine && q.machine.asleep ? 59 : 20); }
    }
  }
  sphereSphere(a, b) {
    for (const s of a.spheres) {
      if (s.w.distanceToSquared(b.pos) > (s.r + b.radius) ** 2) continue;
      for (const t of b.spheres) {
        const r = s.r + t.r, d2 = s.w.distanceToSquared(t.w); if (d2 >= r * r || d2 < 1e-9) continue;
        const d = Math.sqrt(d2); n.subVectors(s.w, t.w).divideScalar(d); v1.copy(t.w).addScaledVector(n, t.r - (r - d) / 2); this.contact(a, b, v1, n, r - d);
      }
    }
  }
  sphereShape(a, b) {                          // spheres of a against solid shapes of b
    for (const h of b.shapes) {
      if (h.c.distanceToSquared(a.pos) > (h.R + a.radius) ** 2) continue;
      for (const s of a.spheres) { if (h.c.distanceToSquared(s.w) > (h.R + s.r) ** 2) continue; const d = h.hit(s.w, s.r, n); if (d > 0) { v1.copy(s.w).addScaledVector(n, d / 2 - s.r); this.contact(a, b, v1, n, d, undefined, null, b.machine ? h : null, null, h.wheel ? 'tyre' : null); } }
    }
  }
  shapeShape(a, b) {
    for (const s of a.shapes) {
      if (s.c.distanceToSquared(b.pos) > (s.R + b.radius) ** 2) continue;
      for (const t of b.shapes) {
        if (s.c.distanceToSquared(t.c) > (s.R + t.R) ** 2) continue;
        const C = this.cand; C.length = 0;
        for (const [p, q, sg] of [[s, t, 1], [t, s, -1]]) for (const w of p.points()) {
          if (w.distanceToSquared(q.c) > (q.R + p.pr) ** 2) continue; const d = q.hit(w, p.pr, n); if (d > 0) C.push({ p: w.clone().addScaledVector(n, d / 2 - p.pr), n: n.clone().multiplyScalar(sg), d });
        }
        if (!C.length) continue;
        // Deepest point first, then up to three more spread as far apart as possible.
        const keep = []; let k = C.reduce((x, y) => y.d > x.d ? y : x); keep.push(k);
        while (keep.length < 4 && C.length > keep.length) { let best = null, far = 0.01; for (const c of C) { let m = 1e9; for (const o of keep) m = Math.min(m, c.p.distanceToSquared(o.p)); if (m > far) { far = m; best = c; } } if (!best) break; keep.push(best); }
        for (const c of keep) this.contact(a, b, c.p, c.n, c.d, undefined, a.machine ? s : null, b.machine ? t : null, s.wheel ? 'tyre' : null, t.wheel ? 'tyre' : null);
      }
    }
  }
  solve(dt) {
    const con = this.con;
    for (const c of con) {
      c.t.set(1, 0, 0); if (Math.abs(c.n.x) > 0.7) c.t.set(0, 0, 1);
      c.t.addScaledVector(c.n, -c.t.dot(c.n)).normalize(); c.u.crossVectors(c.n, c.t);
      const K = d => 1 / Math.max(1e-9, c.a.invEff(c.p, d) + (c.b ? c.b.invEff(c.p, d) : 0));
      c.kn = K(c.n); c.kt = K(c.t); c.ku = K(c.u);
      this.rel(c); const vn = this.r.dot(c.n); c.vn = vn; c.bias = vn < -1.2 && c.max > 1e8 ? -vn * c.e : 0;
      if (c.b && vn < -0.25) { const flip = c.a.im < c.b.im; this.hit(c.p, -vn, 1 / (c.a.im + c.b.im), flip ? c.mb : c.ma, flip ? c.ma : c.mb, flip ? c.b : c.a); }
      c.fix = Math.min(1.6, 0.2 / dt * Math.max(0, c.depth - 0.006));
    }
    for (let it = 0; it < 10; it++) for (const c of con) {
      this.rel(c); let j = (c.bias - this.r.dot(c.n)) * c.kn; const o = c.jn; c.jn = Math.min(c.max, Math.max(0, o + j)); this.apply(c, c.n, c.jn - o);
      const m = c.mu * c.jn;
      this.rel(c); j = -this.r.dot(c.t) * c.kt; let p = c.jt; c.jt = Math.max(-m, Math.min(m, p + j)); this.apply(c, c.t, c.jt - p);
      this.rel(c); j = -this.r.dot(c.u) * c.ku; p = c.ju; c.ju = Math.max(-m, Math.min(m, p + j)); this.apply(c, c.u, c.ju - p);
    }
    for (let it = 0; it < 5; it++) for (const c of con) if (c.fix > 0) {
      v3.subVectors(c.p, c.a.pos); pa.crossVectors(c.a.pw, v3).add(c.a.pv); if (c.b) { v3.subVectors(c.p, c.b.pos); pb.crossVectors(c.b.pw, v3).add(c.b.pv); pa.sub(pb); }
      const o = c.jp; c.jp = Math.max(0, o + (c.fix - pa.dot(c.n)) * c.kn); n.copy(c.n).multiplyScalar(c.jp - o); c.a.push(n, c.p); if (c.b) { n.negate(); c.b.push(n, c.p); }
    }
    for (const c of con) {
      const jt = Math.abs(c.jt) + Math.abs(c.ju); if (jt > 0) { this.rel(c); const s = Math.hypot(this.r.dot(c.t), this.r.dot(c.u)); if (s > 0.04) this.rub(c.p, jt * s / dt, s, c.ma, c.mb); }
      if (!c.b) c.a.ang.multiplyScalar(1 - Math.min(0.2, c.a.roll + (c.max < 1e8 ? 0.02 : 0))); // rolling resistance
      // Hydraulic cylinders feel what their link is pressing against.
      if (c.sa || c.sb) { n.copy(c.n).multiplyScalar(c.jn / dt).addScaledVector(c.t, c.jt / dt).addScaledVector(c.u, c.ju / dt); if (c.sa) c.a.machine.lean(c.sa.lk, c.p, n); if (c.sb) { n.negate(); c.b.machine.lean(c.sb.lk, c.p, n); } }
    }
  }
  r = new Vector3();
  rel(c) { c.a.pointVel(c.p, this.r); if (c.b) { c.b.pointVel(c.p, v1); this.r.sub(v1); } this.r.add(c.rv); }
  apply(c, d, j) { n.copy(d).multiplyScalar(j); c.a.impulse(n, c.p); if (c.b) { n.negate(); c.b.impulse(n, c.p); } }
}
