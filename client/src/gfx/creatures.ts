/**
 * Creature rendering. Each body model is one instanced draw call no matter how many creatures use it:
 * poses are computed on the CPU, written to a small float texture and applied in the vertex shader.
 */
import * as THREE from 'three';
import type { Outfit, Worn } from '../../../shared/protocol.ts';
import { bit, BODIES, MAX_BONES, Pose, SLOT, type Body, type Motion } from './bodies.ts';
import { GEAR } from './gear.ts';
import { isFile, ExternalCreatures } from './external.ts';
import { NOISE, U } from './shaders.ts';

export interface LookDef { model: string; scale: number; height: number; colors: number[]; outfit: Outfit | null; wear: { hand: string; offhand: string; head: string; body: string }; }
export interface ItemLook { key: string; model: string; color: number; color2: number; slot: string; weapon: string; }

const TINTS = 14, WIDTH = MAX_BONES * 3 + TINTS + 2, META = MAX_BONES * 3 + TINTS;

/** One visible creature or corpse. */
export class Actor {
  body: Body; model: string;
  /** Set for creatures drawn from a .glb file. */
  file = ''; tall = 0; external: THREE.Object3D | null = null;
  scale = 1;
  pos = new THREE.Vector3();
  yaw = 0; targetYaw = 0;
  tint = new Float32Array(TINTS * 4);
  mask = 0;
  motion: Motion = { t: 0, phase: 0, walk: 0, act: -1, kind: 0, dead: 0, seed: Math.random(), weapon: '' };
  flash = 0; glow = 0; opacity = 1;
  actTime = 0; actLength = 0.5;
  private moving = 0;
  constructor(model: string, height = 0) {
    this.model = BODIES[model] ? model : 'human'; this.body = BODIES[this.model]; this.tint.fill(1);
    if (isFile(model)) { this.file = model; this.tall = height || 1.8; this.body = { ...this.body, height: this.tall, radius: Math.max(0.4, this.tall * 0.24) }; }
  }

  setTint(slot: number, hex: number) { const c = new THREE.Color(hex); this.tint.set([c.r, c.g, c.b, 1], slot * 4); }
  private wear(name: string, item: ItemLook | undefined, slotA: number, slotB: number) {
    if (!item) return '';
    if (name === 'body') {
      const v = item.model === 'robe' ? 'robe' : 'armor';
      this.mask |= 1 << bit(v);
      this.setTint(slotA, item.color); this.setTint(slotB, item.color2);
      return v;
    }
    if (!GEAR[item.model] || !bit(item.model)) return '';
    this.mask |= 1 << bit(item.model);
    this.setTint(slotA, item.color); this.setTint(slotB, item.color2);
    return item.model;
  }
  dress(o: Outfit | null, w: { hand?: ItemLook; offhand?: ItemLook; head?: ItemLook; body?: ItemLook }) {
    this.mask = 0;
    this.motion.weapon = this.wear('hand', w.hand, SLOT.HAND, SLOT.HAND2);
    this.wear('offhand', w.offhand, SLOT.OFF, SLOT.OFF2);
    const hat = this.wear('head', w.head, SLOT.HEAD, SLOT.HEAD2);
    this.wear('body', w.body, SLOT.BODY, SLOT.BODY2);
    if (o) {
      [o.skin, o.hair, o.shirt, o.pants, o.boots].forEach((c, i) => this.setTint(i + 1, c));
      // Hats hide the hair on top, long hair still shows below.
      if (o.style && (!hat || hat === 'crown' || o.style === 3)) this.mask |= 1 << bit(`hair${o.style}`);
    }
    return this;
  }
  colors(list: number[]) { list.slice(0, 5).forEach((c, i) => this.setTint(i + 1, c)); return this; }

  act(kind: number, length = 0.5) { this.motion.act = 0; this.motion.kind = kind; this.actTime = 0; this.actLength = length; }
  /** `speed`: metres per second it is currently moving at. */
  update(dt: number, speed: number) {
    const m = this.motion;
    m.t += dt;
    // Keep legs going across the tiny gaps between steps.
    this.moving = speed > 0.05 ? 0.12 : this.moving - dt;
    m.walk += ((this.moving > 0 ? 1 : 0) - m.walk) * Math.min(1, dt * 11);
    if (speed > 0.05) m.phase += (dt * speed * Math.PI * 2) / (this.body.cycle * this.scale);
    if (m.act >= 0) { this.actTime += dt; m.act = this.actTime / this.actLength; if (m.act >= 1) m.act = -1; }
    let d = this.targetYaw - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * Math.min(1, dt * 14);
    this.flash = Math.max(0, this.flash - dt * 5);
  }
}

const HEAD = /* glsl */`
  uniform sampler2D tPose; attribute vec4 aux;
  vec4 pose(int i){ return texelFetch(tPose, ivec2(i, gl_InstanceID), 0); }
  void bone(out vec4 a, out vec4 b, out vec4 c){ int i = int(aux.x + 0.5) * 3; a = pose(i); b = pose(i + 1); c = pose(i + 2); }
  bool hiddenPart(){ int v = int(aux.w + 0.5); return v > 0 && ((int(pose(${META}).x + 0.5) >> v) & 1) == 0; }
`;

class Batch {
  mesh: THREE.Mesh;
  capacity = 0;
  data = new Float32Array(0);
  count = 0;
  private uniform = { value: null as THREE.DataTexture | null };
  private geo: THREE.InstancedBufferGeometry;
  constructor(body: Body) {
    const g = body.build().build();
    this.geo = new THREE.InstancedBufferGeometry();
    for (const k of ['position', 'normal', 'color', 'aux']) this.geo.setAttribute(k, g.getAttribute(k));
    this.geo.instanceCount = 0;
    this.grow(16);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.02 });
    mat.onBeforeCompile = s => {
      Object.assign(s.uniforms, U, { tPose: this.uniform });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\n${HEAD} varying vec4 vMeta; varying float vGlow; varying float vMetal;`)
        .replace('#include <color_vertex>', `vColor = color; int slot = int(aux.z + 0.5); if (slot > 0) vColor *= pose(${MAX_BONES * 3} + slot).rgb;
          vMeta = pose(${META + 1}); vGlow = aux.y; vMetal = slot == ${SLOT.HAND} || slot == ${SLOT.BODY} || slot == ${SLOT.HEAD} || slot == ${SLOT.OFF} ? 1.0 : 0.0;`)
        .replace('#include <beginnormal_vertex>', 'vec4 b0, b1, b2; bone(b0, b1, b2); vec3 objectNormal = vec3(dot(b0.xyz, normal), dot(b1.xyz, normal), dot(b2.xyz, normal));')
        .replace('#include <begin_vertex>', 'vec4 p4 = vec4(position, 1.0); vec3 transformed = hiddenPart() ? vec3(0.0) : vec3(dot(b0, p4), dot(b1, p4), dot(b2, p4));');
      s.vertexShader = s.vertexShader.replace('vColor = color;', '\n#ifdef USE_COLOR_ALPHA\n vColor = color;\n#else\n vColor.rgb = color;\n#endif\n').replace('vColor *= pose', 'vColor.rgb *= pose');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec4 vMeta; varying float vGlow; varying float vMetal; uniform float uNight;\n${NOISE}`)
        .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n if (vMeta.y < ign(gl_FragCoord.xy) * 0.98 + 0.01) discard;')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, 0.42, vMetal);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor = vMetal * 0.35;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance += diffuseColor.rgb * vGlow;
          float rim = pow(1.0 - saturate(dot(normalize(vViewPosition), normal)), 3.0);
          totalEmissiveRadiance += (vec3(0.5, 0.55, 0.62) * 0.16 * (1.0 - uNight * 0.55) + vec3(1.0, 0.86, 0.6) * vMeta.z) * rim + vec3(1.0, 0.32, 0.22) * vMeta.x * 0.75;`);
    };
    mat.customProgramCacheKey = () => 'creature';
    const depth = new THREE.MeshDepthMaterial();
    depth.onBeforeCompile = s => {
      s.uniforms.tPose = this.uniform;
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${HEAD}`)
        .replace('#include <begin_vertex>', 'vec4 b0, b1, b2; bone(b0, b1, b2); vec4 p4 = vec4(position, 1.0); vec3 transformed = hiddenPart() ? vec3(0.0) : vec3(dot(b0, p4), dot(b1, p4), dot(b2, p4));');
    };
    depth.customProgramCacheKey = () => 'creature-depth';
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.customDepthMaterial = depth;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }
  grow(n: number) {
    this.capacity = n;
    this.data = new Float32Array(WIDTH * n * 4);
    this.uniform.value?.dispose();
    const t = new THREE.DataTexture(this.data, WIDTH, n, THREE.RGBAFormat, THREE.FloatType);
    t.needsUpdate = true;
    this.uniform.value = t;
  }
  begin(n: number) { if (n > this.capacity) this.grow(Math.max(n, this.capacity * 2)); this.count = 0; }
  write(a: Actor, pose: Pose, m: THREE.Matrix4[]) {
    const o = this.count++ * WIDTH * 4, d = this.data;
    pose.reset();
    a.body.animate(pose, a.motion);
    solve(a, pose, m);
    for (let i = 0; i < a.body.bones.length; i++) { const e = m[i].elements, q = o + i * 12; for (let r = 0; r < 3; r++) { d[q + r * 4] = e[r]; d[q + r * 4 + 1] = e[4 + r]; d[q + r * 4 + 2] = e[8 + r]; d[q + r * 4 + 3] = e[12 + r]; } }
    d.set(a.tint, o + MAX_BONES * 12);
    d.set([a.mask, 0, 0, 0, a.flash, a.opacity, a.glow, 0], o + META * 4);
  }
  end() { this.geo.instanceCount = this.count; this.mesh.visible = this.count > 0; if (this.count) this.uniform.value!.needsUpdate = true; }
}

const E = new THREE.Euler(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), T = new THREE.Matrix4();
function solve(a: Actor, p: Pose, out: THREE.Matrix4[]) {
  a.body.bones.forEach((b, i) => {
    const j = i * 3, m = out[i];
    m.compose(P.set(b.at[0] + p.p[j], b.at[1] + p.p[j + 1], b.at[2] + p.p[j + 2]), Q.setFromEuler(E.set(p.r[j], p.r[j + 1], p.r[j + 2], 'YXZ')), S.set(p.s[j], p.s[j + 1], p.s[j + 2]));
    m.multiply(T.makeTranslation(-b.at[0], -b.at[1], -b.at[2]));
    if (b.parent >= 0) m.premultiply(out[b.parent]);
    else m.premultiply(T.compose(a.pos, Q.setFromAxisAngle(P.set(0, 1, 0), a.yaw), S.setScalar(a.scale)));
  });
}

export class CreatureView {
  group = new THREE.Group();
  private batches = new Map<string, Batch>();
  private external = new ExternalCreatures(this.group);
  private pose = new Pose();
  private mats = Array.from({ length: MAX_BONES }, () => new THREE.Matrix4());

  render(actors: Iterable<Actor>, dt = 0.016) {
    const by = new Map<string, Actor[]>(), files: Actor[] = [];
    for (const a of actors) { if (a.file) { files.push(a); continue; } const l = by.get(a.model); if (l) l.push(a); else by.set(a.model, [a]); }
    for (const [k, list] of by) {
      let b = this.batches.get(k);
      if (!b) { this.batches.set(k, (b = new Batch(BODIES[k]))); this.group.add(b.mesh); }
      b.begin(list.length);
      for (const a of list) b.write(a, this.pose, this.mats);
      b.end();
    }
    this.external.render(files, dt);
    for (const [k, b] of this.batches) if (!by.has(k)) { b.begin(0); b.end(); }
  }
}
