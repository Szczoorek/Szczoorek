/** Models from .glb files (Meshy, Blender, ...) in data/models, used for objects, monsters and NPCs. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Actor } from './creatures.ts';
import { NOISE, REVEAL, U } from './shaders.ts';

export const isFile = (model: string) => /\.glb$/i.test(model);
/** `size`: height of the file's own geometry. `base`: lifts it so its lowest point stands on the ground. */
interface Model { scene: THREE.Group; clips: THREE.AnimationClip[]; size: number; center: THREE.Vector3; }

const cache = new Map<string, Model | null>();
/** Undefined while loading, null when the file cannot be used. */
export function getModel(file: string): Model | null | undefined {
  const have = cache.get(file);
  if (have !== undefined || cache.has(file)) return have;
  cache.set(file, undefined as any);
  new GLTFLoader().loadAsync(`models/${encodeURIComponent(file)}`).then(g => {
    const box = new THREE.Box3().setFromObject(g.scene), c = box.getCenter(new THREE.Vector3());
    g.scene.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = m.receiveShadow = true; for (const t of [m.material].flat() as THREE.MeshStandardMaterial[]) { if (t.map) t.map.anisotropy = 4; t.envMapIntensity = 1; dissolve(t); } } });
    cache.set(file, { scene: g.scene, clips: g.animations, size: Math.max(0.01, box.max.y - box.min.y), center: new THREE.Vector3(c.x, box.min.y, c.z) });
  }).catch(e => { console.warn(`Model ${file} could not be loaded:`, e); cache.set(file, null); });
  return undefined;
}
/** Adds the "do not hide the player" dissolve to materials that came from a file. */
function dissolve(m: THREE.Material) {
  if (m.userData.dissolve) return;
  m.userData.dissolve = true;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <project_vertex>', `#include <project_vertex>
      vec4 wq = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        wq = instanceMatrix * wq;
      #endif
      vWp = (modelMatrix * wq).xyz;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform vec3 uFocus; uniform vec3 uEye; uniform float uReveal; varying vec3 vWp;\n${NOISE}${REVEAL}`).replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nreveal(vWp);');
  };
  m.customProgramCacheKey = () => 'file';
}

interface Placed { chunk: number; m: THREE.Matrix4; height: number; }
/** Objects: one instanced draw call per mesh in the file, however many copies are visible. */
export class ExternalProps {
  private group: THREE.Group;
  private sets = new Map<string, { list: Placed[]; meshes: THREE.InstancedMesh[]; dirty: boolean }>();
  constructor(group: THREE.Group) { this.group = group; }
  add(chunk: number, file: string, m: THREE.Matrix4, height: number) {
    let s = this.sets.get(file);
    if (!s) this.sets.set(file, (s = { list: [], meshes: [], dirty: true }));
    s.list.push({ chunk, m: m.clone(), height }); s.dirty = true;
  }
  clear(chunk: number) { for (const s of this.sets.values()) { const n = s.list.length; s.list = s.list.filter(p => p.chunk !== chunk); if (s.list.length !== n) s.dirty = true; } }
  update() {
    for (const [file, s] of this.sets) {
      if (!s.dirty) continue;
      const model = getModel(file);
      if (model === undefined) continue;
      s.dirty = false;
      if (!model) continue;
      if (!s.meshes.length || s.meshes[0].instanceMatrix.count < s.list.length) {
        for (const m of s.meshes) { this.group.remove(m); m.dispose(); }
        s.meshes = [];
        model.scene.updateMatrixWorld(true);
        model.scene.traverse(o => {
          const src = o as THREE.Mesh;
          if (!src.isMesh) return;
          const m = new THREE.InstancedMesh(src.geometry, src.material, Math.max(8, s.list.length * 2));
          m.userData.local = src.matrixWorld.clone(); m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
          s.meshes.push(m); this.group.add(m);
        });
      }
      const fit = new THREE.Matrix4(), M = new THREE.Matrix4();
      for (const mesh of s.meshes) {
        s.list.forEach((p, i) => { const k = p.height ? p.height / model.size : 1; fit.makeScale(k, k, k).multiply(M.makeTranslation(-model.center.x, -model.center.y, -model.center.z)); mesh.setMatrixAt(i, M.multiplyMatrices(p.m, fit).multiply(mesh.userData.local)); });
        mesh.count = s.list.length; mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }
}

const CLIP = { idle: /idle|stand|breath/i, walk: /walk|run|move/i, act: /attack|punch|slash|bite|cast|shoot|hit/i, dead: /death|die|dead|fall/i };
interface Rig { root: THREE.Group; spin: THREE.Group; mixer: THREE.AnimationMixer | null; clips: Partial<Record<keyof typeof CLIP, THREE.AnimationAction>>; acting: boolean; }
/** Creatures: uses the file's animation clips when they are named like the ones above, and simple bobbing when there are none. */
export class ExternalCreatures {
  private group: THREE.Group;
  private rigs = new Map<Actor, Rig>();
  constructor(group: THREE.Group) { this.group = group; }
  private make(a: Actor, model: Model): Rig {
    const root = new THREE.Group(), spin = new THREE.Group(), body = clone(model.scene), k = a.tall / model.size;
    body.scale.multiplyScalar(k); body.position.copy(model.center).multiplyScalar(-k);
    body.traverse(o => { o.frustumCulled = false; });
    spin.add(body); root.add(spin); this.group.add(root);
    const rig: Rig = { root, spin, mixer: null, clips: {}, acting: false };
    if (model.clips.length) {
      rig.mixer = new THREE.AnimationMixer(body);
      for (const [name, match] of Object.entries(CLIP) as [keyof typeof CLIP, RegExp][]) {
        const c = model.clips.find(q => match.test(q.name)) ?? (name === 'walk' && model.clips.length === 1 ? model.clips[0] : undefined);
        if (!c) continue;
        const act = rig.mixer.clipAction(c);
        if (name === 'act' || name === 'dead') { act.setLoop(THREE.LoopOnce, 1); act.clampWhenFinished = true; }
        act.play(); act.setEffectiveWeight(0); rig.clips[name] = act;
      }
    }
    return rig;
  }
  render(actors: Actor[], dt: number) {
    const seen = new Set(actors);
    for (const [a, r] of this.rigs) if (!seen.has(a)) { this.group.remove(r.root); r.mixer?.stopAllAction(); this.rigs.delete(a); }
    for (const a of actors) {
      let r = this.rigs.get(a);
      if (!r) { const m = getModel(a.file); if (!m) continue; this.rigs.set(a, (r = this.make(a, m))); }
      const { root, spin, clips } = r, m = a.motion;
      root.position.copy(a.pos); root.rotation.y = a.yaw; root.scale.setScalar(a.scale); root.visible = a.opacity > 0.05;
      const act = m.act >= 0 ? Math.sin(Math.min(1, m.act) * Math.PI) : 0;
      if (m.act >= 0 && !r.acting && clips.act) { clips.act.reset().setEffectiveTimeScale(clips.act.getClip().duration / a.actLength).play(); }
      r.acting = m.act >= 0;
      if (clips.dead && m.dead > 0 && clips.dead.getEffectiveWeight() === 0) clips.dead.reset().play();
      clips.dead?.setEffectiveWeight(m.dead > 0 ? 1 : 0);
      const live = m.dead > 0 && clips.dead ? 0 : 1, w = clips.act && r.acting ? 1 : 0;
      clips.act?.setEffectiveWeight(live * w); clips.walk?.setEffectiveWeight(live * (1 - w) * m.walk); clips.idle?.setEffectiveWeight(live * (1 - w) * (1 - m.walk));
      r.mixer?.update(dt);
      // Whatever the file does not animate is done by moving the whole body.
      const stride = clips.walk ? 0 : m.walk;
      spin.position.y = Math.abs(Math.sin(m.phase)) * 0.07 * a.tall * stride + (clips.idle ? 0 : Math.sin(m.t * 2) * 0.006 * a.tall);
      spin.position.z = clips.act ? 0 : act * 0.22 * a.tall;
      spin.rotation.set((clips.act ? 0 : act * 0.35) + stride * 0.08, 0, Math.sin(m.phase) * 0.07 * stride + (clips.dead ? 0 : m.dead * 1.45));
      if (m.dead > 0 && !clips.dead) spin.position.y = m.dead * a.body.radius * 0.7;
    }
  }
}
