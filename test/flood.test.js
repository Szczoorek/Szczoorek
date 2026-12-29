import test from 'node:test';
import assert from 'node:assert/strict';
import { site } from './_site.js';
import { BASIN } from '../js/worldgen.js';

test('barrels and logs float, rocks sink', () => {
  const { s, run } = site({ machines: false }); run(240); const seen = {};
  for (const p of s.props) if (p.wetness) { const l = s.water.level(p.pos.x, p.pos.z); if (l < 1) continue; (seen[p.kind] ??= []).push(p.pos.y - l); }
  assert.ok(seen.barrel.every(d => d > -0.15), 'barrel sank'); assert.ok(seen.log.every(d => d > -0.2), 'log sank');
  const S = s.soil, rock = s.props.find(p => p.kind === 'rock'); rock.pos.set(-27, 3, -29); rock.vel.set(0, 0, 0); rock.sleep = 0; rock.update(); run(240);
  assert.ok(rock.pos.y < s.water.level(-27, -29) - 0.5, 'rock did not sink'); assert.ok(rock.pos.y > S.heightAt(-27, -29) - 0.3, 'rock fell through the bed');
});

test('a notch in the dam washes out and floods the basin', () => {
  const { s, run } = site({ machines: false, props: false }), S = s.soil;
  for (let z = -18; z < -4; z += 0.1) for (let x = -27; x < -25.6; x += 0.1) { const i = S.idx(x, z), t = 1.7 - (z + 18) * 0.12; if (S.H[i] > t) S.cut(i, S.H[i] - t); }
  const basin = () => { let v = 0; for (let x = -12; x < 12; x += 0.2) for (let z = -13; z < 13; z += 0.2) v += s.water.W[S.idx(BASIN.x + x, BASIN.z + z)] * 0.04; return v; };
  const h0 = S.heightAt(-26.3, -14), v0 = basin(); run(1500);
  assert.ok(basin() > v0 + 25, `basin gained ${(basin() - v0).toFixed(1)} m3`); assert.ok(S.heightAt(-26.3, -14) < h0 - 0.25, 'the current did not erode the notch');
});

test('left alone, the pond keeps its water and its drums stay by the bank', () => {
  const { s, run } = site({ machines: false }), lvl = () => s.water.level(-27, -29), l0 = lvl(), d = s.props.filter(p => p.kind === 'barrel').slice(6), at = d.map(b => b.pos.clone());
  run(60 * 60); assert.ok(Math.abs(lvl() - l0) < 0.06, `level moved ${(lvl() - l0).toFixed(3)} m`); assert.equal(Math.round(s.jobs?.[1]?.v?.() ?? 0), 0);
  d.forEach((b, i) => { const m = b.pos.distanceTo(at[i]); assert.ok(b.wetness > 0 && m < 3, `drum drifted ${m.toFixed(1)} m`); });
});
