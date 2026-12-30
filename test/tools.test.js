import test from 'node:test';
import assert from 'node:assert/strict';
import { site, upright } from './_site.js';

test('the excavator digs, lifts and dumps, and no soil is lost', () => {
  const { s, ex, run, place } = site({ props: false }); place(ex, -2, 20, 28); run(60); const c = ex.containers[0], before = s.audit();
  const hold = deg => () => { const q = ex.by.boom.q + ex.by.stick.q + ex.by.bucket.q; ex.in.curl = Math.max(-1, Math.min(1, (q - deg / 57.3) * 4)); };
  ex.in = { stick: 1 }; run(90, hold(-60)); ex.in = { lift: -1 }; run(90, hold(-60)); ex.in = { stick: -0.8, lift: 0.12 }; for (let i = 0; i < 4; i++) run(30, hold(-90 - i * 25));
  ex.in = { stick: -0.3, lift: 0.6 }; run(80, hold(-185)); ex.in = { lift: 1 }; run(90);
  assert.ok(c.vol > 0.5, `bucket holds ${c.vol.toFixed(2)} m3`); assert.ok(ex.tools[0].edgeY() > 2); assert.ok(upright(ex) > 0.97);
  ex.in = { curl: -1, stick: 0.5 }; run(150); assert.ok(c.vol < 0.1, 'bucket did not empty');
  const after = s.audit(); assert.ok(Math.abs(after.soil + after.suspended - before.soil - before.suspended) < 0.1, `soil drift ${after.soil - before.soil}`);
});

test('the loader fills its bucket from the sand face', () => {
  const { ex, truck, loader: ld, run, place } = site({ props: false }); place(ex, -20, 30); ex.on = false; place(truck, -30, 30); place(ld, 15, -10, 58); ld.in = { lift: -1, curl: -0.2 }; run(100); ld.in = { drive: 0.6 }; run(240); ld.in = { drive: 0.4, curl: 1, lift: 0.3 }; run(120); ld.in = { drive: -0.6, curl: 1 }; run(100);
  assert.ok(ld.containers[0].vol > 1.5, `bucket holds ${ld.containers[0].vol.toFixed(2)} m3`); assert.ok(upright(ld) > 0.93);
});

test('the dozer pushes a pile and the plough turns a furrow', () => {
  const { s, dozer, tractor, run, place } = site({ props: false }); place(dozer, 0, 34, 0); dozer.grade = 0.3; place(tractor, 22, 30, 0); run(60);
  const h = []; for (let z = 27; z < 33; z += 0.2) h.push(s.soil.heightAt(24, z)); dozer.in = { drive: 0.5 }; tractor.in = { drive: 0.5, aux: -1 }; let pile = 0; run(420, () => { pile = Math.max(pile, dozer.tools[0].pile); });
  assert.ok(pile > 0.4, `pile ${pile.toFixed(2)}`); assert.ok(tractor.body.pos.x > 25, `tractor reached ${tractor.body.pos.x.toFixed(1)}`);
  let hi = 0, lo = 0; h.forEach((v, i) => { const d = s.soil.heightAt(24, 27 + i * 0.2) - v; hi = Math.max(hi, d); lo = Math.min(lo, d); }); assert.ok(hi > 0.1 && lo < -0.08, `furrow +${hi.toFixed(2)} / ${lo.toFixed(2)} m`);
});

test('a loaded bucket keeps its load while the arm swings', () => {
  const { ex, run, place } = site({ props: false }); place(ex, -2, 20, 28); run(60); const c = ex.containers[0]; for (let i = 0; i < 400 && c.vol < 0.7; i++) c.add(0, 0, 0.01, 0.6, 0.1, 0.1, 0.2);
  ex.in = { lift: 1, curl: 1 }; run(100); const v = c.vol; ex.in = { slew: 1 }; run(150); ex.in = {}; run(60); assert.ok(v > 0.4, `holds ${v.toFixed(2)}`); assert.ok(c.vol > v * 0.85, `${v.toFixed(2)} -> ${c.vol.toFixed(2)} m3`);
});

test('digging and pushing leave no spikes in the soil', () => {
  const { s, dozer, run, place } = site({ props: false }), S = s.soil; place(dozer, 0, 34, 0); run(60); dozer.in = { lift: -1 }; run(20); dozer.in = { drive: 0.6 }; let spike = 0;
  run(300, i => { if (i % 20) return; const c = S.idx(dozer.body.pos.x + 2.5, 34); for (let b = -15; b <= 15; b++) for (let a = -15; a <= 15; a++) { const q = c + a + b * 512, H = S.H; spike = Math.max(spike, H[q] - Math.max(H[q - 1], H[q + 1], H[q - 512], H[q + 512])); } });
  assert.ok(spike < 0.3, `spike of ${spike.toFixed(2)} m`);
});
