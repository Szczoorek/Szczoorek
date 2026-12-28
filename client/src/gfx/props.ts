/** Draws every fixed object in one BatchedMesh, plus roofs, and tracks which objects emit light. */
import * as THREE from 'three';
import { CHUNK, HEIGHT_UNIT } from '../../../shared/grid.ts';
import type { ChunkData, RoofData } from '../../../shared/messages.ts';
import { ckey, type ClientWorld, type ObjectDef } from '../world.ts';
import { ExternalProps, isFile } from './external.ts';
import { hash, Mesher, mix, shade } from './kit.ts';
import { MODELS, WALL_H } from './models.ts';
import { propMaterial } from './shaders.ts';

export interface LightSource { x: number; y: number; z: number; color: THREE.Color; radius: number; flicker: number; }
interface RoofMesh { r: RoofData; mesh: THREE.Mesh; fade: { value: number }; }
const BITS: [number, number, number][] = [[0, -1, 1], [1, 0, 2], [0, 1, 4], [-1, 0, 8]];
/** Height of the flame or lamp above the ground. */
const LIGHT_AT: Record<string, [number, number]> = { lamp_post: [1.9, 0.36], torch: [1.9, 0], campfire: [0.6, 0], forge: [1.1, 0], altar: [1.2, 0], crystal: [0.7, 0] };

export class PropView {
  group = new THREE.Group();
  lights = new Map<number, LightSource[]>();
  private files = new ExternalProps(this.group);
  private world: ClientWorld;
  private batch: THREE.BatchedMesh;
  private geometries = new Map<string, number>();
  private placed = new Map<number, number[]>();
  private roofs = new Map<number, RoofMesh[]>();
  private capacity = { instances: 4096, vertices: 400_000 };
  private dirty = new Set<number>();

  constructor(world: ClientWorld) {
    this.world = world;
    this.batch = new THREE.BatchedMesh(this.capacity.instances, this.capacity.vertices, 0, propMaterial());
    this.batch.castShadow = this.batch.receiveShadow = true;
    this.batch.sortObjects = false;
    this.batch.frustumCulled = false;
    this.group.add(this.batch);
  }

  private geometry(d: ObjectDef, variant: number, mask: number): number {
    const key = `${d.id}:${variant}:${mask}`;
    let id = this.geometries.get(key);
    if (id !== undefined) return id;
    const m = new Mesher();
    (MODELS[d.model] ?? MODELS.crate).build(m, { d, seed: variant * 7 + 1, mask });
    if (!m.pos.length) m.box(0.01, 0.01, 0.01, 0);
    const g = m.build();
    const need = g.getAttribute('position').count;
    if (this.batch.unusedVertexCount < need) { this.capacity.vertices = Math.round(this.capacity.vertices * 1.6 + need); this.batch.setGeometrySize(this.capacity.vertices, 0); }
    id = this.batch.addGeometry(g);
    g.dispose();
    this.geometries.set(key, id);
    return id;
  }
  private joined(d: ObjectDef | null, group: string) { return !!d && MODELS[d.model]?.joins === group; }

  addChunk(c: ChunkData) {
    this.fill(c);
    // Neighbours may now connect walls across the shared edge.
    for (const [dx, dy] of BITS) { const k = ckey(c.cx + dx, c.cy + dy); if (this.world.chunks.has(k)) this.dirty.add(k); }
    this.addRoofs(c);
  }
  tileChanged(x: number, y: number) { for (const [dx, dy] of [[0, 0], ...BITS]) { const k = ckey((x + dx) >> 5, (y + dy) >> 5); if (this.world.chunks.has(k)) this.dirty.add(k); } }

  private fill(c: ChunkData) {
    const k = ckey(c.cx, c.cy), w = this.world, ids: number[] = [], lights: LightSource[] = [];
    this.empty(k);
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), C = new THREE.Color();
    for (let i = 0; i < CHUNK * CHUNK; i++) {
      const id = c.objects[i];
      if (!id) continue;
      const d = w.objects[id], model = MODELS[d.model] ?? MODELS.crate, x = c.cx * CHUNK + (i & 31), y = c.cy * CHUNK + (i >> 5), r = hash(x, y);
      if (isFile(d.model)) {
        const h = w.heightAt(x + 0.5, y + 0.5), turned = d.solid || d.use ? Math.round(r * 4) * Math.PI / 2 : r * Math.PI * 2;
        this.files.add(k, d.model, M.compose(P.set(x + 0.5, h, y + 0.5), Q.setFromAxisAngle(up, d.use ? 0 : turned), S.setScalar(d.scale)), d.height);
        if (d.light) lights.push({ x: x + 0.5, y: h + (d.height || 1) * 0.8, z: y + 0.5, color: new THREE.Color(d.color), radius: d.light, flicker: 1 });
        continue;
      }
      let mask = 0, rot = 0;
      if (model.joins) for (const [dx, dy, b] of BITS) if (this.joined(w.objectAt(x + dx, y + dy), model.joins)) mask |= b;
      if (model.turn === 'any') rot = r * Math.PI * 2;
      else if (model.turn === 'wall') { const back = BITS.findIndex(([dx, dy]) => this.joined(w.objectAt(x + dx, y + dy), 'wall')); rot = back < 0 ? 0 : [0, -Math.PI / 2, Math.PI, Math.PI / 2][back]; }
      else if (model.turn === 'table') { const f = BITS.findIndex(([dx, dy]) => { const m = MODELS[w.objectAt(x + dx, y + dy)?.model ?? '']; return m?.joins === 'table' || m?.joins === 'counter'; }); rot = f < 0 ? 0 : [Math.PI, Math.PI / 2, 0, -Math.PI / 2][f]; }
      const s = d.scale * (1 + (hash(y, x) - 0.5) * 2 * (model.vary ?? 0)), g = this.geometry(d, Math.floor(hash(x, y, 3) * (model.variants ?? 1)), mask);
      if (this.batch.instanceCount >= this.capacity.instances) { this.capacity.instances *= 2; this.batch.setInstanceCount(this.capacity.instances); }
      const inst = this.batch.addInstance(g), wild = model.turn === 'any' && !d.use, jx = wild ? (hash(x, y, 7) - 0.5) * 0.4 : 0, jy = wild ? (hash(x, y, 8) - 0.5) * 0.4 : 0;
      const h = w.heightAt(x + 0.5 + jx, y + 0.5 + jy);
      this.batch.setMatrixAt(inst, M.compose(P.set(x + 0.5 + jx, h - (wild ? 0.03 : 0), y + 0.5 + jy), Q.setFromAxisAngle(up, rot), S.setScalar(s)));
      this.batch.setColorAt(inst, C.setScalar(wild ? 0.86 + hash(x, y, 9) * 0.28 : 1));
      ids.push(inst);
      if (d.light) {
        const [ly, lx] = LIGHT_AT[d.model] ?? [1, 0];
        lights.push({ x: x + 0.5 + lx, y: h + ly * s, z: y + 0.5, color: new THREE.Color(d.color), radius: d.light, flicker: d.model === 'crystal' ? 0 : 1 });
      }
    }
    this.placed.set(k, ids);
    this.lights.set(k, lights);
  }
  private empty(k: number) { this.files.clear(k); for (const i of this.placed.get(k) ?? []) this.batch.deleteInstance(i); this.placed.delete(k); this.lights.delete(k); }

  // --- roofs ----------------------------------------------------------------------------------------------
  private addRoofs(c: ChunkData) {
    const k = ckey(c.cx, c.cy);
    this.dropRoofs(k);
    this.roofs.set(k, c.roofs.map(r => {
      const fade = { value: 1 }, mesh = new THREE.Mesh(buildRoof(r), propMaterial({ fade }));
      mesh.position.set(r.x, r.base * HEIGHT_UNIT + WALL_H + 0.05, r.y);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      return { r, mesh, fade };
    }));
  }
  private dropRoofs(k: number) { for (const f of this.roofs.get(k) ?? []) { this.group.remove(f.mesh); f.mesh.geometry.dispose(); (f.mesh.material as THREE.Material).dispose(); } this.roofs.delete(k); }

  dropChunk(c: ChunkData) { const k = ckey(c.cx, c.cy); this.empty(k); this.dropRoofs(k); this.dirty.delete(k); }

  /** `x, y`: tile of the player. The roof above them opens up. */
  update(x: number, y: number, dt: number) {
    this.files.update();
    let budget = 2;
    for (const k of this.dirty) { this.dirty.delete(k); const c = this.world.chunks.get(k); if (c) this.fill(c); if (!--budget) break; }
    for (const list of this.roofs.values()) for (const f of list) {
      const { r } = f, inside = x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
      f.fade.value += ((inside ? 0 : 1) - f.fade.value) * Math.min(1, dt * 7);
      f.mesh.visible = f.fade.value > 0.02;
    }
  }
}

function buildRoof(r: RoofData) {
  const m = new Mesher(), over = 0.45, trim = 0x5d4433;
  if (r.style === 'flat') { m.box(r.w + 0.2, 0.25, r.h + 0.2, r.color, { p: [r.w / 2, 0.12, r.h / 2] }, 0.04); return m.build(); }
  const along = r.w >= r.h, L = (along ? r.w : r.h) + over * 2, half = (along ? r.h : r.w) / 2 + over, pitch = 0.72, len = half / Math.cos(pitch), rows = Math.max(4, Math.round(len / 0.42)), pyramid = r.style === 'pyramid';
  const s = new Mesher();
  /** Shingle rows on one slope, clipped to a trapezoid for hipped roofs. */
  const slope = (span: number, hip: boolean, put: (x: number, y: number, z: number) => [number, number, number], rot: [number, number, number]) => {
    for (let i = 0; i < rows; i++) {
      const t = (i + 0.5) / rows, d = half * (1 - t), y = Math.tan(pitch) * half * t, w = hip ? Math.max(0.3, span - (span - Math.max(0, span - half * 2)) * t) : span, n = Math.max(1, Math.round(w / 0.62)), sw = w / n;
      for (let j = 0; j < n; j++) s.box(sw - 0.015, 0.075, len / rows + 0.13, shade(r.color, 0.8 + hash(i, j, r.x) * 0.36), { p: put(-w / 2 + (j + 0.5) * sw, y + 0.04 + hash(j, i) * 0.012, d), r: rot }, 0.014);
    }
  };
  slope(L, pyramid, (x, y, z) => [x, y, z], [pitch - 0.06, 0, 0]);
  slope(L, pyramid, (x, y, z) => [x, y, -z], [-(pitch - 0.06), 0, 0]);
  if (pyramid) {
    const c = (L / 2) - half;
    slope(half * 2, true, (x, y, z) => [c + z, y, x], [0, 0, -(pitch - 0.06)]);
    slope(half * 2, true, (x, y, z) => [-c - z, y, x], [0, 0, pitch - 0.06]);
    s.box(Math.max(0.3, c * 2 + 0.3), 0.16, 0.2, trim, { p: [0, Math.tan(pitch) * half + 0.06, 0] }, 0.03);
  } else {
    const top = Math.tan(pitch) * half;
    s.box(L + 0.1, 0.15, 0.2, mix(r.color, 0x2a211c, 0.45), { p: [0, top + 0.07, 0] }, 0.03);
    // Gable ends with beams.
    for (const e of [-1, 1]) {
      const x = e * (L / 2 - over);
      s.slab([[-half + over * 0.7, 0], [half - over * 0.7, 0], [0, top - over * 0.8]], 0.12, 0xd9c8a8, { p: [x, 0, 0], r: [0, Math.PI / 2, 0], grad: [0.85, 1] });
      s.box(0.18, top * 0.86, 0.12, trim, { p: [x + e * 0.02, top * 0.42, 0] }, 0.02);
      s.box(0.18, 0.12, half * 1.1, trim, { p: [x + e * 0.02, top * 0.36, 0] }, 0.02);
      for (const q of [-1, 1]) s.box(0.1, 0.17, len + 0.1, trim, { p: [e * (L / 2), top / 2 - 0.02, (q * half) / 2], r: [q * pitch, 0, 0] }, 0.02);
    }
    // Chimney
    if (L > 8) { s.box(0.55, 1.7, 0.55, 0x8b8377, { p: [L * 0.27, top * 0.72, half * 0.42], jitter: 0.08 }, 0.03); s.box(0.68, 0.14, 0.68, 0x6f685e, { p: [L * 0.27, top * 0.72 + 0.88, half * 0.42] }, 0.03); }
  }
  // Rotate into place around the building's centre.
  const g = s.build();
  if (!along) g.rotateY(Math.PI / 2);
  g.translate(r.w / 2, 0, r.h / 2);
  return g;
}
