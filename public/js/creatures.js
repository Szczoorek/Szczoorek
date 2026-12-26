// How monsters look and move. Every view has the same small interface:
//   root, u (material uniforms), spawn(), move(speed), attack(seconds until the hit, kind), hit(), die(), update(dt)
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { A, Rig, characterMaterial } from './assets.js';

const hitAt = { '1H_Melee_Attack_Chop': 0.42, '1H_Melee_Attack_Slice_Diagonal': 0.4, '1H_Melee_Attack_Jump_Chop': 0.5, '2H_Melee_Attack_Chop': 0.5, '2H_Melee_Attack_Slice': 0.42, 'Dualwield_Melee_Attack_Stab': 0.42, 'Unarmed_Melee_Attack_Punch_A': 0.4, 'Spellcast_Shoot': 0.45, 'Spellcast_Raise': 0.45, 'Spellcast_Summon': 0.4 };

export class SkeletonView {
  constructor(char, o) {
    this.rig = new Rig(char, 'skel'); this.o = o; this.root = this.rig.root; this.u = this.rig.u; this.scale = o.scale || 1; this.root.scale.setScalar(this.scale);
    this.u.uGlow.value.set(o.eyes || '#ffb02e').multiplyScalar(5); this.rig.hold(o.hold || []);
    if (o.crown) this.crown();
    this.busy = 0;
  }
  crown() {
    const g = [new THREE.CylinderGeometry(0.46, 0.42, 0.2, 14, 1, true)]; for (let i = 0; i < 7; i++) { const c = new THREE.ConeGeometry(0.1, 0.34, 4), a = (i / 7) * 6.283; c.translate(Math.cos(a) * 0.45, 0.24, Math.sin(a) * 0.45); g.push(c); }
    const m = new THREE.Mesh(mergeGeometries(g.map((x) => x.toNonIndexed())), new THREE.MeshStandardMaterial({ color: '#ffc23d', metalness: 0.9, roughness: 0.25, side: THREE.DoubleSide, emissive: '#7a3a00', emissiveIntensity: 0.6 }));
    m.position.y = 1.12; m.castShadow = true; this.root.getObjectByName('head').add(m);
  }
  spawn() { this.busy = 1.5; this.rig.play('Spawn_Ground_Skeletons', 'F', { once: true, restart: true, fade: 0, speed: 2.4 }); }
  move(speed) {
    this.speed = speed; if (this.busy > 0) return;
    if (speed < 0.3) this.rig.play(this.o.idle || 'Idle_Combat', 'F', { fade: 0.2 }); else this.rig.play(this.o.walk, 'F', { fade: 0.2, speed: (speed / this.scale) / this.o.stride });
  }
  attack(wind, kind) { const c = kind || this.o.attack, d = this.rig.duration(c); const sp = (d * (hitAt[c] || 0.45)) / Math.max(0.1, wind); this.busy = Math.min(d / sp, wind + 0.55); this.rig.play(c, 'F', { once: true, restart: true, fade: 0.08, speed: sp }); }
  loop(clip, t, speed = 1) { this.busy = t; this.rig.play(clip, 'F', { fade: 0.12, speed }); }
  hit() { if (this.busy <= 0) { this.busy = 0.28; this.rig.play('Hit_A', 'F', { once: true, restart: true, fade: 0.05, speed: 1.6 }); } }
  die() { this.busy = 99; this.rig.play(Math.random() < 0.5 ? 'Death_A' : 'Death_C_Skeletons', 'F', { once: true, restart: true, fade: 0.06, speed: 1.35 }); }
  update(dt) { if (this.busy > 0) { this.busy -= dt; if (this.busy <= 0) this.move(this.speed || 0); } this.rig.update(dt); }
}

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _k = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
function tint(g, color, glow = 0, bone = 0) {
  g = g.index ? g.toNonIndexed() : g; g.computeVertexNormals(); const n = g.attributes.position.count, c = new THREE.Color(color), col = new Float32Array(n * 3), gl = new Float32Array(n).fill(glow), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { const k = 0.85 + 0.15 * Math.sin(i * 12.9); col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k; si[i * 4] = bone; sw[i * 4] = 1; }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', g.attributes.position); o.setAttribute('normal', g.attributes.normal); o.setAttribute('color', new THREE.BufferAttribute(col, 3)); o.setAttribute('glow', new THREE.BufferAttribute(gl, 1)); o.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); o.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); return o;
}

function spiderGeo() {
  const p = [], body = '#2b2230', dark = '#171219', mark = '#d8542a';
  const th = new THREE.IcosahedronGeometry(0.42, 1); th.scale(1, 0.72, 1.1); th.translate(0, 0, 0.2); p.push(tint(th, body, 0, 0));
  const ab = new THREE.IcosahedronGeometry(0.66, 2); ab.scale(1, 0.86, 1.2); ab.translate(0, 0.16, -0.72); p.push(tint(ab, dark, 0, 1));
  for (let i = 0; i < 5; i++) { const s = new THREE.OctahedronGeometry(0.15 - i * 0.014); s.scale(1.5, 0.45, 0.8); s.translate(0, 0.74 - i * i * 0.028, -0.42 - i * 0.2); p.push(tint(s, mark, 0.1, 1)); }
  for (const [x, y, r] of [[0.11, 0.12, 0.085], [0.25, 0.14, 0.06], [0.2, 0.25, 0.05], [0.08, 0.26, 0.045]]) for (const s of [-1, 1]) { const e = new THREE.IcosahedronGeometry(r, 1); e.translate(x * s, y, 0.6 - x * 0.4); p.push(tint(e, '#ffffff', 1, 0)); }
  for (const s of [-1, 1]) { const f = new THREE.ConeGeometry(0.07, 0.32, 5); f.rotateX(Math.PI * 0.86); f.translate(0.12 * s, -0.16, 0.6); p.push(tint(f, '#e9d8b8', 0, 0)); }
  return p;
}
function gourdGeo() {
  const src = A.props.pumpkin_orange_jackolantern.geo, g = src.toNonIndexed(), n = g.attributes.position.count, o = new THREE.BufferGeometry();
  const gl = new Float32Array(n), col = new Float32Array(n * 3).fill(1), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4); for (let i = 0; i < n; i++) { gl[i] = g.attributes.fx.getX(i) > 1 ? 1 : 0; sw[i * 4] = 1; }
  o.setAttribute('position', g.attributes.position); o.setAttribute('normal', g.attributes.normal); o.setAttribute('uv', g.attributes.uv); o.setAttribute('color', new THREE.BufferAttribute(col, 3)); o.setAttribute('glow', new THREE.BufferAttribute(gl, 1)); o.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); o.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); o.translate(0, -0.45, 0); return o;
}

const crawlers = {};
function crawlerProto(kind) {
  if (crawlers[kind]) return crawlers[kind];
  const sp = kind !== 'pumpkin', legs = [], n = sp ? 8 : 4;
  for (let i = 0; i < n; i++) {
    const side = i % 2 ? 1 : -1, row = i >> 1, a = sp ? [0.62, 0.15, -0.35, -0.95][row] : [0.75, -0.75][row];
    legs.push({ a: new THREE.Vector3(side * (sp ? 0.32 : 0.35), sp ? 0 : -0.25, sp ? 0.42 - row * 0.17 : a * 0.45), f: new THREE.Vector3(side * Math.cos(a * 0.8) * (sp ? 1.32 : 0.92), 0, Math.sin(a) * (sp ? 1.35 : 0.95) + (sp ? 0.12 : 0)), ph: ((row + (side > 0 ? 1 : 0)) % 2) * Math.PI + row * 0.25 });
  }
  const parts = sp ? spiderGeo() : [gourdGeo()], c1 = sp ? '#2a2029' : '#3f5a24', c2 = sp ? '#5a2a20' : '#2c4419', w = sp ? 0.075 : 0.1;
  legs.forEach((_, i) => { for (const [k, r0, r1, col] of [[0, w, w * 0.8, c1], [1, w * 0.78, w * 0.16, c2]]) { const g = new THREE.CylinderGeometry(r1, r0, 1, 6, 1); g.translate(0, 0.5, 0); const t = tint(g, col, 0, 2 + i * 2 + k); if (!sp) { const m = t.attributes.position.count; const uv = new Float32Array(m * 2); t.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); } parts.push(t); } });
  const geo = mergeGeometries(parts); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.6, 0), 2.4);
  if (!sp) { // legs reuse the atlas; point them at a white-ish texel so vertex colour shows
    const uv = geo.attributes.uv, gl = geo.attributes.skinIndex, sw = WHITE; for (let i = 0; i < uv.count; i++) if (gl.getX(i) >= 2) uv.setXY(i, sw[0], sw[1]);
  }
  return (crawlers[kind] = { geo, legs, sp });
}
const WHITE = [0, 0];
export function setWhiteTexel(uv) { WHITE[0] = uv[0]; WHITE[1] = uv[1]; }

/** Spiders and walking pumpkins: a body carried by legs that are solved with two-bone IK. */
export class CrawlerView {
  constructor(kind, o = {}) {
    const p = crawlerProto(kind); this.p = p; this.kind = kind; this.scale = o.scale || 1; this.root = new THREE.Group(); this.root.scale.setScalar(this.scale);
    this.bones = Array.from({ length: 2 + p.legs.length * 2 }, () => new THREE.Bone()); this.bones.forEach((b) => this.root.add(b));
    this.mat = characterMaterial({ vertexColors: true, roughness: p.sp ? 0.38 : 0.6, map: p.sp ? null : A.tex.forest }); this.u = this.mat.userData.u; this.u.uGlow.value.set(o.eyes || (p.sp ? '#ff3b1f' : '#ff8420')).multiplyScalar(p.sp ? 5 : 4);
    if (o.tint) this.u.uTintC.value.set(o.tint);
    this.mesh = new THREE.SkinnedMesh(p.geo, this.mat); this.mesh.castShadow = this.mesh.receiveShadow = true; this.root.add(this.mesh);
    this.root.updateMatrixWorld(true); this.mesh.bind(new THREE.Skeleton(this.bones, this.bones.map(() => new THREE.Matrix4())), new THREE.Matrix4());
    this.t = Math.random() * 9; this.speed = 0; this.h = p.sp ? 0.72 : 0.78; this.atk = 0; this.squash = 0; this.dead = 0; this.up = 1;
  }
  spawn() { this.up = 0; }
  move(s) { this.speed = s; }
  attack(wind) { this.atk = this.atkMax = wind; this.lunge = 0; }
  loop(_, t) { this.shiver = t; }
  hit() { this.squash = 1; }
  die() { this.dead = 0.001; }
  update(dt) {
    const { p, bones } = this, s = this.speed / this.scale; this.t += dt * (2 + s * (p.sp ? 3.1 : 3.4)); this.up = Math.min(1, this.up + dt * 1.6); this.squash = Math.max(0, this.squash - dt * 5); this.shiver = Math.max(0, (this.shiver || 0) - dt);
    let rear = 0, fwd = 0;
    if (this.atk > 0) { this.atk -= dt; const k = 1 - Math.max(0, this.atk) / this.atkMax; rear = Math.sin(Math.min(1, k * 1.2) * Math.PI * 0.5); if (this.atk <= 0) this.lunge = 1; }
    if (this.lunge > 0) { this.lunge = Math.max(0, this.lunge - dt * 4); fwd = this.lunge; }
    if (this.dead) this.dead = Math.min(1, this.dead + dt * 3);
    const swell = p.sp ? 0 : rear, y = (this.h + Math.sin(this.t * 2) * 0.035 * (1 + s * 0.3) + rear * (p.sp ? 0.22 : -0.2)) * (this.up * 1.0) * (1 - this.dead * 0.62), sq = 1 + this.squash * 0.18, sh = this.shiver > 0 || swell ? Math.sin(this.t * 60) * 0.03 : 0;
    const b = bones[0]; b.position.set(sh, y, fwd * 0.45); b.rotation.set(-rear * (p.sp ? 0.5 : 0.1) + fwd * 0.35, 0, Math.sin(this.t) * 0.04 + this.dead * 0.3); b.scale.set(sq + swell * 0.35, 2 - sq + swell * 0.3, sq + swell * 0.35);
    const a = bones[1]; a.position.copy(b.position); a.rotation.set(-rear * 0.3 + Math.sin(this.t * 0.7) * 0.05, Math.sin(this.t * 0.5) * 0.06, 0); a.scale.copy(b.scale);
    b.updateMatrix();
    p.legs.forEach((l, i) => {
      _v.copy(l.a).applyMatrix4(b.matrix); const c = this.t * 2 + l.ph, st = Math.min(0.5, s * 0.11), lift = Math.max(0, Math.sin(c)) * Math.min(0.4, 0.1 + s * 0.08);
      _w.copy(l.f); _w.z += Math.cos(c) * st; _w.y = s > 0.2 ? lift : 0; if (rear && p.sp && i < 2) { _w.y += rear * 1.25; _w.z += rear * 0.35 + fwd; } _w.multiplyScalar(0.4 + 0.6 * this.up); if (this.dead) { _w.x *= 1 - this.dead * 0.55; _w.z *= 1 - this.dead * 0.55; _w.y += this.dead * 0.55; }
      const L1 = p.sp ? 0.95 : 0.6, L2 = p.sp ? 1.15 : 0.75, d = Math.min(_v.distanceTo(_w), (L1 + L2) * 0.98), x = (L1 * L1 - L2 * L2 + d * d) / (2 * d), hh = Math.sqrt(Math.max(0, L1 * L1 - x * x));
      _k.copy(_w).sub(_v).normalize(); const kx = _v.x + _k.x * x, ky = _v.y + _k.y * x, kz = _v.z + _k.z * x, out = Math.hypot(_k.x, _k.z) || 1e-3; // bend the knee up and outwards
      _k.set(kx - (_k.x / out) * _k.y * hh * 0.98, ky + out * hh, kz - (_k.z / out) * _k.y * hh * 0.98);
      seg(bones[2 + i * 2], _v, _k); seg(bones[3 + i * 2], _k, _w);
    });
  }
}
const _d = new THREE.Vector3();
function seg(b, from, to) { _d.copy(to).sub(from); const l = _d.length() || 1e-3; b.position.copy(from); b.quaternion.setFromUnitVectors(UP, _d.divideScalar(l)); b.scale.set(1, l, 1); }

let wraithGeo;
function buildWraith() {
  const parts = [], prof = [[0.05, 2.15], [0.3, 2.08], [0.42, 1.85], [0.4, 1.6], [0.52, 1.35], [0.6, 0.95], [0.68, 0.5], [0.8, 0.05]].map(([x, y]) => new THREE.Vector2(x, y)), cloth = new THREE.LatheGeometry(prof, 18, 0.62, 6.283 - 1.24), q = cloth.attributes.position;
  for (let i = 0; i < q.count; i++) { const y = q.getY(i), a = Math.atan2(q.getZ(i), q.getX(i)); if (y < 0.1) q.setY(i, -0.25 + Math.abs(Math.sin(a * 5)) * 0.5); }
  const g = tint(cloth, '#33415e'); // chain weights: bone 0 at the shoulders to 4 at the hem
  const P = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight; for (let i = 0; i < P.count; i++) { const t = Math.min(3.999, Math.max(0, (1.6 - P.getY(i)) * 2.2)), k = Math.floor(t); si.setXYZW(i, k, k + 1, 0, 0); sw.setXYZW(i, 1 - (t - k), t - k, 0, 0); } parts.push(g);
  const inner = new THREE.LatheGeometry(prof.map((v) => new THREE.Vector2(v.x * 0.93, v.y - 0.03)), 14); const ig = tint(inner, '#05060b'); ig.attributes.skinIndex.array.set(new Uint16Array(ig.attributes.skinIndex.array.length)); parts.push(ig);
  for (const s of [-1, 1]) { const e = new THREE.IcosahedronGeometry(0.075, 1); e.scale(1.3, 0.8, 1); e.translate(0.14 * s, 1.84, 0.36); parts.push(tint(e, '#fff', 1));
    const arm = new THREE.CylinderGeometry(0.1, 0.26, 0.95, 8, 1, true); arm.rotateX(Math.PI / 2 + 0.15); arm.translate(0.44 * s, 1.35, 0.42); parts.push(tint(arm, '#33415e', 0, s < 0 ? 5 : 6)); for (let i = 0; i < 3; i++) { const c = new THREE.ConeGeometry(0.035, 0.42, 4); c.rotateX(Math.PI / 2 + 0.25); c.translate(0.44 * s + (i - 1) * 0.09, 1.38, 1.0); parts.push(tint(c, '#cfe6ff', 0.12, s < 0 ? 5 : 6)); } }
  const m = mergeGeometries(parts); m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.1, 0), 2.4); return m;
}
export class WraithView {
  constructor(o = {}) {
    wraithGeo ??= buildWraith(); this.scale = o.scale || 1; this.root = new THREE.Group(); this.root.scale.setScalar(this.scale); this.bones = Array.from({ length: 7 }, () => new THREE.Bone()); this.bones.forEach((b) => this.root.add(b));
    this.mat = characterMaterial({ vertexColors: true, roughness: 0.9, transparent: true, opacity: 0.86 }); this.u = this.mat.userData.u; this.u.uGlow.value.set('#59e0ff').multiplyScalar(5); this.u.uRim.value.set('#3f8dff').multiplyScalar(1.5);
    this.mesh = new THREE.SkinnedMesh(wraithGeo, this.mat); this.mesh.castShadow = true; this.root.add(this.mesh); this.root.updateMatrixWorld(true); this.mesh.bind(new THREE.Skeleton(this.bones, this.bones.map(() => new THREE.Matrix4())), new THREE.Matrix4());
    this.t = Math.random() * 9; this.speed = 0; this.atk = 0; this.up = 1; this.sw = 0; this.drop = 0;
  }
  spawn() { this.up = 0; } move(s) { this.speed = s; } attack(w) { this.atk = this.atkMax = w; } loop() {} hit() {} die() { this.dead = true; }
  update(dt) {
    this.t += dt; this.up = Math.min(1, this.up + dt * 1.2); let arm = 0; if (this.atk > 0) { this.atk -= dt; arm = -1.5 * (1 - Math.max(0, this.atk) / this.atkMax); if (this.atk <= 0) this.sw = 1; } if (this.sw > 0) { this.sw = Math.max(0, this.sw - dt * 3.5); arm = 0.9 * this.sw; }
    if (this.dead) this.drop += dt; const t = this.t, y = 0.35 + Math.sin(t * 1.8) * 0.12 - (1 - this.up) * 2.6 - this.drop * 0.8, lean = Math.min(0.4, this.speed * 0.07);
    for (let i = 0; i < 5; i++) { const b = this.bones[i], k = i * i * 0.055; b.position.set(Math.sin(t * 2.6 - i * 0.8) * k * 0.7, y + Math.sin(t * 3.1 - i) * k * 0.25, -k * (0.35 + lean * 4) + Math.cos(t * 2.1 - i * 0.9) * k * 0.4 + lean * 0.5); }
    for (const [i, s] of [[5, -1], [6, 1]]) { const b = this.bones[i], a = arm + Math.sin(t * 2 + s) * 0.12; b.rotation.set(a, 0, 0); const cy = Math.cos(a), sy = Math.sin(a); b.position.set(0, y + 1.4 - 1.4 * cy + 0, -1.4 * sy + lean * 0.5); }
  }
}

export function makeView(kind, elite) {
  const k = elite ? 1.4 : 1, sk = { stride: 1.5, walk: 'Walking_D_Skeletons', attack: '1H_Melee_Attack_Chop' };
  let v;
  switch (kind) {
    case 'minion': v = new SkeletonView('s_minion', { ...sk, scale: 0.98 * k, stride: 1.7, attack: '1H_Melee_Attack_Slice_Diagonal', hold: [{ model: 'Skeleton_Blade', hand: 'r' }] }); break;
    case 'stalker': v = new SkeletonView('s_rogue', { ...sk, walk: 'Running_C', stride: 4.6, scale: 1.02 * k, eyes: '#7dff5a', attack: 'Dualwield_Melee_Attack_Stab', hold: [{ model: 'dagger', hand: 'r' }, { model: 'dagger', hand: 'l' }] }); break;
    case 'warrior': v = new SkeletonView('s_warrior', { ...sk, scale: 1.24 * k, stride: 1.7, eyes: '#ff4a2e', attack: '1H_Melee_Attack_Chop', hold: [{ model: 'Skeleton_Axe', hand: 'r' }, { model: 'Skeleton_Shield_Large_A', hand: 'l' }] }); break;
    case 'mage': v = new SkeletonView('s_mage', { ...sk, scale: 1.04 * k, eyes: '#c56bff', attack: 'Spellcast_Shoot', hold: [{ model: 'Skeleton_Staff', hand: 'r' }] }); break;
    case 'king': v = new SkeletonView('s_warrior', { ...sk, scale: 2.5, walk: 'Walking_D_Skeletons', stride: 1.55, eyes: '#ffb22e', idle: '2H_Melee_Idle', attack: '2H_Melee_Attack_Chop', crown: true, hold: [{ model: 'sword_2handed_color', hand: 'r', scale: 1.15 }] }); break;
    case 'lich': v = new SkeletonView('s_mage', { ...sk, scale: 2.1, stride: 1.6, eyes: '#6affd8', idle: 'Spellcasting', attack: 'Spellcast_Raise', hold: [{ model: 'Skeleton_Staff', hand: 'r', scale: 1.1 }] }); break;
    case 'spider': v = new CrawlerView('spider', { scale: 0.82 * k }); break;
    case 'brood': v = new CrawlerView('spider', { scale: 3.1, eyes: '#b6ff3a', tint: '#c9a0b8' }); break;
    case 'pumpkin': v = new CrawlerView('pumpkin', { scale: 1.0 * k }); break;
    case 'wraith': v = new WraithView({ scale: 1.02 * k }); break;
    default: throw new Error('unknown monster ' + kind);
  }
  v.kind = kind; v.elite = elite; return v;
}
