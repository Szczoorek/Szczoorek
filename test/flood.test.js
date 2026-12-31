import test from 'node:test';
import assert from 'node:assert/strict';
import { site } from './_site.js';
import { BASIN } from '../js/worldgen.js';
import { makeJobs } from '../js/jobs.js';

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

test('the dam can be cut from a level bench within reach, and the cut fills the basin', () => {
  const { s, ex, loader, truck, run, place } = site({ props: false }), S = s.soil, job = makeJobs(s)[1], [x0, z0] = job.at; place(loader, -10, 38); place(truck, -20, 38);
  place(ex, x0, z0, 90); run(120); assert.ok(Math.acos(ex.frame.elements[5]) * 57.3 < 4, 'the bench is level'); assert.ok(job.v() < 0.5, 'the bank holds');
  // Everything above the water line on the cut lies between the tracks and full reach, from here or 2 m further on.
  const high = []; for (let z = z0; z > -20; z -= 0.2) if (S.heightAt(x0, z) > 2.2) high.push(z0 - z); assert.ok(high[0] > 4 && high.at(-1) < 8 + 2.5, `the bank lies ${high[0].toFixed(1)} to ${high.at(-1).toFixed(1)} m ahead`);
  place(ex, 0, 0); for (let z = -17.4; z < -9; z += 0.2) for (let x = x0 - 0.7; x < x0 + 0.7; x += 0.2) { const i = S.idx(x, z); S.cut(i, Math.max(0, S.H[i] - 1.75)); }
  run(110 * 60); assert.ok(job.v() > job.goal, `${job.v().toFixed(0)} m3 in the basin`);
});

test('a trickle through the dam tells the player to cut deeper', () => {
  const { s, run } = site({ machines: false, props: false }), S = s.soil, dam = makeJobs(s)[1], ask = p => { run(21 * 60); return dam.hint(p); };
  assert.equal(ask(0), null); assert.equal(ask(5), null); assert.equal(ask(5), null, 'rain in the basin, but the bank is whole');
  for (let z = -15; z < -12; z += .2) for (let x = -27; x < -25; x += .2) { const i = S.idx(x, z); S.cut(i, Math.max(0, S.H[i] - 2.3)); }
  assert.match(ask(5), /deeper/); assert.equal(ask(5), null, 'not again so soon'); assert.equal(ask(60), null, 'it is flowing');
});
