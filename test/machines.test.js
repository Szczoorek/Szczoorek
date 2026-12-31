import test from 'node:test';
import assert from 'node:assert/strict';
import { site, upright, finite } from './_site.js';

test('machines settle, carry their weight, drive and stop', () => {
  const { s, run } = site({ props: false }); run(180);
  for (const m of s.machines) { assert.ok(finite(m), m.name); assert.ok(upright(m) > 0.96, `${m.name} leans`); assert.ok(m.body.vel.length() < 0.08, `${m.name} creeps`); }
  const from = s.machines.map(m => m.body.pos.clone()); for (const m of s.machines) { m.on = true; m.in = { drive: m.spec.id === 'excavator' ? -0.6 : 0.5, lift: m.spec.id === 'truck' ? 0 : 0.3 }; } run(150);
  s.machines.forEach((m, i) => assert.ok(m.body.pos.distanceTo(from[i]) > 0.8, `${m.name} did not move`));
  for (const m of s.machines) m.in = {}; run(180); for (const m of s.machines) assert.ok(Math.abs(m.speed) < 0.15, `${m.name} did not stop`);
});

test('a rolled machine can be set upright', () => {
  const { loader, run, place } = site({ props: false }); place(loader, 2, 14); loader.body.quat.set(1, 0, 0, 0); run(120); loader.reset(); run(180);
  assert.ok(finite(loader)); assert.ok(upright(loader) > 0.95); assert.ok(loader.body.vel.length() < 0.2);
});

test('the truck tips its load', () => {
  const { s, truck, run, place } = site({ props: false }); place(truck, 34, 3, 180); run(120); const c = truck.containers[0];
  for (let k = 0; k < 600; k++) { c.add(c.x0 + c.nx * c.dx * (0.3 + 0.4 * ((k * 0.618) % 1)), 0, 0.01, 0, 0, 0, 0.2); if (k % 5 === 0) s.step(); }
  assert.ok(c.vol > 4, `holds ${c.vol.toFixed(2)} m3`); const before = s.audit(); truck.in = { lift: 1 }; run(720);
  assert.ok(c.vol < 1, `${c.vol.toFixed(2)} m3 still in the body`); assert.ok(upright(truck) > 0.94);
  const after = s.audit(); assert.ok(Math.abs(after.soil + after.suspended - before.soil - before.suspended) < 0.1, `soil drift ${after.soil - before.soil}`);
});

test('the engine revs up to work, the gearbox shifts, and tracks turn on the spot', () => {
  const { ex, truck, loader, run, place } = site({ props: false }); place(loader, -30, -40); loader.on = false; place(ex, -20, 38); place(truck, -40, 34, 0); run(90);
  const idle = truck.engine.n; assert.ok(idle > 700 && idle < 850, `idles at ${idle.toFixed(0)}`); truck.in = { drive: 1, fast: 1 }; let top = 0, low = 9e3, gear = 0; run(300, () => { top = Math.max(top, truck.engine.n); gear = Math.max(gear, truck.engine.gear); }); run(30, () => { low = Math.min(low, truck.engine.n); });
  assert.ok(gear >= 3, `reached only gear ${gear}`); assert.ok(top > 1700 && top < 2250, `revved to ${top.toFixed(0)}`); assert.ok(low > 1000); assert.ok(truck.speed > 5, `${truck.speed.toFixed(1)} m/s after five seconds`); truck.in = {};
  const yaw = () => Math.atan2(-ex.frame.elements[2], ex.frame.elements[0]), y0 = yaw(); ex.in = { steer: 1 }; run(240); assert.ok(Math.abs(Math.sin((yaw() - y0) / 2)) > Math.sin(0.25), `turned ${((yaw() - y0) * 57.3).toFixed(0)} degrees`);
});

test('a digger rocks when its boom stops', () => {
  const { ex, truck, loader, run, place } = site({ props: false }); place(loader, -30, -40); place(truck, -30, 30); place(ex, -10, 24, 0); run(120); ex.in = { lift: 1 }; run(80); ex.in = { lift: -1 }; run(60); ex.in = {}; let lo = 9, hi = -9;
  run(60, () => { const p = Math.asin(ex.frame.elements[1]) * 57.3; lo = Math.min(lo, p); hi = Math.max(hi, p); }); assert.ok(hi - lo > 0.3 && hi - lo < 4, `rocked ${(hi - lo).toFixed(2)} degrees`); run(120); assert.ok(ex.body.vel.length() < 0.03, 'and settles');
});

test('a hole dug beside the pond fills with groundwater, and none of it comes from nowhere', () => {
  const { s, run } = site({ machines: false, props: false }), S = s.soil, W = s.water.W, at = S.idx(-12.2, -31); s.water.inflow = 0;
  for (let z = -32.6; z < -29.4; z += 0.2) for (let x = -13.8; x < -10.6; x += 0.2) { const i = S.idx(x, z), d = 1.6 - Math.max(Math.abs(x + 12.2), Math.abs(z + 31)); S.cut(i, 2.2 * Math.min(1, d * 1.6)); }
  const a = s.audit(); assert.ok(W[at] < 0.01); run(1500); const b = s.audit(); let v = 0; for (let z = -32.6; z < -29.4; z += 0.2) for (let x = -13.8; x < -10.6; x += 0.2) v += W[S.idx(x, z)] * 0.04; assert.ok(v > 0.1 && v < 3, `${v.toFixed(2)} m3 seeped in`);
  assert.ok(Math.abs(b.water - a.water) < 0.3, `water changed by ${(b.water - a.water).toFixed(2)} m3`); assert.ok(Math.abs(b.soil + b.suspended - a.soil - a.suspended) < 0.05);
});
