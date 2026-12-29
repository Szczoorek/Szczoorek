// Site jobs. Progress is measured from the simulated ground and water, not scripted.
import { N, DX, CELL } from './soil.js';
import { HALF, DUMP, BASIN, PAD, FIELD, POND } from './worldgen.js';

function cells(x0, x1, z0, z1, fn = () => true) { const o = []; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = (i + 0.5) * DX - HALF, z = (j + 0.5) * DX - HALF; if (x > x0 && x < x1 && z > z0 && z < z1 && fn(x, z)) o.push(j * N + i); } return o; }

export function makeJobs(sim) {
  const { soil, water } = sim, S = soil;
  const dump = cells(DUMP.x - 6, DUMP.x + 6, DUMP.z - 6, DUMP.z + 6, (x, z) => Math.hypot(x - DUMP.x, z - DUMP.z) < 6), h0 = dump.map(i => S.H[i]);
  const basin = cells(BASIN.x - 14, BASIN.x + 14, BASIN.z - 14, BASIN.z + 14, (x, z) => Math.hypot(x - BASIN.x, z - BASIN.z) < 14), wv = () => { let v = 0; for (const i of basin) v += water.W[i]; return v * CELL; }, w0 = wv();
  const pad = cells(PAD.x - PAD.hx, PAD.x + PAD.hx, PAD.z - PAD.hz, PAD.z + PAD.hz), flat = () => { let n = 0; for (const i of pad) if (Math.abs(S.H[i] - PAD.y) < 0.1) n++; return n / pad.length; }, f0 = flat();
  const field = cells(FIELD.x0, FIELD.x1, FIELD.z0, FIELD.z1), barrels = sim.props.filter(p => p.kind === 'barrel' && Math.hypot(p.pos.x - POND.x, p.pos.z - POND.z) < POND.r);
  const J = [
    { t: 'Haul sand to the drop zone', who: 'Excavator or loader, then dump truck', how: 'Fill the truck from the quarry face beside it, then tip the load between the four cones by the east gate.', goal: 8, unit: 'm³', at: [DUMP.x, DUMP.z], v: () => { let v = 0; dump.forEach((i, k) => { v += Math.max(0, S.H[i] - h0[k]); }); return v * CELL; } },
    { t: 'Breach the dam', who: 'Excavator', how: 'Cut a notch through the pond bank on its south side. Once water runs over loose soil it widens the gap by itself.', goal: 110, unit: 'm³ in the basin', at: [-26, -12], v: () => Math.max(0, wv() - w0) },
    { t: 'Grade the building pad', who: 'Bulldozer', how: 'Level the bare plot between the cones to +0.35 m. Press G to let the blade hold its height.', goal: 80, unit: '% within 10 cm', at: [PAD.x, PAD.z], v: () => Math.max(0, (flat() - f0) / (1 - f0) * 100) },
    { t: 'Plough the field', who: 'Tractor', how: 'Lower the plough with O and drive straight. Each share turns its slice to the right.', goal: 160, unit: 'm² turned', at: [27, 30], v: () => { let n = 0; for (const i of field) if (S.L[i] > 0.1 && S.grass[i] < 0.35) n++; return n * CELL; } },
    { t: 'Fish out the barrels', who: 'Excavator', how: 'Two part-filled drums are floating by the east bank of the pond. Reach past them from the top of the bank, then scoop or drag them up onto dry ground.', goal: barrels.length, unit: 'recovered', at: [POND.x, POND.z], v: () => barrels.filter(b => b.wetness === 0 && Math.hypot(b.pos.x - POND.x, b.pos.z - POND.z) > POND.r - 1 && b.pos.y - S.heightAt(b.pos.x, b.pos.z) < 0.9 && b.vel.lengthSq() < 0.1).length },
  ];
  for (const j of J) { j.p = 0; j.done = false; } return J;
}
