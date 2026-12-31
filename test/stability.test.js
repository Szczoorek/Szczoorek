import test from 'node:test';
import assert from 'node:assert/strict';
import { site, upright } from './_site.js';
import { N, DX } from '../js/soil.js';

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

test('the loader stops beside a crumbling bank, and can back away from it', () => {
  for (const [x, z, deg] of [[27.7, -22, -168], [23, -31.3, -190]]) {
    const { loader: ld, truck, ex, run, place } = site({ props: false }); place(truck, -30, 30); place(ex, -20, 38); place(ld, x, z, deg); run(40); ld.in = { lift: 1, curl: 1 }; run(110);
    const roll = () => Math.abs(Math.asin(ld.frame.elements[9])) * 57.3, y0 = ld.origin.y; let max = 0; ld.in = { drive: 1 }; run(540, () => { max = Math.max(max, roll()); }); assert.ok(max < 24, `rolled ${max.toFixed(0)} degrees`); assert.ok(y0 - ld.origin.y < 1.2, 'slid down');
  }
});

test('a dropped machine lands with a thud instead of bouncing', () => {
  const { loader: ld, run, place } = site({ props: false }); place(ld, -2, 24); run(150); ld.body.pos.y += 0.5; ld.wake(); let sign = 0, turns = 0; run(150, () => { const v = ld.body.vel.y; if (Math.abs(v) > 0.04 && Math.sign(v) !== sign) { sign = Math.sign(v); turns++; } }); assert.ok(turns <= 3, `${turns} reversals`);
});

test('soil packs into the loader bucket instead of standing up at its edge', () => {
  const { ex, truck, loader: ld, run, place } = site({ props: false }), c = ld.containers[0]; place(ex, -20, 30); place(truck, -30, 30); place(ld, 15, -10, 58); ld.in = { lift: -1, curl: -0.2 }; run(100); ld.in = { drive: 0.8 }; let top = 0;
  run(300, () => { for (let i = 0; i < c.n; i++) if (c.s[i] > 0.001) top = Math.max(top, c.f[i] + c.s[i]); }); assert.ok(c.vol > 1, `bucket holds ${c.vol.toFixed(2)} m3`); assert.ok(top < 0.7, `sand stands ${top.toFixed(2)} m above the bucket`);
});

test('steering away from an edge always gets the loader clear', () => {
  // Ledges with a drop on one side and a bank on the other, a crest, dead ends and tight corners that need
  // a turn in several goes: [x, z, heading, steer away, forwards or backwards]
  for (const [x, z, deg, st, dir = 1] of [[31.2, -21.2, 125, 1], [27.2, -23.2, -57, -1], [27.2, -23.2, 125, 1], [14, -29.7, 170, 1], [32, -20.7, -140, 1], [18, -26.7, -140, 1], [29, -22.7, -30, -1], [13.2, -31.2, 125, 1, -1]]) {
    const { loader: ld, truck, ex, run, place } = site({ props: false }); place(truck, -30, 30); place(ex, -20, 38); place(ld, x, z, deg); run(60); let k = 0, stop = 0; const roll = () => Math.abs(Math.asin(ld.frame.elements[9])) * 57.3, from = ld.origin.clone();
    while (k++ < 420 && stop < 40) { ld.in = { drive: dir }; run(1); stop = ld.warn === 'edge' ? stop + 1 : 0; } assert.ok(stop >= 40 || ld.origin.distanceTo(from) > 6, `neither stopped at the edge nor got past it near ${x}, ${z}`);
    const p = ld.origin.clone(); let max = 0, far = 0; ld.in = { drive: dir, steer: st }; for (k = 0; k < 1500 && far < 4; k++) { run(1); max = Math.max(max, roll()); far = Math.max(far, ld.origin.distanceTo(p)); }
    assert.ok(far >= 4, `only ${far.toFixed(1)} m clear from ${x}, ${z}`); assert.ok(max < 26, `rolled ${max.toFixed(0)} degrees from ${x}, ${z}`);
  }
});

test('the loader gets out of a tight spot without going to and fro', () => {
  let total = 0; // how the sand crumbles varies a little from run to run
  // Narrow ledges and dead ends where it used to change direction up to nine times: [ledge x, z, way down, heading off that, steer away, forwards or backwards]
  for (const [x, z, down, off, st, dir = 1] of [[21, -32, 135, 70, 1], [-37, -33, 0, 65, 1], [36, -17, 135, -120, -1], [18, -25, 90, 50, 1], [30, -28, 90, -78, -1, -1], [28, -29, 90, 110, 1]]) {
    const { loader: ld, truck, ex, run, place } = site({ props: false }), t = down / 57.3; place(truck, -30, 30); place(ex, -20, 38); place(ld, x - Math.cos(t) * 1.7, z - Math.sin(t) * 1.7, -(down + off)); run(60); let k = 0, stop = 0;
    while (k++ < 420 && stop < 40) { ld.in = { drive: dir }; run(1); stop = ld.warn === 'edge' ? stop + 1 : 0; } assert.ok(stop >= 40, `stopped at the edge near ${x}, ${z}`);
    const p = ld.origin.clone(); let turns = 0, d = 0, far = 0, max = 0; ld.in = { drive: dir, steer: st };
    for (k = 0; k < 900; k++) { run(1); const v = ld.speed, q = Math.abs(v) > 0.3 ? Math.sign(v) : d; if (d && q !== d) turns++; d = q; far = Math.max(far, ld.origin.distanceTo(p)); max = Math.max(max, Math.abs(Math.asin(ld.frame.elements[9])) * 57.3); }
    total += turns; assert.ok(turns <= 4, `changed direction ${turns} times near ${x}, ${z}`); assert.ok(far >= 4, `only ${far.toFixed(1)} m clear from ${x}, ${z}`); assert.ok(max < 30, `rolled ${max.toFixed(0)} degrees near ${x}, ${z}`); // the steepest its route planner takes; it tips past 45
  }
  assert.ok(total <= 9, `${total} changes of direction in all`); // it used to take 27
});

// Level, firm ground all round
function firm(k) { const S = k.s.soil; k.s.water.inflow = 0; k.s.water.W.fill(0); for (let i = 0; i < N * N; i++) { const x = (i % N + 0.5) * DX - 51.2, z = ((i / N | 0) + 0.5) * DX - 51.2; if (Math.abs(x) < 24 && Math.abs(z) < 24) { S.H[i] = S.C[i] = S.I[i] = S.zs[i] = 1; S.L[i] = S.E[i] = S.K[i] = S.G[i] = S.zg[i] = S.grass[i] = 0; S.R[i] = -3; S.M[i] = 0.18; } } return k; }

test('the digger lifts a full bucket at long reach and swings it to the side without tipping', () => {
  const { ex, run, place } = firm(site({ props: false })), c = ex.containers[0]; place(ex, -13, 0, 0); run(300); ex.on = true; let lean = 0; // clear of the parked machines
  const head = () => Math.atan2(ex.frame.elements[2], ex.frame.elements[0]) * 57.3;
  const hold = (I, t, f) => { for (let i = 0; i < t * 60 && !(f && f()); i++) { ex.in = I; run(1); lean = Math.max(lean, Math.acos(Math.min(1, ex.frame.elements[5])) * 57.3); } }, joint = (id, key, g) => { const l = ex.by[id]; for (let i = 0; i < 240 && Math.abs(g - l.q) > 0.03; i++) hold({ [key]: Math.sign(g - l.q) * (l.sign || 1) }, 1 / 60); };
  joint('boom', 'lift', 0.7); joint('stick', 'stick', -0.75); joint('bucket', 'curl', -0.4); hold({ lift: -1 }, 5, () => ex.tools[0].edgeY() < 1.02); hold({ curl: 1, stick: -0.5 }, 2); hold({ curl: 1, lift: 1 }, 1); joint('boom', 'lift', 0.75);
  assert.ok(c.vol > 0.6, `${c.vol.toFixed(2)} m3 in the bucket`); const h0 = head(); hold({ slew: -1 }, 5, () => Math.abs(ex.by.slew.q) > 1.6); hold({}, 2);
  assert.ok(Math.abs(ex.by.slew.q) > 1.6, `only swung ${ex.by.slew.q.toFixed(2)}`); assert.ok(lean < 22, `leaned ${lean.toFixed(0)} degrees`);
  assert.ok(Math.abs(head() - h0) < 6, `the swing turned the tracks ${(head() - h0).toFixed(1)} degrees`);
});

test('sand that slides against a standing track buries it instead of throwing the machine', () => {
  const { s, ex, run, place } = firm(site({ props: false })), S = s.soil; place(ex, 0, 0, 0); run(300); const p = ex.origin.clone(); let fast = ex.body.vel.length(); assert.ok(fast < 0.05, `still rocking at ${fast.toFixed(2)} m/s`);
  for (let i = 0; i < N * N; i++) { const x = (i % N + 0.5) * DX - 51.2, z = ((i / N | 0) + 0.5) * DX - 51.2; if (x > 2.3 && x < 5 && Math.abs(z) < 2.5) { S.L[i] += 1.6; S.H[i] += 1.6; S.touch(i); } }
  let deep = 0; for (let i = 0; i < 180; i++) { run(1); fast = Math.max(fast, ex.body.vel.length()); for (const u of ex.units) deep = Math.max(deep, S.L[S.idx(u.contact.x, u.contact.z)]); }
  assert.ok(deep > 0.15, `only ${deep.toFixed(2)} m of sand reached the tracks`); assert.ok(fast < 0.4 && ex.origin.distanceTo(p) < 0.25, `thrown ${ex.origin.distanceTo(p).toFixed(2)} m at ${fast.toFixed(2)} m/s`);
});
