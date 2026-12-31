// Shape and geology of the site. The same height function drives the
// deformable 102 m work area and the static landscape around it.
import { fbm, smooth, lerp, clamp } from './noise.js';

export const HALF = 51.2;
export const POND = { x: -27, z: -29, r: 14, level: 2.2 };
export const NOTCH = { x: -26, z: -13.4 };       // where the pond bank is to be cut, from the bench below it
export const BASIN = { x: -25, z: 15, r: 11 };
export const PIT = { x: 27, z: -29 };
export const FIELD = { x0: 8, x1: 46, z0: 14, z1: 46 };
export const PAD = { x: -4, z: 34, hx: 7, hz: 5, y: 0.35 };
export const DUMP = { x: 40, z: 3, r: 5 };

// Things standing around the site: [x, z, yaw] of the offices and [x, z] of the light masts.
export const CABINS = [[55, -4.5, -1.35], [55.6, 11, -1.62]], MASTS = [[52.6, -9], [-52.8, 28], [16, -52.6]];

const creekX = z => -45 + 1.6 * Math.sin(z * 0.11) + 0.7 * Math.sin(z * 0.27 + 1);

export function height(x, z) {
  const r = Math.max(Math.abs(x), Math.abs(z));
  // Rolling ground, rising to the hills in the north, east and far west.
  let y = 0.35 * fbm(x * 0.05, z * 0.05, 3) + 0.08 * fbm(x * 0.4, z * 0.4, 3);
  y += 9 * smooth(-44, -130, z) * (0.8 + 0.6 * fbm(x * 0.013, z * 0.013, 3));
  y += 10 * smooth(48, 150, x) * (0.8 + 0.6 * fbm(x * 0.012 + 5, z * 0.012, 3));
  y += 8 * smooth(-55, -160, x) * (0.8 + 0.6 * fbm(x * 0.012, z * 0.012 + 8, 3));
  y += 30 * smooth(140, 520, Math.hypot(x, z)) * (0.55 + 0.9 * fbm(x * 0.004, z * 0.004 + 3, 4)) * smooth(260, -200, z);
  if (r > HALF + 2) y += 0.5 * fbm(x * 0.09, z * 0.09, 3);

  // Hard-packed yard in the middle.
  const yard = smooth(26, 14, Math.hypot((x - 6) * 0.8, z + 1));
  y = lerp(y, 0.05 * fbm(x * 0.3, z * 0.3, 2), yard);

  // Farm field.
  const fx = smooth(FIELD.x0 - 5, FIELD.x0, x) * smooth(FIELD.x1 + 5, FIELD.x1, x), fz = smooth(FIELD.z0 - 4, FIELD.z0, z) * smooth(FIELD.z1 + 5, FIELD.z1, z);
  y = lerp(y, 0.25 + 0.1 * fbm(x * 0.12, z * 0.12, 2), fx * fz);

  // Sand quarry: a hill with a worked, benched face towards the yard.
  const px = x - PIT.x, pz = z - PIT.z;
  const d = Math.hypot(px * 0.9, pz * 1.05) + 1.8 * fbm(x * 0.12, z * 0.12, 3);
  let hill = 6.6 * smooth(22, 5, d) + 0.35 * fbm(x * 0.25, z * 0.25, 3);
  const face = (px * -0.45 + pz * 0.89) + 1.6 * fbm(x * 0.17 + 4, z * 0.17, 2);
  hill = Math.min(hill, lerp(9, 3.0, smooth(1.0, 2.8, face)));
  hill = Math.min(hill, lerp(9, 0.12, smooth(6.5, 9.4, face)));
  { const m = smooth(24, 17, d); y += Math.max(0, hill - y) * m; }

  // Bumpy building pad waiting to be graded.
  const pad = smooth(PAD.hx + 3, PAD.hx, Math.abs(x - PAD.x)) * smooth(PAD.hz + 3, PAD.hz, Math.abs(z - PAD.z));
  y = lerp(y, PAD.y + 0.05 + 0.5 * fbm(x * 0.35 + 3, z * 0.35, 3), pad);

  // Dry basin below the dam.
  const bd = Math.hypot(x - BASIN.x, (z - BASIN.z) * 0.95) + 1.4 * fbm(x * 0.13 + 2, z * 0.13, 3);
  y = lerp(y, -2.5 + 0.12 * fbm(x * 0.5, z * 0.5, 2), smooth(BASIN.r + 3, BASIN.r - 4, bd));

  // Upper pond: bowl plus a ring bank that is the dam on its south side.
  const qx = x - POND.x, qz = z - POND.z, q = Math.hypot(qx, qz) + 1.1 * fbm(x * 0.14 + 9, z * 0.14, 3);
  // Its crest is a level road wide enough to work from, a little lower on the south side.
  const south = smooth(0.62, 0.9, qz / (q + 0.01));
  const bank = lerp(3.0, 2.72, south) * smooth(POND.r + 14.5, POND.r + 4.4, q);
  // Where the dam job cuts it, the bank is short: a crest 3 m wide, and below it a level bench to dig from.
  const cut = smooth(9.5, 6.5, Math.abs(x - NOTCH.x)) * smooth(POND.z, POND.z + 6, z), out = -z + NOTCH.z, b0 = lerp(1.3, 1.1, smooth(-3.5, -10, out));
  const bench = Math.max(b0, lerp(2.72, b0, smooth(-0.7, -3.8, out))) * smooth(-16, -10, out), full = lerp(bank, out > -0.7 ? Math.min(bank, 2.72) : bench, cut);
  y += Math.max(0, full - y) * lerp(smooth(POND.r + 15, POND.r + 13, q), smooth(-16.5, -14.5, out), cut);
  y = lerp(y, 0.0 + 0.2 * fbm(x * 0.3, z * 0.3, 2), smooth(POND.r + 0.2, POND.r - 6.5, q));

  // Creek: spillway out of the pond, then south along the west side.
  const cz = clamp(z, -31, 400), cx = creekX(cz);
  let cd = Math.hypot(x - cx, z - cz);
  // The bed drops quickly beside the pond bank, then runs gently, always below the land around it.
  let bed = lerp(2.02, -0.55, clamp((cz + 27) / 17)) - 1.35 * clamp((cz + 10) / 61) - 0.02 * Math.max(0, cz - 51);
  if (z < -24 && x > cx) { const c2 = Math.abs(z + 31 + 0.8 * Math.sin(x * 0.5)); if (c2 < cd && x < POND.x - 8) { cd = c2; bed = 2.02; } }
  const w = 1.0 + 0.35 * fbm(x * 0.3, z * 0.3, 2);
  if (cd < 7) y = Math.max(y, bed + 0.75 - Math.max(0, cd - 2.4) * 0.4);
  y = lerp(Math.min(y, bed + 0.5 + Math.max(0, cd - w) * 0.42), y, smooth(6, 9, cd));
  y = lerp(bed + 0.08 * fbm(x, z, 2), y, smooth(w * 0.7, w * 1.9, cd));
  return y;
}

// 0..1 weights: how sandy the ground is, and how much surface gravel it has.
export function geology(x, z) {
  const n = 2 * fbm(x * 0.12, z * 0.12, 3);
  let sand = Math.max(
    smooth(24, 20, Math.hypot((x - PIT.x) * 0.9, (z - PIT.z) * 1.05) + n),
    0.85 * smooth(POND.r + 3, POND.r - 1, Math.hypot(x - POND.x, z - POND.z) + n),
    0.75 * smooth(BASIN.r + 3, BASIN.r - 1, Math.hypot(x - BASIN.x, z - BASIN.z) + n));
  sand = Math.max(sand, 0.72 * smooth(4.6, 3.2, Math.abs(x - NOTCH.x) + n * 0.3) * smooth(-19, -17, z) * smooth(-7.6, -9.2, z)); // the bank to be cut is made of sandy fill
  const cx = creekX(clamp(z, -31, 400));
  const gravel = Math.max(0.62 * smooth(20, 13, Math.hypot((x - 6) * 0.8, z + 1) + n * 2), 0.95 * smooth(3.2, 1.4, Math.abs(x - cx) + n * 0.3) * smooth(-34, -28, z),
    0.6 * smooth(2.4, 1.4, Math.abs(z - 3 - 0.02 * x) + n * 0.4) * smooth(14, 18, x) * smooth(60, 48, x));
  return { sand, gravel };
}

export function grassiness(x, z, sand, gravel) {
  let g = 1 - smooth(0.12, 0.4, sand) ;
  g *= 1 - smooth(0.1, 0.35, gravel);
  const pad = smooth(PAD.hx + 3.5, PAD.hx + 1, Math.abs(x - PAD.x)) * smooth(PAD.hz + 3.5, PAD.hz + 1, Math.abs(z - PAD.z));
  g *= 1 - pad;
  g *= smooth(-0.35, 0.1, fbm(x * 0.16 + 40 + fbm(z * 0.3, x * 0.3, 3), z * 0.16 + fbm(x * 0.35, z * 0.25, 3), 4) + 0.27);
  return g;
}
