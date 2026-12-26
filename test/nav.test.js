import test from 'node:test';
import assert from 'node:assert/strict';
import { Nav } from '../public/js/nav.js';

const walk = (nav, from, to, steps = 1500) => {
  nav.flood([to]); const p = { ...from };
  for (let i = 0; i < steps && Math.hypot(p.x - to.x, p.z - to.z) > 2.9; i++) { const d = nav.steer(p.x, p.z, {}); if (!d) break; p.x += d.x * 0.1; p.z += d.z * 0.1; nav.resolve(p, 0.55); }
  return Math.hypot(p.x - to.x, p.z - to.z);
};

test('walkers are pushed out of circles and boxes', () => {
  const nav = new Nav(); nav.circle(0, 0, 2); nav.box(20, 0, 3, 1, 0.5);
  const a = nav.resolve({ x: 1, z: 0 }, 0.5); assert.ok(Math.hypot(a.x, a.z) >= 2.49);
  const b = nav.resolve({ x: 20, z: 0.1 }, 0.5); assert.ok(!nav.touches(b.x, b.z, 0.3));
});

test('monsters find the way round a thin fence, wherever it falls on the grid', () => {
  for (const z of [19, 19.5, 20, 20.5, 21]) {
    const nav = new Nav(); nav.box(0, z, 12, 0.15, 0); nav.bake();
    assert.equal(nav.sight(0, 14, 0, 26), false, `fence at ${z} blocks sight`);
    assert.ok(walk(nav, { x: 0, z: 26 }, { x: 0, z: 14 }) < 3, `fence at ${z}`);
  }
});

test('a sealed yard is never used as a spawn point', () => {
  const nav = new Nav(); for (const [x, z, hx, hz] of [[40, 32, 8.3, 0.3], [40, 48, 8.3, 0.3], [32, 40, 0.3, 8.3], [48, 40, 0.3, 8.3]]) nav.box(x, z, hx, hz, 0); nav.bake();
  assert.equal(nav.free(40, 40), false); assert.equal(nav.free(0, 40), true);
});
