import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from '../vendor/three.module.min.js';
import { site, finite } from './_site.js';

const n = new Vector3();
function overlap(A, B) {                       // deepest point of either machine inside the other's steel
  let d = 0;
  for (const s of A.shapes) for (const t of B.shapes) {
    if (s.c.distanceTo(t.c) > s.R + t.R) continue;
    for (const w of s.points()) d = Math.max(d, t.hit(w, s.pr, n)); for (const w of t.points()) d = Math.max(d, s.hit(w, t.pr, n));
  }
  return d;
}
function crash(name, set, secs, limit = 0.12) {
  test(name, () => {
    const k = site({ props: false }), [a, b, I] = set(k); k.run(60); const from = a.body.pos.clone(); a.in = I; let deep = 0, touched = false, v = 0;
    k.run(secs * 60, i => { if (i % 6 === 0) { const d = overlap(a.body, b.body); deep = Math.max(deep, d); } touched ||= k.s.world.con.some(c => (c.a === a.body && c.b === b.body) || (c.a === b.body && c.b === a.body)); v = Math.max(v, b.body.vel.length()); });
    assert.ok(touched, 'they never met'); assert.ok(deep < limit, `overlap ${deep.toFixed(3)} m`); assert.ok(v < 8, `thrown at ${v.toFixed(1)} m/s`); assert.ok(finite(a) && finite(b)); assert.ok(a.body.pos.distanceTo(from) < 40);
  });
}
crash('a loader driven into the truck stops at its side', k => { k.place(k.truck, -4, 24, 0); k.place(k.loader, -4, 33, 90); return [k.loader, k.truck, { drive: 1, fast: 1 }]; }, 4);
crash('the excavator arm stops against the loader', k => { k.place(k.ex, -4, 24, 0); k.place(k.loader, -7, 29.5, 0); return [k.ex, k.loader, { slew: 1 }]; }, 4);
crash('the dozer shoves the loader without going through it', k => { k.place(k.loader, -4, 24, -90); k.place(k.dozer, -12, 24, 0); return [k.dozer, k.loader, { drive: 1, fast: 1 }]; }, 4);

test('nothing drives through the fence', () => {
  const { truck, run, place } = site({ props: false }); place(truck, 34, 20, 0); run(40); truck.in = { drive: 1, fast: 1 }; run(360);
  assert.ok(truck.body.pos.x > 40 && truck.body.pos.x < 52, `truck reached ${truck.body.pos.x.toFixed(1)}`);
});

test('parked machines stay where they were left', () => {
  const { s, run } = site(); run(150); const at = s.machines.map(m => m.body.pos.clone()); run(600);
  s.machines.forEach((m, i) => { const d = m.body.pos.distanceTo(at[i]); assert.ok(d < 0.05, `${m.name} crept ${d.toFixed(2)} m`); });
});

test('at the start the excavator can swing and turn without catching the truck', () => {
  for (const I of [{ steer: -1 }, { steer: 1 }, { slew: -1 }, { slew: 1 }]) {
    const { s, ex, truck, run } = site({ props: false }); run(60); ex.on = true; ex.in = { lift: 1 }; run(110); ex.in = I; let hit = 0;
    run(480, () => { hit += s.world.con.some(c => (c.a === ex.body && c.b === truck.body) || (c.b === ex.body && c.a === truck.body)); });
    assert.equal(hit, 0, `${JSON.stringify(I)} touched the truck`);
  }
});

test('blows and scrapes report where, how hard and between what, for the sound', () => {
  const { s, truck, run } = site(); run(300); const X = s.world, rock = s.props.find(b => b.kind === 'rock'), barrel = s.props.find(b => b.kind === 'barrel');
  const fall = (b, x, z) => { X.hits.length = 0; b.pos.set(x, s.soil.heightAt(x, z) + 6, z); b.vel.set(0, 0, 0); b.sleep = 0; b.update(); run(120); return X.hits.filter(h => h.body === b).sort((p, q) => q.e - p.e)[0]; };
  const h = fall(rock, -20, 34); assert.ok(h && h.a === 'stone' && /sand|earth/.test(h.b), `rock: ${JSON.stringify(h && [h.a, h.b])}`); assert.ok(h.v > 6 && h.v < 12, `fell at ${h.v.toFixed(1)} m/s`); assert.ok(Math.hypot(h.x + 20, h.z - 34) < 1.5);
  const p = truck.body.pos, d = fall(barrel, p.x, p.z); assert.ok(d && [d.a, d.b].includes('drum') && [d.a, d.b].includes('steel'), `barrel on truck: ${JSON.stringify(d && [d.a, d.b])}`); assert.ok(X.hits.length <= 24);
});
