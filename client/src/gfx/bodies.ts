/** Creature bodies: geometry bound to a handful of bones, and the code that animates them. */
import { GEAR, type Tint } from './gear.ts';
import { hash, Mesher, type V3 } from './kit.ts';

export const MAX_BONES = 16;
export interface Bone { parent: number; at: V3; }
/** Animation input, all smoothed by the actor. */
export interface Motion { t: number; phase: number; walk: number; /** 0..1 while attacking, else -1. */ act: number; kind: number; dead: number; seed: number; weapon: string; }
export class Pose {
  r = new Float32Array(MAX_BONES * 3); p = new Float32Array(MAX_BONES * 3); s = new Float32Array(MAX_BONES * 3);
  reset() { this.r.fill(0); this.p.fill(0); this.s.fill(1); }
  rot(b: number, x: number, y = 0, z = 0) { this.r[b * 3] += x; this.r[b * 3 + 1] += y; this.r[b * 3 + 2] += z; }
  move(b: number, x: number, y: number, z = 0) { this.p[b * 3] += x; this.p[b * 3 + 1] += y; this.p[b * 3 + 2] += z; }
  size(b: number, x: number, y = x, z = x) { this.s[b * 3] *= x; this.s[b * 3 + 1] *= y; this.s[b * 3 + 2] *= z; }
}
export interface Body { bones: Bone[]; build(): Mesher; animate(p: Pose, m: Motion): void; height: number; /** Selection ring and shadow size. */ radius: number; cycle: number; }

// Tint slots. Humans: skin, hair, shirt, pants, boots. Monsters: their `colors` list.
export const SLOT = { A: 1, B: 2, C: 3, D: 4, E: 5, HAND: 6, HAND2: 7, OFF: 8, OFF2: 9, HEAD: 10, HEAD2: 11, BODY: 12, BODY2: 13 };
export const VARIANTS = ['sword', 'axe', 'mace', 'dagger', 'bow', 'staff', 'shield', 'book', 'cap', 'helmet', 'horned_helmet', 'hat', 'crown', 'hair1', 'hair2', 'hair3', 'hair4', 'armor', 'robe', 'bare'];
export const bit = (v: string) => { const i = VARIANTS.indexOf(v); return i < 0 ? 0 : i + 1; };
const W = 0xffffff, ease = (x: number) => x * x * (3 - 2 * x), clamp = (v: number) => Math.max(0, Math.min(1, v));

// --- two-legged creatures ----------------------------------------------------------------------------------
interface Build2 { hip: number; shoulder: number; neck: number; wide: number; stance: number; arm: number; }
const biped = (k: Build2): Bone[] => {
  const elbow = k.shoulder - k.arm * 0.47, hand = k.shoulder - k.arm, knee = k.hip * 0.52;
  return [
    { parent: -1, at: [0, 0, 0] }, { parent: 0, at: [0, k.hip, 0] }, { parent: 1, at: [0, k.neck, 0] },
    { parent: 1, at: [k.wide, k.shoulder, 0] }, { parent: 3, at: [k.wide + 0.02, elbow, 0] }, { parent: 1, at: [-k.wide, k.shoulder, 0] }, { parent: 5, at: [-k.wide - 0.02, elbow, 0] },
    { parent: 0, at: [k.stance, k.hip, 0] }, { parent: 7, at: [k.stance, knee, 0] }, { parent: 0, at: [-k.stance, k.hip, 0] }, { parent: 9, at: [-k.stance, knee, 0] },
    { parent: 6, at: [-k.wide - 0.02, hand, 0] }, { parent: 4, at: [k.wide + 0.02, hand, 0] }, { parent: 1, at: [0, k.hip, 0] },
  ];
};
/** Weapons, shields and headgear for any biped. */
function outfit(m: Mesher, k: Build2, headY: number, headScale = 1) {
  const hand: Tint = { c: W, slot: SLOT.HAND }, hand2: Tint = { c: W, slot: SLOT.HAND2 }, off: Tint = { c: W, slot: SLOT.OFF }, off2: Tint = { c: W, slot: SLOT.OFF2 }, head: Tint = { c: W, slot: SLOT.HEAD }, head2: Tint = { c: W, slot: SLOT.HEAD2 };
  const y = k.shoulder - k.arm, x = k.wide + 0.02;
  const put = (name: string, a: Tint, b: Tint, t: { p: V3; r?: V3; s?: number; bone: number }) => { const g = new Mesher(); GEAR[name](g, a, b); m.merge(g, { ...t, variant: bit(name) }); };
  for (const w of ['sword', 'axe', 'mace', 'dagger']) put(w, hand, hand2, { p: [-x, y, 0.03], r: [1.15, w === 'axe' ? -1.57 : 1.57, 0], bone: 11 });
  put('staff', hand, hand2, { p: [-x, y, 0.04], r: [0.12, 0, 0], bone: 11 });
  put('bow', hand, hand2, { p: [x, y, 0.06], r: [0, -1.57, 0], bone: 12 });
  put('shield', off, off2, { p: [x + 0.07, y + 0.12, 0.06], r: [0, 1.2, 0], s: 0.95, bone: 12 });
  put('book', off, off2, { p: [x + 0.04, y + 0.06, 0.1], r: [0.3, 0.6, 0], s: 0.8, bone: 12 });
  for (const h of ['cap', 'helmet', 'horned_helmet', 'hat', 'crown']) put(h, head, head2, { p: [0, headY + (h === 'crown' ? 0.13 : 0.05) * headScale, h === 'hat' ? -0.01 : 0], s: 0.98 * headScale, bone: 2 });
}
function walk2(p: Pose, m: Motion, o: { stride?: number; bounce?: number; arms?: number; hunch?: number } = {}) {
  const w = m.walk, s = Math.sin(m.phase), c = Math.cos(m.phase), st = (o.stride ?? 0.75) * w, idle = Math.sin(m.t * 1.9 + m.seed * 6) * (1 - w);
  p.rot(7, -s * st); p.rot(9, s * st);
  p.rot(8, Math.max(0, c) * st * 1.25); p.rot(10, Math.max(0, -c) * st * 1.25);
  p.move(1, 0, Math.abs(c) * 0.045 * w * (o.bounce ?? 1) + idle * 0.008); p.rot(1, 0.09 * w + (o.hunch ?? 0) + idle * 0.012, s * 0.1 * w, 0);
  const a = (o.arms ?? 0.6) * w;
  p.rot(3, s * a, 0, 0.08 + idle * 0.02); p.rot(5, -s * a * 0.7, 0, -0.08 - idle * 0.02);
  p.rot(4, -0.25 - w * 0.3); p.rot(6, -0.3 - w * 0.2);
  p.rot(2, -0.06 * w - (o.hunch ?? 0) * 0.7, Math.sin(m.t * 0.6 + m.seed * 9) * 0.14 * (1 - w), 0);
  p.rot(13, -Math.abs(s) * 0.05 * w);
}
function fight2(p: Pose, m: Motion) {
  if (m.act < 0) return;
  const a = m.act;
  if (m.kind === 1 && m.weapon === 'bow') { const k = a < 0.55 ? ease(a / 0.55) : 1 - ease((a - 0.55) / 0.45); p.rot(1, 0, -0.5 * k); p.rot(3, -1.5 * k, 0.45 * k); p.rot(4, 0.25 * k); p.rot(5, -1.35 * k, -0.3 * k); p.rot(6, -1.15 * k * (a < 0.55 ? 1 : 0.4)); p.rot(2, 0, 0.45 * k); }
  else if (m.kind === 0) { const wind = ease(clamp(a / 0.32)), hit = ease(clamp((a - 0.32) / 0.2)), back = 1 - ease(clamp((a - 0.55) / 0.45)), k = (-2.35 * wind + 3.1 * hit) * back; p.rot(5, k * 1.05, 0, -0.25 * wind * back); p.rot(6, (-0.7 * wind + 0.6 * hit) * back); p.rot(1, (0.28 * hit - 0.08 * wind) * back, (-0.45 * wind + 0.95 * hit) * back); p.move(1, 0, 0, 0.12 * hit * back); p.rot(9, -0.35 * hit * back); p.rot(7, 0.3 * hit * back); }
  else { const k = a < 0.35 ? ease(a / 0.35) : 1 - ease((a - 0.35) / 0.65); p.rot(5, -2.1 * k, 0, -0.1 * k); p.rot(6, 0.15 * k); p.rot(3, -1.3 * k, 0, 0.35 * k); p.rot(1, -0.14 * k); p.move(0, 0, 0.05 * k); }
}
function fall2(p: Pose, m: Motion, h = 0.12) { if (!m.dead) return; const k = ease(clamp(m.dead)); p.rot(0, -1.5 * k); p.move(0, 0, h * k, -0.2 * k); p.rot(3, 0, 0, 0.9 * k); p.rot(5, 0, 0, -0.7 * k); p.rot(7, 0, 0, 0.18 * k); p.rot(9, 0.1 * k, 0, -0.14 * k); p.rot(2, 0, 0.4 * k); }

const HK: Build2 = { hip: 0.72, shoulder: 1.2, neck: 1.28, wide: 0.27, stance: 0.115, arm: 0.56 };
const human: Body = {
  bones: biped(HK), height: 1.95, radius: 0.42, cycle: 2.1,
  build() {
    const m = new Mesher(), S = SLOT;
    // legs and boots
    for (const [s, up, lo] of [[1, 7, 8], [-1, 9, 10]]) {
      m.capsule(0.105, 0.24, W, { p: [s * 0.115, 0.56, 0], bone: up, slot: S.D, grad: [0.85, 1] });
      m.capsule(0.085, 0.22, W, { p: [s * 0.115, 0.27, 0], bone: lo, slot: S.D, grad: [0.8, 0.95] });
      m.cyl(0.1, 0.088, 0.2, W, { p: [s * 0.115, 0.17, 0], bone: lo, slot: S.E }, 9);
      m.box(0.15, 0.1, 0.27, W, { p: [s * 0.115, 0.05, 0.045], bone: lo, slot: S.E }, 0.03);
      // arms
      const x = s * 0.27, u = s > 0 ? 3 : 5, f = s > 0 ? 4 : 6;
      m.sphere(0.1, W, { p: [x, 1.19, 0], bone: u, slot: S.C });
      m.capsule(0.074, 0.16, W, { p: [x + s * 0.015, 1.07, 0], bone: u, slot: S.C, grad: [0.88, 1] });
      m.capsule(0.062, 0.15, W, { p: [x + s * 0.02, 0.84, 0], bone: f, slot: S.A });
      m.cyl(0.075, 0.07, 0.11, 0xd8d8d8, { p: [x + s * 0.02, 0.8, 0], bone: f, slot: S.E }, 8);
      m.ball(0.078, W, { p: [x + s * 0.02, 0.69, 0.01], bone: f, slot: S.A, smooth: true });
    }
    // torso
    m.lathe([[0, 0], [0.17, 0], [0.19, 0.08], [0.17, 0.2], [0.225, 0.42], [0.2, 0.52], [0.09, 0.57], [0, 0.57]], W, { p: [0, 0.7, 0], s: [1.08, 1, 0.76], bone: 1, slot: S.C, smooth: true, grad: [0.8, 1.05] }, 14);
    m.cyl(0.198, 0.2, 0.075, 0x5a3f2c, { p: [0, 0.79, 0], s: [1.04, 1, 0.78], bone: 1 }, 12); m.box(0.075, 0.07, 0.03, 0xd9ad4a, { p: [0, 0.79, 0.157], bone: 1 }, 0.012);
    m.cyl(0.07, 0.08, 0.12, W, { p: [0, 1.29, 0], bone: 1, slot: S.A }, 9);
    // head
    m.sphere(0.205, W, { p: [0, 1.49, 0], s: [0.95, 1.06, 0.98], bone: 2, slot: S.A });
    m.ball(0.035, W, { p: [0, 1.46, 0.205], bone: 2, slot: S.A, smooth: true });
    for (const s of [-1, 1]) { m.box(0.042, 0.062, 0.02, 0x2a2220, { p: [s * 0.075, 1.505, 0.188], r: [0, s * 0.35, 0], bone: 2 }, 0.008); m.ball(0.04, W, { p: [s * 0.195, 1.48, 0], bone: 2, slot: S.A, smooth: true }); m.box(0.07, 0.018, 0.02, W, { p: [s * 0.078, 1.56, 0.19], r: [0, s * 0.35, s * -0.1], bone: 2, slot: S.B }, 0); }
    // hair
    const hair = (v: string, f: (o: (e: object) => any) => void) => f(e => ({ bone: 2, slot: S.B, variant: bit(v), ...e }));
    const top = (o: (e: object) => any) => { m.add(new Mesher().sphere(0.222, W, { p: [0, 0, 0] }).build(), W, o({ p: [0, 1.535, -0.022], s: [0.99, 0.95, 1], smooth: true })); };
    hair('hair1', o => { top(o); for (let i = 0; i < 6; i++) m.ball(0.075, 0xe8e8e8, o({ p: [-0.14 + i * 0.055, 1.66 - Math.abs(i - 2.5) * 0.018, 0.12], rough: 0.1 })); });
    hair('hair2', o => { top(o); m.capsule(0.085, 0.25, 0xeeeeee, o({ p: [0, 1.33, -0.2], r: [0.15, 0, 0] })); for (const s of [-1, 1]) m.capsule(0.06, 0.14, W, o({ p: [s * 0.18, 1.45, 0.04] })); for (let i = 0; i < 5; i++) m.ball(0.07, 0xe8e8e8, o({ p: [-0.12 + i * 0.06, 1.66, 0.12] })); });
    hair('hair3', o => { top(o); m.lathe([[0.05, 0], [0.13, 0.04], [0.21, 0.2], [0.22, 0.34], [0.2, 0.36]], 0xf0f0f0, o({ p: [0, 1.2, -0.05], s: [1, 1, 0.8], jitter: 0.05 }), 10); });
    hair('hair4', o => { top(o); for (let i = 0; i < 5; i++) m.ball(0.075 - i * 0.007, i % 2 ? 0xdddddd : W, o({ p: [0.14, 1.42 - i * 0.1, 0.1 + i * 0.012], smooth: true })); m.ball(0.1, W, o({ p: [0, 1.68, -0.15], smooth: true })); });
    // armour and robe over the shirt
    const plate = { bone: 1, variant: bit('armor'), slot: S.BODY }, trim = { ...plate, slot: S.BODY2 };
    m.lathe([[0.2, 0], [0.212, 0.1], [0.2, 0.2], [0.252, 0.4], [0.225, 0.5], [0.12, 0.56]], W, { ...plate, p: [0, 0.71, 0], s: [1.07, 1, 0.82], grad: [0.82, 1.08], jitter: 0.02 }, 12);
    m.cyl(0.218, 0.24, 0.09, W, { ...trim, p: [0, 0.76, 0], s: [1.05, 1, 0.84] }, 12); m.box(0.045, 0.4, 0.03, W, { ...trim, p: [0, 1.02, 0.195], r: [-0.08, 0, 0] }, 0.01);
    for (const s of [-1, 1]) { m.ball(0.135, W, { ...plate, bone: s > 0 ? 3 : 5, p: [s * 0.295, 1.225, 0], s: [1.08, 0.72, 1.1] }); m.ring(0.12, 0.018, W, { ...trim, bone: s > 0 ? 3 : 5, p: [s * 0.3, 1.18, 0], r: [1.57, 0, 0] }, 10); for (let i = 0; i < 2; i++) m.box(0.15, 0.2, 0.035, 0xe4e4e4, { ...plate, bone: 13, p: [s * 0.095, 0.63, i ? -0.15 : 0.16], r: [(i ? 1 : -1) * 0.14, 0, 0] }, 0.012); }
    const cloth = { variant: bit('robe'), slot: S.BODY }, hem = { ...cloth, slot: S.BODY2 };
    m.lathe([[0, -0.27], [0.31, -0.29], [0.33, -0.28], [0.26, 0.02], [0.205, 0.2]], W, { ...cloth, bone: 13, p: [0, 0.66, 0], s: [1.03, 1, 0.86], grad: [0.72, 1.05], jitter: 0.03 }, 13);
    m.lathe([[0.2, 0.08], [0.182, 0.2], [0.24, 0.42], [0.215, 0.52], [0.1, 0.58]], W, { ...cloth, bone: 1, p: [0, 0.7, 0], s: [1.08, 1, 0.8], grad: [0.85, 1.05], smooth: true }, 14);
    m.ring(0.325, 0.02, W, { ...hem, bone: 13, p: [0, 0.39, 0], r: [1.57, 0, 0], s: [1.03, 0.86, 1] }, 16);
    m.cyl(0.212, 0.216, 0.06, W, { ...hem, bone: 1, p: [0, 0.83, 0], s: [1.04, 1, 0.8] }, 12); m.box(0.05, 0.42, 0.02, W, { ...hem, bone: 13, p: [0, 0.6, 0.22], r: [-0.2, 0, 0] }, 0); m.box(0.05, 0.36, 0.02, W, { ...hem, bone: 1, p: [0, 1.05, 0.185], r: [0.08, 0, 0] }, 0);
    for (const s of [-1, 1]) { m.sphere(0.112, W, { ...cloth, bone: s > 0 ? 3 : 5, p: [s * 0.27, 1.19, 0] }); m.capsule(0.088, 0.16, W, { ...cloth, bone: s > 0 ? 3 : 5, p: [s * 0.285, 1.07, 0] }); m.cyl(0.08, 0.125, 0.24, W, { ...cloth, bone: s > 0 ? 4 : 6, p: [s * 0.29, 0.86, 0] }, 9); m.cyl(0.128, 0.13, 0.03, W, { ...hem, bone: s > 0 ? 4 : 6, p: [s * 0.29, 0.75, 0] }, 9); }
    outfit(m, HK, 1.5);
    return m;
  },
  animate(p, m) { walk2(p, m); if (m.weapon === 'staff') { p.rot(5, -0.25); p.rot(6, -0.35); p.rot(11, 0.55); } else if (m.weapon) p.rot(6, -0.35); fight2(p, m); fall2(p, m); },
};

const SK: Build2 = { hip: 0.74, shoulder: 1.2, neck: 1.28, wide: 0.23, stance: 0.1, arm: 0.58 };
const skeleton: Body = {
  bones: biped(SK), height: 1.95, radius: 0.4, cycle: 2.0,
  build() {
    const m = new Mesher(), A = SLOT.A, dark = 0x1d1715;
    for (const [s, up, lo, au, al] of [[1, 7, 8, 3, 4], [-1, 9, 10, 5, 6]]) {
      m.capsule(0.036, 0.3, W, { p: [s * 0.1, 0.56, 0], bone: up, slot: A }); m.ball(0.055, W, { p: [s * 0.1, 0.39, 0.01], bone: lo, slot: A }); m.capsule(0.03, 0.26, W, { p: [s * 0.1, 0.22, 0], bone: lo, slot: A }); m.box(0.1, 0.05, 0.24, W, { p: [s * 0.1, 0.03, 0.05], bone: lo, slot: A }, 0.015);
      m.ball(0.06, W, { p: [s * 0.23, 1.2, 0], bone: au, slot: A }); m.capsule(0.03, 0.22, W, { p: [s * 0.24, 1.06, 0], bone: au, slot: A }); m.ball(0.04, W, { p: [s * 0.25, 0.92, 0], bone: al, slot: A }); m.capsule(0.026, 0.2, W, { p: [s * 0.25, 0.78, 0], bone: al, slot: A }); m.ball(0.052, W, { p: [s * 0.25, 0.63, 0.01], bone: al, slot: A });
      for (let i = 0; i < 4; i++) m.ring(0.135 - Math.abs(i - 1.5) * 0.012, 0.018, W, { p: [s * 0.045, 0.98 + i * 0.075, 0.0], r: [1.4, 0, s > 0 ? -1.3 : 1.85], s: [1, 0.85, 1], bone: 1, slot: A }, 8, Math.PI * 0.86);
      m.ball(0.052, dark, { p: [s * 0.075, 1.5, 0.165], s: [1, 1.15, 0.6], bone: 2 }); m.ball(0.02, W, { p: [s * 0.075, 1.5, 0.19], bone: 2, slot: SLOT.B, glow: 3 }, 0);
    }
    m.box(0.26, 0.11, 0.13, W, { p: [0, 0.74, 0], bone: 1, slot: A }, 0.03); for (let i = 0; i < 7; i++) m.box(0.06, 0.05, 0.065, W, { p: [0, 0.83 + i * 0.066, -0.05], bone: 1, slot: A }, 0.015); m.box(0.05, 0.27, 0.025, W, { p: [0, 1.08, 0.125], r: [-0.1, 0, 0], bone: 1, slot: A }, 0.008); m.capsule(0.022, 0.36, W, { p: [0, 1.23, 0.02], r: [0, 0, 1.57], bone: 1, slot: A });
    m.sphere(0.19, W, { p: [0, 1.51, -0.01], s: [0.95, 1, 1.05], bone: 2, slot: A }); m.box(0.19, 0.12, 0.15, W, { p: [0, 1.37, 0.075], bone: 2, slot: A }, 0.03); m.cone(0.024, 0.05, dark, { p: [0, 1.43, 0.172], bone: 2 }, 3); for (let i = 0; i < 5; i++) m.box(0.01, 0.055, 0.02, dark, { p: [-0.06 + i * 0.03, 1.365, 0.145], bone: 2 }, 0);
    m.tri([-0.16, 0.76, 0.09], [0.16, 0.76, 0.09], [0.05, 0.42, 0.12], W, { bone: 13, slot: SLOT.B }); m.tri([-0.16, 0.76, -0.09], [0.16, 0.76, -0.09], [-0.06, 0.38, -0.12], W, { bone: 13, slot: SLOT.B });
    outfit(m, SK, 1.5, 0.95);
    return m;
  },
  animate(p, m) { walk2(p, m, { stride: 0.65, hunch: 0.08 }); if (m.weapon) p.rot(6, -0.3); fight2(p, m); fall2(p, m, 0.08); },
};

const GK: Build2 = { hip: 0.5, shoulder: 0.98, neck: 1.05, wide: 0.27, stance: 0.13, arm: 0.56 };
const goblin: Body = {
  bones: biped(GK), height: 1.65, radius: 0.42, cycle: 1.6,
  build() {
    const m = new Mesher(), { A, B, C } = SLOT;
    for (const [s, up, lo, au, al] of [[1, 7, 8, 3, 4], [-1, 9, 10, 5, 6]]) {
      m.capsule(0.09, 0.16, W, { p: [s * 0.13, 0.4, 0], bone: up, slot: C }); m.capsule(0.065, 0.14, W, { p: [s * 0.13, 0.18, 0], bone: lo, slot: A }); m.box(0.15, 0.08, 0.28, W, { p: [s * 0.13, 0.04, 0.06], bone: lo, slot: C }, 0.025);
      m.capsule(0.066, 0.18, W, { p: [s * 0.28, 0.87, 0], bone: au, slot: A }); m.capsule(0.066, 0.16, W, { p: [s * 0.29, 0.58, 0], bone: al, slot: A }); m.cyl(0.085, 0.075, 0.1, W, { p: [s * 0.29, 0.56, 0], bone: al, slot: C }, 8); m.ball(0.088, W, { p: [s * 0.29, 0.43, 0.01], bone: al, slot: A, smooth: true });
      m.cone(0.085, 0.4, W, { p: [s * 0.36, 1.32, -0.03], r: [0, s * 0.3, -s * 1.25], s: [1, 1, 0.45], bone: 2, slot: A }, 6); m.ball(0.05, 0xf4d35a, { p: [s * 0.095, 1.29, 0.2], bone: 2, glow: 0.9, smooth: true }); m.box(0.022, 0.06, 0.02, 0x1d1715, { p: [s * 0.095, 1.29, 0.245], bone: 2 }, 0); m.box(0.12, 0.035, 0.05, W, { p: [s * 0.095, 1.35, 0.21], r: [0, 0, s * 0.35], bone: 2, slot: A }, 0.01); m.cone(0.022, 0.075, 0xf0e6cc, { p: [s * 0.07, 1.16, 0.2], bone: 2 }, 5);
    }
    m.lathe([[0, 0], [0.2, 0], [0.25, 0.14], [0.22, 0.34], [0.24, 0.48], [0.1, 0.56], [0, 0.56]], W, { p: [0, 0.47, 0], s: [1.05, 1, 0.82], bone: 1, slot: B, jitter: 0.05, grad: [0.75, 1.05] }, 11); m.cyl(0.25, 0.25, 0.08, W, { p: [0, 0.62, 0], s: [1.05, 1, 0.84], bone: 1, slot: C }, 11); m.box(0.12, 0.5, 0.03, W, { p: [0.05, 0.85, 0.2], r: [-0.05, 0, 0.5], bone: 1, slot: C }, 0.01); m.lathe([[0.23, 0.12], [0.3, -0.1], [0, 0]], W, { p: [0, 0.5, 0], bone: 13, slot: C, jitter: 0.08 }, 9);
    m.sphere(0.23, W, { p: [0, 1.26, 0], s: [1.02, 0.95, 0.96], bone: 2, slot: A }); m.cone(0.06, 0.22, W, { p: [0, 1.23, 0.29], r: [1.75, 0, 0], bone: 2, slot: A }, 6); m.box(0.17, 0.02, 0.03, 0x3a201c, { p: [0, 1.135, 0.2], bone: 2 }, 0);
    outfit(m, GK, 1.3, 1.05);
    return m;
  },
  animate(p, m) { walk2(p, m, { stride: 0.95, bounce: 1.6, hunch: 0.16 }); if (m.weapon) p.rot(6, -0.3); fight2(p, m); fall2(p, m); },
};

const TK: Build2 = { hip: 0.62, shoulder: 1.3, neck: 1.32, wide: 0.44, stance: 0.2, arm: 0.86 };
const troll: Body = {
  bones: biped(TK), height: 1.9, radius: 0.6, cycle: 2.4,
  build() {
    const m = new Mesher(), { A, B, C } = SLOT;
    for (const [s, up, lo, au, al] of [[1, 7, 8, 3, 4], [-1, 9, 10, 5, 6]]) {
      m.capsule(0.15, 0.16, W, { p: [s * 0.2, 0.5, 0], bone: up, slot: B }); m.capsule(0.12, 0.14, W, { p: [s * 0.2, 0.22, 0], bone: lo, slot: A }); m.box(0.26, 0.12, 0.38, W, { p: [s * 0.2, 0.06, 0.07], bone: lo, slot: A }, 0.04); for (let i = 0; i < 3; i++) m.ball(0.035, 0xd8ccb0, { p: [s * 0.2 - 0.08 + i * 0.08, 0.05, 0.26], bone: lo }, 0);
      m.ball(0.19, W, { p: [s * 0.44, 1.3, 0], bone: au, slot: A, smooth: true }); m.capsule(0.13, 0.24, W, { p: [s * 0.46, 1.1, 0], bone: au, slot: A }); m.capsule(0.13, 0.22, W, { p: [s * 0.46, 0.7, 0], bone: al, slot: A }); m.ball(0.17, W, { p: [s * 0.46, 0.44, 0.02], bone: al, slot: A, smooth: true }); m.cyl(0.15, 0.14, 0.13, W, { p: [s * 0.46, 0.6, 0], bone: al, slot: C }, 9);
      m.cone(0.04, 0.17, 0xf0e6cc, { p: [s * 0.1, 1.42, 0.38], r: [-0.25, 0, -s * 0.15], bone: 2 }, 6); m.ball(0.034, 0xffd25a, { p: [s * 0.085, 1.57, 0.35], bone: 2, glow: 1.4 }); m.cone(0.07, 0.2, W, { p: [s * 0.25, 1.56, 0.12], r: [0, 0, -s * 1.35], bone: 2, slot: A }, 5);
    }
    m.lathe([[0, 0], [0.3, 0], [0.4, 0.2], [0.42, 0.45], [0.5, 0.66], [0.32, 0.84], [0, 0.86]], W, { p: [0, 0.55, 0], s: [1, 1, 0.8], bone: 1, slot: A, smooth: true, grad: [0.78, 1.08] }, 14); m.lathe([[0.36, 0.12], [0.4, 0], [0.42, -0.26], [0, 0]], W, { p: [0, 0.68, 0], s: [1, 1, 0.86], bone: 13, slot: B, jitter: 0.1 }, 10); m.cyl(0.4, 0.4, 0.09, W, { p: [0, 0.8, 0], s: [1, 1, 0.84], bone: 1, slot: C }, 12); for (let i = 0; i < 5; i++) m.ball(0.075, W, { p: [(hash(i) - 0.5) * 0.55, 1.05 + hash(i, 2) * 0.35, -0.32], s: [1.2, 1, 0.4], bone: 1, slot: C });
    m.ball(0.235, W, { p: [0, 1.52, 0.17], s: [1, 0.92, 1], bone: 2, slot: A, smooth: true }); m.box(0.34, 0.14, 0.2, W, { p: [0, 1.41, 0.27], bone: 2, slot: A }, 0.05); m.box(0.32, 0.055, 0.1, W, { p: [0, 1.615, 0.34], bone: 2, slot: A }, 0.02); m.ball(0.06, W, { p: [0, 1.51, 0.41], bone: 2, slot: A, smooth: true }); for (let i = 0; i < 6; i++) m.cone(0.05, 0.22, W, { p: [0, 1.72 - i * 0.05, 0.14 - i * 0.07], r: [-0.4 - i * 0.18, 0, 0], bone: 2, slot: B }, 5);
    outfit(m, TK, 1.55, 1.1);
    return m;
  },
  animate(p, m) { walk2(p, m, { stride: 0.6, arms: 0.45, hunch: 0.18, bounce: 1.5 }); fight2(p, m); fall2(p, m, 0.25); },
};

const LK: Build2 = { hip: 0.58, shoulder: 1.3, neck: 1.42, wide: 0.52, stance: 0.24, arm: 0.92 };
const golem: Body = {
  bones: biped(LK), height: 1.95, radius: 0.68, cycle: 2.6,
  build() {
    const m = new Mesher(), { A, B } = SLOT, rk = (r: number, p: V3, bone: number, s: V3 = [1, 1, 1], k = 0) => m.ball(r, k % 2 ? 0xdedede : W, { p, s, bone, slot: A, rough: 0.09, seed: k * 3 + bone, jitter: 0.08, grad: [0.75, 1.1] }, 1);
    for (const [s, up, lo, au, al] of [[1, 7, 8, 3, 4], [-1, 9, 10, 5, 6]]) { rk(0.19, [s * 0.24, 0.48, 0], up, [1, 1.2, 1], 1); rk(0.21, [s * 0.24, 0.2, 0.03], lo, [1.05, 0.95, 1.25], 2); rk(0.26, [s * 0.56, 1.34, 0], au, [1.1, 0.95, 1], 3); rk(0.17, [s * 0.55, 1.05, 0], au, [1, 1.3, 1], 4); rk(0.21, [s * 0.55, 0.72, 0.02], al, [1, 1.25, 1.05], 5); rk(0.24, [s * 0.55, 0.42, 0.04], al, [1.1, 0.95, 1.1], 6); m.ball(0.05, W, { p: [s * 0.095, 1.62, 0.22], bone: 2, slot: B, glow: 3.5 }, 0); m.ball(0.09, W, { p: [s * 0.55, 0.9, 0.04], bone: al, slot: B, glow: 2.2 }, 0); }
    rk(0.4, [0, 0.82, 0], 1, [1, 0.85, 0.85], 7); rk(0.52, [0, 1.2, -0.02], 1, [1.08, 0.82, 0.8], 8); m.ball(0.13, W, { p: [0, 1.17, 0.36], bone: 1, slot: B, glow: 3 }, 0); for (let i = 0; i < 5; i++) { const a = i * 1.256; m.box(0.028, 0.2, 0.03, W, { p: [Math.cos(a) * 0.2, 1.17 + Math.sin(a) * 0.2, 0.37], r: [0, 0, a - 1.57], bone: 1, slot: B, glow: 2.2 }, 0); } rk(0.24, [0, 1.6, 0.05], 2, [1.1, 0.85, 1], 9); m.ball(0.22, 0x7c8a55, { p: [-0.3, 1.52, -0.12], s: [1.2, 0.4, 1], bone: 1, rough: 0.1, jitter: 0.1 });
    return m;
  },
  animate(p, m) { walk2(p, m, { stride: 0.5, arms: 0.4, bounce: 1.4 }); fight2(p, m); if (m.dead) { const k = ease(clamp(m.dead)); p.move(1, 0, -0.55 * k); p.move(2, 0.2 * k, -0.45 * k, 0.4 * k); p.move(3, 0.2 * k, -0.6 * k); p.move(5, -0.25 * k, -0.6 * k, 0.2 * k); p.rot(1, 0.5 * k, 0.3 * k); p.rot(7, 0, 0, 0.7 * k); p.rot(9, 0, 0, -0.7 * k); } },
};

const WK: Build2 = { hip: 0.75, shoulder: 1.22, neck: 1.3, wide: 0.24, stance: 0.1, arm: 0.66 };
const wraith: Body = {
  bones: biped(WK), height: 2.0, radius: 0.45, cycle: 2,
  build() {
    const m = new Mesher(), { A, B } = SLOT;
    m.lathe([[0, 0.62], [0.13, 0.6], [0.26, 0.42], [0.2, 0.15], [0.24, -0.1], [0.32, -0.45], [0.26, -0.44], [0, -0.1]], W, { p: [0, 0.72, 0], s: [1, 1, 0.8], bone: 1, slot: A, grad: [0.45, 1.05], jitter: 0.04 }, 12); for (let i = 0; i < 9; i++) { const a = i * 0.7; m.cone(0.09, 0.4 + hash(i) * 0.25, W, { p: [Math.cos(a) * 0.24, 0.22, Math.sin(a) * 0.19], r: [Math.PI, 0, 0], bone: 13, slot: A, grad: [0.35, 0.6] }, 4); }
    m.lathe([[0, 0.33], [0.08, 0.31], [0.21, 0.16], [0.23, 0], [0.16, -0.14], [0.13, -0.1], [0.17, 0.02], [0.14, 0.14], [0, 0.2]], W, { p: [0, 1.46, -0.02], bone: 2, slot: A, jitter: 0.03 }, 11); m.ball(0.15, 0x0c1012, { p: [0, 1.48, 0.06], bone: 2, smooth: true });
    for (const s of [-1, 1]) { const au = s > 0 ? 3 : 5, al = s > 0 ? 4 : 6; m.ball(0.03, W, { p: [s * 0.06, 1.51, 0.195], s: [1.4, 0.8, 0.6], bone: 2, slot: B, glow: 5 }, 0); m.capsule(0.08, 0.2, W, { p: [s * 0.25, 1.1, 0], bone: au, slot: A }); m.cone(0.13, 0.4, W, { p: [s * 0.26, 0.78, 0], bone: al, slot: A, grad: [0.55, 1] }, 8); for (let i = 0; i < 4; i++) m.capsule(0.013, 0.11, W, { p: [s * 0.26 - 0.045 + i * 0.03, 0.54, 0.01], bone: al, slot: B, glow: 0.8 }); }
    return m;
  },
  animate(p, m) { const f = Math.sin(m.t * 2 + m.seed * 6); p.move(0, 0, 0.18 + f * 0.06); p.rot(1, 0.12 + 0.22 * m.walk, Math.sin(m.t * 1.1) * 0.06); p.rot(3, -0.75 + f * 0.1, 0, 0.12); p.rot(5, -0.75 - f * 0.1, 0, -0.12); p.rot(4, -0.5); p.rot(6, -0.5); p.rot(13, 0.25 * m.walk, 0, f * 0.05); fight2(p, m); if (m.dead) { const k = clamp(m.dead); p.move(0, 0, -0.4 * k); p.size(0, 1 + 0.25 * k, Math.max(0.12, 1 - k * 0.88), 1 + 0.25 * k); } },
};

// --- four-legged creatures ------------------------------------------------------------------------------------
interface Build4 { h: number; len: number; r: number; leg: number; head: V3; hr: number; snout: number; }
/** 0 root, 1 body, 2 head, 3 tail, 4..7 upper legs (FL FR BL BR), 8..11 lower legs. */
const quad = (k: Build4): Bone[] => {
  const z = k.len * 0.36, x = k.r * 0.62, kn = k.h * 0.48;
  return [{ parent: -1, at: [0, 0, 0] }, { parent: 0, at: [0, k.h, 0] }, { parent: 1, at: [0, k.head[1] - k.hr * 0.6, k.head[2] - k.hr] }, { parent: 1, at: [0, k.h + k.r * 0.4, -k.len * 0.5] },
    ...[[x, z], [-x, z], [x, -z], [-x, -z]].map(([a, b]): Bone => ({ parent: 0, at: [a, k.h, b] })), ...[[x, z], [-x, z], [x, -z], [-x, -z]].map(([a, b], i): Bone => ({ parent: 4 + i, at: [a, kn, b] }))];
};
const legs4 = (m: Mesher, k: Build4, slot: number, foot: number) => { const z = k.len * 0.36, x = k.r * 0.62; [[x, z], [-x, z], [x, -z], [-x, -z]].forEach(([a, b], i) => { m.capsule(k.leg * 1.35, k.h * 0.32, W, { p: [a, k.h * 0.72, b], bone: 4 + i, slot }); m.capsule(k.leg * 0.8, k.h * 0.34, W, { p: [a, k.h * 0.27, b], bone: 8 + i, slot, grad: [0.75, 0.95] }); m.box(k.leg * 2, k.leg * 1.1, k.leg * 2.7, foot, { p: [a, k.leg * 0.55, b + k.leg * 0.5], bone: 8 + i }, k.leg * 0.3); }); };
const walk4 = (p: Pose, m: Motion, o: { stride?: number; tail?: number } = {}) => {
  const w = m.walk, st = (o.stride ?? 0.7) * w;
  [[4, 8, 0], [7, 11, 0.35], [5, 9, Math.PI], [6, 10, Math.PI + 0.35]].forEach(([u, l, f]) => { const s = Math.sin(m.phase + f), c = Math.cos(m.phase + f); p.rot(u, -s * st); p.rot(l, Math.max(0, c) * st * 1.1); });
  const idle = Math.sin(m.t * 2 + m.seed * 6);
  p.move(1, 0, Math.abs(Math.sin(m.phase)) * 0.045 * w); p.rot(1, Math.sin(m.phase * 2) * 0.025 * w); p.size(1, 1 + idle * 0.008 * (1 - w));
  p.rot(2, 0.06 * Math.sin(m.phase * 2) * w + idle * 0.03, Math.sin(m.t * 0.7 + m.seed * 9) * 0.25 * (1 - w)); p.rot(3, Math.sin(m.t * 1.4 + m.seed) * 0.05, Math.sin(m.t * (o.tail ?? 3) + m.phase) * 0.28);
  if (m.act >= 0) { const a = m.act, k = a < 0.4 ? ease(a / 0.4) : 1 - ease((a - 0.4) / 0.6); p.move(1, 0, 0.09 * k, 0.22 * k); p.rot(1, -0.18 * k); p.rot(2, a < 0.4 ? -0.5 * k : 0.45 * k); p.rot(4, -0.6 * k); p.rot(5, -0.4 * k); }
  if (m.dead) { const k = ease(clamp(m.dead)); p.rot(0, 0, 0, 1.45 * k); p.move(0, 0, 0.14 * k); for (let i = 4; i < 8; i++) p.rot(i, i < 6 ? -0.4 * k : 0.4 * k); p.rot(2, 0.35 * k); }
};
const four = (k: Build4, o: { height: number; radius: number; cycle: number; stride?: number; tail?: number }, extra: (m: Mesher, k: Build4) => void, foot = 0x2e2622): Body => ({
  bones: quad(k), height: o.height, radius: o.radius, cycle: o.cycle, build() { const m = new Mesher(); legs4(m, k, SLOT.A, foot); extra(m, k); return m; }, animate(p, m) { walk4(p, m, o); },
});
const eyes = (m: Mesher, k: Build4, size: number, c = 0x1a1412, glow = 0) => { for (const s of [-1, 1]) m.ball(size, c, { p: [s * k.hr * 0.58, k.head[1] + k.hr * 0.28, k.head[2] + k.hr * 0.68], bone: 2, glow, smooth: true }); };
const muzzle = (m: Mesher, k: Build4, w: number, slot: number) => { const [, y, z] = k.head; m.box(w, w * 0.8, k.snout, W, { p: [0, y - k.hr * 0.22, z + k.hr * 0.6 + k.snout * 0.4], bone: 2, slot }, w * 0.25); m.ball(w * 0.24, 0x1a1412, { p: [0, y - k.hr * 0.02, z + k.hr * 0.6 + k.snout * 0.88], bone: 2 }); };

const rat = four({ h: 0.24, len: 0.72, r: 0.2, leg: 0.036, head: [0, 0.34, 0.5], hr: 0.15, snout: 0.16 }, { height: 0.85, radius: 0.38, cycle: 0.9, stride: 0.9 }, (m, k) => {
  const { A, B } = SLOT; m.sphere(k.r, W, { p: [0, 0.32, -0.08], s: [1, 0.95, 1.75], bone: 1, slot: A, grad: [0.72, 1.05] }); m.sphere(k.hr, W, { p: k.head, s: [0.92, 0.88, 1.15], bone: 2, slot: A }); m.cone(0.085, 0.2, W, { p: [0, 0.31, 0.68], r: [1.57, 0, 0], bone: 2, slot: A }, 7); m.ball(0.03, W, { p: [0, 0.31, 0.785], bone: 2, slot: B }); eyes(m, k, 0.026, 0x7a1a16, 0.6);
  for (const s of [-1, 1]) { m.cyl(0.085, 0.075, 0.025, W, { p: [s * 0.12, 0.47, 0.44], r: [1.3, 0, s * -0.5], bone: 2, slot: B }, 9); m.box(0.02, 0.05, 0.015, 0xf4ecd8, { p: [s * 0.013, 0.255, 0.74], bone: 2 }, 0); for (let i = 0; i < 2; i++) m.box(0.16, 0.005, 0.005, 0xe8e0d0, { p: [s * 0.12, 0.3 + i * 0.025, 0.7], r: [0, s * -0.3, s * (0.1 + i * 0.15)], bone: 2 }, 0); }
  for (let i = 0; i < 8; i++) m.ball(0.04 - i * 0.0035, W, { p: [Math.sin(i * 0.6) * 0.05, 0.3 - i * 0.022, -0.44 - i * 0.075], bone: 3, slot: B });
}, 0xc08f88);
const wolf = four({ h: 0.56, len: 1.0, r: 0.23, leg: 0.055, head: [0, 0.94, 0.68], hr: 0.18, snout: 0.26 }, { height: 1.3, radius: 0.5, cycle: 1.7, stride: 0.75 }, (m, k) => {
  const { A, B } = SLOT; m.capsule(0.21, 0.55, W, { p: [0, 0.72, -0.12], r: [1.57, 0, 0], bone: 1, slot: A, smooth: false, jitter: 0.05, grad: [0.75, 1.05] }); m.ball(0.29, W, { p: [0, 0.76, 0.25], s: [0.95, 1, 0.95], bone: 1, slot: A, rough: 0.09, jitter: 0.07, grad: [0.75, 1.08] }, 2); m.ball(0.2, W, { p: [0, 0.65, 0.4], s: [0.9, 1.1, 0.7], bone: 1, slot: B, rough: 0.1, jitter: 0.05 }); m.cyl(0.13, 0.2, 0.36, W, { p: [0, 0.88, 0.48], r: [0.75, 0, 0], bone: 2, slot: A, jitter: 0.06 }, 8);
  m.ball(k.hr, W, { p: k.head, s: [0.98, 0.9, 1.02], bone: 2, slot: A, jitter: 0.04 }, 2); muzzle(m, k, 0.14, B); eyes(m, k, 0.028, 0xf0b840, 1.1); for (const s of [-1, 1]) { m.cone(0.07, 0.19, W, { p: [s * 0.1, 1.13, 0.62], r: [-0.12, 0, -s * 0.14], s: [1, 1, 0.55], bone: 2, slot: A }, 4); m.cone(0.1, 0.18, W, { p: [s * 0.14, 0.88, 0.62], r: [2.6, 0, s * 0.5], bone: 2, slot: B }, 5); }
  m.capsule(0.085, 0.36, W, { p: [0, 0.62, -0.72], r: [-0.65, 0, 0], bone: 3, slot: A, smooth: false, jitter: 0.07 }); m.ball(0.09, W, { p: [0, 0.44, -0.86], bone: 3, slot: B, rough: 0.12 });
});
const bear = four({ h: 0.58, len: 1.15, r: 0.38, leg: 0.115, head: [0, 0.95, 0.82], hr: 0.24, snout: 0.22 }, { height: 1.5, radius: 0.68, cycle: 1.8, stride: 0.55, tail: 1 }, (m, k) => {
  const { A, B } = SLOT; m.ball(0.46, W, { p: [0, 0.82, -0.28], s: [0.95, 0.92, 1.1], bone: 1, slot: A, rough: 0.04, jitter: 0.06, grad: [0.72, 1.05] }, 2); m.ball(0.47, W, { p: [0, 0.89, 0.26], s: [0.95, 0.98, 1], bone: 1, slot: A, rough: 0.04, jitter: 0.06, grad: [0.72, 1.08] }, 2); m.ball(0.28, W, { p: [0, 0.9, 0.62], bone: 2, slot: A, jitter: 0.05 }, 2); m.ball(k.hr, W, { p: k.head, bone: 2, slot: A, jitter: 0.05 }, 2); muzzle(m, k, 0.2, B); eyes(m, k, 0.028); for (const s of [-1, 1]) { m.ball(0.085, W, { p: [s * 0.17, 1.15, 0.76], s: [1, 1, 0.6], bone: 2, slot: A }); m.ball(0.05, W, { p: [s * 0.17, 1.15, 0.8], s: [1, 1, 0.5], bone: 2, slot: B }); } m.ball(0.08, W, { p: [0, 0.88, -0.76], bone: 3, slot: A });
});
const boar = four({ h: 0.42, len: 0.92, r: 0.29, leg: 0.052, head: [0, 0.62, 0.66], hr: 0.21, snout: 0.26 }, { height: 1.15, radius: 0.5, cycle: 1.2 }, (m, k) => {
  const { A, B } = SLOT; m.ball(0.36, W, { p: [0, 0.6, 0.1], s: [0.86, 0.95, 1.2], bone: 1, slot: A, rough: 0.05, jitter: 0.08, grad: [0.72, 1.05] }, 2); m.ball(0.3, W, { p: [0, 0.55, -0.32], s: [0.9, 0.92, 1], bone: 1, slot: A, rough: 0.05, jitter: 0.08, grad: [0.72, 1.05] }, 2); m.ball(k.hr, W, { p: k.head, s: [0.9, 0.95, 1.15], bone: 2, slot: A, jitter: 0.06 }, 2); m.cyl(0.085, 0.13, 0.26, W, { p: [0, 0.55, 0.95], r: [1.57, 0, 0], bone: 2, slot: A }, 8); m.cyl(0.09, 0.09, 0.03, 0xc08f88, { p: [0, 0.55, 1.09], r: [1.57, 0, 0], bone: 2 }, 9); eyes(m, k, 0.025);
  for (const s of [-1, 1]) { m.cone(0.03, 0.17, W, { p: [s * 0.11, 0.57, 1.0], r: [0.2, 0, -s * 0.45], bone: 2, slot: B }, 5); m.cone(0.07, 0.17, W, { p: [s * 0.15, 0.82, 0.6], r: [-0.4, 0, -s * 0.5], bone: 2, slot: A }, 4); } for (let i = 0; i < 9; i++) m.cone(0.04, 0.2, 0x8a8a8a, { p: [0, 0.94 - Math.abs(i - 3) * 0.022, 0.5 - i * 0.12], r: [-0.45, 0, 0], bone: 1, slot: A }, 4); m.capsule(0.018, 0.16, W, { p: [0, 0.6, -0.66], r: [0.7, 0, 0], bone: 3, slot: A });
});
const deer = four({ h: 0.76, len: 0.95, r: 0.2, leg: 0.036, head: [0, 1.38, 0.62], hr: 0.13, snout: 0.2 }, { height: 1.95, radius: 0.48, cycle: 1.9 }, (m, k) => {
  const { A, B } = SLOT; m.capsule(0.22, 0.5, W, { p: [0, 0.92, -0.02], r: [1.57, 0, 0], bone: 1, slot: A, grad: [0.75, 1.05] }); m.sphere(0.17, W, { p: [0, 0.8, 0.05], s: [0.9, 0.7, 1.7], bone: 1, slot: B }); m.cyl(0.085, 0.15, 0.56, W, { p: [0, 1.15, 0.45], r: [0.42, 0, 0], bone: 2, slot: A }, 9); m.sphere(k.hr, W, { p: k.head, s: [0.9, 0.95, 1.1], bone: 2, slot: A }); muzzle(m, k, 0.1, B); eyes(m, k, 0.026);
  for (const s of [-1, 1]) { m.cone(0.05, 0.19, W, { p: [s * 0.16, 1.46, 0.56], r: [0, 0, -s * 1.1], s: [1, 1, 0.5], bone: 2, slot: A }, 5); const c = 0xcdb894; m.cyl(0.016, 0.026, 0.3, c, { p: [s * 0.12, 1.62, 0.55], r: [-0.25, 0, -s * 0.45], bone: 2 }, 5); m.cyl(0.012, 0.018, 0.26, c, { p: [s * 0.22, 1.84, 0.55], r: [0.35, 0, -s * 0.1], bone: 2 }, 5); m.cyl(0.01, 0.015, 0.16, c, { p: [s * 0.15, 1.74, 0.63], r: [0.7, 0, 0], bone: 2 }, 4); } for (let i = 0; i < 7; i++) m.ball(0.026, W, { p: [(i % 2 ? 1 : -1) * 0.17, 1.02 + hash(i) * 0.06, -0.25 + i * 0.08], bone: 1, slot: B }, 0); m.ball(0.07, W, { p: [0, 1.0, -0.5], s: [0.8, 1.3, 0.8], bone: 3, slot: B });
});

// --- crawlers, fliers and the rest ------------------------------------------------------------------------------
/** 0 root, 1 body, 2 abdomen or tail, 3 head, 4..11 legs. */
const legBones = (y: number, r: number): Bone[] => Array.from({ length: 8 }, (_, i): Bone => { const s = i < 4 ? 1 : -1, a = -0.75 + (i % 4) * 0.5; return { parent: 1, at: [s * Math.cos(a) * r, y, Math.sin(a) * -r] }; });
const crawl = (p: Pose, m: Motion) => { for (let i = 0; i < 8; i++) { const f = m.phase + (i % 2 ? Math.PI : 0) + (i > 3 ? Math.PI : 0), s = i < 4 ? 1 : -1; p.rot(4 + i, 0, Math.sin(f) * 0.38 * m.walk, s * Math.max(0, Math.cos(f)) * 0.4 * m.walk + Math.sin(m.t * 2.3 + i) * 0.03); } p.move(1, 0, Math.sin(m.t * 2 + m.seed * 5) * 0.015); if (m.dead) { const k = ease(clamp(m.dead)); p.rot(0, 0, 0, Math.PI * k); p.move(0, 0, 0.62 * k); for (let i = 0; i < 8; i++) p.rot(4 + i, 0, 0, (i < 4 ? -1 : 1) * 0.75 * k); } };
const crawlerLegs = (m: Mesher, y: number, r: number, reach: number, t: number, slot: number) => {
  for (let i = 0; i < 8; i++) {
    const s = i < 4 ? 1 : -1, a = -0.75 + (i % 4) * 0.5, c = Math.cos(a) * s, d = -Math.sin(a), knee = r + reach * 0.42;
    const at = (q: number, h: number): V3 => [c * q, h, d * q];
    m.merge(limb(at(r * 0.9, y), at(knee, y + 0.3 * reach), t, t * 0.75, W, slot), { bone: 4 + i });
    m.merge(limb(at(knee, y + 0.3 * reach), at(r + reach, 0.02), t * 0.75, t * 0.35, 0xd0d0d0, slot), { bone: 4 + i });
  }
};
const spider: Body = {
  bones: [{ parent: -1, at: [0, 0, 0] }, { parent: 0, at: [0, 0.34, 0] }, { parent: 1, at: [0, 0.38, -0.16] }, { parent: 1, at: [0, 0.34, 0.2] }, ...legBones(0.34, 0.17)], height: 0.95, radius: 0.55, cycle: 0.9,
  build() { const m = new Mesher(), { A, B } = SLOT; m.ball(0.2, W, { p: [0, 0.35, 0.04], s: [1, 0.75, 1.1], bone: 1, slot: A, jitter: 0.05 }, 2); m.ball(0.31, W, { p: [0, 0.46, -0.42], s: [0.95, 0.88, 1.12], bone: 2, slot: A, jitter: 0.06, grad: [0.7, 1.05], rough: 0.03 }, 2); for (let i = 0; i < 3; i++) m.ball(0.09 - i * 0.02, W, { p: [0, 0.72 - i * 0.045, -0.32 - i * 0.16], s: [1.3, 0.4, 0.9], bone: 2, slot: B }); m.ball(0.13, W, { p: [0, 0.34, 0.24], bone: 3, slot: A }, 2); for (const s of [-1, 1]) { m.cone(0.03, 0.14, 0x1a1412, { p: [s * 0.05, 0.25, 0.33], r: [2.9, 0, 0], bone: 3 }, 5); m.ball(0.03, W, { p: [s * 0.05, 0.39, 0.34], bone: 3, slot: B, glow: 2 }, 0); m.ball(0.02, W, { p: [s * 0.095, 0.41, 0.3], bone: 3, slot: B, glow: 2 }, 0); } crawlerLegs(m, 0.34, 0.15, 0.58, 0.035, A); return m; },
  animate(p, m) { crawl(p, m); p.rot(2, Math.sin(m.t * 1.7) * 0.05); if (m.act >= 0) { const k = Math.sin(m.act * Math.PI); p.rot(1, -0.45 * k); p.move(1, 0, 0.1 * k, 0.2 * k); p.rot(4, 0, 0, 0.8 * k); p.rot(8, 0, 0, -0.8 * k); } },
};
const scorpion: Body = {
  bones: [{ parent: -1, at: [0, 0, 0] }, { parent: 0, at: [0, 0.26, 0] }, { parent: 1, at: [0, 0.3, -0.4] }, { parent: 1, at: [0, 0.26, 0.25] }, ...legBones(0.26, 0.17), { parent: 1, at: [0.16, 0.26, 0.3] }, { parent: 1, at: [-0.16, 0.26, 0.3] }], height: 1.15, radius: 0.55, cycle: 0.9,
  build() { const m = new Mesher(), { A, B } = SLOT; for (let i = 0; i < 5; i++) m.box(0.42 - i * 0.045, 0.17 - i * 0.01, 0.17, i % 2 ? 0xe0e0e0 : W, { p: [0, 0.28, 0.28 - i * 0.16], bone: 1, slot: A }, 0.05); const pts: V3[] = [[0, 0.3, -0.46], [0, 0.42, -0.62], [0, 0.6, -0.68], [0, 0.78, -0.6], [0, 0.9, -0.44]]; pts.forEach((q, i) => m.ball(0.095 - i * 0.009, i % 2 ? 0xe0e0e0 : W, { p: q, bone: 2, slot: A })); m.cone(0.055, 0.2, W, { p: [0, 0.88, -0.27], r: [1.9, 0, 0], bone: 2, slot: B }, 6); for (const s of [-1, 1]) { const b = s > 0 ? 12 : 13; m.capsule(0.045, 0.2, W, { p: [s * 0.26, 0.26, 0.4], r: [1.2, 0, -s * 0.7], bone: b, slot: A }); m.ball(0.12, W, { p: [s * 0.34, 0.28, 0.58], s: [0.85, 0.7, 1.2], bone: b, slot: A }, 2); for (const q of [-1, 1]) m.cone(0.04, 0.2, W, { p: [s * 0.34 + q * 0.05, 0.28, 0.76], r: [1.57, 0, q * 0.2], bone: b, slot: B }, 5); m.ball(0.022, 0x1a1412, { p: [s * 0.07, 0.38, 0.36], bone: 1 }); } crawlerLegs(m, 0.26, 0.16, 0.42, 0.032, A); return m; },
  animate(p, m) { crawl(p, m); p.rot(2, Math.sin(m.t * 1.9 + m.seed) * 0.07); p.rot(12, 0, Math.sin(m.t * 1.3) * 0.12); p.rot(13, 0, -Math.sin(m.t * 1.3) * 0.12); if (m.act >= 0) { const k = m.act < 0.4 ? ease(m.act / 0.4) : 1 - ease((m.act - 0.4) / 0.6); p.rot(2, m.act < 0.25 ? -0.3 : 0.9 * k); p.move(1, 0, 0, 0.14 * k); } },
};
const bat: Body = {
  bones: [{ parent: -1, at: [0, 0, 0] }, { parent: 0, at: [0, 1.05, 0] }, { parent: 1, at: [0.1, 1.1, 0] }, { parent: 2, at: [0.46, 1.1, 0] }, { parent: 1, at: [-0.1, 1.1, 0] }, { parent: 4, at: [-0.46, 1.1, 0] }], height: 1.55, radius: 0.36, cycle: 1.5,
  build() { const m = new Mesher(), { A, B } = SLOT; m.ball(0.15, W, { p: [0, 1.04, 0], s: [0.95, 1.2, 0.95], bone: 1, slot: A, jitter: 0.06 }, 2); m.ball(0.13, W, { p: [0, 1.25, 0.05], bone: 1, slot: A }, 2); for (const s of [-1, 1]) { const w1 = s > 0 ? 2 : 4, w2 = s > 0 ? 3 : 5, X = (v: number) => s * v; m.cone(0.05, 0.18, W, { p: [X(0.075), 1.41, 0.03], r: [0, 0, -s * 0.2], bone: 1, slot: A }, 4); m.ball(0.024, 0xf0483a, { p: [X(0.05), 1.27, 0.165], bone: 1, glow: 2.4 }, 0); m.box(0.018, 0.045, 0.012, 0xf4ecd8, { p: [X(0.028), 1.17, 0.165], bone: 1 }, 0); m.tri([X(0.08), 1.18, 0], [X(0.46), 1.32, 0], [X(0.42), 0.82, 0], W, { bone: w1, slot: B }); m.tri([X(0.08), 1.18, 0], [X(0.42), 0.82, 0], [X(0.08), 0.9, 0], 0xd8d8d8, { bone: w1, slot: B }); m.tri([X(0.46), 1.32, 0], [X(0.92), 1.12, 0], [X(0.7), 0.78, 0], W, { bone: w2, slot: B }); m.tri([X(0.46), 1.32, 0], [X(0.7), 0.78, 0], [X(0.42), 0.82, 0], 0xd8d8d8, { bone: w2, slot: B }); m.capsule(0.016, 0.38, W, { p: [X(0.28), 1.25, 0], r: [0, 0, s * -1.2], bone: w1, slot: A }); m.capsule(0.012, 0.46, W, { p: [X(0.69), 1.22, 0], r: [0, 0, s * 1.16], bone: w2, slot: A }); } return m; },
  animate(p, m) { const f = Math.sin(m.t * 13 + m.seed * 7), g = Math.sin(m.t * 13 + m.seed * 7 - 0.8); if (m.dead) { const k = ease(clamp(m.dead)); p.move(0, 0, -0.95 * k); p.rot(1, 1.4 * k); p.rot(2, 0, 0, -0.2 * k); p.rot(4, 0, 0, 0.2 * k); return; } p.move(1, 0, -f * 0.06 + Math.sin(m.t * 2 + m.seed) * 0.06); p.rot(2, 0, 0, f * 0.65); p.rot(4, 0, 0, -f * 0.65); p.rot(3, 0, 0, g * 0.5); p.rot(5, 0, 0, -g * 0.5); p.rot(1, 0.25 + m.walk * 0.25); if (m.act >= 0) { const k = Math.sin(m.act * Math.PI); p.move(1, 0, -0.35 * k, 0.4 * k); } },
};
const slime: Body = {
  bones: [{ parent: -1, at: [0, 0, 0] }, { parent: 0, at: [0, 0, 0] }, { parent: 1, at: [0, 0.35, 0] }], height: 0.95, radius: 0.48, cycle: 1.0,
  build() { const m = new Mesher(), { A, B } = SLOT; m.lathe([[0, 0.66], [0.17, 0.63], [0.33, 0.49], [0.43, 0.27], [0.47, 0.1], [0.44, 0], [0, 0]], W, { bone: 1, slot: A, smooth: true, glow: 0.35, grad: [0.62, 1.15] }, 16); m.ball(0.16, W, { p: [0.05, 0.5, 0.05], s: [1.2, 0.8, 1], bone: 2, slot: B, smooth: true, glow: 0.5 }); for (const s of [-1, 1]) { m.ball(0.065, 0xf7faec, { p: [s * 0.13, 0.4, 0.335], s: [1, 1.2, 0.6], bone: 1, smooth: true }); m.ball(0.034, 0x1c2612, { p: [s * 0.13, 0.39, 0.375], bone: 1, smooth: true }); } for (let i = 0; i < 5; i++) m.ball(0.05 + hash(i) * 0.04, W, { p: [Math.cos(i * 1.3) * 0.36, 0.13 + hash(i, 2) * 0.25, Math.sin(i * 1.3) * 0.36], bone: 1, slot: B, smooth: true, glow: 0.5 }); return m; },
  animate(p, m) { const h = Math.abs(Math.sin(m.phase * 0.5)) * m.walk, w = Math.sin(m.t * 2.6 + m.seed * 5) * 0.05, a = m.act >= 0 ? Math.sin(m.act * Math.PI) : 0, d = m.dead ? ease(clamp(m.dead)) : 0, sy = (1 + w + h * 0.25 + a * 0.35) * (1 - d * 0.82), sx = 1 / Math.sqrt(Math.max(0.35, sy)); p.move(1, 0, h * 0.22 + a * 0.12, a * 0.25); p.size(1, sx, sy, sx); },
};
/** 1 body, 2 neck, 3 head, 4 jaw, 5..7 tail, 8/9 left wing, 10/11 right wing, 12..15 legs. */
const dragon: Body = {
  bones: [{ parent: -1, at: [0, 0, 0] }, { parent: 0, at: [0, 0.95, 0] }, { parent: 1, at: [0, 1.2, 0.6] }, { parent: 2, at: [0, 1.85, 1.15] }, { parent: 3, at: [0, 1.82, 1.25] }, { parent: 1, at: [0, 0.95, -0.7] }, { parent: 5, at: [0, 0.8, -1.3] }, { parent: 6, at: [0, 0.65, -1.85] }, { parent: 1, at: [0.25, 1.45, 0.3] }, { parent: 8, at: [1.15, 1.95, 0.1] }, { parent: 1, at: [-0.25, 1.45, 0.3] }, { parent: 10, at: [-1.15, 1.95, 0.1] }, { parent: 0, at: [0.34, 0.85, 0.42] }, { parent: 0, at: [-0.34, 0.85, 0.42] }, { parent: 0, at: [0.36, 0.85, -0.45] }, { parent: 0, at: [-0.36, 0.85, -0.45] }], height: 2.6, radius: 1.05, cycle: 2.8,
  build() {
    const m = new Mesher(), { A, B } = SLOT;
    m.ball(0.55, W, { p: [0, 1.05, -0.05], s: [0.86, 0.85, 1.5], bone: 1, slot: A, jitter: 0.06, grad: [0.72, 1.08] }, 2); m.ball(0.44, W, { p: [0, 0.94, 0.05], s: [0.85, 0.8, 1.6], bone: 1, slot: B, jitter: 0.04 }, 2);
    for (let i = 0; i < 5; i++) { const u = i / 4, y = 1.2 + u * 0.62, z = 0.62 + u * 0.42; m.ball(0.29 - u * 0.1, W, { p: [0, y, z], bone: 2, slot: A, jitter: 0.05 }, 2); m.ball(0.21 - u * 0.07, W, { p: [0, y - 0.1, z + 0.1], bone: 2, slot: B }); m.cone(0.055, 0.24, W, { p: [0, y + 0.27 - u * 0.08, z - 0.14], r: [-0.8, 0, 0], bone: 2, slot: B }, 4); }
    m.ball(0.25, W, { p: [0, 1.92, 1.2], s: [0.95, 0.85, 1.1], bone: 3, slot: A, jitter: 0.04 }, 2); m.box(0.29, 0.16, 0.46, W, { p: [0, 1.88, 1.52], r: [0.08, 0, 0], bone: 3, slot: A }, 0.06); m.box(0.25, 0.08, 0.44, W, { p: [0, 1.75, 1.48], r: [0.12, 0, 0], bone: 4, slot: A }, 0.03);
    for (const s of [-1, 1]) {
      m.cone(0.055, 0.42, 0xe8dcc0, { p: [s * 0.15, 2.12, 0.98], r: [-1.05, 0, -s * 0.25], bone: 3 }, 6); m.ball(0.045, 0xffc83a, { p: [s * 0.19, 1.99, 1.36], bone: 3, glow: 3 }, 0); m.box(0.09, 0.045, 0.16, W, { p: [s * 0.17, 2.05, 1.34], r: [0.2, 0, -s * 0.3], bone: 3, slot: A }, 0.015); m.ball(0.022, 0x1a1412, { p: [s * 0.075, 1.94, 1.74], bone: 3 }, 0); for (let i = 0; i < 4; i++) m.cone(0.018, 0.07, 0xf4ecd8, { p: [s * 0.115, 1.785, 1.38 + i * 0.11], r: [Math.PI, 0, 0], bone: 3 }, 4); m.cone(0.05, 0.22, W, { p: [s * 0.24, 1.86, 1.08], r: [-1.3, 0, -s * 0.7], bone: 3, slot: B }, 4);
      // wings
      const a = s > 0 ? 8 : 10, b = a + 1, X = (v: number) => s * v, r0: V3 = [X(0.25), 1.45, 0.3], el: V3 = [X(1.15), 1.95, 0.1], tip: V3 = [X(2.35), 1.75, -0.35]; m.merge(limb(r0, el, 0.075, 0.05, W, A), { bone: a }); m.merge(limb(el, tip, 0.05, 0.015, W, A), { bone: b }); m.merge(limb(el, [X(1.75), 1.35, -1.05], 0.035, 0.012, W, A), { bone: b }); m.merge(limb(el, [X(1.05), 1.2, -1.15], 0.035, 0.012, W, A), { bone: a });
      m.tri(r0, el, [X(1.05), 1.2, -1.15], W, { bone: a, slot: B }); m.tri(r0, [X(1.05), 1.2, -1.15], [X(0.28), 1.2, -0.75], 0xdadada, { bone: a, slot: B }); m.tri(el, tip, [X(1.75), 1.35, -1.05], W, { bone: b, slot: B }); m.tri(el, [X(1.75), 1.35, -1.05], [X(1.05), 1.2, -1.15], 0xdadada, { bone: b, slot: B }); m.cone(0.04, 0.2, 0xe8dcc0, { p: [el[0], el[1] + 0.1, el[2] + 0.05], bone: b }, 5);
      for (const [bone, z] of [[s > 0 ? 12 : 13, 0.42], [s > 0 ? 14 : 15, -0.45]]) { m.capsule(0.15, 0.24, W, { p: [s * 0.38, 0.72, z], r: [0.25, 0, 0], bone, slot: A }); m.capsule(0.095, 0.3, W, { p: [s * 0.4, 0.33, z - 0.02], r: [-0.2, 0, 0], bone, slot: A }); m.box(0.24, 0.11, 0.3, W, { p: [s * 0.4, 0.07, z + 0.09], bone, slot: A }, 0.04); for (let i = 0; i < 3; i++) m.cone(0.028, 0.12, 0xe8dcc0, { p: [s * 0.4 - 0.08 + i * 0.08, 0.05, z + 0.28], r: [1.7, 0, 0], bone }, 5); }
    }
    for (let i = 0; i < 6; i++) m.cone(0.08, 0.34, W, { p: [0, 1.53 - Math.abs(i - 1.5) * 0.03, 0.4 - i * 0.2], r: [-0.55, 0, 0], bone: 1, slot: B }, 4);
    [[5, 0.9, -0.8, 0.27], [5, 0.86, -1.06, 0.22], [6, 0.8, -1.34, 0.18], [6, 0.74, -1.6, 0.145], [7, 0.66, -1.86, 0.11], [7, 0.62, -2.1, 0.08], [7, 0.6, -2.3, 0.055]].forEach(([b, y, z, r]) => { m.ball(r * 1.12, W, { p: [0, y, z], s: [1, 1, 1.4], bone: b, slot: A, jitter: 0.05 }); m.cone(r * 0.28, r, W, { p: [0, y + r * 1.2, z], r: [-0.6, 0, 0], bone: b, slot: B }, 4); }); m.slab([[0, 0.24], [0.17, 0], [0, -0.2], [-0.17, 0]], 0.04, W, { p: [0, 0.6, -2.5], r: [1.57, 0, 0], bone: 7, slot: B });
    return m;
  },
  animate(p, m) {
    const w = m.walk, s = Math.sin(m.phase), br = Math.sin(m.t * 1.5 + m.seed * 6);
    for (const [b, f] of [[12, 0], [15, 0.4], [13, Math.PI], [14, Math.PI + 0.4]]) { p.rot(b, -Math.sin(m.phase + f) * 0.5 * w); p.move(b, 0, Math.max(0, Math.cos(m.phase + f)) * 0.12 * w); }
    p.move(1, 0, br * 0.02 + Math.abs(s) * 0.05 * w); p.rot(2, br * 0.04, s * 0.06 * w + Math.sin(m.t * 0.7) * 0.14 * (1 - w)); p.rot(3, -br * 0.05, Math.sin(m.t * 0.7 - 0.5) * 0.12);
    for (let i = 5; i < 8; i++) p.rot(i, 0.02, Math.sin(m.t * 1.6 - i * 0.7 + m.phase * 0.5) * 0.17);
    const fl = Math.sin(m.t * 2.2) * 0.07 - 0.12; for (const [a, q] of [[8, 1], [10, -1]]) { p.rot(a, 0, q * 0.35, q * fl); p.rot(a + 1, 0, q * 0.5, q * (fl - 0.35)); }
    if (m.act >= 0) { const a = m.act; if (m.kind === 0) { const k = a < 0.4 ? ease(a / 0.4) : 1 - ease((a - 0.4) / 0.6); p.rot(2, a < 0.4 ? -0.45 * k : 0.55 * k); p.rot(3, 0.3 * k); p.rot(4, 0.6 * k); p.move(1, 0, 0, 0.25 * k); } else { const k = Math.sin(Math.min(1, a * 1.3) * Math.PI); p.rot(2, -0.3 * k); p.rot(3, 0.45 * k); p.rot(4, 0.75 * k); p.rot(8, 0, 0, 0.6 * k); p.rot(10, 0, 0, -0.6 * k); } }
    if (m.dead) { const k = ease(clamp(m.dead)); p.rot(0, 0, 0, 0.35 * k); p.move(1, 0, -0.55 * k); for (let i = 12; i < 16; i++) p.rot(i, 0, 0, (i % 2 ? -1 : 1) * 1.1 * k); p.rot(2, 0.95 * k); p.rot(3, -0.6 * k, 0, 0.4 * k); p.rot(8, 0, 0, -0.55 * k); p.rot(10, 0, 0, 0.8 * k); }
  },
};
function limb(a: V3, b: V3, r0: number, r1: number, c: number, slot: number) {
  const m = new Mesher(), d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d);
  // Euler angles that turn +y towards d.
  const rx = Math.acos(d[1] / l), ry = Math.atan2(d[0], d[2]);
  m.merge(new Mesher().merge(new Mesher().cyl(r1, r0, l, c, { slot }, 6), { r: [rx, 0, 0] }), { r: [0, ry, 0], p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2] });
  return m;
}

export const BODIES: Record<string, Body> = { human, skeleton, goblin, troll, golem, wraith, rat, wolf, bear, boar, deer, spider, scorpion, bat, slime, dragon };
