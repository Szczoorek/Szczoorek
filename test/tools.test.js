import test from 'node:test';
import assert from 'node:assert/strict';
import { site, upright } from './_site.js';

test('the excavator digs, lifts and dumps, and no soil is lost', () => {
  const { s, ex, run, place } = site({ props: false }); place(ex, -2, 20, 28); run(60); const c = ex.containers[0], before = s.audit();
  const hold = deg => () => { const q = ex.by.boom.q + ex.by.stick.q + ex.by.bucket.q; ex.in.curl = Math.max(-1, Math.min(1, (q - deg / 57.3) * 4)); };
  ex.in = { stick: 1 }; run(90, hold(-60)); ex.in = { lift: -1 }; run(90, hold(-60)); ex.in = { stick: -0.8, lift: 0.12 }; for (let i = 0; i < 4; i++) run(30, hold(-90 - i * 25));
  ex.in = { stick: -0.3, lift: 0.6 }; run(80, hold(-185)); ex.in = { lift: 1 }; run(60);
  assert.ok(c.vol > 0.5, `bucket holds ${c.vol.toFixed(2)} m3`); assert.ok(ex.tools[0].edgeY() > 2); assert.ok(upright(ex) > 0.97);
  ex.in = { curl: -1, stick: 0.5 }; run(150); assert.ok(c.vol < 0.1, 'bucket did not empty');
  const after = s.audit(); assert.ok(Math.abs(after.soil + after.suspended - before.soil - before.suspended) < 0.1, `soil drift ${after.soil - before.soil}`);
});

test('the loader fills its bucket from the sand face', () => {
  const { loader: ld, run, place } = site({ props: false }); place(ld, 15, -10, 58); ld.in = { lift: -1, curl: -0.4 }; run(100); ld.in = { drive: 0.6 }; run(240); ld.in = { drive: 0.4, curl: 1, lift: 0.3 }; run(120); ld.in = { drive: -0.6, curl: 1 }; run(100);
  assert.ok(ld.containers[0].vol > 1.5, `bucket holds ${ld.containers[0].vol.toFixed(2)} m3`); assert.ok(upright(ld) > 0.93);
});

test('the dozer pushes a pile and the plough turns a furrow', () => {
  const { s, dozer, tractor, run, place } = site({ props: false }); place(dozer, 0, 34, 0); dozer.grade = 0.3; place(tractor, 22, 30, 0); run(60);
  const h = []; for (let z = 27; z < 33; z += 0.2) h.push(s.soil.heightAt(24, z)); dozer.in = { drive: 0.5 }; tractor.in = { drive: 0.5, aux: -1 }; let pile = 0; run(420, () => { pile = Math.max(pile, dozer.tools[0].pile); });
  assert.ok(pile > 0.4, `pile ${pile.toFixed(2)}`); assert.ok(tractor.body.pos.x > 25, `tractor reached ${tractor.body.pos.x.toFixed(1)}`);
  let hi = 0, lo = 0; h.forEach((v, i) => { const d = s.soil.heightAt(24, 27 + i * 0.2) - v; hi = Math.max(hi, d); lo = Math.min(lo, d); }); assert.ok(hi > 0.1 && lo < -0.08, `furrow +${hi.toFixed(2)} / ${lo.toFixed(2)} m`);
});
