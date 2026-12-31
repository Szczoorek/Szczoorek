// A heavy machine: one rigid body carrying hydraulically driven links, wheels or
// tracks, containers and cutting tools.
//
//  - Mass, centre of mass and inertia are recomputed from every link and its load,
//    so a full bucket at full reach really can tip the machine.
//  - Traction uses the Janosi-Hanamoto shear-displacement law: grip builds up with
//    slip, saturates at Coulomb friction and collapses in mud.
//  - Tools feel soil resistance. The force goes into the chassis, and cylinders
//    slow down and stall when it exceeds what they can deliver.
import { Vector3, Matrix4, Matrix3, Quaternion } from '../vendor/three.module.min.js';
import { Body, FENCE } from './rigid.js';
import { Shape } from './shapes.js';
import { DX, CELL, N } from './soil.js';
import { clamp, lerp } from './noise.js';
import { Engine } from './engine.js';

const V = () => new Vector3();
const a = V(), b = V(), c = V(), d = V(), f = V(), p = V(), up = V(), fwd = V(), lat = V(), nr = V(), t1 = V(), t2 = V(), e1 = V(), e2 = V(), e3 = V(), h1 = V(), h2 = V();
const m4 = new Matrix4(), I3 = new Matrix3(), AX = { x: new Vector3(1, 0, 0), y: new Vector3(0, 1, 0), z: new Vector3(0, 0, 1) }, ONE = new Vector3(1, 1, 1), Q = new Quaternion();
const sgn = x => x < 0 ? -1 : 1;

export class Machine {
  constructor(spec, world, x, z, yaw = 0) {
    this.spec = spec; this.world = world; this.name = spec.name; this.on = false; this.assist = true;
    this.in = {};                             // axis values -1..1 written by the player
    this.links = spec.links.map((l, i) => ({ ...l, i, parent: l.parent ?? -1, local: new Matrix4(), world: new Matrix4(), q: l.q0 ?? 0, qd: 0, load: 0, ext: 0, push: 0, prevL: new Matrix4(), comV: new Vector3(...(l.com || [0, 0, 0])) }));
    for (const l of this.links) l.machine = this;
    this.by = Object.fromEntries(this.links.map(l => [l.id, l]));
    this.units = spec.units.map(u => ({ ...u, lk: this.by[u.link || 'chassis'], pv: new Vector3(...u.p), w: 0, rot: 0, jx: 0, jy: 0, N: 0, pen: 0, slip: 0, travel: 9, steer: 0, contact: V(), pos: V() }));
    this.axles = (spec.axles || []).map(([i, j, max]) => ({ a: this.units[i], b: this.units[j], max, o: 0 })); for (const u of this.units) u.off = 0;
    this.track = [{ v: 0, s: 0 }, { v: 0, s: 0 }]; this.share = 1;
    // Spheres only float the machine; solid shapes do all the touching.
    this.colliders = (spec.colliders || []).map(k => ({ lk: this.by[k[0]], lp: new Vector3(k[1], k[2], k[3]), s: { p: V(), r: k[4], dry: k[5] === 'dry' } }));
    const y = Math.max(...spec.units.map(u => { a.set(...u.p).applyAxisAngle(AX.y, yaw); return world.soil.heightAt(x + a.x, z + a.z); }));
    this.body = world.add(new Body({ pos: new Vector3(x, y + 0.03, z), quat: new Quaternion().setFromAxisAngle(AX.y, yaw), mass: 1, spheres: this.colliders.map(k => k.s), shapes: (spec.shapes || []).map(q => { const s = new Shape(...q.s); s.lk = this.by[q.link]; if (q.track !== undefined) s.track = q.track; if (q.gate) s.gate = true; return s; }), mu: 0.35, roll: 0, type: 'machine' }));
    this.body.machine = this; this.asleep = false; this.rest = 0; this.restM = 0; this.pdt = 1 / 120;
    for (const s of this.body.shapes) { let l = s.lk; s.moves = false; while (l) { if (l.axis) s.moves = true; l = l.parent === -1 ? null : this.link(l.parent); } s.area = s.type === 0 ? 8 * (s.h[0] * s.h[1] + s.h[1] * s.h[2] + s.h[0] * s.h[2]) / s.pts.p.length : 0; if (s.wheel && s.type === 1) s.unit = this.units.reduce((a, b) => { const d = u => u.lk === s.lk ? u.pv.distanceTo(t1.setFromMatrixPosition(s.lm)) : 99; return d(b) < d(a) ? b : a; }); } this.com = V(); this.origin = new Vector3(x, y + 0.03, z); this.frame = new Matrix4();
    let vol = 0; for (const k of this.colliders) vol += 4.19 * k.s.r ** 3; this.body.solid = Math.min(0.9, (spec.mass / (spec.density || 3800)) / vol);
    this.containers = []; this.tools = (spec.tools || []).map(o => new o.type(this, o));
    this.engine = new Engine(spec); this.wantF = 0; this.pushF = 0; this.rp = V(); this.rh = V(); this.rpm = 0; this.loadF = 0; this.hyd = 0; this.dig = 0; this.marks = []; this.grade = null; this.steer = 0; this.stuck = 0;
    this.pose(1 / 120); this.composite();
    this.body.pos.copy(this.com).applyQuaternion(this.body.quat).add(this.origin); this.body.update(); this.pose(1 / 120);
  }
  get speed() { return this.body.vel.dot(fwd.set(1, 0, 0).applyQuaternion(this.body.quat)); }

  // Tip guard on the digger. With the arm free of the ground and one track nearly off it, it must not reach further out
  // over the other one. Returns how much of a movement that shifts the load sideways by dz is still allowed.
  tipGuard() {
    let l = 0, r = 0; for (const u of this.units) if (u.track) r += u.N; else l += u.N; const sum = l + r, G = this.guard || (this.guard = { side: 0, light: 0.5 });
    const free = sum > this.body.mass * 8.3, k = free ? Math.min(l, r) / sum : 0.5; G.light += (k - G.light) * 0.15; G.side = r > l ? 1 : -1;
    return dz => dz * G.side <= 0 ? 1 : clamp((G.light - 0.06) / 0.12);
  }
  // Inertia of the house, arm and load about the swing axis. The swing motor has only so much torque, so a full bucket
  // far out starts and stops slowly, and the tracks can hold against it.
  swingI() {
    let I = 0; const add = (m, l, p, b) => { t1.copy(p).applyMatrix4(l.local); I += m * (t1.x * t1.x + t1.z * t1.z + (b[0] * b[0] + b[2] * b[2]) / 12); };
    for (const l of this.links) if (l.mass && l.parent !== -1) add(l.mass, l, l.comV, l.box); for (const k of this.containers) add(k.mass(), k.link, t2.set(0, k.comY ?? -0.3, 0).applyMatrix4(k.frame), [1, 0.7, 1.2]); return I;
  }
  joints(dt) {
    let work = 0, W = 0, stall = 0; const sw = this.by.slew, tip = sw && this.on && this.assist ? this.tipGuard() : null; if (tip) this.warn = null;
    for (const l of this.links) {
      if (!l.axis || !l.input) continue;
      let u = this.on ? clamp((this.in[l.input] || 0) * (l.sign || 1), -1, 1) : 0;
      if (l.grade && this.grade !== null && Math.abs(u) < 0.05) { // laser grading: chase the target height and cancel the machine's own pitching
        const y = this.tools[0].edgeY(), vy = clamp((y - (l.py ?? y)) / dt - l.qd * 2.4, -1, 1); l.vy = (l.vy || 0) + (vy - (l.vy || 0)) * 0.3; l.py = y; u = clamp(((this.grade - y) * 9 - l.vy) / (2.4 * l.rate), -1, 1) * (l.sign || 1);
      } else if (l.grade) l.py = undefined;
      // Bucket levelling: a loaded bucket stops curling once its opening is level, so it does not spill backwards.
      if (l.hold && this.assist && u * (l.sign || 1) > 0) { const k = this.containers[0], t = k.mat.elements[1]; if (k.vol > 0.05 && t > 0.02 && k.mat.elements[5] > 0) u *= clamp(1 - (t - 0.02) * 9) ; if (Math.abs(u) < 0.06) u = 0; }
      if (tip && u && (l === sw || l.id === 'stick' && u > 0 && Math.abs(Math.sin(sw.q)) > 0.35)) { const k = tip(l === sw ? -Math.cos(sw.q) * u : -Math.sin(sw.q)); if (k < 0.3) this.warn = 'tip'; u *= k; }
      if (this.aid && this.aid.low && l.id === this.spec.guard && l.q > -0.45) u = -0.8;
      if (this.room && l.id === this.spec.guard && (u > 0 ? this.room.u : this.room.d) < 0.08) { this.warn = u > 0 ? 'above' : this.warn; u = 0; }
      let want = u * (u > 0 ? l.rate : l.rateDn || l.rate) * (l.grade && this.grade !== null ? 1 : this.share);
      l.push += (l.ext - l.push) * 0.3; l.ext = 0; const Ld = l.load + l.push, r = Ld / (Ld > 0 && l.tdn ? l.tdn : l.tmax); // external moment over cylinder capacity (relief valve)
      if (u && l.tmax && Ld * u < 0) stall = Math.max(stall, clamp((Math.abs(r) - 0.8) * 3));
      if (want * r < 0) want *= clamp(1.25 - Math.abs(r));
      if (Math.abs(r) > 1.05) want += sgn(r) * Math.min(0.5, (Math.abs(r) - 1.05) * 0.8);
      const k = l.brake && Math.abs(want) < Math.abs(l.qd) ? l.brake : l.accel || 5, most = Math.min(l.rate * k, l === sw ? (k === l.brake ? l.motor[1] : l.motor[0]) / this.swingI() : 1e9) * dt; l.qd += clamp(want - l.qd, -most, most);
      const o = l.q; l.q = clamp(l.q + l.qd * dt, l.min, l.max); if (l.q === l.min || l.q === l.max) { if (o !== l.q && Math.abs(l.qd) > l.rate * 0.6) this.clank = Math.abs(l.qd / l.rate); l.qd = 0; }
      if (l.hold && this.assist && Math.abs(u) < 0.05) { // keep the bucket at its angle to the horizon
        let t = 0; for (let k = this.link(l.parent); k && k.axis === 'z'; k = k.parent === -1 ? null : this.link(k.parent)) t += k.q - (k.po ?? k.q);
        l.q = clamp(l.q - t, l.min, l.max);
      }
      if (Ld * l.qd < 0) W -= Ld * l.qd; // lifting or cutting against a load takes engine power
      work += Math.abs(l.qd / l.rate) * (0.35 + Math.min(1, Math.abs(r))) * (l.power || 1);
    }
    this.stall = (this.stall || 0) + (stall - (this.stall || 0)) * 0.15; for (const l of this.links) l.po = l.q;
    // One engine feeds everything: pumps slow when the oil works hard or the engine is only idling.
    const P = Math.min(this.spec.power * 0.85, Math.max(this.engine.oil, 1)), need = W + (this.pull || 0), rev = clamp(this.engine.n / 1650, 0.35, 1); this.pumpW = W; this.share += (Math.min(rev, need > P ? Math.max(0.4, P / need) : 1) - this.share) * 0.12; this.press0 = W / P;
    this.hyd += (Math.min(1.5, work) - this.hyd) * 0.1;
  }
  angle(l) { return l.q - (l.comp ? l.comp * this.link(l.parent).q : 0); }
  link(x) { return typeof x === 'number' ? this.links[x] : this.by[x]; }

  pose(dt) {                                   // forward kinematics, colliders, containers
    const B = this.body; this.origin.copy(this.com).applyQuaternion(B.quat).negate().add(B.pos);
    this.frame.compose(this.origin, B.quat, ONE);
    this.pdt = dt;
    for (const l of this.links) {
      l.prevL.copy(l.local);
      if (l.axis) { Q.setFromAxisAngle(AX[l.axis], this.angle(l)); l.local.compose(a.set(...l.at), Q, ONE); } else if (l.at) l.local.makeTranslation(...l.at);
      if (l.parent !== -1) l.local.premultiply(this.link(l.parent).local);
      l.world.multiplyMatrices(this.frame, l.local);
    }
    for (const k of this.colliders) { a.copy(k.lp).applyMatrix4(k.lk.local); k.s.p.copy(a).sub(this.com); }
    let R = 0; for (const h of B.shapes) { h.place(h.lk.world); R = Math.max(R, h.c.distanceTo(B.pos) + h.R); } if (R) B.radius = R;
    for (const k of this.containers) k.setPose(m4.multiplyMatrices(k.link.world, k.frame), dt);
  }
  // Speed of a surface point relative to the machine's own rigid motion: moving
  // links, spinning tyres and running track belts.
  linkVel(s, q, out) {
    out.set(0, 0, 0); const l = s.lk;
    if (l.axis || l.parent !== -1) { m4.copy(l.world).invert(); e1.copy(q).applyMatrix4(m4); out.copy(e1).applyMatrix4(l.local).sub(e1.applyMatrix4(l.prevL)).divideScalar(this.pdt); if (out.lengthSq() > 64) out.set(0, 0, 0); out.applyQuaternion(this.body.quat); }
    if (s.unit) { e1.set(0, 0, 1).transformDirection(l.world); e2.subVectors(q, s.c); out.addScaledVector(e2.cross(e1), s.unit.w); }
    else if (s.track !== undefined) { e1.set(1, 0, 0).transformDirection(l.world); e2.subVectors(q, s.c); out.addScaledVector(e1, this.track[s.track].v * (e2.dot(e3.set(0, 1, 0).transformDirection(l.world)) > 0 ? 1 : -1)); }
    return out;
  }
  swing(l, q, out) { m4.copy(l.world).invert(); e1.copy(q).applyMatrix4(m4); out.copy(e1).applyMatrix4(l.local).sub(e1.applyMatrix4(l.prevL)).divideScalar(this.pdt); return out.lengthSq() > 64 ? out.set(0, 0, 0) : out.applyQuaternion(this.body.quat); }
  lean(link, point, force) { for (let l = link; l; l = l.parent === -1 ? null : this.link(l.parent)) if (l.input && l.tmax) { b.setFromMatrixPosition(l.world); d.copy(AX[l.axis]).transformDirection(l.world); l.ext += c.subVectors(point, b).cross(force).dot(d); } }
  // Steelwork against soil: a bearing force with a limit, and loose soil is shoved aside.
  press(link, q, vel, ar, wall) {
    const { soil } = this.world, i = soil.idx(q.x, q.z); if (i < 0) return; const pen = soil.heightAt(q.x, q.z) - q.y; if (pen <= 0.01) return;
    soil.drift(i, vel, pen, true); const cf = clamp(1 - soil.L[i] / pen), cap = lerp(45e3, 380e3, cf) * ar * (1 + pen * 2), vh = Math.hypot(vel.x, vel.z);
    if (wall) soil.normalAt(q.x, q.z, nr); else nr.set(0, 1, 0);
    const vn = vel.dot(nr); if (vn < -0.35 && pen < 0.08) this.world.hit(q, -vn, 900, 'steel', soil.L[i] > 0.05 ? 'sand' : 'earth', this.body);
    const Fn = clamp(pen * nr.y * 9e5 * ar - vn * 2.2e5 * ar, 0, cap); f.copy(nr).multiplyScalar(Fn); f.x -= vel.x / (vh + 0.1) * Fn * 0.45; f.z -= vel.z / (vh + 0.1) * Fn * 0.45; this.react(link, q, f);
    if (soil.L[i] > 0.003) {
      if (vh > 0.08) { const s = Math.min(pen * 0.35, 0.03, soil.L[i]), t = soil.cut(i, s); soil.shed(q.x, q.z, vel.x / vh, vel.z / vh, t.v, t.e, t.k, t.g, t.m); }
      else if (vel.y < -0.02) { soil.compact(i, Math.min(soil.L[i] * 0.15, 0.01)); soil.touch(i); }
    } else if (vh > 0.15 && pen > 0.06) soil.loosen(i, 0.006);
  }
  hull() {
    const B = this.body, soil = this.world.soil;
    for (const s of B.shapes) {
      const out = Math.max(Math.abs(s.c.x), Math.abs(s.c.z)) + s.R > FENCE; if (!s.ground && !out) continue;
      if (!out && s.c.y - s.R > soil.heightAt(s.c.x, s.c.z) + 2.5 * s.R) continue;
      for (const w of s.points()) {
        if (s.ground) { const g = soil.heightAt(w.x, w.z); if (w.y < g - 0.01) { p.copy(w); B.pointVel(p, h1); if (s.moves) h1.add(this.linkVel(s, p, h2)); this.press(s.lk, p, h1, s.area, true); } }
        if (out && w.y < soil.heightAt(w.x, w.z) + 1.9) for (const k of ['x', 'z']) { const o = Math.abs(w[k]) - FENCE; if (o > 0 && o < 1.5) { B.pointVel(w, h1); f.set(0, 0, 0); f[k] = -sgn(w[k]) * Math.min(6e4, o * 2.5e5) - h1[k] * 4e3; p.copy(w); this.react(s.lk, p, f); } }
      }
    }
  }
  wake() { this.asleep = false; this.rest = 0; }
  // Parked and settled machines cost nothing until something touches them.
  nap() {
    const B = this.body; if (this.on) { this.wake(); return false; }
    if (this.asleep) {
      if ((++this.rest & 7) === 0) { let q = 0; for (const u of this.units) { q += Math.abs(this.world.soil.heightAt(u.contact.x, u.contact.z) - u.restH); const i = this.world.soil.idx(u.contact.x, u.contact.z); if (i >= 0 && this.world.water.W[i] > u.restW + 0.05) q += 1; } if (q > 0.03) this.wake(); }
      let M = 0; for (const k of this.containers) M += k.mass(); if (Math.abs(M - this.restM) > 120) this.wake();
      return this.asleep;
    }
    const still = B.vel.lengthSq() < 2e-4 && B.ang.lengthSq() < 2e-4 && this.rpm < 0.02 && this.links.every(l => Math.abs(l.qd) < 1e-3); this.rest = still ? this.rest + 1 : 0;
    if (this.rest > 120) { this.asleep = true; B.vel.set(0, 0, 0); B.ang.set(0, 0, 0); B.force.set(0, 0, 0); B.torque.set(0, 0, 0); this.restM = 0; for (const k of this.containers) this.restM += k.mass(); for (const u of this.units) { u.restH = this.world.soil.heightAt(u.contact.x, u.contact.z); const i = this.world.soil.idx(u.contact.x, u.contact.z); u.restW = i < 0 ? 0 : this.world.water.W[i]; u.w = 0; } }
    return this.asleep;
  }
  composite() {
    let M = 0; c.set(0, 0, 0); const parts = this.parts || (this.parts = []); parts.length = 0;
    for (const l of this.links) if (l.mass) { a.copy(l.comV).applyMatrix4(l.local); parts.push([l.mass, a.x, a.y, a.z, l.box]); }
    for (const k of this.containers) { const m = k.mass(); if (m > 1) { a.set(0, k.comY ?? -0.3, 0).applyMatrix4(k.frame).applyMatrix4(k.link.local); parts.push([m, a.x, a.y, a.z, [1, 0.7, 1.2]]); } }
    for (const q of parts) { M += q[0]; c.x += q[0] * q[1]; c.y += q[0] * q[2]; c.z += q[0] * q[3]; }
    c.divideScalar(M);
    let xx = 0, yy = 0, zz = 0, xy = 0, xz = 0, yz = 0;
    for (const [m, x, y, z, s] of parts) {
      const X = x - c.x, Y = y - c.y, Z = z - c.z, k = m / 12;
      xx += m * (Y * Y + Z * Z) + k * (s[1] ** 2 + s[2] ** 2); yy += m * (X * X + Z * Z) + k * (s[0] ** 2 + s[2] ** 2); zz += m * (X * X + Y * Y) + k * (s[0] ** 2 + s[1] ** 2);
      xy -= m * X * Y; xz -= m * X * Z; yz -= m * Y * Z;
    }
    const B = this.body; this.recoil(M, c); d.subVectors(c, this.com).applyQuaternion(B.quat); B.pos.add(d); B.vel.add(t1.crossVectors(B.ang, d)); this.com.copy(c);
    B.mass = M; B.im = 1 / M; B.I.set(xx, xy, xz, xy, yy, yz, xz, yz, zz); B.iIl.copy(B.I).invert(); this.weight = M * 9.81;
  }

  // Moving arms carry momentum. Whatever they gain the chassis loses, so a digger rocks when the boom stops and
  // its tracks feel the swing. Cushion valves and oil springiness spread each jolt over about a fifth of a second.
  // Bending the hinge does the same, and drags the front tyres sideways. At a crawl the rear frame is taken to stay
  // put, which is what the steering aids count on.
  recoil(M, com) {
    this.hinge = clamp((Math.abs(this.speed) - 1) / 1.5);
    const B = this.body, P = h1.set(0, 0, 0), L = h2.set(0, 0, 0), add = (m, l, pt, box) => {
      if (!l.moving) return; e1.copy(pt).applyMatrix4(l.local); e2.copy(pt).applyMatrix4(l.prevL); e2.subVectors(e1, e2).divideScalar(this.pdt); e2.multiplyScalar(l.turn); P.addScaledVector(e2, m); e1.sub(com); L.addScaledVector(e3.crossVectors(e1, e2), m);
      for (let k = l; k && k.axis; k = k.parent === -1 ? null : this.link(k.parent)) { const y = k.axis === 'y', w = (k.wv || 0) * l.turn; L[y ? 'y' : 'z'] += w * m / 12 * (box[0] ** 2 + (y ? box[2] : box[1]) ** 2); }
    };
    for (const l of this.links) { l.moving = false; l.turn = l.id === 'artic' ? this.hinge : l.parent !== -1 ? this.link(l.parent).turn : 1; if (l.axis) { const q = this.angle(l); l.wv = (q - (l.aq ?? q)) / this.pdt; l.aq = q; if (Math.abs(l.wv) > 4) l.wv = 0; } if (l.axis && Math.abs(l.wv) > 1e-5) l.moving = true; else if (l.parent !== -1 && l.parent !== undefined) l.moving = this.link(l.parent).moving; }
    for (const l of this.links) if (l.mass) add(l.mass, l, l.comV, l.box); for (const k of this.containers) { const m = k.mass(); if (m > 1) add(m, k.link, t1.set(0, k.comY ?? -0.3, 0).applyMatrix4(k.frame), [1, 0.7, 1.2]); }
    P.sub(this.rp).multiplyScalar(0.04); L.sub(this.rh).multiplyScalar(0.04); this.rp.add(P); this.rh.add(L); B.vel.addScaledVector(P.applyQuaternion(B.quat), -1 / M); B.ang.sub(L.applyQuaternion(B.quat).applyMatrix3(B.iI));
  }

  // Pivoting axles and walking beams: a pair of wheels settles until both carry the same load.
  balance() {
    for (const x of this.axles) {
      const d = clamp((Math.max(x.a.pen, -0.3) - Math.max(x.b.pen, -0.3)) / 2, -0.02, 0.02); x.o = clamp(x.a.pen < 0 && x.b.pen < 0 ? x.o * 0.98 : x.o + d * 0.35, -x.max, x.max);
      for (const [u, o] of [[x.a, x.o], [x.b, -x.o]]) { u.off = o; u.pv.y = u.p[1] + o; }
    }
  }
  // Object detection on the loader: with a load or a raised bucket it measures the gap to other
  // machines ahead, behind, above and below the bucket, so it can stop short instead of hooking them.
  sense() {
    const G = this.spec.guard && this.by[this.spec.guard], R = this.room || (this.room = { f: 1e9, b: 1e9, u: 1e9, d: 1e9, n: 0 }); if (!G || R.n++ % 4) return;
    R.f = R.b = R.u = R.d = 1e9; if (!this.on || !this.assist || !(G.q > -0.1 || this.containers[0].vol > 0.4)) return;
    const F = e1.set(1, 0, 0).transformDirection(this.link(G.parent).world), n = e2; F.y = 0; F.normalize();
    for (const o of this.world.bodies) {
      if (!o.machine || o === this.body || o.pos.distanceTo(this.body.pos) > o.radius + this.body.radius + 2) continue;
      for (const s of this.body.shapes) {
        const tool = s.lk === G || s.lk.parent === G.id; const rear = s.lk.parent === -1; if (!tool && !rear && s.lk !== this.link(G.parent)) continue; const P = s.points();
        for (const t of o.shapes) {
          if (s.c.distanceTo(t.c) > s.R + t.R + 3.5) continue;
          for (const q of P) { if (!rear) R.f = Math.min(R.f, t.ray(q, s.pr, F)); if (tool || rear) R.b = Math.min(R.b, t.ray(q, s.pr, n.copy(F).negate())); if (tool) { R.u = Math.min(R.u, t.ray(q, s.pr, AX.y)); R.d = Math.min(R.d, t.ray(q, s.pr, n.set(0, -1, 0))); } }
        }
      }
    }
  }
  heed(th, vm) {                               // slow for whatever sense() found; the arm swings out as it rises, so leave room for that
    const R = this.room, G = this.by[this.spec.guard]; this.warn = null; if (!th) return th;
    const g = th > 0 ? R.f - 0.12 - (G.q < 0 ? 2.6 * (1 - Math.cos(G.q)) + 0.1 : 0) : R.b - 0.05; if (g > 6) return th;
    const v = Math.sqrt(3 * Math.max(0, g)); if (v < 0.25) this.warn = th > 0 ? 'front' : 'back'; return v < Math.abs(th) * vm ? Math.sign(th) * v / vm : th;
  }

  // Tilt aid on the loader. The lean is compared with the angle at which the machine, with this load at
  // this height, would go over. It eases off in turns, then lowers the arms, then refuses to drive further into it.
  steady(th, st, dt, vm) {
    const v = this.speed, S = this.spec, e = this.frame.elements, C = this.com, h = Math.max(0.6, C.y), A = this.aid || (this.aid = { r: 0, last: 0, bar: 0, turn: 9, low: false }); const cap = (q, m) => v * q > (m + 0.1) * Math.abs(q) ? 0 : sgn(q) * Math.min(Math.abs(q), m / vm); // brakes when over it
    A.low = false; A.turn = 9; A.aim = null; if (!this.on || !this.assist) { A.bar = 0; return th; }
    A.turn = 3.2 / h; const roll = Math.abs(Math.asin(clamp(e[9], -1, 1))) / Math.atan(0.95 / h), pitch = Math.asin(clamp(e[1], -1, 1)), nose = Math.abs(pitch) / Math.atan((pitch < 0 ? 1.45 - C.x : C.x + 1.5) / h), r = Math.max(roll, nose);
    A.r += (r - A.r) * 0.2; A.low = A.r > 0.38;
    if (A.r > 0.44 && !A.bar && A.r > A.last + 1e-4 && Math.abs(v) > 0.05) A.bar = Math.sign(v); if (A.r < 0.4) A.bar = 0; A.last = A.r;
    if (A.r > 0.38) this.warn = 'lean';
    const way = Math.sign(th), max = S.steerMax, ask = st * max, held = A.hold > 0 && A.way === way; if (!th) return th;
    // Stop before ground that would lean it too far. Stay stopped for a moment, or it would creep over.
    const ahead = this.path(this.steer, way, Math.abs(v)); if (ahead > 0.28 || held && Math.abs(st) > 0.1 && (A.plan ? Math.abs(this.steer - ask) > 0.25 || this.path(ask, way, 0.8, 5) > 0.22 : this.path(ask, way, 0.8, 3) > 0.28)) { A.hold = 45; A.way = way; } else if (A.hold > 0) A.hold--;
    if (A.hold > 0 && A.way === way || A.bar === way || A.plan && A.plan[0].d !== way) {
      if (!A.bar) this.warn = 'edge'; if (Math.abs(st) <= 0.1) { A.plan = A.best = null; A.tier = A.wait = A.stall = 0; return 0; }
      if (!A.spot) { A.spot = this.stance; A.stuck = []; } // where it was stopped, so that a way out does not lead back there
      // The driver is steering: follow the best way out, and look for another only when it ends, no longer holds or stops working.
      if (A.wait > 0) { A.wait--; return 0; }
      A.stall = (A.stall || 0) + 1; A.gone = (A.gone || 0) + v * dt; const at = this.stance;
      const was = A.plan && A.plan[0]; if (was && ((at[0] - was.p[0]) * Math.cos(was.p[2]) + (at[1] - was.p[1]) * Math.sin(was.p[2])) * was.d > -0.03) { A.gone = A.stall = 0; if (A.plan.shift() && !this.holds(A.plan)) A.plan = null; }
      if (was && A.stall > (A.gone * was.d < 0.12 ? 240 : 600)) { A.stuck.push({ ...was, p: at }); A.plan = null; } // half a metre should not take that long: not that way
      if (A.plan && was && A.bar === was.d && Math.abs(Math.asin(clamp(e[9], -1, 1))) > was.lean + 0.06) { A.stuck.push({ ...was, p: at }); A.plan = null; } // the ground gives more than it looked
      const fresh = !A.plan; if (fresh) { A.gone = A.stall = 0; if (was) A.from = was; A.plan = this.wayOut(way, ask, A.from, A.stuck); if (!A.plan) return 0; }
      // The bend for this stretch, corrected to stay on the route
      const { s: bend, d, lean, p: to } = A.plan[0], off = to[2] - at[2], side = (to[1] - at[1]) * Math.cos(at[2]) - (to[0] - at[0]) * Math.sin(at[2]) - 0.5 * off * d * 0.5;
      const swing = Math.sin(bend) / (this.wheels.lf * Math.cos(bend) + this.wheels.lr) * d * Math.min(0.5, Math.abs((to[0] - at[0]) * Math.cos(at[2]) + (to[1] - at[1]) * Math.sin(at[2])));
      const line = clamp(bend + clamp(0.9 * d * (off - swing) + 0.5 * side, -0.25, 0.25), -max, max); A.aim = line;
      A.easy = 360; if (d !== way) { th = this.heed(d, S.vmax * 0.3); this.warn = this.warn || 'shunt'; } else if (!A.bar) this.warn = 'along';
      // Set the wheels for a new direction before moving off; from then on it steers as it rolls, as the route allows for.
      const turn = Math.abs(line - this.steer); if (fresh) A.set = v * d > 0.15 && turn < 0.4 ? d : 0;
      if (A.set !== d) { if (turn > 0.1) return 0; A.set = d; }
      const wait = turn > 0.15 && this.path(this.steer, d, 0.8, 0.6) > Math.max(0.28, lean + 0.02); return wait ? 0 : cap(th, 0.9);
    }
    A.plan = A.best = A.from = null; if (A.easy > 0) A.easy--; else A.spot = null; // take it slowly for a moment after leaving an edge
    const t = Math.abs(Math.tan(this.steer)) / S.wheelbase, top = Math.min(t > 0.01 ? Math.sqrt(A.turn / t) : 99, A.r > 0.25 || A.easy > 0 ? 1.2 : ahead > 0.15 ? 1.6 : 99); return v * th > 0 || top < 2 ? cap(th, top) : th;
  }

  // The ground under the wheels with the hinge at x, z, the rear frame heading a and the hinge bent by s: heights
  // left and right for the front pair and the rear. The soil just outside each wheel counts too, since a bank crumbles.
  footing(x, z, a, s) {
    const soil = this.world.soil, { lf, lr, half } = this.wheels, out = half + 0.55, side = (x, z, h, o) => soil.heightAt(x - Math.sin(h) * o, z + Math.cos(h) * o), h = a + s, fx = x + lf * Math.cos(h), fz = z + lf * Math.sin(h), rx = x - lr * Math.cos(a), rz = z - lr * Math.sin(a);
    return [0.5 * (side(fx, fz, h, -half) + side(fx, fz, h, -out)), 0.5 * (side(fx, fz, h, half) + side(fx, fz, h, out)), 0.5 * (side(rx, rz, a, -half) + side(rx, rz, a, -out)), 0.5 * (side(rx, rz, a, half) + side(rx, rz, a, out))];
  }
  // How far that would lean it: the worse of the two axles, less the little that the rear one pivots
  leaning(f) { const w = 2 * this.wheels.half; return Math.max(Math.abs(Math.atan2(f[1] - f[0], w)), Math.abs(Math.atan2(f[3] - f[2], w)) - 0.08); }
  // Roll the machine d metres on (x, z, heading) with the hinge bent by s
  roll(p, s, d) { const { lf, lr } = this.wheels, t = Math.sin(s) / (lf * Math.cos(s) + lr) * d, h = p[2] + s, m = h + t / 2; return [p[0] + lf * (Math.cos(h) - Math.cos(h + t)) + Math.cos(m) * d, p[1] + lf * (Math.sin(h) - Math.sin(h + t)) + Math.sin(m) * d, p[2] + t]; }
  get wheels() { if (!this._w) { const f = this.units.find(u => u.p[0] > 0), r = this.units.find(u => u.p[0] < 0); this._w = { lf: f.p[0], lr: -r.p[0], half: Math.abs(f.p[2]) }; } return this._w; }
  get stance() { const P = this.by.artic.world.elements, e = this.frame.elements; return [P[12], P[14], Math.atan2(e[2], e[0])]; }

  // Drive ahead in thought along the curve this steering angle gives, and return the worst lean (radians) the ground
  // there would put the machine at. Normally only a lean steeper than it has now counts, and straight down a bank is
  // fine. With a `reach`, every lean up to that many metres on counts.
  path(steer, dir, v, reach = 0) {
    const roll = Math.asin(clamp(this.frame.elements[9], -1, 1)), w = 2 * this.wheels.half; let p = this.stance, gone = 0, worst = 0; const f0 = this.footing(...p, steer), base = [Math.max(f0[0], f0[1]), Math.max(f0[2], f0[3])];
    for (const r of reach ? [0.5, 1, 1.5, 2, 2.5, 3, 4, 5].filter(r => r <= reach) : [0.5, 1, 1.2 + v * v / 7]) {
      for (let n = Math.ceil((r - gone) / 0.4), d = (r - gone) / n * dir, k = 0; k < n; k++) p = this.roll(p, steer, d); gone = r; const f = this.footing(...p, steer); if (reach) { worst = Math.max(worst, this.leaning(f)); continue; }
      for (let k = 0; k < (dir > 0 ? 1 : 2); k++) { // the front pair sets the lean, the rear axle pivots a little first
        const l = f[2 * k], q = f[2 * k + 1]; if (r > 0.6 && Math.min(l, q) > base[k] - 0.3) continue; // rising ground further on is for the bucket to deal with
        const lean = Math.atan2(q - l, w), A = Math.abs(lean) - k * 0.05; if (A > (lean * roll > 0 ? Math.abs(roll) : 0) + 0.02) worst = Math.max(worst, A);
      }
    }
    return worst;
  }

  // The way out of a tight place, best first: five clear metres the way the driver wants, then the same over steeper
  // ground (still well short of tipping), then backing out, and if there is no better, a shorter run.
  // Each has to end further from the trouble spot than it is now, so it cannot go to and fro. One try per step, to keep the frame rate.
  wayOut(way, ask, was, stuck) {
    const A = this.aid, all = [[way, 10, 0.36], [-way, 8, 0.36], [way, 10, 0.47], [-way, 4, 0.47], [way, 4, 0.47], [-way, 2, 0.5], [way, 8, 0.52]], [d, run, limit] = all[A.tier = A.tier || 0];
    let p = this.escape(d, d === way ? ask : 0, was, stuck, run, limit);
    if (!A.tier && p && p.turns > 1) { A.best = p; A.tier = 1; return null; } // that means shunting: see if simply backing out is less trouble
    if (A.best) { if (!p || p.turns >= A.best.turns) p = A.best; A.best = null; }
    if (p) A.tier = 0; else if (++A.tier === all.length) { A.tier = 0; A.wait = 50; A.spot = null; } return p;
  }
  // Is the rest of the route still good? The ground may have given way, or the machine may have drifted off it.
  holds(plan) {
    if (!plan.length) return false; let at = this.stance; const [x, z, a] = plan[0].p, bad = (p, q) => this.leaning(this.footing(...p, q.s)) > Math.max(0.3, q.lean + 0.1);
    if (Math.hypot(at[0] - x, at[1] - z) > 1 || Math.abs(at[2] - a) > 0.45) return false;
    return !plan.some((q, k) => bad(q.p, q) || k < 3 && bad(at = this.roll(at, q.s, q.d * 0.5), q));
  }
  // A search (A*) over half-metre moves forwards and backwards at different locks for a clear run in one direction.
  // Leaning, climbing, scraping a bank, changing direction and not turning the way the driver asks all cost, so it turns away
  // from the edge if it can, shunts if the ledge is narrow, or follows the ledge.
  escape(way, ask, was, stuck, RUN, limit) {
    const D = 0.5, soil = this.world.soil, heightAt = (x, z) => soil.heightAt(x, z), spot = this.aid.spot, max = this.spec.steerMax, e = this.frame.elements, { lf, lr, half } = this.wheels, start = this.stance, L0 = Math.max(Math.abs(Math.asin(clamp(e[9], -1, 1))), Math.min(0.56, this.leaning(this.footing(...start, this.steer)))), N0 = Math.abs(Math.asin(clamp(e[1], -1, 1))), far = Math.max(RUN * D * 0.7, Math.hypot(start[0] - spot[0], start[1] - spot[1]) + 0.4), seen = new Set(), heap = [];
    const push = n => { let i = heap.push(n) - 1; while (i) { const q = i - 1 >> 1; if (heap[q].f <= n.f) break; heap[i] = heap[q]; i = q; } heap[i] = n; };
    const pop = () => { const top = heap[0], n = heap.pop(); if (heap.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1].f < heap[c].f) c++; if (heap[c].f >= n.f) break; heap[i] = heap[c]; i = c; } heap[i] = n; } return top; };
    push({ p: start, s: this.steer, d: was ? was.d : 0, turns: 0, run: 0, g: 0, f: 0, k: 0, from: null });
    for (let count = 0; heap.length && count < 1800; count++) {
      const n = pop(); if (n.run >= RUN && Math.hypot(n.p[0] - spot[0], n.p[1] - spot[1]) > far) { const out = []; for (let q = n; q.from; q = q.from) out.unshift({ s: q.s, d: q.d, p: q.p, lean: q.lean }); out.turns = n.turns; return out; }
      const key = ((((Math.round(n.p[0] * 4) + 500) * 1000 + Math.round(n.p[1] * 4) + 500) * 64 + (Math.round(n.p[2] * 8) & 63)) * 7 + Math.round(n.s / max * 3) + 3) * 32 + n.run * 2 + (n.d > 0 ? 1 : 0); if (seen.has(key)) continue; seen.add(key); if (n.k > 26) continue;
      for (const d of [way, -way]) for (let c = -3; c <= 3; c++) {
        const s = c / 3 * max, turn = n.d && d !== n.d ? 1 : 0; if (turn && RUN < 8 || n.k && !turn && Math.abs(s - n.s) > 0.34) continue; // it can only steer so fast on the move
        if (stuck.length && stuck.some(q => q.d === d && Math.abs(q.s - s) < 0.1 && Math.hypot(q.p[0] - n.p[0], q.p[1] - n.p[1]) < 0.6)) continue; // it got stuck doing this
        const p = this.roll(n.p, s, d * D), F = this.footing(...p, s), lean = this.leaning(F), nose = Math.atan2((F[0] + F[1] - F[2] - F[3]) / 2, lf + lr), N = Math.abs(nose);
        const u = d > 0 ? p[2] + s : p[2], o = d * ((d > 0 ? lf : lr) + 1.4), ex = p[0] + Math.cos(u) * o, ez = p[1] + Math.sin(u) * o, rise = heightAt(ex, ez) - (d > 0 ? F[0] + F[1] : F[2] + F[3]) / 2 - 1.4 * d * Math.tan(nose);
        if (rise > (d > 0 ? 0.9 : 0.5) && n.k || Math.max(Math.abs(ex), Math.abs(ez)) > FENCE - (d > 0 ? 0.9 : 0)) continue; // the bumper or bucket would run into it
        // If it already leans, the first moves may lean as much, as long as it gets better.
        if (lean > Math.max(limit, n.k < 4 ? L0 + 0.03 - n.k * 0.03 : 0) || N > Math.max(limit + 0.1, n.k < 4 ? N0 + 0.03 : 0)) continue;
        const g = n.g + D * (1 + 9 * Math.max(0, lean - 0.16) + 5 * Math.max(0, N - 0.25) + 4 * Math.max(0, rise - 0.1) + (d === way ? 0.5 * Math.abs(s - ask) : 0.4)) + 0.3 * Math.abs(s - n.s) + 3 * turn, run = d === way ? Math.min(RUN, n.run + 1) : 0;
        push({ p, s, d, run, g, f: g + (RUN - run) * D, k: n.k + 1, turns: n.turns + turn, from: n, lean });
      }
    }
    return null;
  }
  drive(dt) {
    const S = this.spec, I = this.in; let th = this.on ? clamp(I.drive || 0, -1, 1) : 0; const st = this.on ? clamp(I.steer || 0, -1, 1) : 0, arm = this.by.arm, fast = (I.fast ? 1 : 0.55) * (arm && this.assist && arm.q > 0.1 ? 0.45 : 1); // creep with the load up high
    const sp = this.speed; if (S.guard) { this.sense(); th = this.steady(this.heed(th, S.vmax * fast), st, dt, S.vmax * fast); }
    if (S.tracked) {
      const vm = S.vmax * fast, E = this.engine, spare = E.spare(this.pumpW || 0);
      for (let s = 0; s < 2; s++) {            // 0 left, 1 right; hydrostatic, independent
        const k = this.track[s], want = clamp(th + (s ? -1 : 1) * st * (Math.abs(th) > 0.1 ? 0.62 : 0.72) * (th < -0.1 ? -1 : 1), -1, 1) * vm;
        k.want = want; let F = clamp((want - k.v) * S.trackGain, -S.trackForce, S.trackForce); if (F * k.v > 0 || Math.abs(k.v) < 0.3) { const m = 0.6 * spare / Math.max(0.25, Math.abs(k.v)); F = clamp(F, -m, m); } if (!E.running && Math.abs(want) > 0.01) F = 0;
        if (Math.abs(want) < 0.01 && Math.abs(k.v) < 0.5) F = clamp((k.R || 0) - k.v * S.trackMass / dt * 0.4, -1.7 * S.trackForce, 1.7 * S.trackForce); // parking brake
        k.F = F;
        k.v += (F - (k.R || 0)) / S.trackMass * dt; k.R = 0; k.s += k.v * dt;
      }
    } else {
      let steer = S.steerMax * st * (1 - 0.55 * clamp(Math.abs(sp) / S.vmax)); if (this.aid) { const m = Math.atan(this.aid.turn * S.wheelbase / (sp * sp + 0.01)); steer = clamp(steer, -m, m); if (this.aid.aim !== null) steer = this.aid.aim; }
      // The driver feeds in throttle until the machine makes the speed asked for, up a slope or through soft sand.
      const a = Math.abs(th), dir = sgn(th), more = this.feed || (this.feed = { i: 0, dir: 0 }); if (a < 0.05 || dir !== more.dir) { more.i = 0; more.dir = dir; } else { const slow = a * S.vmax * fast < 1.7, e = a - (slow ? sp * dir : Math.max(this.wheelV || 0, sp * dir)) / (S.vmax * fast); if (e < 0 && more.i > 0) more.i *= 0.8; more.i = clamp(more.i + e * (slow ? 5 : 1.6) * dt, 0.06 - a, 1 - a); th += more.i * dir; }
      this.steer += clamp(steer - this.steer, -S.steerRate * dt, S.steerRate * dt);
      if (this.by.artic) { const l = this.by.artic; l.q = -this.steer; }
    }
    return { th, fast, sp };
  }

  traction(dt, D) {
    const { soil, water, grains } = this.world, S = this.spec, B = this.body; let slipSum = 0, wantF = 0, wheelV = 0; const share = Math.min(1, this.engine.avail / Math.max(1, this.wantF)), mean = this.units.reduce((q, u) => q + u.w, 0) / this.units.length;
    up.set(0, 1, 0).applyQuaternion(B.quat);
    let pull = 0; const nU = this.units.length, driven = this.units.filter(u => u.drive).length || 1;
    for (const u of this.units) {
      const tr = u.track !== undefined;
      p.copy(u.pv).applyMatrix4(u.lk.world); u.pos.copy(p);
      let yaw = 0;
      if (u.ack) { const L = S.wheelbase, r = Math.abs(this.steer) < 1e-3 ? 0 : L / Math.tan(this.steer); yaw = r ? Math.atan(L / (r - u.pv.z)) : 0; }
      u.steer = yaw;
      fwd.set(Math.cos(yaw), 0, Math.sin(yaw)).transformDirection(u.lk.world);
      // Deepest contact around the tyre / roller circumference.
      let pen = -1e9, so = 0; const R = u.r;
      for (let k = -2; k <= 2; k++) {
        const s = k * 0.3 * R, x = p.x + fwd.x * s, z = p.z + fwd.z * s, y = p.y + fwd.y * s;
        const q = soil.heightAt(x, z) - (y - Math.sqrt(R * R - s * s)); if (q > pen) { pen = q; so = s; }
      }
      // Sand that slides in on top of a standing wheel or track buries it, it does not lift it. So count what has come
      // down where it stands; firm ground always carries, and a machine that drives on climbs onto the new sand.
      const gx = p.x + fwd.x * so, gz = p.z + fwd.z * so, g0 = soil.idx(gx, gz);
      if (u.gh !== undefined && Math.abs(gx - u.gx) + Math.abs(gz - u.gz) < 0.5) u.cover = ((u.cover || 0) + soil.heightAt(u.gx, u.gz) - u.gh) * Math.exp(-Math.hypot(B.vel.x, B.vel.z) * dt / 0.8); else u.cover = 0;
      u.cover = g0 < 0 ? 0 : clamp(u.cover, 0, Math.max(0, Math.min(pen, soil.L[g0]))); u.gx = gx; u.gz = gz; u.gh = soil.heightAt(gx, gz); const bury = u.cover / Math.max(0.01, pen); pen -= u.cover;
      u.pen = pen; const drop = Math.sqrt(R * R - so * so);
      u.contact.set(p.x + fwd.x * so, p.y + fwd.y * so - drop + Math.min(pen, 0.3), p.z + fwd.z * so);
      if (!tr) {
        const want = D.th * S.vmax * D.fast / R, brake = Math.abs(D.th) < 0.05 || want * D.sp < -0.5;
        const lim = brake ? S.brake : u.drive ? S.torque : 0;
        // Every wheel gets the same part of what it asks for, and limited-slip differentials keep one in the air from taking it all.
        let T = brake && Math.abs(u.w) < 0.8 ? clamp((u.Fx || 0) * R - u.w * u.I / dt * 0.4, -lim, lim) : clamp((want - u.w) * S.wheelGain * (brake ? 4 : 1), -lim, lim); if (!brake && T * want > 0) { wantF += Math.abs(T) / R; T *= share; const o = mean - u.w; T += clamp((o - clamp(o, -0.5, 0.5)) * 8e3, -0.7 * S.torque, 0.7 * S.torque); } wheelV += Math.abs(u.w) * R / nU;
        pull += Math.max(0, T * u.w); u.w += (T - (u.Fx || 0) * R) / u.I * dt; u.rot += u.w * dt; if (!this.on && Math.abs(u.w) < 0.02) u.w = 0;
      } else u.rot = this.track[u.track].s / R;
      u.Fx = 0;
      const i = soil.idx(u.contact.x, u.contact.z);
      if (pen <= 0 || i < 0) { u.air = (u.air || 0) + dt; u.N = 0; u.jx *= 0.9; u.jy *= 0.9; continue; }
      soil.normalAt(u.contact.x, u.contact.z, nr, 0.3); if (nr.y < 0.6) nr.set(nr.x, 0.8, nr.z).normalize(); if (bury > 0) nr.lerp(up, bury).normalize();
      B.pointVel(u.contact, a); if (u.lk.moving) a.addScaledVector(this.swing(u.lk, u.contact, h1), this.hinge); soil.drift(i, a, 0.3, true); const vn = a.dot(nr);
      if (u.air > 0.05 && vn < -0.5) this.world.hit(u.contact, -vn, B.mass / nU, tr ? 'steel' : 'tyre', 'earth', this.body); u.air = 0;
      const m = B.mass / nU, k0 = m * 9.81 / u.sag; // progressive spring so hard landings do not bottom out
      // Ground gives way for good: it soaks up a landing and hardly pushes back when the load comes off.
      let Nf = k0 * pen * (1 + pen * 3) - (vn > 0 ? 2.3 : 1.15) * Math.sqrt(k0 * m) * vn; Nf = clamp(Nf, 0, m * 9.81 * 7); u.N = Nf;
      // Ground state under the contact.
      const M = soil.M[i], loose = clamp(soil.L[i] * 6), mud = clamp((M - 0.6) * 3.2) * (1 - 0.6 * soil.G[i]) * clamp(loose + 0.25), W = water.W[i];
      let mu = (tr ? lerp(0.95, 0.72, loose) : lerp(0.82, 0.56, loose)) * (1 - 0.55 * mud) * (W > 0.05 ? 0.85 : 1);
      fwd.addScaledVector(nr, -fwd.dot(nr)).normalize(); lat.crossVectors(nr, fwd).negate();
      const vd = tr ? this.track[u.track].v : u.w * R, vl = a.dot(fwd), vs = a.dot(lat);
      const sx = vd - vl, sy = -vs, K = tr ? 0.045 : 0.04;
      u.jx += sx * dt; u.jy += sy * dt; const j = Math.hypot(u.jx, u.jy), cap = 3 * K; if (j > cap) { u.jx *= cap / j; u.jy *= cap / j; }
      const J = Math.max(1e-6, Math.min(j, cap)), g = mu * Nf * (1 - Math.exp(-J / K)), cd = 0.55 * Math.sqrt(mu * Nf / K * m), lk = tr ? 0.6 : 1;
      let Fx = g * u.jx / J + sx * cd, Fy = (g * u.jy / J + sy * cd); const F = Math.hypot(Fx, Fy), mx = mu * Nf; if (F > mx) { Fx *= mx / F; Fy *= mx / F; } Fy *= lk;
      // Motion resistance: rolling, plus bulldozing through soft or flooded ground.
      const rr = Nf * (0.025 + 0.02 * loose + (tr ? 0.25 : 0.9) * this.sink(u, i, Nf, tr, 0) / R + 0.22 * mud) + W * W * 1800 * Math.abs(vl) * u.width; const Fr = -rr * clamp(vl * 4, -1, 1);
      if (tr) this.track[u.track].R += Fx; else u.Fx = Fx;
      f.copy(fwd).multiplyScalar(Fx + Fr).addScaledVector(lat, Fy).addScaledVector(nr, Nf); B.applyForce(f, u.contact);
      if (Nf > 500) { const n = Math.max(1, Math.round(u.width / DX)), h = Nf / (u.width * 0.5) / 16000; for (let k = 0; k < n; k++) for (let e = -1; e < 2; e++) { const o = ((k + 0.5) / n - 0.5) * u.width, q = soil.idx(u.contact.x + lat.x * o + fwd.x * e * DX, u.contact.z + lat.z * o + fwd.z * e * DX); if (q >= 0) soil.bear(q, h); } }
      u.slip = Math.abs(sx); slipSum += Math.min(2, Math.abs(sx));
      this.rut(u, i, Nf, (Math.max(Math.abs(vd), Math.abs(vl)) + Math.max(0, -vn - 0.3) * 3) * dt, Math.abs(sx) * dt, mud, tr);
      const act = Math.max(Math.abs(vd), Math.abs(vl));
      if (act > 0.8 && M < 0.33 && W < 0.01 && soil.grass[i] < 0.4 && Math.random() < act * 0.006) grains.dust(u.contact.x - fwd.x * R * 0.6 * sgn(vl), u.contact.y, u.contact.z - fwd.z * R * 0.6 * sgn(vl), 0.5 + act * 0.07, soil.E[i], soil.K[i]);
      if (W > 0.04 && act > 1 && Math.random() < act * 0.03) grains.burst(i, u.contact.x, u.contact.z, 2, act * 0.45, a.x, a.z);
      if (mud > 0.4 && Math.abs(sx) > 0.7 && Math.random() < 0.2) { const t = soil.cut(i, 0.004); grains.spawn(1, u.contact.x, u.contact.y + 0.1, u.contact.z, -fwd.x * vd * 0.6, 1.5 + Math.random() * 1.5, -fwd.z * vd * 0.6, t.v, t.e, t.k, t.g, t.m); }
    }
    if (S.tracked) for (const k of this.track) pull += Math.max(0, k.F * k.v); this.pull = pull; this.slip = slipSum / nU;
    this.wantF = wantF; this.wheelV = wheelV; const E = this.engine, levers = this.on && this.links.some(l => l.input && l.axis && Math.abs(this.in[l.input] || 0) > 0.05);
    E.step(dt, { on: this.on, levers: levers || (S.tracked && Math.abs(D.th) + Math.abs(this.in.steer || 0) > 0.05 && this.on), work: S.tracked ? 1900 : 1700, ready: this.on && Math.abs(this.speed) < 1 && Math.abs(this.in.drive || 0) > 0.3 && !S.tracked && Math.abs(D.th) < 1, pump: (this.pumpW || 0) + this.hyd * 0.1 * S.power, v: wheelV, want: wantF, dir: Math.abs(D.th) > 0.05 ? sgn(D.th) : 0, tracks: pull });
    this.rpm = E.n / 2100; this.loadF = E.load;
  }
  // How far a wheel or track sinks into loose soil L deep before the soil carries it: Bekker's pressure-sinkage law
  // for dry sand, z = (p / 1530 kPa)^0.9, less what it has been pressed down before. So the first wheel does most of
  // the work and the next ones roll in its rut. Mud forgets. Thin soil is squeezed by two fifths at most.
  sink(u, i, Nf, tr, mud) { const S = this.world.soil; return Math.max(0, Math.min(0.4 * S.L[i], Math.pow(Nf / (u.width * (tr ? 0.5 : 0.45)) / 1.53e6, 0.9) - S.T[i] * (1 - mud))); }
  // Wheels squeeze loose soil down and sideways; spinning ones dig themselves in.
  rut(u, i, Nf, travel, slip, mud, tr) {
    const soil = this.world.soil; if (travel < 1e-5 && slip < 1e-5) return;
    const w = u.width, n = Math.max(1, Math.round(w / DX)), len = 0.45;
    for (let k = 0; k < n; k++) {
      const o = ((k + 0.5) / n - 0.5) * w, x = u.contact.x + lat.x * o, z = u.contact.z + lat.z * o, q = soil.idx(x, z); if (q < 0) continue;
      if (soil.H[q] < u.contact.y - 0.12 || soil.H[q] > u.contact.y + 0.3) continue;
      const L = soil.L[q]; soil.grass[q] = Math.max(0, soil.grass[q] - travel * 0.5 - slip * 2);
      if (L > 0.004) {
        const z = this.sink(u, q, Nf, tr, mud), k = Math.min(1, travel / len), T = soil.T[q] + z * k; soil.compact(q, 2.4 * z * k * (1 - mud));
        const s = (0.6 * z + 0.28 * mud * L) * Math.min(1, travel / len) + (0.10 + 0.3 * mud) * L * Math.min(0.5, slip / len);
        if (s > 2e-5) { const side = (w / 2 + 0.12) * sgn(o || 1), e = soil.idx(u.contact.x + lat.x * side, u.contact.z + lat.z * side); if (e >= 0 && e !== q && soil.H[e] < u.contact.y + 0.4) { const t = soil.cut(q, Math.min(s, 0.02)); soil.add(e, t.v, t.e, t.k, t.g, t.m); } }
        soil.T[q] = T; soil.touch(q);
      } else if (mud > 0.2 || slip > 0.004) soil.loosen(q, Math.min(0.004, (0.02 * mud + 0.03) * slip + 0.004 * mud * travel));
    }
    u.travel += Math.max(travel, slip);
    if (u.mark && u.travel > u.mark) { u.travel = 0; const W = this.world.water.W[i]; if (W < 0.05) this.marks.push({ x: u.contact.x, z: u.contact.z, a: Math.atan2(fwd.z, fwd.x), w, l: u.mark * 1.12, tr, k: clamp(0.35 + soil.L[i] * 2.5 + mud) * (soil.grass[i] > 0.5 ? 0.35 : 1) }); }
  }

  step(dt) {
    if (this.nap()) { for (const k of this.containers) k.step(dt, this.world.grains); return; }
    const B = this.body, D = this.drive(dt); this.joints(dt);
    this.composite(); this.pose(dt); B.update();
    this.balance(); this.traction(dt, D);
    for (const l of this.links) l.load = 0;
    this.dig *= 0.9;
    this.hull(); for (const t of this.tools) t.step(dt);
    for (const k of this.containers) k.step(dt, this.world.grains);
    if (this.on && this.world.exhaust) this.world.exhaust(this, dt);
    // Wheels and tracks stay on the site even where the gate is open.
    for (const u of this.units) for (const k of ['x', 'z']) { const o = Math.abs(u.pos[k]) - 50.2; if (o > 0) { B.pointVel(u.pos, a); f.set(0, 0, 0); f[k] = -sgn(u.pos[k]) * o * B.mass * 25 - a[k] * B.mass * 1.5; B.applyForce(f, u.pos); } }
  }
  // External force from a tool: loads the cylinders and moves the machine.
  react(link, point, force) {
    this.body.applyForce(force, point);
    for (let l = link; l; l = l.parent === -1 ? null : this.link(l.parent)) if (l.input && l.tmax) {
      b.setFromMatrixPosition(l.world); d.copy(AX[l.axis]).transformDirection(l.world);
      l.load += c.subVectors(point, b).cross(force).dot(d);
    }
  }
  reset() {                                    // recover: set the machine upright on the spot
    const B = this.body, yaw = Math.atan2(-(fwd.set(1, 0, 0).applyQuaternion(B.quat)).z, fwd.x); B.quat.setFromAxisAngle(AX.y, yaw);
    B.pos.y = this.world.soil.heightAt(B.pos.x, B.pos.z) + 1.9; B.vel.set(0, 0, 0); B.ang.set(0, 0, 0); this.wake(); for (const u of this.units) u.w = 0; B.update(); this.pose(1);
  }
}

// ---------------------------------------------------------------- tools

const cutStress = (soil, i, comp) => {         // Pa needed to shear undisturbed ground
  const s = soil.zs[i], m = soil.M[i]; return comp * (85e3 - 50e3 * s) * (m > 0.75 ? 0.55 : 1) + (1 - comp) * 9e3;
};

// A bucket: lip that slices soil into a container, and a shell that presses on the ground.
export class Scoop {
  constructor(m, o) {
    this.m = m; Object.assign(this, o); this.lk = m.by[o.link];
    const k = this.c = o.container; k.link = this.lk; k.frame = o.frame; m.containers.push(k);
    this.n = Math.max(4, Math.round(o.width / 0.1)); this.prev = Array.from({ length: this.n }, V); this.cur = Array.from({ length: this.n }, V); this.first = true; this.v = V(); this.F = 0;
    this.shell = []; const nz = Math.ceil(o.width / 0.18); for (const q of o.profile) for (let z = 0; z < nz; z++) this.shell.push(new Vector3(q[0], q[1], ((z + 0.5) / nz - 0.5) * o.width)); this.shellA = 0.27 * o.width / nz;
    this.shellPrev = this.shell.map(V);
  }
  edgeY() { return a.set(this.lip[0], this.lip[1], 0).applyMatrix4(this.c.mat).y; }
  step(dt) {
    const { m, c: k, n } = this, { soil, water, grains } = m.world, M = k.mat;
    for (let i = 0; i < n; i++) { this.prev[i].copy(this.cur[i]); this.cur[i].set(this.lip[0], this.lip[1], ((i + 0.5) / n - 0.5) * this.width).applyMatrix4(M); }
    if (this.first) { this.first = false; this.shell.forEach((s, i) => this.shellPrev[i].copy(s).applyMatrix4(M)); return; }
    const v = this.v.subVectors(this.cur[n >> 1], this.prev[n >> 1]).divideScalar(dt), sp = v.length(); if (sp > 25) return;
    t1.set(...this.tip, 0).transformDirection(M); t2.set(...this.inn, 0).transformDirection(M);
    // Soil only comes along when the bucket rakes it, slides under it or lifts it. Pushing the arm
    // straight down, sideways or back-first presses the ground and collects nothing.
    // rake: moving mouth first. under: sliding a level shovel into a face. raise: lifting with the mouth up.
    const mouth = M.elements[5], rake = Math.max(0, v.x * M.elements[4] + v.z * M.elements[6]) * 1.5, under = Math.max(0, v.x * t1.x + v.z * t1.z) * clamp(this.shovel ? (t2.y - 0.15) * 3 : (mouth - 0.6) * 4), raise = Math.max(0, v.y) * clamp(this.shovel ? t2.y * 1.5 : (mouth - 0.35) * 2.5);
    const drag = rake > 0.6 * sp && sp > 0.25; if (drag) this.packed = true; // dragged mouth first, the soil ahead keeps the load in
    // A digger bucket has to move mostly mouth first, and not just creep while the arm is leaning on it.
    const drawn = this.shovel ? rake : 0.92 * sp * clamp((rake / 1.5 / (sp + 1e-6) - 0.55) * 4) * clamp((sp - 0.12) * 8), grab = sp > 0.015 ? clamp((drawn + under + raise) / sp * 2 - 0.85) : 0, enter = grab > 0.02, full = k.vol > Math.min(k.fits, k.capacity * clamp(0.85 + mouth * 1.8, drag ? 0.95 : 0.08, 1)); // a mouth facing down holds little
    // Is the mouth of the bucket still in the ground?
    { let q = 0; for (const e of [0.15, 0.5, 0.85]) { p.lerpVectors(this.cur[0], this.cur[n - 1], e); if (soil.heightAt(p.x, p.z) > p.y + 0.06) q++; p.addScaledVector(t2.set(0, 1, 0).transformDirection(M), 0.25); if (soil.heightAt(p.x, p.z) > p.y) q++; } if (q < 3 || (v.x * M.elements[4] + v.z * M.elements[6] < -0.3 * sp && sp > 0.1)) this.packed = false; if (q >= 3 && (this.packed || mouth > 0.35)) k.held = 0.12;
      if (k.held <= 0 || !k.held) k.reach = 0; k.reach = mouth > 0.35 ? 9 : k.reach + (rake / 1.5) * dt * 0.6; if (!(k.held > 0)) k.fits = 9; t2.set(...this.inn, 0).transformDirection(M); }
    let area = 0, sig = 0; const w = this.width / n;
    for (let i = 0; i < n; i++) {
      // Resistance comes from the uncut soil just ahead of the edge.
      p.copy(this.cur[i]).addScaledVector(v, 0.16 / (sp + 1e-3)); const u = soil.idx(p.x, p.z), uh = u < 0 ? 0 : Math.min(soil.H[u] - p.y, this.slice);
      if (uh > 0) { area += w * uh; sig += w * uh * cutStress(soil, u, clamp(1 - soil.L[u] / uh)) * (1 + uh * 0.5); }
    }
    // No more soil than the edge has really swept through, however fast loose sand slides in behind it.
    this.swept = Math.min(0.12, (this.swept || 0) + area * sp * dt * 1.7); if (!enter) this.swept = 0;
    const hv = Math.hypot(v.x, v.z), shove = hv > 0.35 * sp && hv > 0.04; this.moved = shove ? Math.min(0.12, (this.moved || 0) + area * hv * dt * 1.7 * (1 - grab)) : 0; // what does not go in is ploughed aside
    for (let i = 0; i < n; i++) {
      const A = this.prev[i], C = this.cur[i], st = Math.max(1, Math.ceil(A.distanceTo(C) / 0.1));
      for (let s = 1; s <= st; s++) {
        p.lerpVectors(A, C, s / st); const q = soil.idx(p.x, p.z); if (q < 0) continue;
        let dep = soil.H[q] - p.y; const W = water.W[q];
        if (W > 0.04 && dep < W * 0.9 && dep > -W && k.water + k.vol * 0.6 < k.struck && soil.H[q] + W > p.y + 0.05 && _up(M) > 0.1) k.water += water.take(q, Math.min(W * 0.25, 0.02)); // scooping water
        if (dep <= 0) continue;
        
        if (shove && this.moved > 1e-4) { const h = Math.min(dep, this.slice, this.moved / CELL) * (1 - grab), o = soil.cut(q, h); if (o.v > 0) { this.moved -= o.v; soil.shed(p.x, p.z, v.x / hv, v.z / hv, o.v, o.e, o.k, o.g, o.m); dep = soil.H[q] - p.y; if (dep <= 0) continue; } }
        if (!enter || this.swept < 1e-5) continue;
        dep = Math.min(dep * grab, this.slice, this.swept / CELL); const t = soil.cut(q, dep); if (t.v <= 0) continue; this.swept -= t.v;
        if (!full) { a.copy(p).applyMatrix4(k.inv); k.add(a.x - this.dx, a.z, t.v, t.e, t.k, t.g, t.m); }
        else { const h = Math.hypot(v.x, v.z) + 1e-4; soil.shed(p.x, p.z, v.x / h, v.z / h, t.v, t.e, t.k, t.g, t.m); }
        if (t.m < 0.25 && Math.random() < t.v * 2) grains.dust(p.x, soil.H[q] + 0.1, p.z, 0.6, t.e, t.k);
      }
    }
    this.F = Math.min(area > 0 ? sig + area * area * 9e3 : 0, this.maxF || 2e5); m.dig = Math.max(m.dig, Math.min(1, (this.F / 6e4) * Math.min(1, sp * 2)));
    if (this.F > 0 && sp > 1e-3) { f.copy(v).multiplyScalar(-this.F * (enter ? 1 : 1.6) / (sp + 0.12)); m.react(this.lk, this.cur[n >> 1], f); }
    // Payload hangs on the cylinders too.
    b.setFromMatrixPosition(M); f.set(0, -k.mass() * 9.81, 0); for (let l = this.lk; l; l = l.parent === -1 ? null : m.link(l.parent)) if (l.input && l.tmax) { nr.setFromMatrixPosition(l.world); d.copy(AX[l.axis]).transformDirection(l.world); l.load += 0.6 * c.subVectors(b, nr).cross(f).dot(d); }
    // Shell against ground: bearing pressure can lift the machine; loose soil gets pushed and tamped.
    const ar = this.shellA;
    for (let i = 0; i < this.shell.length; i++) {
      p.copy(this.shell[i]).applyMatrix4(M); a.subVectors(p, this.shellPrev[i]).divideScalar(dt); this.shellPrev[i].copy(p);
      m.press(this.lk, p, h1.copy(a), ar, false);
    }
  }
}
const _up = M => M.elements[5];

// Dozer blade: carries a rolling prism of soil ahead of it, spilling at both ends.
export class Blade {
  constructor(m, o) { this.m = m; Object.assign(this, o); this.lk = m.by[o.link]; this.seen = new Int32Array(N * N); this.tick = 0; this.pile = 0; this.v = 0; this.last = V(); this.F = 0; }
  edgeY() { return a.set(...this.edge).applyMatrix4(this.lk.world).y; }
  step(dt) {
    const { m } = this, { soil, grains, water } = m.world, W = this.lk.world, T = ++this.tick;
    a.set(...this.edge).applyMatrix4(W); const vx = (a.x - this.last.x) / dt, vz = (a.z - this.last.z) / dt; this.last.copy(a);
    up.set(0, 0, 1).transformDirection(W); fwd.set(1, 0, 0).transformDirection(W); const h = Math.hypot(fwd.x, fwd.z); fwd.set(fwd.x / h, 0, fwd.z / h);
    const v = vx * fwd.x + vz * fwd.z; if (Math.abs(v) > 20) return; this.v = v;
    const e = a.clone(), n = Math.round(this.width / 0.1), dir = v >= 0 ? 1 : -1; let pile = 0, cut = 0, sig = 0, press = 0, pn = 0;
    const s0 = dir > 0 ? -0.45 : -0.12, s1 = dir > 0 ? 0.06 : 0.12;
    for (let i = 0; i <= n; i++) {
      const u = (i / n - 0.5) * this.width, yb = e.y + up.y * u, bx = e.x + up.x * u, bz = e.z + up.z * u;
      const ahead = soil.idx(bx + fwd.x * 0.45, bz + fwd.z * 0.45); if (ahead >= 0) { const q = clamp(soil.H[ahead] - yb, 0, this.height * 1.2); pile += q / (n + 1); }
      const here = soil.idx(bx + fwd.x * 0.22, bz + fwd.z * 0.22); if (here >= 0 && soil.H[here] > yb) { press += soil.H[here] - yb; pn++; if (soil.C[here] > yb) { cut += this.width / (n + 1) * (soil.C[here] - yb); sig += this.width / (n + 1) * (soil.C[here] - yb) * cutStress(soil, here, 1); } }
      if (Math.abs(v) < 0.02) continue;
      for (let s = s0; s <= s1; s += 0.1) {
        const x = bx + fwd.x * s, z = bz + fwd.z * s, q = soil.idx(x, z); if (q < 0 || this.seen[q] === T) continue; this.seen[q] = T;
        let o = soil.H[q] - yb; if (o <= 0.002) continue;
        if (dir > 0) o = Math.min(o, this.height, 0.45); else o = Math.min(o, 0.3, soil.L[q]);
        const t = soil.cut(q, o); if (t.v <= 0) continue;
        const to = dir > 0 ? 0.34 - s + Math.random() * 0.14 : -0.36 - s, vol = t.v; if (dir > 0) soil.shed(x, z, fwd.x, fwd.z, vol, t.e, t.k, t.g, t.m, 0.34 - s); else soil.addAt(x + fwd.x * to, z + fwd.z * to, vol, t.e, t.k, t.g, t.m);
        if (t.m < 0.25 && Math.random() < vol * 0.7) grains.dust(x + fwd.x * 0.4, soil.H[q] + 0.4, z + fwd.z * 0.4, 0.9, t.e, t.k);
        if (water.W[q] > 0.01) water.push(q, vx, vz, 0.3);
      }
    }
    this.pile = pile;
    const w = this.width, F = w * (0.5 * 16e3 * 3.0 * pile * pile + 1500 * pile) + sig; this.F = F; m.dig = Math.max(m.dig, Math.min(1, F / 9e4 * Math.min(1, Math.abs(v) * 2)));
    f.set(0, 0, 0); if (v > 0) f.addScaledVector(fwd, -Math.min(F, 2.6e5) * v / (v + 0.08)); else f.addScaledVector(fwd, Math.min(F, 2e4) * v / (v - 0.1) * 0.4);
    if (pn) f.y += Math.min(press / pn * 1.3e6, (v > 0.1 ? 38e3 : 150e3)) * w / 3.2; e.y += 0.25; m.react(this.lk, e, f);
  }
}

// Ripper shanks break up compact ground so the blade can move it.
export class Ripper {
  constructor(m, o) { this.m = m; Object.assign(this, o); this.lk = m.by[o.link]; this.last = V(); }
  step(dt) {
    const { m } = this, { soil } = m.world;
    for (const s of this.shanks) {
      p.set(...s).applyMatrix4(this.lk.world); const i = soil.idx(p.x, p.z); if (i < 0) continue; const dep = soil.H[i] - p.y; if (dep <= 0.02) continue;
      m.body.pointVel(p, a); const v = Math.hypot(a.x, a.z), F = Math.min(6e4, dep * 0.28 * cutStress(soil, i, clamp(1 - soil.L[i] / dep)) * 1.6);
      f.set(-a.x, 0, -a.z).multiplyScalar(F / (v + 0.1)); f.y = Math.min(3.5e4, dep * 5e4) * (v > 0.1 ? 0.3 : 1); m.react(this.lk, p, f); m.dig = Math.max(m.dig, Math.min(1, F / 4e4) * Math.min(1, v * 2));
      if (v > 0.05) for (const o of [0, 1, -1, N, -N]) { const q = i + o, z = Math.min(0.06, soil.C[q] - p.y); if (z > 0) { soil.loosen(q, z * Math.min(1, v * dt * 8)); soil.touch(q); soil.F[q] = 0.6; } }
    }
  }
}

// Mouldboard plough: each share cuts a furrow slice and turns it to the right.
export class Plough {
  constructor(m, o) { this.m = m; Object.assign(this, o); this.lk = m.by[o.link]; }
  step(dt) {
    const { m } = this, { soil } = m.world;
    fwd.set(1, 0, 0).transformDirection(this.lk.world); lat.set(0, 0, 1).transformDirection(this.lk.world);
    for (const s of this.shares) {
      p.set(...s).applyMatrix4(this.lk.world); const i = soil.idx(p.x, p.z); if (i < 0) continue; const dep = soil.H[i] - p.y; if (dep <= 0.02) continue;
      m.body.pointVel(p, a); const v = a.dot(fwd), dd = Math.min(dep, 0.32);
      const F = dd * 0.34 * cutStress(soil, i, 0.8) * 0.42 * (1 + 0.15 * v * v); f.copy(a).setY(0).multiplyScalar(-F / (Math.hypot(a.x, a.z) + 0.12)); f.y = v > 0.2 ? -F * 0.15 : Math.min(2e4, dep * 1.2e5); m.react(this.lk, p, f);
      m.dig = Math.max(m.dig, Math.min(1, F / 1.2e4) * Math.min(1, Math.abs(v))); if (v < 0.15) continue;
      const k = Math.min(1, v * dt / DX * 1.6);
      for (const o of [-0.1, 0.1]) {
        const x = p.x + lat.x * o, z = p.z + lat.z * o, q = soil.idx(x, z); if (q < 0) continue; const t = soil.cut(q, Math.max(0, soil.H[q] - p.y) * k * 0.9); if (t.v <= 0) continue;
        const r = 0.38 + Math.random() * 0.12; soil.addAt(x + lat.x * r, z + lat.z * r, t.v, t.e, t.k, t.g, Math.max(t.m, 0.38));
      }
    }
  }
}
export { CELL };
