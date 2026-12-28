/** Models for everything in data/objects.yml. Tile centre is the origin, y up, front faces +z. */
import { hash, Mesher, mix, shade, type V3 } from './kit.ts';
import type { ObjectDef } from '../world.ts';

/** What a model may depend on. `mask`: matching neighbours (1 N, 2 E, 4 S, 8 W). */
export interface Ctx { d: ObjectDef; seed: number; mask: number; }
type Build = (m: Mesher, c: Ctx) => void;
interface Model { build: Build; /** Number of random looks. */ variants?: number; /** Connects to neighbours in this group. */ joins?: string; /** Random rotation for natural things; `wall`: back against an adjacent wall. */ turn?: 'any' | 'wall' | 'table'; vary?: number; }

const crown = (m: Mesher, blobs: [number, number, number, number][], color: number, seed: number) => blobs.forEach(([x, y, z, r], i) =>
  m.ball(r, i % 2 ? shade(color, 1.1) : color, { p: [x, y, z], s: [1, 0.82, 1], rough: 0.09, seed: seed + i, jitter: 0.09, grad: [0.55, 1.12], sway: 1 }, 2));

const wallArms = (m: Mesher, mask: number, arm: (rot: number, m: Mesher) => void) => [1, 2, 4, 8].forEach((b, i) => { if (mask & b) arm(Math.PI - (i * Math.PI) / 2, m); });
/** Runs `f` in a frame rotated about the vertical axis. */
const turned = (m: Mesher, rot: number, f: (s: Mesher) => void) => {
  const s = new Mesher(); f(s);
  const c = Math.cos(rot), n = Math.sin(rot);
  for (let i = 0; i < s.pos.length; i += 3) {
    m.pos.push(s.pos[i] * c + s.pos[i + 2] * n, s.pos[i + 1], -s.pos[i] * n + s.pos[i + 2] * c);
    m.nor.push(s.nor[i] * c + s.nor[i + 2] * n, s.nor[i + 1], -s.nor[i] * n + s.nor[i + 2] * c);
  }
  m.col.push(...s.col); m.aux.push(...s.aux);
};
export const WALL_H = 2.5;
const GLASS = 0xffcf7a;

/** One half-metre of stone wall from the tile centre to its +z edge. */
const stoneArm = (d: ObjectDef, window: boolean, seed: number) => (s: Mesher) => {
  const T = 0.36, rows = 6, rh = WALL_H / rows;
  for (let r = 0; r < rows; r++) {
    const y = rh * (r + 0.5), open = window && r >= 2 && r <= 4;
    if (open) { s.box(T, rh, 0.14, shade(d.color, 0.85), { p: [0, y, 0.43], jitter: 0.05 }, 0.02); continue; }
    const cut = 0.18 + hash(r, seed) * 0.14, k = 0.88 + hash(r, seed, 2) * 0.2;
    s.box(T + hash(r, 1) * 0.025, rh - 0.012, cut, shade(d.color, k * (r ? 1 : 0.82)), { p: [0, y, cut / 2] }, 0.022);
    s.box(T + hash(r, 5) * 0.025, rh - 0.012, 0.5 - cut, shade(d.color, (1.75 - k) * (r ? 1 : 0.82)), { p: [0, y, cut + (0.5 - cut) / 2] }, 0.022);
  }
  if (window) { s.box(0.06, rh * 3, 0.36, GLASS, { p: [0, rh * 3.5, 0.18], glow: 1 }, 0); s.box(0.1, rh * 3, 0.035, shade(d.color2, 0.55), { p: [0, rh * 3.5, 0.17] }, 0); s.box(0.1, 0.035, 0.36, shade(d.color2, 0.55), { p: [0, rh * 3.5, 0.18] }, 0); s.box(T + 0.1, 0.07, 0.5, d.color2, { p: [0, rh * 2, 0.25] }, 0.015); }
  s.box(T + 0.1, 0.12, 0.5, d.color2, { p: [0, WALL_H + 0.05, 0.25] }, 0.02);
  s.box(T + 0.12, 0.24, 0.5, shade(d.color2, 0.8), { p: [0, 0.1, 0.25] }, 0.03);
};
const woodArm = (d: ObjectDef, window: boolean) => (s: Mesher) => {
  const T = 0.2, b = d.color2;
  if (window) {
    s.box(T, 0.9, 0.5, d.color, { p: [0, 0.55, 0.25], grad: [0.8, 1] }, 0); s.box(T, 0.55, 0.5, d.color, { p: [0, 2.15, 0.25] }, 0);
    s.box(0.05, 0.9, 0.42, GLASS, { p: [0, 1.45, 0.21], glow: 1 }, 0); s.box(0.1, 0.9, 0.035, b, { p: [0, 1.45, 0.2] }, 0); s.box(0.1, 0.035, 0.42, b, { p: [0, 1.45, 0.21] }, 0);
    s.box(T + 0.07, 0.95, 0.08, b, { p: [0, 1.45, 0.45] }, 0.01); s.box(T + 0.13, 0.07, 0.5, b, { p: [0, 0.98, 0.25] }, 0.015); s.box(T + 0.08, 0.07, 0.5, b, { p: [0, 1.92, 0.25] }, 0.01);
  } else { s.box(T, 2.3, 0.5, d.color, { p: [0, 1.25, 0.25], grad: [0.78, 1.02] }, 0); s.box(T + 0.05, 0.1, 0.5, b, { p: [0, 1.32, 0.25] }, 0.01); }
  s.box(T + 0.09, 0.15, 0.5, b, { p: [0, 2.42, 0.25] }, 0.015);
  s.box(T + 0.08, 0.2, 0.5, 0x8b8377, { p: [0, 0.1, 0.25], jitter: 0.06 }, 0.02);
};
const wall = (kind: 'stone' | 'wood', window: boolean): Model => ({
  joins: 'wall', variants: 3,
  build(m, { d, mask, seed }) {
    const straight = mask === 5 || mask === 10, arms = mask || 10;
    if (kind === 'stone') { wallArms(m, arms, (r, t) => turned(t, r, stoneArm(d, window && straight, seed + r))); if (!straight) m.box(0.44, WALL_H + 0.12, 0.44, d.color2, { p: [0, WALL_H / 2 + 0.06, 0], grad: [0.8, 1.02] }, 0.03); }
    else { wallArms(m, arms, (r, t) => turned(t, r, woodArm(d, window && straight))); if (!straight || !window) m.box(0.28, 2.5, straight ? 0.14 : 0.28, d.color2, { p: [0, 1.25, 0], r: [0, mask === 10 ? Math.PI / 2 : 0, 0], grad: [0.75, 1] }, 0.02); }
  },
});
const door = (open: boolean): Model => ({
  joins: 'wall',
  build(m, { d, mask }) {
    // Follow the wall the door sits in.
    turned(m, mask & 5 ? 0 : Math.PI / 2, s => {
      for (const z of [-0.45, 0.45]) s.box(0.34, 2.3, 0.12, d.color2, { p: [0, 1.15, z], grad: [0.75, 1] }, 0.015);
      s.box(0.36, 0.3, 1, d.color2, { p: [0, 2.32, 0] }, 0.02);
      const leaf = new Mesher();
      for (let i = 0; i < 4; i++) leaf.box(0.07, 2.12, 0.195, shade(d.color, 0.88 + hash(i, 4) * 0.22), { p: [0, 1.08, 0.1 + i * 0.2], grad: [0.8, 1] }, 0.012);
      for (const y of [0.45, 1.7]) leaf.box(0.09, 0.09, 0.8, 0x3d3a3a, { p: [0, y, 0.4] }, 0.01);
      leaf.ball(0.05, 0xc9a24a, { p: [0.07, 1.05, 0.7] }).ball(0.05, 0xc9a24a, { p: [-0.07, 1.05, 0.7] });
      const a = open ? 1.75 : 0, c = Math.cos(a), n = Math.sin(a);
      for (let i = 0; i < leaf.pos.length; i += 3) { const x = leaf.pos[i], z = leaf.pos[i + 2]; s.pos.push(x * c + z * n, leaf.pos[i + 1], -x * n + z * c - 0.4); const p = leaf.nor[i], q = leaf.nor[i + 2]; s.nor.push(p * c + q * n, leaf.nor[i + 1], -p * n + q * c); }
      s.col.push(...leaf.col); s.aux.push(...leaf.aux);
    });
  },
});
const boulder = (r: number): Build => (m, { d, seed }) => {
  m.ball(r, d.color, { p: [0, r * 0.55, 0], s: [1.1, 0.85, 0.95], rough: 0.13, seed, jitter: 0.07, grad: [0.6, 1.08] }, 1);
  m.ball(r * 0.5, shade(d.color, 0.92), { p: [r * 0.85, r * 0.25, r * 0.4], rough: 0.14, seed: seed + 5, jitter: 0.07, grad: [0.6, 1.05] }, 1);
  if (r > 0.4) m.ball(r * 0.62, mix(d.color, 0x7c8a55, 0.45), { p: [-0.05, r * 1.02, 0], s: [1.15, 0.3, 1], rough: 0.12, seed: seed + 8, jitter: 0.08 }, 1);
};
const legs = (m: Mesher, w: number, dp: number, h: number, c: number, t = 0.07) => { for (const x of [-w, w]) for (const z of [-dp, dp]) m.box(t, h, t, c, { p: [x, h / 2, z], grad: [0.7, 1] }, 0.01); };
const flame = (m: Mesher, y: number, s: number, c: number) => { m.cone(0.13 * s, 0.46 * s, c, { p: [0, y + 0.2 * s, 0], glow: 3, sway: 2.2 }, 6); m.cone(0.08 * s, 0.3 * s, 0xffe9a8, { p: [0.03, y + 0.13 * s, 0.03], glow: 4, sway: 1.5 }, 5); };

export const MODELS: Record<string, Model> = {
  none: { build() {} },
  tree_oak: { variants: 4, turn: 'any', vary: 0.28, build(m, { d, seed }) {
    const t = d.color2, lean = (hash(seed) - 0.5) * 0.12;
    m.cyl(0.13, 0.24, 1.7, t, { p: [0, 0.85, 0], r: [lean, 0, lean], jitter: 0.07, grad: [0.65, 1] }, 7);
    for (let i = 0; i < 4; i++) m.cone(0.09, 0.42, shade(t, 0.8), { p: [Math.cos(i * 1.7) * 0.2, 0.08, Math.sin(i * 1.7) * 0.2], r: [Math.sin(i * 1.7) * 1.1, 0, -Math.cos(i * 1.7) * 1.1] }, 4);
    for (const [a, l] of [[0.5, 0.7], [2.6, 0.6], [4.4, 0.65]]) m.cyl(0.05, 0.08, l, t, { p: [Math.cos(a) * 0.24, 1.85, Math.sin(a) * 0.24], r: [Math.sin(a) * 0.7, 0, -Math.cos(a) * 0.7] }, 5);
    const j = (i: number) => (hash(seed, i) - 0.5) * 0.35;
    crown(m, [[0, 2.75 + j(1), 0, 0.92], [0.68 + j(2), 2.35, 0.25, 0.64], [-0.62, 2.4 + j(3), 0.35 + j(4), 0.66], [0.1 + j(5), 2.32, -0.7, 0.62], [-0.25, 2.2, 0.72 + j(6), 0.5], [0.3 + j(7), 3.25, -0.1, 0.55]], d.color, seed);
  } },
  tree_birch: { variants: 3, turn: 'any', vary: 0.25, build(m, { d, seed }) {
    m.cyl(0.07, 0.13, 2.4, d.color2, { p: [0, 1.2, 0], jitter: 0.04, grad: [0.75, 1] }, 7);
    for (let i = 0; i < 7; i++) m.box(0.1, 0.035, 0.06, 0x4a4540, { p: [Math.cos(i * 2.3) * 0.085, 0.3 + i * 0.27, Math.sin(i * 2.3) * 0.085], r: [0, -i * 2.3, 0] }, 0);
    const j = (i: number) => (hash(seed, i + 9) - 0.5) * 0.3;
    crown(m, [[0, 3.1, 0, 0.58], [0.3 + j(1), 2.6, 0.18, 0.5], [-0.3, 2.45 + j(2), -0.14, 0.48], [0.05 + j(3), 3.6, 0.05, 0.4], [-0.1, 2.15, 0.33, 0.36]], d.color, seed);
  } },
  tree_pine: { variants: 3, turn: 'any', vary: 0.35, build(m, { d, seed }) {
    m.cyl(0.08, 0.19, 1.2, d.color2, { p: [0, 0.6, 0], jitter: 0.06, grad: [0.7, 1] }, 6);
    const snowy = ((d.color >> 16) & 255) > 120;
    for (let i = 0; i < 5; i++) {
      const r = 1.02 - i * 0.18, y = 1.1 + i * 0.56;
      m.cone(r, 0.95 - i * 0.06, shade(d.color, 0.88 + i * 0.07), { p: [(hash(seed, i) - 0.5) * 0.08, y, (hash(seed, i + 5) - 0.5) * 0.08], r: [0, hash(seed, i) * 6, 0], rough: 0.05, seed: seed + i, jitter: 0.1, grad: [0.5, 1.2], sway: 0.35 + i * 0.13 }, 9);
      if (snowy) m.cone(r * 0.72, 0.55, 0xf2f7fa, { p: [0, y + 0.23, 0], r: [0, i, 0], rough: 0.06, seed: seed + i + 20, jitter: 0.03, sway: 0.35 + i * 0.13 }, 8);
    }
  } },
  tree_palm: { variants: 2, turn: 'any', vary: 0.3, build(m, { d, seed }) {
    let x = 0; for (let i = 0; i < 7; i++) { m.cyl(0.095, 0.13, 0.42, i % 2 ? d.color2 : shade(d.color2, 0.88), { p: [x, 0.2 + i * 0.4, 0], r: [0, 0, -0.06 * i], jitter: 0.05 }, 7); x += 0.024 * i; }
    for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.28 + seed, c = Math.cos(a), s = Math.sin(a), y = 2.95; for (const k of [0, 1]) { const w = 0.17; const mid: V3 = [x + c * 0.62, y + 0.2, s * 0.62], tip: V3 = [x + c * 1.35, y - 0.42, s * 1.35], side: V3 = [x + c * 0.62 + (k ? -s : s) * w, y + 0.06, s * 0.62 + (k ? c : -c) * w]; m.tri([x, y, 0], mid, side, shade(d.color, k ? 1 : 0.85), { sway: 1.4 }); m.tri(mid, tip, side, shade(d.color, k ? 1.08 : 0.92), { sway: 2 }); } }
    for (let i = 0; i < 3; i++) m.ball(0.09, 0x6b4a2e, { p: [x + Math.cos(i * 2) * 0.13, 2.82, Math.sin(i * 2) * 0.13] });
  } },
  tree_dead: { variants: 3, turn: 'any', vary: 0.25, build(m, { d, seed }) {
    m.cyl(0.07, 0.19, 1.7, d.color2, { p: [0, 0.85, 0], r: [0.05, 0, 0.07], jitter: 0.08, grad: [0.65, 1] }, 6);
    for (let i = 0; i < 6; i++) { const a = i * 2.2 + seed, y = 0.95 + i * 0.17, l = 0.95 - i * 0.09; m.cyl(0.015, 0.05, l, shade(d.color2, 1.08), { p: [Math.cos(a) * l * 0.35, y + l * 0.32, Math.sin(a) * l * 0.35], r: [Math.sin(a) * 0.85, 0, -Math.cos(a) * 0.85] }, 5); }
  } },
  stump: { turn: 'any', vary: 0.3, build(m, { d }) { m.cyl(0.25, 0.32, 0.36, d.color2, { p: [0, 0.18, 0], jitter: 0.08, grad: [0.65, 1] }, 9); m.cyl(0.22, 0.22, 0.02, 0xc9a273, { p: [0, 0.37, 0] }, 9); m.cyl(0.12, 0.12, 0.01, 0xa98257, { p: [0, 0.385, 0] }, 9); } },
  log: { turn: 'any', vary: 0.2, build(m, { d }) { m.cyl(0.2, 0.23, 1.3, d.color2, { p: [0, 0.2, 0], r: [0, 0, Math.PI / 2], jitter: 0.08 }, 8); for (const x of [-0.655, 0.655]) m.cyl(0.17, 0.17, 0.012, 0xc9a273, { p: [x, 0.2, 0], r: [0, 0, Math.PI / 2] }, 8); m.ball(0.2, 0x7c8a55, { p: [0.1, 0.36, 0], s: [1.8, 0.35, 0.8], rough: 0.1, jitter: 0.08 }); } },
  bush: { variants: 3, turn: 'any', vary: 0.3, build(m, { d, seed }) {
    crown(m, [[0, 0.36, 0, 0.42], [0.28, 0.26, 0.14, 0.3], [-0.26, 0.28, 0.1, 0.32], [0.04, 0.25, -0.28, 0.3]], d.color, seed);
    if (d.key === 'berry_bush') for (let i = 0; i < 12; i++) { const a = i * 2.4, y = 0.3 + hash(i) * 0.36, r = 0.46 - Math.max(0, y - 0.45) * 0.7; m.ball(0.052, d.color2, { p: [Math.cos(a) * r, y, Math.sin(a) * r], sway: 0.8, smooth: true }); }
  } },
  fern: { turn: 'any', vary: 0.4, build(m, { d }) { for (let i = 0; i < 9; i++) { const a = i * 0.7, c = Math.cos(a), s = Math.sin(a), l = 0.34 + hash(i) * 0.16; m.tri([-s * 0.05, 0.02, c * 0.05], [s * 0.05, 0.02, -c * 0.05], [c * l * 0.7, l * 0.75, s * l * 0.7], shade(d.color, 0.8 + hash(i, 2) * 0.4), { sway: 1.5 }); m.tri([c * l * 0.5 - s * 0.07, l * 0.5, s * l * 0.5 + c * 0.07], [c * l * 0.5 + s * 0.07, l * 0.5, s * l * 0.5 - c * 0.07], [c * l * 1.15, l * 0.5, s * l * 1.15], shade(d.color, 1.1), { sway: 2 }); } } },
  flowers: { variants: 3, turn: 'any', vary: 0.3, build(m, { d, seed }) { for (let i = 0; i < 7; i++) { const a = hash(i, seed) * 6.28, r = 0.08 + hash(i, seed, 2) * 0.32, x = Math.cos(a) * r, z = Math.sin(a) * r, h = 0.2 + hash(i, seed, 3) * 0.16; m.tri([x - 0.012, 0, z], [x + 0.012, 0, z], [x, h, z], 0x6f9348, { sway: 1 }); const c = i % 3 === 2 ? d.color2 : d.color; m.cone(0.065, 0.045, c, { p: [x, h, z], r: [Math.PI + 0.2, 0, 0.15], sway: 1.2 }, 5); m.ball(0.022, 0xf0cf5a, { p: [x, h + 0.025, z], sway: 1.2 }, 0); } } },
  mushrooms: { variants: 2, turn: 'any', vary: 0.3, build(m, { d, seed }) { for (let i = 0; i < 4; i++) { const a = i * 1.9 + seed, r = i ? 0.2 : 0, h = 0.26 - i * 0.04; m.cyl(0.03, 0.045, h, d.color2, { p: [Math.cos(a) * r, h / 2, Math.sin(a) * r] }, 6); m.lathe([[0, 0.09], [0.07, 0.075], [0.12, 0.02], [0.11, 0], [0, 0.012]], d.color, { p: [Math.cos(a) * r, h - 0.01, Math.sin(a) * r], s: 1 - i * 0.12, jitter: 0.06 }, 8); } } },
  reeds: { variants: 2, turn: 'any', vary: 0.3, build(m, { d, seed }) { for (let i = 0; i < 9; i++) { const x = (hash(i, seed) - 0.5) * 0.7, z = (hash(i, seed, 4) - 0.5) * 0.7, h = 0.6 + hash(i, 7) * 0.5; m.tri([x - 0.02, 0, z], [x + 0.02, 0, z], [x + 0.05, h, z], shade(d.color, 0.8 + hash(i) * 0.4), { sway: 2 }); if (i % 3 === 0) m.cyl(0.032, 0.032, 0.17, 0x6b4a2e, { p: [x + 0.05, h, z], sway: 2 }, 5); } } },
  cactus: { variants: 2, turn: 'any', vary: 0.3, build(m, { d }) { m.capsule(0.17, 1, d.color, { p: [0, 0.66, 0], grad: [0.7, 1.1], smooth: false, jitter: 0.06 }); for (const [x, y, h] of [[0.34, 0.75, 0.32], [-0.33, 0.95, 0.24]]) { m.capsule(0.085, 0.2, d.color, { p: [x * 0.6, y, 0], r: [0, 0, Math.PI / 2], smooth: false }); m.capsule(0.09, h, shade(d.color, 1.08), { p: [x, y + h * 0.55, 0], smooth: false, jitter: 0.05 }); } m.ball(0.07, 0xe0668a, { p: [0, 1.35, 0] }); } },
  rock: { variants: 4, turn: 'any', vary: 0.4, build: boulder(0.36) },
  boulder: { variants: 4, turn: 'any', vary: 0.25, build: (m, c) => { boulder(0.72)(m, c); } },
  crystal: { variants: 3, turn: 'any', vary: 0.35, build(m, { d, seed }) { for (let i = 0; i < 6; i++) { const a = i * 1.05 + seed, t = i ? 0.42 : 0.05, h = i ? 0.45 + hash(i, seed) * 0.45 : 1.15; m.cyl(0.02, 0.1 + h * 0.05, h, i % 2 ? d.color : mix(d.color, 0xffffff, 0.3), { p: [Math.cos(a) * t * 0.6, h * 0.42, Math.sin(a) * t * 0.6], r: [Math.sin(a) * t, 0, -Math.cos(a) * t], glow: 0.65, grad: [0.55, 1.25] }, 6); } m.ball(0.32, 0x6d655e, { p: [0, 0.03, 0], s: [1, 0.4, 1], rough: 0.12 }); } },
  stalagmite: { variants: 3, turn: 'any', vary: 0.4, build(m, { d, seed }) { for (let i = 0; i < 4; i++) { const a = i * 1.8 + seed, r = i ? 0.27 : 0, h = i ? 0.45 + hash(i, seed) * 0.4 : 1.35; m.cone(0.11 + h * 0.1, h, d.color, { p: [Math.cos(a) * r, h / 2 - 0.03, Math.sin(a) * r], jitter: 0.09, grad: [0.65, 1.15], rough: 0.05, seed }, 6); } } },
  bones: { variants: 2, turn: 'any', build(m, { d, seed }) { m.ball(0.13, d.color, { p: [0.1, 0.1, 0.08], s: [1, 0.9, 1.1], smooth: true }); for (const x of [0.06, 0.15]) m.ball(0.032, 0x2c2522, { p: [x, 0.12, 0.2] }, 0); for (let i = 0; i < 4; i++) m.capsule(0.022, 0.3, shade(d.color, 0.92), { p: [(hash(i, seed) - 0.6) * 0.6, 0.03, (hash(i, seed, 2) - 0.5) * 0.7], r: [Math.PI / 2, 0, i * 1.3] }); for (let i = 0; i < 4; i++) m.ring(0.12, 0.014, d.color, { p: [-0.25 + i * 0.07, 0.03, -0.12], r: [0, Math.PI / 2, 0] }, 7, Math.PI); } },
  cobweb: { variants: 2, turn: 'any', build(m, { d }) { for (let i = 0; i < 6; i++) { const a = i * 1.05; m.box(0.9, 0.006, 0.008, d.color, { p: [0, 0.03, 0], r: [0, a, 0] }, 0); } for (const r of [0.15, 0.28, 0.42]) m.ring(r, 0.005, d.color, { p: [0, 0.03, 0], r: [Math.PI / 2, 0, 0] }, 6); } },

  wall_stone: wall('stone', false), wall_stone_window: wall('stone', true), wall_wood: wall('wood', false), wall_wood_window: wall('wood', true),
  door_closed: door(false), door_open: door(true),
  wall_ruin: { joins: 'wall', variants: 4, build(m, { d, mask, seed }) { wallArms(m, mask || 10, (r, t) => turned(t, r, s => { const top = 0.6 + hash(seed, r) * 1.1; for (let y = 0, i = 0; y < top; y += 0.34, i++) s.box(0.36, 0.33, 0.5 - i * 0.02, shade(d.color, 0.82 + hash(i, seed, r) * 0.3), { p: [0, y + 0.16, 0.25], r: [0, (hash(i, r) - 0.5) * 0.08, 0] }, 0.035); })); m.box(0.4, 0.9 + hash(seed) * 0.9, 0.4, shade(d.color, 0.95), { p: [0, 0.5, 0], jitter: 0.05, grad: [0.7, 1.05] }, 0.05); m.ball(0.16, 0x7c8a55, { p: [0.1, 0.05, 0.2], s: [1.4, 0.5, 1.2], rough: 0.1 }); } },
  pillar: { build(m, { d }) { m.box(0.72, 0.2, 0.72, shade(d.color, 0.9), { p: [0, 0.1, 0] }, 0.03); m.cyl(0.25, 0.28, 2.1, d.color, { p: [0, 1.22, 0], smooth: true, grad: [0.8, 1.03] }, 14); m.ring(0.27, 0.04, shade(d.color, 0.95), { p: [0, 0.26, 0], r: [Math.PI / 2, 0, 0] }); m.box(0.66, 0.2, 0.66, shade(d.color, 1.04), { p: [0, 2.36, 0] }, 0.03); } },
  fence: { joins: 'fence', variants: 3, build(m, { d, mask, seed }) { const c = d.color2; m.box(0.11, 0.95, 0.11, c, { p: [0, 0.47, 0], grad: [0.7, 1.05] }, 0.02); m.cone(0.09, 0.1, shade(c, 1.1), { p: [0, 0.99, 0], r: [0, 0.78, 0] }, 4); wallArms(m, mask, (r, t) => turned(t, r, s => { for (const y of [0.38, 0.74]) s.box(0.05, 0.1, 0.5, shade(c, 0.9 + hash(y, seed) * 0.2), { p: [0, y, 0.25], r: [(hash(y, seed, r) - 0.5) * 0.08, 0, 0] }, 0.01); })); } },
  stairs_down: { build(m, { d }) { m.box(0.98, 0.02, 0.98, 0x0c0a09, { p: [0, 0.03, 0] }, 0); for (let i = 0; i < 4; i++) m.box(0.8, 0.02, 0.17, shade(d.color, 0.95 - i * 0.22), { p: [0, 0.05 - i * 0.003, 0.34 - i * 0.2] }, 0); for (const [w, z, x, k] of [[0.1, 1, 0.47, 1], [0.1, 1, -0.47, 1], [1, 0.1, 0, 1.06]] as [number, number, number, number][]) m.box(w, 0.22, z, shade(d.color, k), { p: [x, 0.1, w === 1 ? -0.47 : 0] }, 0.02); } },
  stairs_up: { build(m, { d }) { for (let i = 0; i < 5; i++) m.box(0.9, 0.18, 0.9 - i * 0.17, shade(d.color, 0.8 + i * 0.07), { p: [0, 0.09 + i * 0.18, -i * 0.085] }, 0.015); } },

  table: { joins: 'table', build(m, { d, mask }) { const c = d.color2; m.box(1, 0.08, 1, c, { p: [0, 0.72, 0], jitter: 0.04 }, 0.015); legs(m, 0.38, 0.38, 0.7, shade(c, 0.8)); if (mask !== 5 && !(mask & 1)) { m.cyl(0.06, 0.05, 0.12, 0x9a9488, { p: [0.2, 0.82, 0.1] }, 8); m.cyl(0.14, 0.12, 0.03, 0xd8ccb8, { p: [-0.15, 0.78, -0.1] }, 10); m.ball(0.07, 0xc98f4e, { p: [-0.15, 0.82, -0.1], s: [1.2, 0.8, 1] }); } } },
  chair: { turn: 'table', build(m, { d }) { const c = d.color2; m.box(0.44, 0.06, 0.44, c, { p: [0, 0.42, 0] }, 0.012); legs(m, 0.18, 0.18, 0.42, shade(c, 0.8), 0.055); m.box(0.44, 0.5, 0.05, shade(c, 1.05), { p: [0, 0.72, -0.2], r: [-0.1, 0, 0] }, 0.012); } },
  bed: { turn: 'wall', build(m, { d }) { const c = d.color2; m.box(0.92, 0.26, 1.24, c, { p: [0, 0.24, 0.1] }, 0.03); m.box(0.92, 0.85, 0.09, shade(c, 1.08), { p: [0, 0.45, -0.47] }, 0.02); m.box(0.84, 0.16, 1.16, 0xe9e2d2, { p: [0, 0.43, 0.1] }, 0.05); m.box(0.88, 0.13, 0.78, d.color, { p: [0, 0.48, 0.3], jitter: 0.03 }, 0.05); m.box(0.6, 0.13, 0.26, 0xf6f1e6, { p: [0, 0.55, -0.26], r: [0.15, 0, 0] }, 0.05); } },
  bookshelf: { turn: 'wall', build(m, { d }) { const c = d.color2; m.box(0.96, 1.9, 0.08, shade(c, 0.7), { p: [0, 0.95, -0.42] }, 0); for (const x of [-0.46, 0.46]) m.box(0.07, 1.95, 0.4, c, { p: [x, 0.97, -0.25] }, 0.012); for (let s = 0; s < 5; s++) m.box(0.96, 0.05, 0.4, c, { p: [0, 0.08 + s * 0.46, -0.25] }, 0.01); const cs = [0x8f3b34, 0x3f5f86, 0x5a7f5a, 0xb08d45, 0x5b3f7a, 0x7d6a4c]; for (let s = 0; s < 4; s++) for (let i = 0, x = -0.4; x < 0.36; i++) { const w = 0.05 + hash(s, i) * 0.05, h = 0.26 + hash(s, i, 2) * 0.12; if (hash(s, i, 3) > 0.12) m.box(w, h, 0.24, cs[Math.floor(hash(s, i, 4) * 6)], { p: [x + w / 2, 0.11 + s * 0.46 + h / 2, -0.23] }, 0.006); x += w + 0.006; } } },
  counter: { joins: 'counter', build(m, { d }) { const c = d.color2; m.box(0.98, 0.9, 0.72, shade(c, 0.86), { p: [0, 0.45, 0], grad: [0.75, 1], jitter: 0.04 }, 0.02); m.box(1, 0.08, 0.86, shade(c, 1.15), { p: [0, 0.94, 0] }, 0.02); } },
  barrel: { variants: 2, turn: 'any', vary: 0.12, build(m, { d }) { m.lathe([[0, 0], [0.27, 0], [0.34, 0.22], [0.36, 0.43], [0.34, 0.64], [0.27, 0.86], [0, 0.86]], d.color2, { jitter: 0.07, grad: [0.75, 1.08] }, 12); for (const [y, r] of [[0.16, 0.335], [0.7, 0.335]]) m.ring(r, 0.022, 0x55524f, { p: [0, y, 0], r: [Math.PI / 2, 0, 0] }, 12); m.cyl(0.25, 0.25, 0.02, shade(d.color2, 1.15), { p: [0, 0.865, 0] }, 12); } },
  crate: { variants: 2, vary: 0.12, build(m, { d }) { const c = d.color2, h = 0.72; m.box(h - 0.06, h - 0.06, h - 0.06, shade(c, 0.85), { p: [0, h / 2, 0], jitter: 0.05 }, 0); for (const x of [-1, 1]) for (const z of [-1, 1]) m.box(0.09, h, 0.09, c, { p: [x * 0.32, h / 2, z * 0.32], grad: [0.8, 1.05] }, 0.012); for (const y of [0.05, h - 0.05]) for (const s of [-1, 1]) { m.box(h, 0.09, 0.09, shade(c, 1.06), { p: [0, y, s * 0.32] }, 0.012); m.box(0.09, 0.09, h, shade(c, 1.06), { p: [s * 0.32, y, 0] }, 0.012); } } },
  hay: { variants: 2, turn: 'any', build(m, { d }) { m.box(0.95, 0.55, 0.7, d.color, { p: [0, 0.28, 0], jitter: 0.14, grad: [0.75, 1.1] }, 0.06); for (const x of [-0.22, 0.22]) m.box(0.03, 0.57, 0.72, 0x8a6a3a, { p: [x, 0.28, 0] }, 0); for (let i = 0; i < 12; i++) m.box(0.22, 0.008, 0.012, shade(d.color, 1.1), { p: [(hash(i) - 0.5) * 1.1, 0.02 + hash(i, 2) * 0.55, (hash(i, 3) - 0.5) * 0.95], r: [hash(i) * 2, hash(i, 5) * 6, 0.4] }, 0); } },
  chest: { turn: 'wall', build(m, { d }) { const c = d.color2, g = d.color; m.box(0.78, 0.36, 0.52, c, { p: [0, 0.19, 0], jitter: 0.04, grad: [0.75, 1] }, 0.02); m.add(new Mesher().cyl(0.26, 0.26, 0.78, c, { r: [0, 0, Math.PI / 2], s: [1, 1, 1] }, 12).build(), shade(c, 1.12), { p: [0, 0.38, 0], s: [1, 0.8, 1] }); for (const x of [-0.3, 0.3]) { m.box(0.07, 0.38, 0.55, g, { p: [x, 0.19, 0] }, 0.012); m.ring(0.265, 0.018, g, { p: [x, 0.38, 0], r: [0, Math.PI / 2, 0], s: [1, 0.8, 1] }, 12, Math.PI); } m.box(0.14, 0.17, 0.05, g, { p: [0, 0.36, 0.27] }, 0.012); m.box(0.8, 0.045, 0.54, g, { p: [0, 0.375, 0] }, 0.01); } },
  anvil: { build(m, { d }) { m.cyl(0.28, 0.32, 0.42, 0x6e5038, { p: [0, 0.21, 0], jitter: 0.07 }, 9); m.box(0.34, 0.1, 0.24, d.color, { p: [0, 0.47, 0] }, 0.02); m.box(0.2, 0.14, 0.15, d.color, { p: [0, 0.58, 0] }, 0.02); m.box(0.56, 0.15, 0.24, shade(d.color, 1.2), { p: [0.02, 0.72, 0] }, 0.025); m.cone(0.1, 0.28, shade(d.color, 1.2), { p: [-0.38, 0.72, 0], r: [0, 0, Math.PI / 2] }, 8); m.box(0.07, 0.05, 0.34, 0x7a5236, { p: [0.12, 0.83, 0.02], r: [0, 0.6, 0] }, 0.01); m.box(0.12, 0.1, 0.12, 0x9a9fa8, { p: [0.03, 0.85, -0.12], r: [0, 0.6, 0] }, 0.015); } },
  forge: { joins: 'forge', turn: 'wall', build(m, { d }) { for (let r = 0; r < 3; r++) for (let i = 0; i < 3; i++) m.box(0.33, 0.28, 0.92, shade(d.color, 0.8 + hash(r, i) * 0.3), { p: [-0.33 + i * 0.33, 0.14 + r * 0.28, 0], grad: [0.85, 1] }, 0.02); m.box(0.72, 0.06, 0.6, 0x2a2220, { p: [0, 0.86, 0.05] }, 0); for (let i = 0; i < 12; i++) m.ball(0.085, i % 3 ? 0xff6a2a : 0xffb04a, { p: [(hash(i) - 0.5) * 0.6, 0.9, 0.05 + (hash(i, 2) - 0.5) * 0.46], glow: 2.6, rough: 0.1 }, 0); m.box(0.98, 0.5, 0.3, shade(d.color, 0.9), { p: [0, 1.1, -0.33], jitter: 0.06 }, 0.03); m.cyl(0.25, 0.5, 0.9, shade(d.color, 0.95), { p: [0, 1.8, -0.2], r: [0, 0.78, 0], jitter: 0.05 }, 4); } },
  lamp_post: { build(m, { d }) { const c = d.color2; m.box(0.32, 0.14, 0.32, 0x8b8377, { p: [0, 0.07, 0] }, 0.03); m.cyl(0.045, 0.07, 2.2, c, { p: [0, 1.15, 0] }, 7); m.box(0.5, 0.06, 0.06, c, { p: [0.17, 2.18, 0] }, 0.01); m.box(0.035, 0.3, 0.035, c, { p: [0.18, 2.02, 0], r: [0, 0, -0.75] }, 0); m.box(0.17, 0.24, 0.17, d.color, { p: [0.36, 1.9, 0], glow: 3 }, 0.02); for (const x of [-1, 1]) for (const z of [-1, 1]) m.box(0.025, 0.27, 0.025, c, { p: [0.36 + x * 0.09, 1.9, z * 0.09] }, 0); m.cone(0.18, 0.14, c, { p: [0.36, 2.1, 0], r: [0, 0.78, 0] }, 4); m.box(0.21, 0.03, 0.21, c, { p: [0.36, 1.76, 0] }, 0); } },
  torch: { turn: 'wall', build(m, { d }) { m.box(0.1, 0.24, 0.05, 0x3d3a3a, { p: [0, 1.45, -0.56] }, 0.01); m.cyl(0.05, 0.03, 0.5, d.color2, { p: [0, 1.6, -0.42], r: [0.4, 0, 0] }, 6); m.ring(0.055, 0.018, 0x3d3a3a, { p: [0, 1.74, -0.36], r: [Math.PI / 2 + 0.4, 0, 0] }, 7); const f = new Mesher(); flame(f, 0, 0.9, d.color); for (let i = 0; i < f.pos.length; i += 3) m.pos.push(f.pos[i], f.pos[i + 1] + 1.8, f.pos[i + 2] - 0.33); m.nor.push(...f.nor); m.col.push(...f.col); m.aux.push(...f.aux); } },
  campfire: { build(m, { d }) { for (let i = 0; i < 9; i++) { const a = i * 0.7; m.ball(0.12, 0x807a72, { p: [Math.cos(a) * 0.42, 0.06, Math.sin(a) * 0.42], rough: 0.14, seed: i, jitter: 0.06 }); } for (let i = 0; i < 5; i++) { const a = i * 1.26; m.cyl(0.045, 0.06, 0.62, d.color2, { p: [Math.cos(a) * 0.13, 0.2, Math.sin(a) * 0.13], r: [Math.sin(a) * 0.85, 0, -Math.cos(a) * 0.85] }, 6); } for (let i = 0; i < 6; i++) m.ball(0.07, 0xff5a20, { p: [(hash(i) - 0.5) * 0.4, 0.06, (hash(i, 2) - 0.5) * 0.4], glow: 2.5 }, 0); flame(m, 0.12, 1.7, d.color); m.cone(0.12, 0.5, d.color, { p: [0.14, 0.36, 0.05], glow: 3, sway: 2.6 }, 5); m.cone(0.1, 0.42, 0xffc060, { p: [-0.13, 0.33, -0.05], glow: 3, sway: 2.4 }, 5); } },
  well: { build(m, { d }) { for (let r = 0; r < 3; r++) for (let i = 0; i < 9; i++) { const a = ((i + r * 0.5) / 9) * 6.283; m.box(0.29, 0.23, 0.16, shade(d.color, 0.82 + hash(r, i) * 0.3), { p: [Math.cos(a) * 0.4, 0.12 + r * 0.23, Math.sin(a) * 0.4], r: [0, Math.PI / 2 - a, 0] }, 0.02); } m.cyl(0.34, 0.34, 0.02, 0x2a5a70, { p: [0, 0.42, 0] }, 12); for (const x of [-0.42, 0.42]) m.box(0.09, 1.7, 0.09, d.color2, { p: [x, 0.95, 0] }, 0.015); m.cyl(0.05, 0.05, 0.8, shade(d.color2, 0.9), { p: [0, 1.35, 0], r: [0, 0, Math.PI / 2] }, 7); for (const s of [-1, 1]) m.box(1.12, 0.05, 0.55, 0x8f4a36, { p: [0, 1.88, s * 0.22], r: [s * 0.65, 0, 0], jitter: 0.06 }, 0.01); m.cyl(0.09, 0.07, 0.15, 0x7a5236, { p: [0.05, 0.98, 0] }, 8); m.cyl(0.008, 0.008, 0.35, 0xc9b48a, { p: [0.05, 1.2, 0] }, 4); } },
  fountain: { build(m, { d }) { m.lathe([[0, 0], [1.35, 0], [1.4, 0.16], [1.3, 0.2], [1.3, 0.5], [1.42, 0.56], [1.42, 0.66], [1.18, 0.66], [1.18, 0.3], [0, 0.3]], d.color, { jitter: 0.04, grad: [0.8, 1.05] }, 16); m.cyl(1.19, 1.19, 0.03, 0x4a9ab0, { p: [0, 0.52, 0], glow: 0.12 }, 16); m.cyl(0.13, 0.22, 1.1, d.color, { p: [0, 0.85, 0], smooth: true }, 10); m.lathe([[0, 0], [0.2, 0.02], [0.52, 0.18], [0.56, 0.24], [0.46, 0.22], [0, 0.12]], d.color, { p: [0, 1.25, 0], jitter: 0.03 }, 14); m.cyl(0.44, 0.44, 0.02, 0x6fb8c8, { p: [0, 1.45, 0], glow: 0.15 }, 14); m.cyl(0.05, 0.09, 0.5, d.color, { p: [0, 1.65, 0] }, 8); m.ball(0.12, shade(d.color, 1.08), { p: [0, 1.95, 0], smooth: true }); for (let i = 0; i < 8; i++) { const a = i * 0.785; m.ring(0.34, 0.013, 0xcfeef2, { p: [Math.cos(a) * 0.5, 1.08, Math.sin(a) * 0.5], r: [0, -a, 0], s: [1, 1.6, 1], glow: 0.25 }, 7, Math.PI * 0.62); } } },
  statue: { build(m, { d }) { const c = d.color; m.box(0.8, 0.5, 0.8, shade(c, 0.85), { p: [0, 0.25, 0], grad: [0.8, 1] }, 0.04); m.box(0.62, 0.12, 0.62, c, { p: [0, 0.56, 0] }, 0.03); m.lathe([[0, 0], [0.28, 0], [0.22, 0.5], [0.16, 0.8], [0.21, 1.05], [0.1, 1.2], [0, 1.2]], c, { p: [0, 0.62, 0], jitter: 0.04, grad: [0.8, 1.05] }, 9); m.ball(0.14, shade(c, 1.05), { p: [0, 1.95, 0], smooth: true }); m.box(0.05, 1.3, 0.05, shade(c, 0.9), { p: [0.27, 1.3, 0.12] }, 0.01); m.box(0.3, 0.05, 0.06, shade(c, 0.9), { p: [0.27, 1.6, 0.12] }, 0.01); m.capsule(0.055, 0.36, c, { p: [0.18, 1.55, 0.06], r: [0.5, 0, 0.7] }); } },
  altar: { joins: 'altar', turn: 'wall', build(m, { d }) { m.box(0.96, 0.75, 0.62, shade(d.color, 0.92), { p: [0, 0.38, 0], grad: [0.8, 1] }, 0.03); m.box(1.04, 0.12, 0.74, d.color, { p: [0, 0.81, 0] }, 0.03); m.box(0.4, 0.5, 0.78, d.color2, { p: [0, 0.63, 0] }, 0.01); for (const x of [-0.36, 0.36]) { m.cyl(0.045, 0.05, 0.22, 0xf0e6cc, { p: [x, 0.98, 0] }, 7); m.cone(0.028, 0.1, 0xffd27a, { p: [x, 1.14, 0], glow: 4, sway: 0.6 }, 5); } m.ring(0.15, 0.024, 0xe2b84a, { p: [0, 1.1, 0], glow: 0.4 }, 14); m.cyl(0.05, 0.1, 0.1, 0xe2b84a, { p: [0, 0.92, 0] }, 8); } },
  stall: { build(m, { d }) { const w = d.color2; m.box(1.5, 0.75, 0.7, shade(w, 0.9), { p: [0, 0.38, 0.15], jitter: 0.05, grad: [0.75, 1] }, 0.02); m.box(1.6, 0.06, 0.8, shade(w, 1.2), { p: [0, 0.78, 0.15] }, 0.015); for (const x of [-0.74, 0.74]) for (const z of [-0.45, 0.5]) m.box(0.07, z < 0 ? 2.15 : 1.85, 0.07, w, { p: [x, z < 0 ? 1.07 : 0.92, z] }, 0.012); for (let i = 0; i < 6; i++) { const c = i % 2 ? 0xeee3cc : d.color; m.box(0.275, 0.04, 1.2, c, { p: [-0.69 + i * 0.276, 2.02, 0.05], r: [0.28, 0, 0] }, 0.008); m.slab([[-0.137, 0], [0.137, 0], [0, -0.17]], 0.025, c, { p: [-0.69 + i * 0.276, 1.85, 0.63] }); } const cs = [0xc23b3b, 0xe0a03a, 0x7f9f3f]; for (let i = 0; i < 18; i++) m.ball(0.07, cs[Math.floor(i / 6)], { p: [-0.55 + Math.floor(i / 6) * 0.5 + (hash(i) - 0.5) * 0.28, 0.86, 0.15 + (hash(i, 3) - 0.5) * 0.4], smooth: true }); } },
  sign: { build(m, { d }) { const c = d.color2; m.box(0.09, 1.35, 0.09, shade(c, 0.85), { p: [0, 0.67, 0] }, 0.015); for (const [y, r, dir] of [[1.18, 0.25, 1], [0.9, -0.5, -1]]) m.slab([[-0.38, -0.1], [0.3, -0.1], [0.45, 0], [0.3, 0.1], [-0.38, 0.1]].map(([x, z]) => [x * dir, z] as [number, number]), 0.05, shade(c, 1.1), { p: [0.06 * dir, y, 0.05], r: [0, r, 0], jitter: 0.05 }); } },
  tent: { turn: 'any', build(m, { d }) { const c = d.color, h = 1.65, w = 1, l = 1.05; for (const s of [-1, 1]) { m.tri([0, h, -l], [0, h, l], [s * w, 0, l], shade(c, s > 0 ? 1 : 0.86), { sway: 0.15 }); m.tri([0, h, -l], [s * w, 0, l], [s * w, 0, -l], shade(c, s > 0 ? 0.97 : 0.83), { sway: 0.15 }); m.tri([0, h, l], [s * w, 0, l], [s * 0.28, 0, l + 0.18], shade(c, 0.75)); } m.tri([0, h, -l], [-w, 0, -l], [w, 0, -l], shade(c, 0.8)); for (const z of [-l, l]) m.cyl(0.03, 0.035, h + 0.25, d.color2, { p: [0, (h + 0.25) / 2, z] }, 5); m.tri([0, 0.01, l * 0.9], [-0.9, 0.01, -0.9], [0.9, 0.01, -0.9], 0x3a2f28); } },
  banner: { turn: 'wall', build(m, { d }) { m.cyl(0.03, 0.04, 2.4, d.color2, { p: [0, 1.2, -0.3] }, 6); m.box(0.7, 0.05, 0.05, d.color2, { p: [0, 2.2, -0.26] }, 0.01); m.slab([[-0.28, 0], [0.28, 0], [0.28, -1.15], [0, -1.4], [-0.28, -1.15]], 0.03, d.color, { p: [0, 2.18, -0.22], sway: 0.5 }); m.ring(0.12, 0.026, 0xe2c77c, { p: [0, 1.65, -0.19] }, 6); m.ball(0.05, 0xe2c77c, { p: [0, 2.42, -0.3] }); } },
  gravestone: { variants: 4, vary: 0.15, build(m, { d, seed }) { const k = seed % 4; if (k < 2) m.slab([[-0.26, 0], [0.26, 0], [0.26, 0.58], [0.18, 0.74], [0, 0.82], [-0.18, 0.74], [-0.26, 0.58]], 0.13, d.color, { r: [(hash(seed) - 0.5) * 0.16, 0, (hash(seed, 1) - 0.5) * 0.14], jitter: 0.06, grad: [0.65, 1.08] }); else { m.box(0.14, 0.9, 0.12, d.color, { p: [0, 0.45, 0], r: [0.05, 0, 0.06], grad: [0.65, 1.05] }, 0.02); m.box(0.52, 0.13, 0.12, d.color, { p: [0, 0.62, 0], r: [0.05, 0, 0.06] }, 0.02); } m.box(0.66, 0.1, 0.26, shade(d.color, 0.8), { p: [0, 0.04, 0] }, 0.02); m.ball(0.36, 0x5e5140, { p: [0, 0.0, 0.42], s: [0.75, 0.28, 1], rough: 0.08, jitter: 0.08 }); m.ball(0.1, 0x7c8a55, { p: [0.18, 0.08, 0.1], s: [1.2, 0.6, 1], rough: 0.1 }); } },
};
