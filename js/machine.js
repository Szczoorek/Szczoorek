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
import { Body } from './rigid.js';
import { DX, CELL, N } from './soil.js';
import { clamp, lerp } from './noise.js';

const V = () => new Vector3();
const a = V(), b = V(), c = V(), d = V(), f = V(), p = V(), up = V(), fwd = V(), lat = V(), nr = V(), t1 = V(), t2 = V();
const m4 = new Matrix4(), I3 = new Matrix3(), AX = { x: new Vector3(1, 0, 0), y: new Vector3(0, 1, 0), z: new Vector3(0, 0, 1) }, ONE = new Vector3(1, 1, 1), Q = new Quaternion();
const sgn = x => x < 0 ? -1 : 1;

export class Machine {
  constructor(spec, world, x, z, yaw = 0) {
    this.spec = spec; this.world = world; this.name = spec.name; this.on = false; this.assist = true;
    this.in = {};                             // axis values -1..1 written by the player
    this.links = spec.links.map((l, i) => ({ ...l, i, parent: l.parent ?? -1, local: new Matrix4(), world: new Matrix4(), q: l.q0 ?? 0, qd: 0, load: 0, comV: new Vector3(...(l.com || [0, 0, 0])) }));
    this.by = Object.fromEntries(this.links.map(l => [l.id, l]));
    this.units = spec.units.map(u => ({ ...u, lk: this.by[u.link || 'chassis'], pv: new Vector3(...u.p), w: 0, rot: 0, jx: 0, jy: 0, N: 0, pen: 0, slip: 0, travel: 9, steer: 0, contact: V(), pos: V() }));
    this.track = [{ v: 0, s: 0 }, { v: 0, s: 0 }];
    this.colliders = (spec.colliders || []).map(k => ({ lk: this.by[k[0]], lp: new Vector3(k[1], k[2], k[3]), old: null, s: { p: V(), r: k[4], ground: k[5] !== 'tool' && k[5] !== 'wheel', mv: V(), dry: k[5] === 'dry' } }));
    const y = Math.max(...spec.units.map(u => { a.set(...u.p).applyAxisAngle(AX.y, yaw); return world.soil.heightAt(x + a.x, z + a.z); }));
    this.body = world.add(new Body({ pos: new Vector3(x, y + 0.03, z), quat: new Quaternion().setFromAxisAngle(AX.y, yaw), mass: 1, spheres: this.colliders.map(k => k.s), mu: 0.35, roll: 0, type: 'machine' }));
    this.body.machine = this; this.com = V(); this.origin = new Vector3(x, y + 0.03, z); this.frame = new Matrix4();
    let vol = 0; for (const k of this.colliders) vol += 4.19 * k.s.r ** 3; this.body.solid = Math.min(0.9, (spec.mass / (spec.density || 3800)) / vol);
    this.containers = []; this.tools = (spec.tools || []).map(o => new o.type(this, o));
    this.rpm = 0; this.loadF = 0; this.hyd = 0; this.dig = 0; this.marks = []; this.grade = null; this.steer = 0; this.stuck = 0;
    this.pose(1 / 120); this.composite();
    this.body.pos.copy(this.com).applyQuaternion(this.body.quat).add(this.origin); this.body.update(); this.pose(1 / 120);
  }
  get speed() { return this.body.vel.dot(fwd.set(1, 0, 0).applyQuaternion(this.body.quat)); }

  joints(dt) {
    let work = 0;
    for (const l of this.links) {
      if (!l.axis || !l.input) continue;
      let u = this.on ? clamp((this.in[l.input] || 0) * (l.sign || 1), -1, 1) : 0;
      if (l.grade && this.grade !== null && Math.abs(u) < 0.05) u = clamp((this.grade - this.tools[0].edgeY()) * 7, -1, 1) * (l.sign || 1);
      let want = u * (u > 0 ? l.rate : l.rateDn || l.rate);
      const r = l.load / (l.load > 0 && l.tdn ? l.tdn : l.tmax); // external moment over cylinder capacity (relief valve)
      if (want * r < 0) want *= clamp(1.25 - Math.abs(r));
      if (Math.abs(r) > 1.05) want += sgn(r) * Math.min(0.5, (Math.abs(r) - 1.05) * 0.8);
      const k = l.accel || 5; l.qd += clamp(want - l.qd, -l.rate * k * dt, l.rate * k * dt);
      const o = l.q; l.q = clamp(l.q + l.qd * dt, l.min, l.max); if (l.q === l.min || l.q === l.max) { if (o !== l.q && Math.abs(l.qd) > l.rate * 0.6) this.clank = Math.abs(l.qd / l.rate); l.qd = 0; }
      if (l.hold && this.assist && Math.abs(u) < 0.05) { // keep the bucket at its angle to the horizon
        let t = 0; for (let k = this.link(l.parent); k && k.axis === 'z'; k = k.parent === -1 ? null : this.link(k.parent)) t += k.q - (k.po ?? k.q);
        l.q = clamp(l.q - t, l.min, l.max);
      }
      work += Math.abs(l.qd / l.rate) * (0.35 + Math.min(1, Math.abs(r))) * (l.power || 1);
    }
    for (const l of this.links) l.po = l.q;
    this.hyd += (Math.min(1.5, work) - this.hyd) * 0.1;
  }
  angle(l) { return l.q - (l.comp ? l.comp * this.link(l.parent).q : 0); }
  link(x) { return typeof x === 'number' ? this.links[x] : this.by[x]; }

  pose(dt) {                                   // forward kinematics, colliders, containers
    const B = this.body; this.origin.copy(this.com).applyQuaternion(B.quat).negate().add(B.pos);
    this.frame.compose(this.origin, B.quat, ONE);
    for (const l of this.links) {
      if (l.axis) { Q.setFromAxisAngle(AX[l.axis], this.angle(l)); l.local.compose(a.set(...l.at), Q, ONE); } else if (l.at) l.local.makeTranslation(...l.at);
      if (l.parent !== -1) l.local.premultiply(this.link(l.parent).local);
      l.world.multiplyMatrices(this.frame, l.local);
    }
    for (const k of this.colliders) {
      const s = k.s; a.copy(k.lp).applyMatrix4(k.lk.local);
      if (k.old) s.mv.subVectors(a, k.old).divideScalar(dt).applyQuaternion(B.quat); else k.old = V();
      if (s.mv.lengthSq() > 64) s.mv.set(0, 0, 0);
      k.old.copy(a); s.p.copy(a).sub(this.com);
    }
    for (const k of this.containers) k.setPose(m4.multiplyMatrices(k.link.world, k.frame), dt);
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
    const B = this.body; d.subVectors(c, this.com).applyQuaternion(B.quat); B.pos.add(d); B.vel.add(t1.crossVectors(B.ang, d)); this.com.copy(c);
    B.mass = M; B.im = 1 / M; B.I.set(xx, xy, xz, xy, yy, yz, xz, yz, zz); B.iIl.copy(B.I).invert(); this.weight = M * 9.81;
  }

  drive(dt) {
    const S = this.spec, I = this.in, th = this.on ? clamp(I.drive || 0, -1, 1) : 0, st = this.on ? clamp(I.steer || 0, -1, 1) : 0, fast = I.fast ? 1 : 0.55;
    const sp = this.speed; let demand = 0;
    if (S.tracked) {
      const vm = S.vmax * fast;
      for (let s = 0; s < 2; s++) {            // 0 left, 1 right; hydrostatic, independent
        const k = this.track[s], want = clamp(th + (s ? -1 : 1) * st * (Math.abs(th) > 0.1 ? 0.62 : 0.72) * (th < -0.1 ? -1 : 1), -1, 1) * vm;
        k.want = want; let F = clamp((want - k.v) * S.trackGain, -S.trackForce, S.trackForce); k.F = F; demand += Math.abs(F * k.v) / S.power + Math.abs(F) / S.trackForce * 0.15;
        k.v += (F - (k.R || 0)) / S.trackMass * dt; k.R = 0; k.s += k.v * dt;
      }
    } else {
      const steer = S.steerMax * st * (1 - 0.55 * clamp(Math.abs(sp) / S.vmax));
      this.steer += clamp(steer - this.steer, -S.steerRate * dt, S.steerRate * dt);
      if (this.by.artic) { const l = this.by.artic; l.q = -this.steer; }
    }
    return { th, fast, sp, demand };
  }

  traction(dt, D) {
    const { soil, water, grains } = this.world, S = this.spec, B = this.body; let demand = D.demand, slipSum = 0;
    up.set(0, 1, 0).applyQuaternion(B.quat);
    const nU = this.units.length, driven = this.units.filter(u => u.drive).length || 1;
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
      u.pen = pen; const drop = Math.sqrt(R * R - so * so);
      u.contact.set(p.x + fwd.x * so, p.y + fwd.y * so - drop + Math.min(pen, 0.3), p.z + fwd.z * so);
      if (!tr) {
        const want = D.th * S.vmax * D.fast / R, brake = Math.abs(D.th) < 0.05 || want * D.sp < -0.5;
        const lim = brake ? S.brake : Math.min(S.torque, S.power / driven / Math.max(0.4, Math.abs(u.w))) * (u.drive ? 1 : 0);
        const T = clamp((want - u.w) * S.wheelGain, -lim, lim); if (!brake) demand += Math.abs(T * u.w) / S.power + Math.abs(T) / S.torque / driven * 0.25;
        u.w += (T - (u.Fx || 0) * R) / u.I * dt; u.rot += u.w * dt; if (!this.on && Math.abs(u.w) < 0.02) u.w = 0;
      } else u.rot = this.track[u.track].s / R;
      u.Fx = 0;
      const i = soil.idx(u.contact.x, u.contact.z);
      if (pen <= 0 || i < 0) { u.N = 0; u.jx *= 0.9; u.jy *= 0.9; continue; }
      soil.normalAt(u.contact.x, u.contact.z, nr, 0.3); if (nr.y < 0.6) nr.set(nr.x, 0.8, nr.z).normalize();
      B.pointVel(u.contact, a); const vn = a.dot(nr);
      const m = B.mass / nU, k0 = m * 9.81 / u.sag; // progressive spring so hard landings do not bottom out
      let Nf = k0 * pen * (1 + pen * 3) - 0.75 * Math.sqrt(k0 * m) * vn; Nf = clamp(Nf, 0, m * 9.81 * 7); u.N = Nf;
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
      const rr = Nf * (0.025 + 0.07 * loose + 0.22 * mud) + W * W * 1800 * Math.abs(vl) * u.width; const Fr = -rr * clamp(vl * 4, -1, 1);
      if (tr) this.track[u.track].R += Fx; else u.Fx = Fx;
      f.copy(fwd).multiplyScalar(Fx + Fr).addScaledVector(lat, Fy).addScaledVector(nr, Nf); B.applyForce(f, u.contact);
      u.slip = Math.abs(sx); slipSum += Math.min(2, Math.abs(sx));
      this.rut(u, i, Nf, Math.max(Math.abs(vd), Math.abs(vl)) * dt, Math.abs(sx) * dt, mud, tr);
      const act = Math.max(Math.abs(vd), Math.abs(vl));
      if (act > 0.8 && M < 0.33 && W < 0.01 && soil.grass[i] < 0.4 && Math.random() < act * 0.006) grains.dust(u.contact.x - fwd.x * R * 0.6 * sgn(vl), u.contact.y, u.contact.z - fwd.z * R * 0.6 * sgn(vl), 0.5 + act * 0.07, soil.E[i], soil.K[i]);
      if (W > 0.04 && act > 1 && Math.random() < act * 0.03) grains.burst(i, u.contact.x, u.contact.z, 2, act * 0.45, a.x, a.z);
      if (mud > 0.4 && Math.abs(sx) > 0.7 && Math.random() < 0.2) { const t = soil.cut(i, 0.004); grains.spawn(1, u.contact.x, u.contact.y + 0.1, u.contact.z, -fwd.x * vd * 0.6, 1.5 + Math.random() * 1.5, -fwd.z * vd * 0.6, t.v, t.e, t.k, t.g, t.m); }
    }
    this.slip = slipSum / nU;
    const idle = this.on ? 0.32 : 0, ask = Math.min(1.2, demand + this.hyd * 0.7);
    this.loadF += (ask - this.loadF) * 0.06; this.rpm += ((this.on ? idle + 0.62 * Math.min(1, ask + (Math.abs(D.th) > 0.05 ? 0.25 : 0)) - 0.12 * Math.max(0, ask - 0.85) : 0) - this.rpm) * 0.035;
  }
  // Wheels squeeze loose soil down and sideways; spinning ones dig themselves in.
  rut(u, i, Nf, travel, slip, mud, tr) {
    const soil = this.world.soil; if (travel < 1e-5 && slip < 1e-5) return;
    const w = u.width, P = Nf / (w * (tr ? 0.5 : 0.45)), press = clamp(P / 130000), n = Math.max(1, Math.round(w / DX)), len = 0.45;
    for (let k = 0; k < n; k++) {
      const o = ((k + 0.5) / n - 0.5) * w, x = u.contact.x + lat.x * o, z = u.contact.z + lat.z * o, q = soil.idx(x, z); if (q < 0) continue;
      if (soil.H[q] < u.contact.y - 0.12) continue;
      const L = soil.L[q]; soil.grass[q] = Math.max(0, soil.grass[q] - travel * 0.5 - slip * 2);
      if (L > 0.004) {
        soil.compact(q, L * 0.35 * press * Math.min(1, travel / len));
        const s = L * (0.05 * press + 0.28 * mud) * Math.min(1, travel / len) + (0.10 + 0.3 * mud) * L * Math.min(0.5, slip / len);
        if (s > 2e-5) { const side = (w / 2 + 0.12) * sgn(o || 1), e = soil.idx(u.contact.x + lat.x * side, u.contact.z + lat.z * side); if (e >= 0 && e !== q && soil.H[e] < u.contact.y + 0.4) { const t = soil.cut(q, Math.min(s, 0.02)); soil.add(e, t.v, t.e, t.k, t.g, t.m); } }
        soil.touch(q);
      } else if (mud > 0.2 || slip > 0.004) soil.loosen(q, Math.min(0.004, (0.02 * mud + 0.03) * slip + 0.004 * mud * travel));
    }
    u.travel += Math.max(travel, slip);
    if (u.mark && u.travel > u.mark) { u.travel = 0; const W = this.world.water.W[i]; if (W < 0.05) this.marks.push({ x: u.contact.x, z: u.contact.z, a: Math.atan2(fwd.z, fwd.x), w, l: u.mark * 1.12, tr, k: clamp(0.35 + soil.L[i] * 2.5 + mud) * (soil.grass[i] > 0.5 ? 0.35 : 1) }); }
  }

  step(dt) {
    const B = this.body, D = this.drive(dt); this.joints(dt);
    this.composite(); this.pose(dt); B.update();
    this.traction(dt, D);
    for (const l of this.links) l.load = 0;
    this.dig *= 0.9;
    for (const t of this.tools) t.step(dt);
    for (const k of this.containers) k.step(dt, this.world.grains);
    // Slewing the upper structure twists the tracks the other way.
    const s = this.by.slew; if (s) { const al = (s.qd - (s.pq || 0)) / dt; s.pq = s.qd; f.copy(up).multiplyScalar(-al * s.mass * 2.2); B.torque.add(f); }
    if (this.on && this.world.exhaust) this.world.exhaust(this, dt);
    // Site boundary.
    for (const k of ['x', 'z']) { const o = Math.abs(B.pos[k]) - 47.5; if (o > 0) { f.set(0, 0, 0); f[k] = -sgn(B.pos[k]) * o * B.mass * 6 - B.vel[k] * B.mass * 2; B.applyForce(f, B.pos); } }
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
    B.pos.y = this.world.soil.heightAt(B.pos.x, B.pos.z) + 1.9; B.vel.set(0, 0, 0); B.ang.set(0, 0, 0); for (const u of this.units) u.w = 0; B.update(); this.pose(1);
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
    const enter = v.dot(t1) * 0.7 + v.dot(t2) * 0.7 > 0.12 * sp && sp > 0.015, full = k.vol > k.capacity;
    let area = 0, sig = 0; const w = this.width / n;
    for (let i = 0; i < n; i++) {
      // Resistance comes from the uncut soil just ahead of the edge.
      p.copy(this.cur[i]).addScaledVector(v, 0.16 / (sp + 1e-3)); const u = soil.idx(p.x, p.z), uh = u < 0 ? 0 : Math.min(soil.H[u] - p.y, this.slice);
      if (uh > 0) { area += w * uh; sig += w * uh * cutStress(soil, u, clamp(1 - soil.L[u] / uh)) * (1 + uh * 0.5); }
      const A = this.prev[i], C = this.cur[i], st = Math.max(1, Math.ceil(A.distanceTo(C) / 0.1));
      for (let s = 1; s <= st; s++) {
        p.lerpVectors(A, C, s / st); const q = soil.idx(p.x, p.z); if (q < 0) continue;
        let dep = soil.H[q] - p.y; const W = water.W[q];
        if (W > 0.04 && dep < W * 0.9 && dep > -W && k.water + k.vol * 0.6 < k.struck && soil.H[q] + W > p.y + 0.05 && _up(M) > 0.1) k.water += water.take(q, Math.min(W * 0.25, 0.02)); // scooping water
        if (dep <= 0) continue;
        
        if (!enter) continue;
        dep = Math.min(dep, this.slice); const t = soil.cut(q, dep); if (t.v <= 0) continue;
        if (!full) { a.copy(p).applyMatrix4(k.inv); k.add(a.x - this.dx, a.z, t.v, t.e, t.k, t.g, t.m); }
        else { const h = Math.hypot(t1.x, t1.z) + 1e-4, r = 0.3 + Math.random() * 0.25; soil.addAt(p.x + t1.x / h * r, p.z + t1.z / h * r, t.v, t.e, t.k, t.g, t.m); }
        if (t.m < 0.3 && Math.random() < t.v * 6) grains.dust(p.x, soil.H[q] + 0.1, p.z, 0.6, t.e, t.k);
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
      const q = soil.idx(p.x, p.z); if (q < 0) continue; const pen = soil.H[q] - p.y; if (pen <= 0.01) continue;
      const cf = clamp(1 - soil.L[q] / pen), cap = lerp(45e3, 380e3, cf) * ar * (1 + pen * 2), vy = -a.y;
      const Fn = clamp(pen * 9e5 * ar + vy * 2.2e5 * ar, 0, cap), vh = Math.hypot(a.x, a.z);
      f.set(-a.x / (vh + 0.1) * Fn * 0.45, Fn, -a.z / (vh + 0.1) * Fn * 0.45); m.react(this.lk, p, f);
      if (soil.L[q] > 0.003) {
        if (vh > 0.08) { const s = Math.min(pen * 0.35, 0.03, soil.L[q]), t = soil.cut(q, s); soil.addAt(p.x + a.x / vh * 0.32, p.z + a.z / vh * 0.32, t.v, t.e, t.k, t.g, t.m); }
        else if (vy > 0.02) { soil.compact(q, Math.min(soil.L[q] * 0.15, 0.01)); soil.touch(q); }
      } else if (vh > 0.15 && pen > 0.06) soil.loosen(q, 0.006);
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
        const to = dir > 0 ? 0.34 - s + Math.random() * 0.14 : -0.36 - s, vol = t.v; soil.addAt(x + fwd.x * to, z + fwd.z * to, vol, t.e, t.k, t.g, t.m);
        if (t.m < 0.32 && Math.random() < vol * 1.2) grains.dust(x + fwd.x * 0.4, soil.H[q] + 0.4, z + fwd.z * 0.4, 0.9, t.e, t.k);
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
