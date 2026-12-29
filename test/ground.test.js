import test from 'node:test';
import assert from 'node:assert/strict';
import { site } from './_site.js';
import { N, DX } from '../js/soil.js';

test('soil is conserved while it avalanches', () => {
  const { s } = site({ machines: false, props: false }), S = s.soil, before = S.volume();
  for (let k = 0; k < 60; k++) { for (let z = -0.4; z <= 0.4; z += DX) for (let x = -0.4; x <= 0.4; x += DX) S.add(S.idx(-2 + x, 14 + z), 0.02, 0, 0, 0, 0.1); S.relax(); }
  const added = S.volume() - before; for (let k = 0; k < 400; k++) S.relax();
  assert.ok(added > 0.5); assert.ok(Math.abs(S.volume() - before - added) < 1e-3, `drift ${S.volume() - before - added}`);
});

test('a poured heap of dry sand settles near its angle of repose', () => {
  const { s } = site({ machines: false, props: false }), S = s.soil, cx = -2, cz = 14, base = S.heightAt(cx, cz);
  for (let k = 0; k < 500; k++) { S.addAt(cx, cz, 0.02, 0, 0, 0, 0.05); S.relax(); } for (let k = 0; k < 400; k++) S.relax();
  const top = S.heightAt(cx, cz) - base; let r = 0; while (S.heightAt(cx + r, cz) - base > 0.12) r += 0.1;
  const deg = Math.atan(top / r) * 57.3; assert.ok(deg > 24 && deg < 40, `heap stands at ${deg.toFixed(1)} degrees`);
});

test('water is conserved and never negative', () => {
  const { s } = site({ machines: false, props: false }), a = s.audit(), n = 360;
  for (let i = 0; i < n; i++) s.water.step(1 / 60);
  const b = s.audit(), inflow = 0.16 * n / 60, err = b.water - a.water - inflow;
  // Seepage into dry ground takes a little; nothing may appear from nowhere.
  assert.ok(err < 0.02 && err > -0.6, `water balance off by ${err.toFixed(3)} m3`);
  for (let i = 0; i < N * N; i++) if (!(s.water.W[i] >= 0)) assert.fail('negative or NaN depth');
});

test('still water lies level', () => {
  const { s } = site({ machines: false, props: false }); for (let i = 0; i < 300; i++) s.water.step(1 / 60);
  const l = [[-27, -29], [-22, -29], [-32, -27], [-27, -34]].map(p => s.water.level(...p)); assert.ok(Math.max(...l) - Math.min(...l) < 0.02, l.join());
});

test('settled ground goes to sleep', () => {
  const { s } = site({ machines: false, props: false }), S = s.soil; for (let k = 0; k < 900; k++) S.relax();
  const awake = S.act.reduce((a, b) => a + (b > 0), 0); assert.equal(awake, 0, `${awake} tiles still sliding`);
});
