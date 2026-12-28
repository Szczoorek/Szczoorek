/** Particles, projectiles, light pool, ground markers and items lying on the ground. */
import * as THREE from 'three';
import { EFFECTS, PROJECTILES } from '../../../shared/protocol.ts';
import { GEAR_VIEW, gearMesher } from './gear.ts';
import { hash, Mesher } from './kit.ts';
import type { LightSource } from './props.ts';
import { NOISE, propMaterial, U } from './shaders.ts';

const MAX = 3000;
interface Burst { n: number; c: [number, number]; size: [number, number]; speed: number; up: number; life: [number, number]; gravity?: number; spread?: number; h?: number; ring?: boolean; light?: number; shape?: number; }
/** shape: 0 soft glow, 1 smoke, 2 spark, 3 shard. */
const BURSTS: Record<string, Burst[]> = {
  hit: [{ n: 7, c: [0xffe7b8, 0xffb060], size: [0.05, 0.1], speed: 2.4, up: 1.6, life: [0.16, 0.34], gravity: 6, h: 0.9, shape: 2 }],
  blood: [{ n: 11, c: [0xc22a20, 0x7a120e], size: [0.06, 0.13], speed: 1.7, up: 2.2, life: [0.3, 0.55], gravity: 9, h: 0.9, shape: 3 }],
  block: [{ n: 8, c: [0xffffff, 0xb8c4d0], size: [0.04, 0.09], speed: 2.6, up: 1, life: [0.12, 0.26], gravity: 3, h: 1, shape: 2 }],
  fire: [{ n: 13, c: [0xffd27a, 0xff4a12], size: [0.22, 0.46], speed: 0.6, up: 1.9, life: [0.35, 0.7], gravity: -1.2, spread: 0.34, light: 0xff7a30 }, { n: 4, c: [0x4a3a34, 0x2a2422], size: [0.3, 0.5], speed: 0.3, up: 1.4, life: [0.6, 1], gravity: -0.6, spread: 0.3, h: 0.5, shape: 1 }],
  ice: [{ n: 10, c: [0xe8fbff, 0x6ec4ee], size: [0.09, 0.2], speed: 1.3, up: 2.3, life: [0.35, 0.65], gravity: 6, spread: 0.3, light: 0x7fd0ff, shape: 3 }, { n: 4, c: [0xd8f4ff, 0x9fdcf8], size: [0.4, 0.65], speed: 0.4, up: 0.3, life: [0.4, 0.7], spread: 0.3, shape: 1 }],
  energy: [{ n: 12, c: [0xffffff, 0x8f7aff], size: [0.07, 0.18], speed: 2.6, up: 1.5, life: [0.16, 0.4], spread: 0.25, h: 0.7, light: 0x9a88ff, shape: 2 }, { n: 2, c: [0xc8bcff, 0x7a66ff], size: [0.6, 0.9], speed: 0, up: 0, life: [0.12, 0.2], h: 0.7 }],
  earth: [{ n: 10, c: [0x9fc25a, 0x5a6a2e], size: [0.1, 0.22], speed: 1.4, up: 2.1, life: [0.35, 0.65], gravity: 7, spread: 0.32, shape: 3 }, { n: 3, c: [0x8a9a5a, 0x5a5a3a], size: [0.4, 0.6], speed: 0.4, up: 0.6, life: [0.5, 0.8], spread: 0.3, shape: 1 }],
  holy: [{ n: 14, c: [0xfff6d0, 0xffd466], size: [0.1, 0.24], speed: 0.6, up: 2, life: [0.4, 0.8], spread: 0.35, light: 0xffe08a }],
  death: [{ n: 9, c: [0x6a4a86, 0x1c1226], size: [0.3, 0.55], speed: 0.5, up: 1, life: [0.45, 0.85], spread: 0.3, h: 0.4, shape: 1 }, { n: 7, c: [0xb890ff, 0x5a2a9a], size: [0.07, 0.15], speed: 1.1, up: 1.7, life: [0.35, 0.65], spread: 0.3, light: 0x8a5ad0 }],
  heal: [{ n: 16, c: [0xeaffd8, 0x6fe07a], size: [0.08, 0.18], speed: 0.22, up: 1.5, life: [0.6, 1.1], spread: 0.45, h: 0.15, light: 0x7fe08a }],
  poof: [{ n: 8, c: [0xe8e4dc, 0x8a857c], size: [0.25, 0.5], speed: 0.9, up: 0.7, life: [0.35, 0.65], spread: 0.2, h: 0.5, shape: 1 }],
  teleport: [{ n: 26, c: [0xe8fbff, 0x4a9ae8], size: [0.08, 0.2], speed: 0.1, up: 2.6, life: [0.5, 1], ring: true, light: 0x6ab8ff }, { n: 2, c: [0xbfe6ff, 0x4a9ae8], size: [1, 1.4], speed: 0, up: 0, life: [0.22, 0.34], h: 0.8 }],
  levelup: [{ n: 44, c: [0xfff4c0, 0xffb83a], size: [0.09, 0.22], speed: 0.45, up: 3, life: [0.8, 1.5], ring: true, light: 0xffd070 }, { n: 20, c: [0xffffff, 0xffe08a], size: [0.06, 0.12], speed: 2, up: 3.4, life: [0.7, 1.2], gravity: 4, h: 1, shape: 2 }],
  splash: [{ n: 12, c: [0xe8f8fc, 0x7ab8cc], size: [0.08, 0.16], speed: 1, up: 2.4, life: [0.35, 0.6], gravity: 9, shape: 3 }],
  buff: [{ n: 20, c: [0xffe2b0, 0xff8f4a], size: [0.09, 0.2], speed: 0.3, up: 2, life: [0.5, 0.95], ring: true, light: 0xffa050 }],
};
const SHOTS: Record<string, { c: number; glow: boolean; speed: number; trail?: string }> = {
  arrow: { c: 0xc9a273, glow: false, speed: 21 }, bolt: { c: 0xffe0a0, glow: true, speed: 25 }, spear: { c: 0xb8bcc4, glow: false, speed: 18 }, rock: { c: 0x8f8a83, glow: false, speed: 14 },
  fire: { c: 0xff7a30, glow: true, speed: 15 }, ice: { c: 0x8fdcff, glow: true, speed: 16 }, energy: { c: 0xa090ff, glow: true, speed: 20 }, earth: { c: 0x9fc25a, glow: true, speed: 14 }, holy: { c: 0xffe08a, glow: true, speed: 18 }, death: { c: 0x9a5ae0, glow: true, speed: 14 },
};
interface Shot { mesh: THREE.Mesh | null; def: (typeof SHOTS)[string]; from: THREE.Vector3; to: THREE.Vector3; t: number; time: number; arc: number; done?: () => void; at: THREE.Vector3; emit: number; }
interface Flash { at: THREE.Vector3; color: THREE.Color; life: number; max: number; radius: number; }

export class Effects {
  group = new THREE.Group();
  quality = 1;
  private pos = new Float32Array(MAX * 3); private vel = new Float32Array(MAX * 3); private col = new Float32Array(MAX * 4); private meta = new Float32Array(MAX * 2);
  private life = new Float32Array(MAX); private max = new Float32Array(MAX); private c0 = new Float32Array(MAX * 3); private c1 = new Float32Array(MAX * 3); private size = new Float32Array(MAX); private grav = new Float32Array(MAX);
  private next = 0;
  private points: THREE.Points;
  private shots: Shot[] = [];
  private flashes: Flash[] = [];
  private pool: THREE.PointLight[] = [];
  private shotGeo = new Map<string, THREE.BufferGeometry>();
  private shotMat = propMaterial({ reveal: false });

  constructor(lights: number) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('tint', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('meta', new THREE.BufferAttribute(this.meta, 2).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
      uniforms: { uScale: { value: 600 } },
      vertexShader: 'attribute vec4 tint; attribute vec2 meta; uniform float uScale; varying vec4 vC; varying float vS; void main(){ vC = tint; vS = meta.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = tint.a > 0.0 ? meta.x * uScale / -mv.z : 0.0; }',
      fragmentShader: `varying vec4 vC; varying float vS; void main(){ vec2 p = gl_PointCoord * 2.0 - 1.0; float r = length(p); float a; float add = 1.0; vec3 c = vC.rgb;
        if (vS < 0.5) { a = pow(max(0.0, 1.0 - r), 2.0); c *= 2.2; }
        else if (vS < 1.5) { a = smoothstep(1.0, 0.25, r) * 0.42; add = 0.0; }
        else if (vS < 2.5) { a = max(0.0, 1.0 - r) * (0.3 + 0.7 * smoothstep(0.5, 0.0, min(abs(p.x), abs(p.y)))); c *= 3.0; }
        else { a = step(abs(p.x) + abs(p.y) * 0.8, 0.8); c *= 1.0 + 0.4 * p.x; add = 0.0; }
        a *= vC.a; if (a < 0.004) discard;
        gl_FragColor = vec4(c * a, a * (1.0 - add));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.group.add(this.points);
    for (let i = 0; i < lights; i++) { const l = new THREE.PointLight(0xffffff, 0, 8, 1.6); this.pool.push(l); this.group.add(l); }
  }
  setScale(px: number) { (this.points.material as THREE.ShaderMaterial).uniforms.uScale.value = px; }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, c0: THREE.Color, c1: THREE.Color, size: number, life: number, gravity: number, shape: number) {
    const i = this.next; this.next = (i + 1) % MAX;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3); this.c0.set([c0.r, c0.g, c0.b], i * 3); this.c1.set([c1.r, c1.g, c1.b], i * 3);
    this.life[i] = this.max[i] = life; this.size[i] = size; this.grav[i] = gravity; this.meta[i * 2 + 1] = shape;
  }
  burst(kind: number | string, x: number, y: number, z: number) {
    const name = typeof kind === 'number' ? EFFECTS[kind] : kind;
    for (const b of BURSTS[name] ?? []) {
      const c0 = new THREE.Color(b.c[0]), c1 = new THREE.Color(b.c[1]), n = Math.ceil(b.n * this.quality);
      for (let i = 0; i < n; i++) {
        const a = b.ring ? (i / n) * 6.283 : Math.random() * 6.283, r = b.ring ? 0.5 : Math.sqrt(Math.random()) * (b.spread ?? 0.1), v = b.speed * (0.4 + Math.random() * 0.8);
        this.spawn(x + Math.cos(a) * r, y + (b.h ?? 0.2) + Math.random() * 0.25, z + Math.sin(a) * r, Math.cos(a) * v, b.up * (0.45 + Math.random() * 0.75), Math.sin(a) * v, c0, c1, b.size[0] + Math.random() * (b.size[1] - b.size[0]), b.life[0] + Math.random() * (b.life[1] - b.life[0]), b.gravity ?? 0, b.shape ?? 0);
      }
      if (b.light) this.flash(x, y + 0.9, z, b.light, 0.4, 5);
    }
  }
  flash(x: number, y: number, z: number, color: number, life: number, radius: number) {
    // Area spells hit many tiles at once; nearby flashes merge.
    const at = new THREE.Vector3(x, y, z), near = this.flashes.find(f => f.life > f.max - 0.08 && f.at.distanceTo(at) < 3);
    if (near) { near.radius = Math.min(11, near.radius + 0.25); return; }
    this.flashes.push({ at, color: new THREE.Color(color), life, max: life, radius });
  }

  shoot(kind: number, from: THREE.Vector3, to: THREE.Vector3, done?: () => void) {
    const name = PROJECTILES[kind], def = SHOTS[name] ?? SHOTS.arrow, time = Math.max(0.08, from.distanceTo(to) / def.speed);
    let mesh: THREE.Mesh | null = null;
    if (!def.glow || name === 'bolt' || name === 'ice') {
      let g = this.shotGeo.get(name);
      if (!g) {
        const m = new Mesher();
        if (name === 'rock') m.ball(0.12, def.c, { rough: 0.15 });
        else if (name === 'ice') m.cone(0.07, 0.42, 0xd8f6ff, { r: [1.57, 0, 0], glow: 1.4 }, 5);
        else { m.cyl(0.012, 0.012, 0.6, def.c, { r: [1.57, 0, 0], glow: def.glow ? 2 : 0 }, 5); m.cone(0.035, 0.1, 0xc9ced6, { p: [0, 0, 0.33], r: [1.57, 0, 0] }, 4); for (const q of [0, 1.57]) m.box(0.09, 0.004, 0.1, 0xe9e2d2, { p: [0, 0, -0.26], r: [0, 0, q] }, 0); }
        g = m.build(); this.shotGeo.set(name, g);
      }
      mesh = new THREE.Mesh(g, this.shotMat);
      this.group.add(mesh);
    }
    this.shots.push({ mesh, def, from: from.clone(), to: to.clone(), t: 0, time, arc: name === 'rock' ? 1.2 : name === 'arrow' ? 0.35 : 0.1, done, at: from.clone(), emit: 0 });
  }

  update(dt: number, focus: THREE.Vector3, sources: Iterable<LightSource[]>, night: number, torch: number) {
    const { pos, vel, col, life, max, c0, c1, size, meta, grav } = this;
    for (let i = 0; i < MAX; i++) {
      if (life[i] <= 0) { if (col[i * 4 + 3]) col[i * 4 + 3] = 0; continue; }
      life[i] -= dt;
      const k = Math.max(0, life[i] / max[i]), j = i * 3;
      vel[j + 1] -= grav[i] * dt;
      const drag = 1 - dt * 1.6;
      vel[j] *= drag; vel[j + 2] *= drag;
      pos[j] += vel[j] * dt; pos[j + 1] += vel[j + 1] * dt; pos[j + 2] += vel[j + 2] * dt;
      col[i * 4] = c1[j] + (c0[j] - c1[j]) * k; col[i * 4 + 1] = c1[j + 1] + (c0[j + 1] - c1[j + 1]) * k; col[i * 4 + 2] = c1[j + 2] + (c0[j + 2] - c1[j + 2]) * k;
      col[i * 4 + 3] = life[i] > 0 ? Math.min(1, k * 2.4) * Math.min(1, (1 - k) * 12 + 0.2) : 0;
      meta[i * 2] = size[i] * (meta[i * 2 + 1] === 1 ? 1.5 - k * 0.6 : 0.55 + k * 0.45);
    }
    const g = this.points.geometry;
    for (const a of ['position', 'tint', 'meta']) (g.getAttribute(a) as THREE.BufferAttribute).needsUpdate = true;

    const cA = new THREE.Color(), cB = new THREE.Color();
    this.shots = this.shots.filter(s => {
      s.t += dt / s.time;
      const t = Math.min(1, s.t), prev = s.at.clone();
      s.at.lerpVectors(s.from, s.to, t); s.at.y += Math.sin(t * Math.PI) * s.arc;
      if (s.mesh) { s.mesh.position.copy(s.at); const d = s.at.clone().sub(prev); if (d.lengthSq() > 1e-6) s.mesh.lookAt(s.at.clone().add(d)); }
      if (s.def.glow) for (s.emit += dt * 110 * this.quality; s.emit > 1; s.emit--) { const u = Math.random(); cA.setHex(s.def.c).lerp(cB.setRGB(1, 1, 1), 0.4); this.spawn(prev.x + (s.at.x - prev.x) * u, prev.y + (s.at.y - prev.y) * u, prev.z + (s.at.z - prev.z) * u, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6, cA, cB.setHex(s.def.c), 0.14 + Math.random() * 0.2, 0.16 + Math.random() * 0.2, 0, 0); }
      if (t < 1) return true;
      if (s.mesh) this.group.remove(s.mesh);
      s.done?.();
      return false;
    });

    // The strongest nearby lights get the pooled point lights.
    const want: { x: number; y: number; z: number; c: THREE.Color; i: number; r: number; w: number }[] = [];
    if (torch > 0) want.push({ x: focus.x, y: focus.y + 1.5, z: focus.z, c: new THREE.Color(0xffc890), i: torch * 17, r: 14, w: 1e9 });
    this.flashes = this.flashes.filter(f => (f.life -= dt) > 0);
    for (const f of this.flashes) want.push({ x: f.at.x, y: f.at.y, z: f.at.z, c: f.color, i: 26 * (f.life / f.max), r: f.radius, w: 500 - f.at.distanceTo(focus) });
    for (const s of this.shots) if (s.def.glow) want.push({ x: s.at.x, y: s.at.y, z: s.at.z, c: new THREE.Color(s.def.c), i: 9, r: 5, w: 400 });
    const t = U.uTime.value;
    for (const list of sources) for (const l of list) {
      const d = Math.hypot(l.x - focus.x, l.z - focus.z);
      if (d > 26) continue;
      const fl = l.flicker ? 0.86 + 0.14 * Math.sin(t * 9 + l.x * 3) * Math.sin(t * 13.7 + l.z * 2) : 1;
      if (night > 0.05) want.push({ x: l.x, y: l.y + 0.15, z: l.z, c: l.color, i: l.radius * 1.9 * night * fl, r: l.radius * 1.25, w: 100 - d });
      // Embers and smoke from open flames.
      if (l.flicker && l.radius >= 9 && Math.random() < dt * 9 * this.quality) this.spawn(l.x + (Math.random() - 0.5) * 0.3, l.y, l.z + (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.3, 0.9 + Math.random(), (Math.random() - 0.5) * 0.3, cA.setHex(0xffc060), cB.setHex(0xff5010), 0.05 + Math.random() * 0.05, 0.8 + Math.random() * 0.8, -0.3, 0);
    }
    want.sort((a, b) => b.w - a.w);
    this.pool.forEach((p, i) => { const w = want[i]; if (w) { p.position.set(w.x, w.y, w.z); p.color.copy(w.c); p.intensity = w.i; p.distance = w.r; } else p.intensity = 0; });
  }
}

/** Items on the ground: one merged mesh per item kind, instanced. */
export class ItemView {
  group = new THREE.Group();
  private kinds = new Map<number, THREE.InstancedMesh>();
  private tiles = new Map<string, { id: number; x: number; y: number; z: number; i: number }[]>();
  private material = propMaterial({ reveal: false });
  private defs: { model: string; color: number; color2: number }[] = [];
  private dirty = false;
  setContent(defs: any[]) { this.defs = defs; }
  set(x: number, y: number, h: number, ids: number[]) {
    const k = `${x},${y}`;
    if (ids.length) this.tiles.set(k, ids.map((id, i) => ({ id, x, y, z: h, i }))); else this.tiles.delete(k);
    this.dirty = true;
  }
  update() {
    if (!this.dirty) return;
    this.dirty = false;
    const by = new Map<number, { x: number; y: number; z: number; i: number }[]>();
    for (const l of this.tiles.values()) for (const e of l) { const a = by.get(e.id); if (a) a.push(e); else by.set(e.id, [e]); }
    for (const [id, m] of this.kinds) if (!by.has(id)) m.count = 0;
    const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3();
    for (const [id, list] of by) {
      let m = this.kinds.get(id);
      if (!m || m.instanceMatrix.count < list.length) {
        if (m) { this.group.remove(m); m.dispose(); }
        const d = this.defs[id];
        m = new THREE.InstancedMesh(m?.geometry ?? gearMesher(d.model, { c: d.color }, { c: d.color2 }).build(), this.material, Math.max(8, list.length * 2));
        m.frustumCulled = false; m.castShadow = true;
        this.kinds.set(id, m); this.group.add(m);
      }
      const v = GEAR_VIEW[this.defs[id].model];
      list.forEach((e, n) => {
        const r = hash(e.x, e.y, e.i);
        // Long things lie flat, the rest stands or leans a little.
        const flat = v && v.s <= 0.82 && v.r ? 1 : 0;
        M.compose(P.set(e.x + 0.5 + (e.i ? (r - 0.5) * 0.5 : 0), e.z + (flat ? 0.05 : 0.17) + e.i * 0.015, e.y + 0.5 + (e.i ? (hash(e.y, e.x, e.i) - 0.5) * 0.5 : 0)), Q.setFromEuler(E.set(flat ? 1.52 : -0.35, flat ? 0 : r * 6.28, flat ? r * 6.28 : 0, 'YXZ')), S.setScalar(0.8));
        m!.setMatrixAt(n, M);
      });
      m.count = list.length;
      m.instanceMatrix.needsUpdate = true;
    }
  }
}

/** Soft discs and rings painted on the ground: selection, hover, click marker. */
export function marker(color: number, inner: number, outer: number, dashed = false) {
  const g = new THREE.PlaneGeometry(outer * 2.2, outer * 2.2); g.rotateX(-Math.PI / 2);
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    uniforms: { c: { value: new THREE.Color(color) }, o: { value: 1 }, uTime: U.uTime, ri: { value: inner / outer }, dash: { value: dashed ? 1 : 0 } },
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xz * ' + (1 / outer).toFixed(4) + '; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 c; uniform float o, uTime, ri, dash; varying vec2 vP; ${NOISE} void main(){ float r = length(vP), a = smoothstep(ri - 0.05, ri + 0.03, r) * smoothstep(1.0, 0.93, r); if (dash > 0.5) a *= 0.35 + 0.65 * step(0.0, sin(atan(vP.y, vP.x) * 6.0 + uTime * 1.6)); a += smoothstep(1.0, 0.0, r) * 0.12; gl_FragColor = vec4(c * 1.3, a * o); 
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.renderOrder = 3; mesh.visible = false;
  return mesh;
}
