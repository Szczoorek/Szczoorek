// What a bucket may and may not pick up, and loading a truck without hooking it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../js/sim.js';
import { Vector3 } from '../vendor/three.module.min.js';

const AT = [17, -18, 48];
function site(i, [x, z, deg] = AT) {
  const s = new Sim({ props: false }), m = s.machines[i]; s.machines.forEach((o, k) => { if (k !== i) { o.body.pos.set(-40 + k * 7, s.soil.heightAt(-40 + k * 7, 30) + 1.9, 30); o.body.update(); } });
  m.body.pos.set(x, s.soil.heightAt(x, z) + 1.7, z); m.body.quat.setFromAxisAngle(new Vector3(0, 1, 0), -deg * Math.PI / 180); m.body.update(); m.on = true;
  const run = (I, n, stop) => { m.in = I; for (let k = 0; k < n && !(stop && stop()); k++) s.step(); m.in = {}; };
  const joint = (id, key, q) => { const l = m.by[id]; run({ [key]: Math.sign(q - l.q) * (l.sign || 1) }, 500, () => Math.abs(l.q - q) < 0.03); };
  const c = m.containers[0], depth = () => s.soil.heightAt(c.center.x, c.center.z) - m.tools[0].edgeY(); run({}, 60); return { s, m, c, run, joint, depth };
}

for (const [name, bucket, I] of [['down with the bucket open', 0, { lift: -1 }], ['down with the teeth down', -0.6, { lift: -1 }], ['down with the bucket curled', -1.8, { lift: -1 }]]) test(`pressing the arm ${name} and lifting it out brings up no sand`, () => {
  const R = site(0); R.joint('bucket', 'curl', bucket); R.run(I, 240); if (bucket > -1) assert.ok(R.depth() > 0.2, 'the bucket is in the sand'); R.run({ lift: 1 }, 240); assert.ok(R.c.vol < 0.08, `${R.c.vol.toFixed(2)} m³`);
});
test('swinging the bucket sideways through sand does not fill it', () => {
  const R = site(0); R.joint('bucket', 'curl', -0.6); R.run({ lift: -1 }, 300, () => R.depth() > 0.35); const v = R.c.vol; R.run({ slew: 1 }, 150); assert.ok(R.c.vol - v < 0.1, `${(R.c.vol - v).toFixed(2)} m³`);
});
test('pulling the stick in and curling still fills the bucket', () => {
  const R = site(0); R.joint('stick', 'stick', -0.7); R.joint('bucket', 'curl', -0.6); R.run({ lift: -1 }, 420, () => R.depth() > 0.35); R.run({ stick: -1 }, 210); R.run({ curl: 1 }, 110); R.run({ lift: 1 }, 120); assert.ok(R.c.vol > 0.5, `${R.c.vol.toFixed(2)} m³`);
});
test('the loader stops short of a truck until its bucket is high enough, then reaches over it', () => {
  const R = site(2, [0, 24, 0]), T = R.s.machines[1], b = T.body; b.pos.set(11, R.s.soil.heightAt(11, 24) + 1.9, 24); b.quat.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2); b.update(); R.run({}, 90); R.c.add(0, 0, 1.5, 0.5, 0.2, 0, 0.3); R.joint('bucket', 'curl', 0.6);
  const p0 = T.origin.clone(); R.run({ drive: 1 }, 480); assert.ok(T.origin.distanceTo(p0) < 0.1, 'truck was pushed'); assert.equal(Math.abs(R.m.speed) < 0.2, true);
  const gap = () => Math.abs(R.c.center.x - T.containers[0].center.x); const g0 = gap(); R.run({ lift: 1 }, 420); R.run({ drive: 1 }, 480); assert.ok(gap() < g0 - 0.8, `reach ${g0.toFixed(2)} -> ${gap().toFixed(2)}`); assert.ok(T.origin.distanceTo(p0) < 0.25, 'truck was pushed'); assert.ok(T.frame.elements[5] > 0.98);
  const v = R.c.vol; R.run({ curl: -1 }, 200); R.run({}, 60); assert.ok(T.containers[0].vol > v / 2, `${T.containers[0].vol.toFixed(2)} m³ in the truck`);
});
