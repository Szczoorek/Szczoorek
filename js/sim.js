// Ties soil, water, grains, loose objects and machines into one fixed-step simulation.
import { Vector3, Quaternion, Matrix4 } from '../vendor/three.module.min.js';
import { Soil, CELL, DX, N } from './soil.js';
import { Water } from './water.js';
import { Seep } from './seep.js';
import { Grains, SOIL, WATER } from './grains.js';
import { World, Body } from './rigid.js';
import { Machine } from './machine.js';
import { SPECS } from './machines.js';
import { POND, BASIN, NOTCH, CABINS, MASTS, height } from './worldgen.js';
import { Shape, BOX, CYL } from './shapes.js';
import { rng } from './noise.js';

export const DT = 1 / 60, SUB = 2;

export class Sim {
  constructor({ machines = true, props = true } = {}) {
    this.soil = new Soil();
    this.soil.act.fill(3); for (let i = 0; i < 90; i++) this.soil.relax();   // let steep spots settle first
    this.water = new Water(this.soil); this.seep = new Seep(this.soil, this.water); this.soil.table = this.seep; this.grains = new Grains(this.soil, this.water);
    this.world = new World(this.soil, this.water, this.grains); this.time = 0; this.props = [];
    const T = Math.PI / 180;
    this.machines = machines ? [
      new Machine(SPECS.excavator(), this.world, 17, -18, 48 * T), new Machine(SPECS.truck(), this.world, 22.95, -14.05, 4 * T),
      new Machine(SPECS.loader(), this.world, 2, -3.5, 25 * T), new Machine(SPECS.dozer(), this.world, 2, 4.5, 0), new Machine(SPECS.tractor(), this.world, 8, 11.5, -90 * T)] : [];
    for (const m of this.machines) { this.grains.containers.push(...m.containers); this.grains.solids.push(m.body); } this.grains.loose = this.props;
    // Offices and light masts are solid.
    const stand = (x, y, z, a, s) => this.world.add(new Body({ pos: new Vector3(x, y, z), quat: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), a), mass: 1e9, fixed: true, shapes: [s], type: 'site' }));
    for (const [x, z, a] of CABINS) stand(x, height(x, z) + 1.5, z, a, new Shape(BOX, new Matrix4(), [3.05, 1.4, 1.25])); for (const [x, z] of MASTS) stand(x, height(x, z) + 4.5, z, 0, new Shape(CYL, new Matrix4().makeRotationX(Math.PI / 2), [0.1, 0.1, 4.5]));
    if (props) this.scatter();
  }
  scatter() {
    const r = rng(7), S = this.soil, put = (x, z, o) => { const y = S.heightAt(x, z) + (o.lift ?? 0.6); const b = this.world.add(new Body({ ...o, pos: new Vector3(x, y, z) })); b.kind = o.kind; b.look = o.look; this.props.push(b); return b; };
    const turn = (x, y, z) => new Quaternion().setFromAxisAngle(new Vector3(x, y, z).normalize(), r() * 6.28);
    const rock = (x, z, R) => {                // lumpy boulder: a cluster of spheres
      const sp = [], sx = R * (0.85 + r() * 0.4), sy = R * (0.65 + r() * 0.3), sz = R * (0.8 + r() * 0.35);
      for (let i = 0; i < 9; i++) { const a = i * 2.4, h = 1 - 2 * (i + 0.5) / 9, q = Math.sqrt(1 - h * h), k = R * 0.42; sp.push({ p: new Vector3(Math.cos(a) * q * (sx - k), h * (sy - k), Math.sin(a) * q * (sz - k)), r: k }); }
      const m = 2600 * 4.19 * sx * sy * sz * 0.9; put(x, z, { mass: m, spheres: sp, inertia: { x: m * (sy * sy + sz * sz) / 5, y: m * (sx * sx + sz * sz) / 5, z: m * (sx * sx + sy * sy) / 5 }, quat: turn(r(), r(), r()), mu: 0.75, roll: 0.015, kind: 'rock', look: [sx, sy, sz, r()], lift: R * 0.8, solid: 1 / (9 * 0.42 ** 3) * 0.75 });
    };
    for (let i = 0; i < 13; i++) { const a = r() * 6.28, d = 6 + r() * 7; rock(BASIN.x + Math.cos(a) * d, BASIN.z + Math.sin(a) * d, 0.22 + r() * r() * 0.55); }
    for (let i = 0; i < 8; i++) rock(-5 + r() * 10, -47 + r() * 6, 0.18 + r() * 0.3);
    for (let i = 0; i < 5; i++) rock(-41 + r() * 4, 2 + i * 9, 0.25 + r() * 0.4);
    const log = (x, z, a, L, R) => { const k = 7, sp = []; for (let i = 0; i < k; i++) sp.push({ p: new Vector3((i / (k - 1) - 0.5) * (L - 2 * R), 0, 0), r: R, wide: 2, vol: 1.1 * L / (k * 4 / 3 * R) }); const m = 640 * Math.PI * R * R * L; put(x, z, { mass: m, spheres: sp, inertia: { x: m * R * R / 2, y: m * L * L / 12, z: m * L * L / 12 }, shapes: [new Shape(CYL, new Matrix4().makeRotationY(Math.PI / 2), [R, R, L / 2])], quat: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), a), mu: 0.6, roll: 0.01, kind: 'log', look: [L, R], lift: R + 0.1 }); };
    log(-9, 11, 0.3, 3.4, 0.2); log(-9.6, 11.9, 0.35, 3.1, 0.17); log(-8.8, 12.7, 0.2, 3.6, 0.22); log(-22, -19, 1.2, 2.8, 0.16); log(-31, -30, 0.5, 3, 0.18);
    const barrel = (x, z, c, m = 38) => { const sp = []; for (const y of [-0.29, 0, 0.29]) for (let k = 0; k < 4; k++) sp.push({ p: new Vector3(Math.cos(k * 1.571) * 0.14, y, Math.sin(k * 1.571) * 0.14), r: 0.15, vol: 1.15 }); put(x, z, { mass: m, spheres: sp, shapes: [new Shape(CYL, new Matrix4().makeRotationX(Math.PI / 2), [0.29, 0.29, 0.44], { gap: 0.23 })], inertia: { x: 3 * m / 38, y: 1.7 * m / 38, z: 3 * m / 38 }, mu: 0.5, kind: 'barrel', look: [c], lift: 0.46 }); };
    for (let i = 0; i < 6; i++) barrel(-2.6 + (i % 3) * 0.66, -7.9 + (i / 3 | 0) * 0.7, i % 3);
    barrel(-15.6, -27, 1, 105); barrel(-15.7, -31.4, 0, 105);     // two part-filled drums afloat by the east bank
    const cone = (x, z) => { const sp = [{ p: new Vector3(0, 0.42, 0), r: 0.05 }]; for (let k = 0; k < 4; k++) sp.push({ p: new Vector3(k & 1 ? 0.15 : -0.15, -0.08, k & 2 ? 0.15 : -0.15), r: 0.05 }); put(x, z, { mass: 7, spheres: sp, inertia: { x: 0.3, y: 0.12, z: 0.3 }, mu: 0.8, kind: 'cone', look: [], lift: 0.16 }); };
    for (const [x, z] of [[35, -2], [45, -2], [45, 8], [35, 8], [-12, 28], [4, 28], [4, 40], [-12, 40], [13.2, -14.5], [13.6, -21], [NOTCH.x - 2.2, NOTCH.z], [NOTCH.x + 2.2, NOTCH.z]]) cone(x, z);
    const crate = (x, y, z) => { const h = 0.42, sp = []; for (let k = 0; k < 8; k++) sp.push({ p: new Vector3((k & 1 ? 1 : -1) * (h - 0.08), (k & 2 ? 1 : -1) * (h - 0.08), (k & 4 ? 1 : -1) * (h - 0.08)), r: 0.08, foot: 0.17, dry: true }, { p: new Vector3((k & 1 ? 1 : -1) * h / 2, (k & 2 ? 1 : -1) * h / 2, (k & 4 ? 1 : -1) * h / 2), r: h / 2, col: h * h, ground: false }); const m = 120; const b = put(x, z, { mass: m, spheres: sp, shapes: [new Shape(BOX, new Matrix4(), [h, h, h])], inertia: { x: 14, y: 14, z: 14 }, mu: 0.7, kind: 'crate', look: [], lift: y }); return b; };
    crate(-6, 0.45, -5); crate(-6.05, 1.31, -5.02); crate(-5, 0.45, -4.9); crate(-5.6, 0.45, -3.9);
  }
  step() {
    const { soil, water, grains, world } = this; this.time += DT;
    for (let s = 0; s < SUB; s++) { for (const m of this.machines) m.step(DT / SUB); world.step(DT / SUB); }
    grains.step(DT); soil.relax(); water.step(DT); this.seep.step(DT); soil.moisture(water.W, water.rain, DT);
  }
  // Total soil and water everywhere, for the conservation checks.
  audit() {
    let s = this.soil.volume() + this.grains.volume(SOIL), w = this.water.volume() + this.grains.volume(WATER) + this.water.outflow + this.seep.volume();
    for (const m of this.machines) for (const k of m.containers) { s += k.vol; w += k.water; } let sus = 0; for (let i = 0; i < N * N; i++) sus += this.water.S[i]; sus *= CELL;
    return { soil: s, water: w - sus, suspended: sus };         // silt in suspension takes up part of the water depth
  }
}
export { POND, DX };
