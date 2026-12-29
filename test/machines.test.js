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
