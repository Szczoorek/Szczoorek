import test from 'node:test';
import assert from 'node:assert/strict';
import { site, upright } from './_site.js';

const load = (c, v, x = 0, z = 0) => { for (let i = 0; i < v / 0.05; i++) c.add(x, z, 0.05, 0.7, 0.1, 0.05, 0.3); };

test('a heaped truck keeps its load on a rough drive, then empties through the tailgate', () => {
  const { truck, loader, run, place } = site({ props: false }), bed = truck.containers[0]; place(loader, -30, 30); loader.on = false; place(truck, -10, 24, 0); run(60);
  for (let i = 0; i < 12; i++) { load(bed, 0.75, -0.5 + (i % 3) * 0.5); run(20); } run(90); const v = bed.vol; assert.ok(v > 8.3, `loaded ${v.toFixed(2)} m3`);
  truck.in = { drive: 1, fast: 1, steer: 0.5 }; run(150); truck.in = { drive: -1 }; run(60); truck.in = { drive: 1, steer: -1 }; run(150); truck.in = {}; run(60);
  assert.ok(bed.vol > v - 0.2, `lost ${(v - bed.vol).toFixed(2)} m3 on the way`);
  truck.in = { lift: 1 }; run(560); truck.in = { lift: 1, drive: 1 }; run(120); assert.ok(bed.vol < 0.6, `${bed.vol.toFixed(2)} m3 stuck in the body`);
});

test('the loaded loader stays up when it weaves at full speed with its arms raised', () => {
  const { loader: ld, run, place } = site({ props: false }); place(ld, -10, 24, 0); run(40); load(ld.containers[0], 2.3); ld.in = { lift: 1, curl: 1 }; run(220); let low = 1;
  run(500, i => { ld.in = { drive: 1, fast: 1, steer: i % 160 < 80 ? 1 : -1 }; low = Math.min(low, upright(ld)); }); assert.ok(low > 0.8, `leaned ${(Math.acos(low) * 57.3).toFixed(0)} degrees`);
});

test('the loader stays up on a side slope and at the edge of the pit', () => {
  for (const [x, z, deg] of [[14, -22, 0], [32, -22, 180]]) {
    const { loader: ld, truck, ex, run, place } = site({ props: false }); place(truck, -30, 30); place(ex, -20, 38); place(ld, x, z, deg); run(40); load(ld.containers[0], 2.3); ld.in = { lift: 1, curl: 1 }; run(220); let low = 1;
    ld.in = { drive: 1 }; run(620, () => { low = Math.min(low, upright(ld)); }); assert.ok(low > 0.7, `leaned ${(Math.acos(low) * 57.3).toFixed(0)} degrees from ${x}, ${z}`);
  }
});
