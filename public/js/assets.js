// Loads the model bundles and prepares them for cheap drawing: every character becomes one
// skinned mesh, every prop one geometry with the same attribute layout.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

export const A = { chars: {}, clips: { hero: {}, skel: {} }, weapons: {}, props: {}, tex: {} };
const loader = new GLTFLoader();
const load = (f) => loader.loadAsync(`/assets/${f}`);

const LOWER = /^(root|hips|upperleg|lowerleg|foot|toes)/;

function readPixels(tex) {
  const img = tex.image, c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  return (u, v) => { // glTF UV origin is top-left
    const x = Math.min(c.width - 1, Math.max(0, Math.floor((u - Math.floor(u)) * c.width))), y = Math.min(c.height - 1, Math.max(0, Math.floor((v - Math.floor(v)) * c.height)));
    const i = (y * c.width + x) * 4; return [d[i] / 255, d[i + 1] / 255, d[i + 2] / 255];
  };
}

/** Copies one attribute into a plain Float32 (or Uint16) buffer so geometries can be merged. */
function plain(attr, size, Type = Float32Array) {
  const out = new Type(attr.count * size);
  for (let i = 0; i < attr.count; i++) for (let k = 0; k < size; k++) out[i * size + k] = attr.getComponent(i, k);
  return new THREE.BufferAttribute(out, size);
}
function fill(count, size, v = 0, Type = Float32Array) { return new THREE.BufferAttribute(new Type(count * size).fill(v), size); }
function indexOf(geo) {
  const n = geo.index ? geo.index.count : geo.attributes.position.count, a = new Uint32Array(n);
  for (let i = 0; i < n; i++) a[i] = geo.index ? geo.index.getX(i) : i;
  return new THREE.BufferAttribute(a, 1);
}

function mergeCharacter(gltf) {
  const scene = gltf.scene; scene.updateMatrixWorld(true);
  const skinned = [], rigid = [];
  scene.traverse((o) => { if (o.isSkinnedMesh) skinned.push(o); else if (o.isMesh) rigid.push(o); });
  const skel = skinned[0].skeleton, parts = [], m = new THREE.Matrix4();
  for (const s of skinned) {
    const g = new THREE.BufferGeometry(), a = s.geometry.attributes, n = a.position.count;
    // Parts can list the same bones in a different order.
    const remap = s.skeleton.bones.map((b) => skel.bones.indexOf(b));
    const si = plain(a.skinIndex, 4, Uint16Array); for (let i = 0; i < si.array.length; i++) si.array[i] = remap[si.array[i]];
    g.setAttribute('position', plain(a.position, 3)); g.setAttribute('normal', plain(a.normal, 3)); g.setAttribute('uv', a.uv ? plain(a.uv, 2) : fill(n, 2));
    g.setAttribute('skinIndex', si); g.setAttribute('skinWeight', plain(a.skinWeight, 4));
    g.setAttribute('glow', fill(n, 1, /_Eyes/.test(s.name) ? 1 : 0)); g.setIndex(indexOf(s.geometry));
    parts.push(g);
  }
  for (const r of rigid) {
    let bone = r.parent; while (bone && !bone.isBone) bone = bone.parent;
    const bi = skel.bones.indexOf(bone); if (bi < 0) continue;
    const g = new THREE.BufferGeometry(), a = r.geometry.attributes, n = a.position.count;
    m.copy(skel.boneInverses[bi]).invert().multiply(bone.matrixWorld.clone().invert()).multiply(r.matrixWorld);
    g.setAttribute('position', plain(a.position, 3)); g.setAttribute('normal', plain(a.normal, 3)); g.applyMatrix4(m);
    g.setAttribute('uv', a.uv ? plain(a.uv, 2) : fill(n, 2));
    const si = fill(n, 4, 0, Uint16Array), sw = fill(n, 4);
    for (let i = 0; i < n; i++) { si.array[i * 4] = bi; sw.array[i * 4] = 1; }
    g.setAttribute('skinIndex', si); g.setAttribute('skinWeight', sw); g.setAttribute('glow', fill(n, 1)); g.setIndex(indexOf(r.geometry));
    parts.push(g);
  }
  const geo = mergeGeometries(parts); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.2, 0), 2.6);
  const map = skinned[0].material.map; map.anisotropy = 4;
  const host = skinned[0].parent;
  [...skinned, ...rigid].forEach((o) => o.removeFromParent());
  const mesh = new THREE.SkinnedMesh(geo, characterMaterial({ map })); mesh.name = 'body';
  host.add(mesh); mesh.updateMatrixWorld(true); mesh.bind(skel, new THREE.Matrix4());
  mesh.castShadow = mesh.receiveShadow = true;
  return scene;
}

/** Standard material plus rim light, hit flash, glowing eyes and a burning dissolve on death. */
export function characterMaterial(opts = {}) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0, side: THREE.DoubleSide, ...opts });
  const u = { uFlash: { value: new THREE.Vector4(1, 1, 1, 0) }, uRim: { value: new THREE.Color(0.5, 0.6, 1).multiplyScalar(0.35) }, uGlow: { value: new THREE.Color(4, 1.2, 0.2) }, uDis: { value: 0 }, uTintC: { value: new THREE.Color(1, 1, 1) }, uFrost: { value: 0 } };
  mat.userData.u = u;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float glow; varying float vGlow; varying vec3 vObj;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow=glow; vObj=position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
varying float vGlow; varying vec3 vObj; uniform vec4 uFlash; uniform vec3 uRim,uGlow,uTintC; uniform float uDis,uFrost;
float dh(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float dn(vec3 x){ vec3 i=floor(x),f=fract(x); f=f*f*(3.-2.*f);
 return mix(mix(mix(dh(i),dh(i+vec3(1,0,0)),f.x),mix(dh(i+vec3(0,1,0)),dh(i+vec3(1,1,0)),f.x),f.y),mix(mix(dh(i+vec3(0,0,1)),dh(i+vec3(1,0,1)),f.x),mix(dh(i+vec3(0,1,1)),dh(i+vec3(1,1,1)),f.x),f.y),f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
diffuseColor.rgb*=uTintC; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.45,.75,1.)*(.4+dot(diffuseColor.rgb,vec3(.5))),uFrost*.75);
float dV=0.; if(uDis>0.){ dV=dn(vObj*7.)*.75+dn(vObj*19.)*.25-uDis*1.15+.05; if(dV<0.) discard; }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
float fr=pow(1.-saturate(dot(normalize(vViewPosition),normal)),3.);
totalEmissiveRadiance+=uRim*fr*(.4+.6*saturate(normal.y*.5+.5))+uGlow*vGlow+uFlash.rgb*uFlash.a*(.35+fr);
if(uDis>0.) totalEmissiveRadiance+=uGlow*1.6*smoothstep(.12,0.,dV);`);
  };
  mat.customProgramCacheKey = () => 'char';
  return mat;
}

function prop(node, sample, glowRule) {
  node.updateMatrixWorld(true); const parts = [], inv = node.matrixWorld.clone().invert();
  node.traverse((o) => {
    if (!o.isMesh) return;
    const a = o.geometry.attributes, n = a.position.count, g = new THREE.BufferGeometry();
    g.setAttribute('position', plain(a.position, 3)); g.setAttribute('normal', plain(a.normal, 3)); g.applyMatrix4(inv.clone().multiply(o.matrixWorld));
    g.setAttribute('uv', a.uv ? plain(a.uv, 2) : fill(n, 2));
    const fx = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) if (glowRule) { const c = sample(a.uv.getX(i), a.uv.getY(i)); fx[i * 2] = glowRule(c, g.attributes.position.getY(i)); }
    g.setAttribute('fx', new THREE.BufferAttribute(fx, 2)); // x: emissive amount, y: wind sway
    g.setIndex(indexOf(o.geometry)); parts.push(g);
  });
  const geo = mergeGeometries(parts); geo.computeBoundingBox(); geo.computeBoundingSphere();
  return geo;
}

const warm = (c) => (c[0] > 0.85 && c[1] > 0.42 && c[2] < 0.5 ? 1 : 0);
const face = (c) => (Math.max(...c) < 0.26 ? 2 : 0); // the dark carved plate: 2 = lit from inside
const GLOWS = { lantern_hanging: warm, lantern_standing: warm, post_lantern: warm, bench_decorated: warm, torch_lit: warm, torch_mounted: warm, pumpkin_orange_jackolantern: face, pumpkin_yellow_jackolantern: face };

export async function loadAssets(onProgress) {
  const jobs = { knight: 'hero-knight', barbarian: 'hero-barbarian', mage: 'hero-mage', rogue: 'hero-rogue', ranger: 'hero-ranger', s_minion: 'skel-minion', s_warrior: 'skel-warrior', s_rogue: 'skel-rogue', s_mage: 'skel-mage', aHero: 'anim-hero', aSkel: 'anim-skel', weapons: 'weapons', forest: 'forest', ruins: 'ruins' };
  const res = {}; let done = 0; const keys = Object.keys(jobs);
  await Promise.all(keys.map(async (k) => { res[k] = await load(jobs[k] + '.glb'); onProgress?.(++done / keys.length); }));

  for (const k of keys.slice(0, 9)) A.chars[k] = mergeCharacter(res[k]);
  for (const [k, src] of [['hero', res.aHero], ['skel', res.aSkel]]) {
    for (const c of src.animations) {
      // Split each clip so a hero's legs can keep running while the arms attack.
      const L = c.tracks.filter((t) => LOWER.test(t.name)), U = c.tracks.filter((t) => !LOWER.test(t.name));
      A.clips[k][c.name] = { F: c, L: new THREE.AnimationClip(c.name + '|L', c.duration, L), U: new THREE.AnimationClip(c.name + '|U', c.duration, U) };
    }
  }
  for (const n of [...res.weapons.scene.children[0].children, ...res.weapons.scene.children]) {
    let mesh = null; n.traverse((o) => { if (o.isMesh) mesh ??= o; });
    if (mesh && n.name) { const g = prop(n, null, null); A.weapons[n.name] = { geo: g, map: mesh.material.map }; }
  }
  for (const [set, src] of [['forest', res.forest], ['ruins', res.ruins]]) {
    const kids = src.scene.children.length > 1 ? src.scene.children : src.scene.children[0].children; let map = null;
    src.scene.traverse((o) => { if (o.isMesh) map ??= o.material.map; });
    const sample = readPixels(map); map.anisotropy = 4; A.tex[set] = map;
    for (const n of kids) {
      const g = prop(n, sample, GLOWS[n.name]); A.props[n.name] = { geo: g, set };
      if (/^tree_/.test(n.name)) { const p = g.attributes.position, f = g.attributes.fx; for (let i = 0; i < p.count; i++) f.setY(i, Math.max(0, p.getY(i) - 1) ** 1.3 * 0.03 * (/dead/.test(n.name) ? 0.35 : 1)); }
    }
  }
  const candle = /candle|jackolantern/;
  for (const [n, p] of Object.entries(A.props)) if (candle.test(n)) p.candles = true;
  return A;
}

export function weaponMesh(name) {
  const w = A.weapons[name];
  if (!w.mat) { w.mat = characterMaterial({ map: w.map, roughness: 0.42, metalness: 0.15 }); w.mat.userData.u.uGlow.value.setRGB(0, 0, 0); }
  const m = new THREE.Mesh(w.geo, w.mat); m.castShadow = true; return m;
}

/** An animated character: legs (L) and torso (U) play independently, or together (F). */
export class Rig {
  constructor(charKey, clipSet) {
    this.root = cloneSkinned(A.chars[charKey]);
    this.root.traverse((o) => { if (o.isSkinnedMesh) this.body = o; });
    this.body.geometry = A.chars[charKey].getObjectByName('body').geometry;
    this.mat = this.body.material = characterMaterial({ map: this.body.material.map });
    this.u = this.mat.userData.u; this.clips = A.clips[clipSet];
    this.mixer = new THREE.AnimationMixer(this.root);
    this.handR = this.root.getObjectByName('handslotr') || this.root.getObjectByName('handslot.r');
    this.handL = this.root.getObjectByName('handslotl') || this.root.getObjectByName('handslot.l');
    this.cur = { L: null, U: null }; this.held = [];
  }
  play(name, layer = 'F', { fade = 0.15, speed = 1, once = false, restart = false } = {}) {
    for (const l of layer === 'F' ? ['L', 'U'] : [layer]) {
      const act = this.mixer.clipAction(this.clips[name][l]), prev = this.cur[l];
      act.timeScale = speed;
      if (prev === act && !restart) continue;
      act.reset(); act.timeScale = speed; act.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); act.clampWhenFinished = once;
      act.setEffectiveWeight(1).play();
      if (prev && prev !== act) { if (fade > 0) { act.fadeIn(fade); prev.fadeOut(fade); } else prev.stop(); }
      this.cur[l] = act;
    }
  }
  duration(name) { return this.clips[name].F.duration; }
  /** Items: [{model, hand:'r'|'l', pos, rot, scale}] following the packs' own grip offsets. */
  hold(items) {
    for (const h of this.held) h.removeFromParent();
    this.held = items.map((it) => {
      const m = weaponMesh(it.model), left = it.hand === 'l';
      if (it.model.includes('crossbow') || it.model.includes('Crossbow')) { m.position.set(-0.105, -0.01, 0); m.rotation.y = Math.PI / 2; }
      else if (/shield|Shield/.test(it.model)) m.position.set(0, 0.017, 0.156);
      else if (/spellbook/.test(it.model)) { m.position.set(0, 0.145, 0); m.quaternion.set(0, -0.707, -0.707, 0); }
      else { m.position.set(0, 0.033, 0); if (!left) m.rotation.y = Math.PI; }
      if (it.scale) m.scale.setScalar(it.scale);
      (left ? this.handL : this.handR).add(m); return m;
    });
  }
  update(dt) { this.mixer.update(dt); }
}
