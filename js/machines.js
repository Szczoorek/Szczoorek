// Dimensions, masses and hydraulics of every machine. Metres, kilograms, newtons.
// Local axes: +X forward, +Y up, +Z right. Angles are positive when they lift.
import { Matrix4 } from '../vendor/three.module.min.js';
import { Container, floorFromProfile } from './container.js';
import { boxAt, beam, wheelAt, bucketShapes } from './shapes.js';
import { Scoop, Blade, Ripper, Plough } from './machine.js';
import { lerp, clamp } from './noise.js';

const T = (x, y, z) => new Matrix4().makeTranslation(x, y, z);
const trackBox = (z, x0, x1, h, i) => { const s = boxAt('chassis', x0, x1, 0.06, h, z - 0.3, z + 0.3, { ground: false, wheel: true }); s.track = i; return s; };
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
// Row of collision spheres along a bucket profile.
const shellBalls = (link, prof, width, at, flip, r = 0.11) => prof.flatMap(([x, y]) => [-0.46, -0.23, 0, 0.23, 0.46].map(z => [link, at[0] + x, at[1] + (flip ? -y : y), z * width, r, 'tool']));

// ---- Excavator, 20 t
export const EXC = { boom: 5.1, stick: 2.65, bucketW: 1.2, prof: [[-0.63, 0.05], [-0.65, -0.3], [-0.53, -0.62], [-0.28, -0.8], [-0.01, -0.78], [0.27, -0.52], [0.65, 0]], at: [0.73, 0] };
const excavator = () => ({
  name: 'Excavator', id: 'excavator', mass: 19500, tracked: true, vmax: 2.6, trackForce: 9.5e4, trackGain: 9e4, trackMass: 1600, power: 118e3,
  links: [
    { id: 'chassis', mass: 7600, com: [0, 0.5, 0], box: [4.2, 0.9, 2.9] },
    { id: 'slew', parent: 'chassis', at: [0, 1.0, 0], axis: 'y', min: -1e9, max: 1e9, rate: 0.95, accel: 0.85, brake: 1.7, motor: [8.5e4, 1.1e5], input: 'slew', sign: -1, tmax: 9e4, mass: 8400, com: [-1.5, 0.7, 0], box: [3.6, 1.6, 2.7], power: 0.5 },
    { id: 'boom', parent: 'slew', at: [0.55, 0.75, 0], axis: 'z', min: -0.95, max: 1.08, q0: 0.62, rate: 0.46, input: 'lift', tmax: 6.4e5, tdn: 2.6e5, mass: 1650, com: [2.4, 0.45, 0], box: [5, 0.7, 0.5] },
    { id: 'stick', parent: 'boom', at: [5.1, 0, 0], axis: 'z', min: -2.55, max: -0.5, q0: -2.0, rate: 0.72, input: 'stick', tmax: 3.3e5, mass: 850, com: [1.1, 0.1, 0], box: [2.8, 0.5, 0.4] },
    { id: 'bucket', parent: 'stick', at: [2.65, 0, 0], axis: 'z', min: -2.85, max: 0.35, q0: -1.5, rate: 1.25, input: 'curl', sign: -1, hold: true, tmax: 2.1e5, mass: 820, com: [0.6, 0.35, 0], box: [1.2, 0.9, 1.2] },
  ],
  units: [0, 1].flatMap(s => range(7, i => ({ track: s, p: [-1.62 + i * 0.54, 0.45, s ? 1.17 : -1.17], r: 0.45, width: 0.6, sag: 0.035, mark: i === 0 || i === 6 ? 0.32 : 0 }))),
  shapes: [
    trackBox(-1.17, -1.98, 1.98, 0.9, 0), trackBox(1.17, -1.98, 1.98, 0.9, 1), boxAt('chassis', -1.2, 1.2, 0.32, 0.95, -0.85, 0.85),
    boxAt('slew', -2.82, -0.45, 0.08, 1.4, -1.38, 1.38), boxAt('slew', -0.45, 1.25, 0.03, 2.05, -1.34, -0.34), boxAt('slew', -0.45, 1.2, 0.03, 1.0, 0.35, 1.38),
    beam('boom', [0, 0], [2.2, 0.72], 0.27, 0.21), beam('boom', [2.2, 0.72], [5.1, 0.02], 0.27, 0.2), beam('stick', [-0.7, 0.12], [2.6, 0], 0.2, 0.15),
    ...bucketShapes('bucket', EXC.prof, 1.2, EXC.at, [[-0.62, 0.22, -0.6, 0.02], [0.18, 0.5, -0.32, 0.02]], true),
  ],
  colliders: [
    ...range(5, i => ['chassis', -1.7 + i * 0.85, 0.62, -1.17, 0.3]), ...range(5, i => ['chassis', -1.7 + i * 0.85, 0.62, 1.17, 0.3]), ['chassis', 0, 0.75, 0, 0.35],
    ['slew', -2.2, 0.8, -0.75, 0.6], ['slew', -2.2, 0.8, 0.75, 0.6], ['slew', -1.0, 0.8, 0.8, 0.6], ['slew', -1.0, 0.8, -0.8, 0.6], ['slew', 0.6, 0.7, -0.85, 0.5], ['slew', 0.6, 1.5, -0.85, 0.5], ['slew', 0.4, 0.6, 0.9, 0.45],
    ['boom', 1.4, 0.55, 0, 0.3], ['boom', 2.4, 0.75, 0, 0.3], ['boom', 3.6, 0.45, 0, 0.28], ['boom', 4.7, 0.1, 0, 0.25], ['stick', 0.6, 0.12, 0, 0.24], ['stick', 1.5, 0.05, 0, 0.2], ['stick', 2.3, 0, 0, 0.18],
    ...shellBalls('bucket', EXC.prof, 1.2, EXC.at, true),
  ],
  tools: [{ type: Scoop, link: 'bucket', width: 1.2, lip: [0.72, 0.1], tip: [0.59, 0.81], inn: [-0.81, 0.59], dx: 0.2, slice: 0.75, maxF: 1.5e5, profile: EXC.prof.slice(1, 6),
    frame: T(EXC.at[0], EXC.at[1], 0).multiply(new Matrix4().makeRotationX(Math.PI)),
    container: new Container({ nx: 10, nz: 9, dx: 0.13, dz: 1.16 / 9, floor: floorFromProfile(EXC.prof), rim: (s, x) => s === 0 ? 0.05 : s === 1 ? -9 : 0, comY: -0.4, heap: 1.3 }) }],
});

// ---- Wheel loader, 15 t
export const LDR = { arm: 2.75, bucketW: 2.75, prof: [[-0.6, 0], [-0.64, -0.5], [-0.5, -0.9], [-0.12, -1.05], [0.66, -1.05]], at: [0.56, 0.75] };
const strike = (x, h, l) => lerp(0.02, -h + 0.12, clamp((x + l / 2) / l));
const loader = () => ({
  name: 'Wheel loader', id: 'loader', mass: 15200, vmax: 8.5, gears: [2.3, 3.9, 6.2, 9.2], torque: 2.6e4, wheelGain: 9e3, brake: 2.4e4, power: 145e3, steerMax: 0.66, steerRate: 0.75, wheelbase: 3, guard: 'arm', axles: [[0, 2, 0.1]], // rear axle pivots under the frame
  links: [
    { id: 'chassis', mass: 9000, com: [-1.55, 0.92, 0], box: [2.9, 1.6, 2.2] },
    { id: 'artic', parent: 'chassis', at: [0, 0.85, 0], axis: 'y', min: -1, max: 1, mass: 3300, com: [1.2, -0.05, 0], box: [1.8, 1, 2.2] },
    { id: 'arm', parent: 'artic', at: [0.3, 1.1, 0], axis: 'z', min: -0.67, max: 0.7, q0: -0.5, rate: 0.42, rateDn: 0.5, input: 'lift', tmax: 3.6e5, tdn: 4.5e4, mass: 1300, com: [1.4, 0, 0], box: [2.8, 0.5, 1.4] },
    { id: 'bucket', parent: 'arm', at: [2.75, 0, 0], axis: 'z', comp: 0.94, min: -1.12, max: 0.74, q0: 0.35, rate: 0.95, input: 'curl', tmax: 1.9e5, mass: 1300, com: [0.4, 0.1, 0], box: [1.2, 1, 2.7] },
  ],
  units: [-1, 1].flatMap(s => [{ drive: 1, p: [-1.5, 0.78, s * 1.0], r: 0.78, width: 0.56, sag: 0.05, I: 420, mark: 0.34 }, { link: 'artic', drive: 1, p: [1.45, -0.07, s * 1.0], r: 0.78, width: 0.56, sag: 0.05, I: 420, mark: 0.34 }]),
  shapes: [
    ...[-1, 1].flatMap(z => [wheelAt('chassis', -1.5, 0.78, z, 0.78, 0.28), wheelAt('artic', 1.45, -0.07, z, 0.78, 0.28), beam('arm', [0, 0], [2.7, 0.02], 0.17, 0.09, z * 0.6)]),
    boxAt('chassis', -3.06, -0.95, 0.62, 1.9, -0.8, 0.8), boxAt('chassis', -0.98, 0.28, 1.25, 3.1, -0.74, 0.74), boxAt('chassis', -1, 0, 0.55, 1.25, -0.45, 0.45), boxAt('artic', 0.1, 1.9, -0.45, 1.2, -0.45, 0.45),
    ...bucketShapes('bucket', LDR.prof, 2.75, LDR.at, [[-0.6, 0.1, -1.0, -0.02], [0.1, 0.62, -1.05, -0.55]], false),
  ],
  colliders: [
    ['chassis', -2.6, 1.25, 0.6, 0.55], ['chassis', -2.6, 1.25, -0.6, 0.55], ['chassis', -1.6, 1.4, 0.5, 0.6], ['chassis', -1.6, 1.4, -0.5, 0.6], ['chassis', -0.5, 1.6, 0.4, 0.6], ['chassis', -0.5, 1.6, -0.4, 0.6], ['chassis', -0.5, 2.6, 0, 0.6],
    ...[-1, 1].flatMap(s => [['chassis', -1.5, 0.78, s, 0.7, 'wheel'], ['artic', 1.45, -0.07, s, 0.7, 'wheel']]), ['artic', 0.6, 0.6, 0, 0.45], ['arm', 1.2, 0, 0.55, 0.2], ['arm', 1.2, 0, -0.55, 0.2],
    ...shellBalls('bucket', LDR.prof, 2.75, LDR.at, false, 0.13), ...shellBalls('bucket', [[-0.3, -1.05], [0.25, -1.05]], 2.75, LDR.at, false, 0.13),
  ],
  tools: [{ type: Scoop, shovel: true, link: 'bucket', width: 2.7, lip: [0.72, -1.05], tip: [1, 0], inn: [0, 1], dx: 0.22, slice: 0.9, maxF: 1.7e5, profile: LDR.prof.slice(2), frame: T(LDR.at[0], LDR.at[1], 0),
    container: new Container({ nx: 10, nz: 18, dx: 0.13, dz: 0.15, floor: floorFromProfile(LDR.prof), rim: (s, x) => s === 0 ? 0.26 : s === 1 ? -9 : strike(x, 1.05, 1.3) + 0.06, strike: x => strike(x, 1.05, 1.3), comY: -0.7, heap: 1.38 }) }],
});

// ---- Articulated dump truck, 17 t empty
export const ADT = { bedL: 4.4, bedW: 2.4, at: [1.35, 1.32], hinge: [-2.55, 1.35] }, GATE = [-0.99, 1.37]; // tailgate hinge
const bedFloor = x => x < -1.15 ? lerp(-0.42, -1.12, (x + 2.2) / 1.05) : x > 1.75 ? lerp(-1.12, -0.5, (x - 1.75) / 0.45) : -1.12;
const truck = () => ({
  name: 'Dump truck', id: 'truck', mass: 17500, vmax: 11, gears: [2.4, 3.5, 5, 6.9, 9, 11.8], torque: 2.1e4, wheelGain: 9e3, brake: 2.4e4, power: 210e3, steerMax: 0.72, steerRate: 0.7, wheelbase: 4, axles: [[0, 3, 0.16], [1, 2, 0.17], [4, 5, 0.17]], // front axle pivots, rear pairs ride on walking beams
  links: [
    { id: 'chassis', mass: 6400, com: [-1.4, 0.9, 0], box: [4.4, 0.8, 2.2] },
    { id: 'artic', parent: 'chassis', at: [1.3, 0.95, 0], axis: 'y', min: -1, max: 1, mass: 8200, com: [1.75, 0.45, 0], box: [2.8, 1.7, 2.3] },
    { id: 'bed', parent: 'chassis', at: [-2.55, 1.35, 0], axis: 'z', min: 0, max: 1.18, rate: 0.17, rateDn: 0.24, input: 'lift', tmax: 9e5, mass: 2900, com: [1.4, 0.5, 0], box: [4.5, 1.2, 2.6], power: 0.8 },
  ],
  units: [-1, 1].flatMap(s => [{ link: 'artic', drive: 1, p: [1.75, -0.17, s * 1.02], r: 0.78, width: 0.58, sag: 0.055, I: 420, mark: 0.34 }, { drive: 1, p: [-0.62, 0.78, s * 1.02], r: 0.78, width: 0.58, sag: 0.055, I: 420, mark: 0.34 }, { drive: 1, p: [-2.28, 0.78, s * 1.02], r: 0.78, width: 0.58, sag: 0.055, I: 420, mark: 0.34 }]),
  shapes: [
    ...[-1, 1].flatMap(s => [wheelAt('artic', 1.75, -0.17, s * 1.02, 0.78, 0.29), wheelAt('chassis', -0.62, 0.78, s * 1.02, 0.78, 0.29), wheelAt('chassis', -2.28, 0.78, s * 1.02, 0.78, 0.29),
      boxAt('bed', -0.85, 3.6, 0.2, 1.36, s * 1.28 - 0.05, s * 1.28 + 0.05, { gap: 0.25 }), boxAt('artic', 1.0, 2.5, 0.62, 0.74, s > 0 ? 0.78 : -1.36, s > 0 ? 1.36 : -0.78)]),
    boxAt('chassis', -3.0, 1.25, 0.6, 1.15, -0.5, 0.5), boxAt('artic', 1.45, 3.15, -0.35, 0.9, -0.78, 0.78), boxAt('artic', 0.1, 1.45, 0.3, 2.1, -0.76, 0.76), boxAt('artic', 2.85, 3.19, -0.4, 0.2, -1.2, 1.2),
    beam('bed', [-0.85, 0.9], [0.2, 0.18], 0.05, 1.26, 0, { gap: 0.25 }), beam('bed', [0.2, 0.16], [3.1, 0.16], 0.05, 1.26, 0, { gap: 0.25 }), beam('bed', [3.1, 0.18], [3.58, 0.8], 0.05, 1.26), beam('bed', [3.6, 0.8], [3.6, 1.7], 0.05, 1.3), beam('bed', [3.6, 1.7], [4.68, 1.72], 0.05, 1.3),
    { ...boxAt('bed', GATE[0] - 0.04, GATE[0] + 0.04, GATE[1] - 0.5, GATE[1], -1.2, 1.2, { ground: false, gap: 0.25 }), gate: true },
  ],
  colliders: [
    ...[-1, 1].flatMap(s => [['artic', 1.75, -0.17, s * 1.02, 0.7, 'wheel'], ['chassis', -0.62, 0.78, s * 1.02, 0.7, 'wheel'], ['chassis', -2.28, 0.78, s * 1.02, 0.7, 'wheel'], ['artic', 1.0, 0.9, s * 0.6, 0.6], ['artic', 2.4, 0.5, s * 0.6, 0.55], ['chassis', 0.4, 0.95, s * 0.4, 0.35]]), ['artic', 1.0, 1.7, 0, 0.6],
    ...range(6, i => i).flatMap(i => [-1.25, 1.25].flatMap(z => [['bed', -0.75 + i * 0.85, 1.15, z, 0.16, 'dry'], ['bed', -0.5 + i * 0.8, 0.55, z, 0.2, 'dry']])), ...range(7, i => i).flatMap(i => [-0.95, -0.3, 0.3, 0.95].map(z => ['bed', -0.5 + i * 0.62, 0.02, z, 0.18, 'dry'])),
  ],
  tools: [{ type: Hold, link: 'bed', frame: T(ADT.at[0], ADT.at[1], 0),
    container: new Container({ nx: 22, nz: 12, dx: 0.2, dz: 0.2, floor: bedFloor, rim(s) { return s === 0 ? (this.open ? -9 : 0) : s === 1 ? 0.3 : 0; }, strike: () => 0, comY: -0.6, heap: 1.22, settle: 0.45 }) }],
});
export function Hold(m, o) { const k = o.container; k.link = m.by[o.link]; k.frame = o.frame; m.containers.push(k); this.c = k; let gate;
  this.step = () => { k.open = k.link.q > 0.05; gate = gate || m.body.shapes.find(s => s.gate); if (gate) gate.lm.makeRotationZ(-k.link.q).setPosition(GATE[0] - Math.sin(k.link.q) * 0.25, GATE[1] - Math.cos(k.link.q) * 0.25, 0); };
 } // load carrier without a cutting edge; the tailgate swings open as it rises

// ---- Bulldozer, 20 t
export const DOZ = { bladeW: 3.3, bladeH: 1.15, edge: [2.45, -0.7, 0] };
const dozer = () => ({
  name: 'Bulldozer', id: 'dozer', mass: 20500, tracked: true, vmax: 3.0, trackForce: 1.35e5, trackGain: 1.2e5, trackMass: 1700, power: 160e3,
  links: [
    { id: 'chassis', mass: 17200, com: [-0.25, 0.95, 0], box: [3.8, 1.5, 2.5] },
    { id: 'blade', parent: 'chassis', at: [0.1, 0.72, 0], axis: 'z', min: -0.2, max: 0.42, q0: 0.12, rate: 0.36, accel: 14, input: 'lift', grade: true, tmax: 4.6e5, tdn: 3e5, mass: 2500, com: [2.2, -0.1, 0], box: [0.6, 1.1, 3.3] },
    { id: 'ripper', parent: 'chassis', at: [-1.75, 0.95, 0], axis: 'z', min: -0.35, max: 0.95, q0: -0.35, rate: 0.6, input: 'aux', sign: -1, tmax: 2.2e5, mass: 900, com: [-0.7, -0.2, 0], box: [0.8, 0.6, 1.8] },
  ],
  units: [0, 1].flatMap(s => range(7, i => ({ track: s, p: [-1.4 + i * 0.46, 0.42, s ? 1.0 : -1.0], r: 0.42, width: 0.6, sag: 0.035, mark: i === 0 || i === 6 ? 0.32 : 0 }))),
  shapes: [
    trackBox(-1.0, -1.82, 1.78, 0.86, 0), trackBox(1.0, -1.82, 1.78, 0.86, 1), boxAt('chassis', 0, 1.95, 0.45, 1.85, -0.55, 0.55), boxAt('chassis', -1.38, 0.05, 1.0, 3.06, -0.76, 0.76), boxAt('chassis', -1.95, -1.3, 0.5, 1.7, -0.68, 0.68), boxAt('chassis', -1.7, 0.6, 0.98, 1.28, -1.24, 1.24),
    boxAt('blade', 2.34, 2.52, -0.7, 0.58, -1.66, 1.66, { ground: false, tool: true, gap: 0.25 }), ...[-1, 1].map(s => beam('blade', [0, 0], [2.35, -0.42], 0.12, 0.08, s * 1.45, { ground: false })),
    boxAt('ripper', -1.06, -0.78, -0.15, 0.3, -1.0, 1.0), ...[-0.8, 0, 0.8].map(z => boxAt('ripper', -1.04, -0.88, -0.84, -0.1, z - 0.06, z + 0.06, { ground: false, tool: true })),
  ],
  colliders: [
    ...range(5, i => i).flatMap(i => [['chassis', -1.45 + i * 0.7, 0.6, -1.0, 0.28], ['chassis', -1.45 + i * 0.7, 0.6, 1.0, 0.28]]), ['chassis', -1.4, 1.4, 0.5, 0.6], ['chassis', -1.4, 1.4, -0.5, 0.6], ['chassis', 0.2, 1.4, 0, 0.6], ['chassis', 1.2, 1.3, 0, 0.55], ['chassis', -0.7, 2.4, 0, 0.6],
    ...range(9, i => i).flatMap(i => [['blade', 2.42, -0.5, -1.6 + i * 0.4, 0.17, 'tool'], ['blade', 2.36, -0.1, -1.6 + i * 0.4, 0.17, 'tool'], ['blade', 2.42, 0.3, -1.6 + i * 0.4, 0.17, 'tool']]),
  ],
  tools: [{ type: Blade, link: 'blade', width: 3.3, height: 1.15, edge: [2.5, -0.72, 0] }, { type: Ripper, link: 'ripper', shanks: [[-0.98, -0.85, -0.8], [-0.98, -0.85, 0], [-0.98, -0.85, 0.8]] }],
});

// ---- Farm tractor with front loader and three-furrow plough, 7.5 t
export const TRC = { arm: 2.75, bucketW: 2.15, prof: [[-0.42, 0], [-0.45, -0.35], [-0.34, -0.64], [-0.06, -0.74], [0.48, -0.74]], at: [0.42, 0.5] };
const tractor = () => ({
  name: 'Tractor', id: 'tractor', mass: 7600, vmax: 9.5, gears: [2.1, 3.1, 4.5, 6.6, 10.2], torque: 1.35e4, wheelGain: 5e3, brake: 1.5e4, power: 118e3, steerMax: 0.72, steerRate: 1.1, wheelbase: 2.7, axles: [[1, 3, 0.15]], // front axle pivots
  links: [
    { id: 'chassis', mass: 5600, com: [-0.15, 1.0, 0], box: [3.4, 1.3, 1.6] },
    { id: 'arm', parent: 'chassis', at: [0.2, 1.7, 0], axis: 'z', min: -0.62, max: 0.7, q0: -0.35, rate: 0.5, input: 'lift', tmax: 1.1e5, mass: 420, com: [1.3, 0, 0], box: [2.6, 0.3, 1.2] },
    { id: 'bucket', parent: 'arm', at: [2.75, 0, 0], axis: 'z', comp: 0.94, min: -1.1, max: 0.7, q0: 0.35, rate: 1.1, input: 'curl', tmax: 4.6e4, mass: 330, com: [0.3, 0, 0], box: [0.9, 0.7, 2.1] },
    { id: 'hitch', parent: 'chassis', at: [-1.6, 0.72, 0], axis: 'z', min: -0.62, max: 0.42, q0: -0.62, rate: 0.7, input: 'aux', sign: -1, tmax: 9e4, mass: 120, com: [-0.4, 0, 0], box: [0.8, 0.2, 0.8] },
    { id: 'plough', parent: 'hitch', at: [-0.8, 0, 0], axis: 'z', comp: 1, min: 0, max: 0, mass: 900, com: [-1.1, 0.0, 0], box: [2.4, 0.7, 1.6] },
  ],
  units: [-1, 1].flatMap(s => [{ drive: 1, p: [-1.2, 0.9, s * 0.93], r: 0.9, width: 0.52, sag: 0.045, I: 260, mark: 0.36 }, { drive: 1, ack: 1, p: [1.5, 0.66, s * 0.9], r: 0.66, width: 0.42, sag: 0.045, I: 160, mark: 0.3 }]),
  shapes: [
    ...[-1, 1].flatMap(s => [wheelAt('chassis', -1.2, 0.9, s * 0.93, 0.9, 0.26), wheelAt('chassis', 1.5, 0.66, s * 0.9, 0.66, 0.21), beam('arm', [0, 0], [2.75, 0.02], 0.1, 0.07, s * 0.58)]),
    boxAt('chassis', 0.05, 2.32, 0.8, 1.7, -0.38, 0.38), boxAt('chassis', -1.5, 0.08, 1.1, 2.9, -0.68, 0.68), boxAt('chassis', -1.95, 0.05, 0.55, 1.15, -0.4, 0.4),
    ...bucketShapes('bucket', TRC.prof, 2.15, TRC.at, [[-0.42, 0.05, -0.7, -0.02], [0.05, 0.44, -0.74, -0.38]], false),
    boxAt('plough', -2.4, 0, 0, 0.16, -0.12, 0.12, { ground: false }), ...[[-0.55, -0.5], [-1.25, 0], [-1.95, 0.5]].map(([x, z]) => boxAt('plough', x - 0.25, x + 0.12, -0.7, 0, z - 0.08, z + 0.12, { ground: false, tool: true })),
  ],
  colliders: [
    ...[-1, 1].flatMap(s => [['chassis', -1.2, 0.9, s * 0.93, 0.82, 'wheel'], ['chassis', 1.5, 0.66, s * 0.9, 0.58, 'wheel']]), ['chassis', -1.1, 1.1, 0, 0.45], ['chassis', 0.2, 1.2, 0, 0.4], ['chassis', 1.2, 1.2, 0, 0.4], ['chassis', 1.8, 1.0, 0, 0.35], ['chassis', -0.8, 2.2, 0, 0.6],
    ...shellBalls('bucket', TRC.prof, 2.1, TRC.at, false, 0.11), ['plough', -0.6, -0.1, 0, 0.2, 'tool'], ['plough', -1.8, -0.1, 0.3, 0.2, 'tool'],
  ],
  tools: [{ type: Scoop, shovel: true, link: 'bucket', width: 2.1, lip: [0.54, -0.74], tip: [1, 0], inn: [0, 1], dx: 0.18, slice: 0.6, maxF: 6e4, profile: TRC.prof.slice(2), frame: T(TRC.at[0], TRC.at[1], 0),
    container: new Container({ nx: 8, nz: 14, dx: 0.12, dz: 0.15, floor: floorFromProfile(TRC.prof), rim: (s, x) => s === 0 ? 0.18 : s === 1 ? -9 : strike(x, 0.74, 0.96) + 0.05, strike: x => strike(x, 0.74, 0.96), comY: -0.5, heap: 1.38 }) },
  { type: Plough, link: 'plough', shares: [[-0.55, -0.74, -0.5], [-1.25, -0.74, 0], [-1.95, -0.74, 0.5]] }],
});

export const SPECS = { excavator, loader, truck, dozer, tractor };
