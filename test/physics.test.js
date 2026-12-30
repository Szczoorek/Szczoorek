// The simulation against textbook results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { site } from './_site.js';
import { Body } from '../js/rigid.js';
import { N, DX } from '../js/soil.js';
import { Vector3 } from '../vendor/three.module.min.js';

// Calls f(cell, x, z) for every cell within h metres of the middle of the map
const cells = (h, f) => { for (let i = 0; i < N * N; i++) { const x = (i % N + 0.5) * DX - 51.2, z = ((i / N | 0) + 0.5) * DX - 51.2; if (Math.abs(x) < h && Math.abs(z) < h) f(i, x, z); } };
// An empty site with a level pad of dry sand: top at 1 m, `loose` metres of it loose
function pad(loose, opts = { machines: false, props: false }) {
  const k = site(opts), S = k.s.soil; k.s.water.inflow = 0; k.s.water.W.fill(0); k.s.seep.h.fill(-5); k.s.seep.h0.fill(-5);
  cells(24, i => { S.H[i] = 1; S.L[i] = loose; S.C[i] = S.I[i] = 1 - loose; S.R[i] = -3; S.E[i] = S.K[i] = S.G[i] = S.grass[i] = S.zg[i] = 0; S.zs[i] = 1; S.M[i] = 0.18; }); return k;
}
function boulder(s, y, r) { const m = 2600 * 4.19 * r ** 3, I = 0.4 * m * r * r, b = s.world.add(new Body({ pos: new Vector3(0, y, 0), mass: m, spheres: [{ p: new Vector3(), r }], inertia: { x: I, y: I, z: I }, mu: 0.75 })); s.props.push(b); return b; }

test('a boulder dropped in loose sand digs a crater as deep as measured ones, and throws up a rim', () => {
  for (const drop of [1, 4]) {
    const { s, run } = pad(0.6), r = 0.4, b = boulder(s, 1 + r + drop, r), v0 = s.audit().soil; run(240);
    const deep = 1 + r - b.pos.y, law = 0.14 / 0.65 * Math.sqrt(2600 / 1650) * (2 * r) ** (2 / 3) * (drop + deep) ** (1 / 3); // Uehara et al., PRL 90, 194301 (2003)
    assert.ok(Math.abs(deep / law - 1) < 0.25, `from ${drop} m it went ${deep.toFixed(2)} m deep, the law says ${law.toFixed(2)}`);
    let rim = 0; cells(1.5, i => { rim = Math.max(rim, s.soil.H[i] - 1); }); assert.ok(rim > 0.02, `rim ${rim.toFixed(3)}`); assert.ok(Math.abs(s.audit().soil - v0) < 0.01, `sand changed by ${(s.audit().soil - v0).toFixed(4)} m3`);
  }
});

test('sand poured over something does not lift it', () => {
  const { s, run } = pad(0.3), b = boulder(s, 1.4, 0.35); run(120); const y = b.pos.y;
  for (let i = 0; i < 400; i++) { for (let k = 0; k < 6; k++) s.grains.spawn(1, Math.random() - 0.5, 3.5, Math.random() - 0.5, 0, 0, 0, 0.0025); run(1); } run(120);
  assert.ok(b.pos.y < y + 0.03, `rose ${(b.pos.y - y).toFixed(2)} m`); let top = 0; cells(1.2, i => { top = Math.max(top, s.soil.H[i]); }); assert.ok(top > b.pos.y + 0.35, `heap ${top.toFixed(2)} over the boulder at ${b.pos.y.toFixed(2)}`);
});

test('a dam break follows the Ritter solution, and water in a tank sloshes at the right period', () => {
  const { s } = pad(0), W = s.water, at = x => W.W[s.soil.idx(x, 0)]; s.soil.loosen = () => 0;
  cells(24, (i, x, z) => { if (Math.abs(z) > 3) s.soil.H[i] = s.soil.C[i] = 9; else if (x < 0 && x > -20) { W.W[i] = 1; W.wake(i); } }); for (let i = 0; i < 90; i++) W.step(1 / 60);
  const c = Math.sqrt(9.81); for (const x of [-3, -1.5, 0, 1.5, 3]) { const h = Math.min(1, (2 * c - x / 1.5) ** 2 / 9 / 9.81); assert.ok(Math.abs(at(x) - h) < 0.08, `${at(x).toFixed(2)} m deep at ${x} m, not ${h.toFixed(2)}`); }
  let front = 0; for (let x = 0; x < 20; x += 0.2) if (at(x) > 0.01) front = x; assert.ok(front > 4.5 && front < 9.4, `front at ${front.toFixed(1)} m`); // the ideal 9.4, less bed friction
  const t = pad(0).s, w = t.water; cells(10, (i, x, z) => { if (Math.max(Math.abs(x), Math.abs(z)) > 4) t.soil.H[i] = t.soil.C[i] = 5; else { w.W[i] = 1 + 0.1 * Math.sin(x * Math.PI / 8); w.wake(i); } });
  const zero = []; let was = 1; for (let i = 1; i < 700; i++) { w.step(1 / 60); const h = w.W[t.soil.idx(3.8, 0)] - 1; if (h * was < 0) zero.push(i / 60); was = h || was; }
  const T = (zero.at(-1) - zero[0]) / (zero.length - 1) * 2; assert.ok(Math.abs(T / (16 / c) - 1) < 0.03, `period ${T.toFixed(2)} s, not ${(16 / c).toFixed(2)}`);
});

test('wheels sink into loose sand, tracks much less, and soft ground slows a truck down', () => {
  const go = (id, loose) => { const { s, run } = pad(loose, { props: false }), m = s.machines.find(o => o.spec.id === id); s.machines.forEach((o, k) => { if (o !== m) { o.body.pos.set(-40 + k * 8, 3, 44); o.body.update(); } }); m.on = true; m.body.pos.set(-15, 2.9, 0); m.body.quat.identity(); m.body.update(); run(90); m.in = { drive: 1, fast: 1 }; run(360); let low = 1; cells(5, i => { low = Math.min(low, s.soil.H[i]); }); return { v: m.speed, rut: 1 - low }; };
  const hard = go('truck', 0.01), soft = go('truck', 0.4), track = go('dozer', 0.4);
  assert.ok(hard.rut < 0.01 && soft.rut > 0.05 && soft.rut < 0.2, `truck ruts ${hard.rut.toFixed(3)} and ${soft.rut.toFixed(3)} m`); assert.ok(track.rut < soft.rut * 0.8, `dozer ${track.rut.toFixed(3)} m`); assert.ok(soft.v < hard.v * 0.85, `${soft.v.toFixed(1)} against ${hard.v.toFixed(1)} m/s`);
});

test('an empty crate floats level at the depth Archimedes says', () => {
  // At its full 120 kg this cube is at the limit of stability, where it may float on edge as well
  const { s, run } = site({ machines: false }), W = s.water, b = s.props.find(p => p.kind === 'crate'); b.mass = 70; b.im = 1 / 70; b.pos.set(-27, 2.7, -29); b.quat.identity(); b.vel.set(0, 0, 0); b.sleep = 0; b.update(); run(500);
  let draught = 0; run(300, () => { draught += ((W.level(b.pos.x + 2, b.pos.z) + W.level(b.pos.x - 2, b.pos.z)) / 2 - (b.pos.y - 0.42)) / 300; }); assert.ok(Math.abs(draught - 70 / 1000 / 0.84 ** 2) < 0.04, `draught ${draught.toFixed(3)} m`); assert.ok(Math.abs(b.frame.elements[5]) > 0.97, `tilted, ${b.frame.elements[5].toFixed(2)}`);
});
