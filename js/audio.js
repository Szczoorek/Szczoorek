// Everything you hear is synthesised from simulation state; there are no recordings.
//
//  - Engines: each cylinder's firing is built as a pressure pulse through a resonant
//    exhaust, with combustion knock on top. An easy and a hard-working layer are
//    looped at engine speed and mixed by load.
//  - Ground noise (tracks, tyres, digging) is made of thousands of short grains whose
//    rate follows the real speed of the steel or rubber.
//  - Impacts ring at the natural modes of the thing that was hit.
const TAU = Math.PI * 2, clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x, rnd = (a, b) => a + Math.random() * (b - a), REF = 1400;

//                 cylinders, exhaust modes (Hz), knock level, loudness, tone cut-off, pump note, turbo
const ENGINES = {
  excavator: { n: 6, modes: [88, 176, 342, 610, 1040], knock: 1.7, loud: 0.85, cut: 2600, pump: 1, turbo: 0.7 },
  truck: { n: 6, modes: [76, 152, 297, 520, 890], knock: 1.4, loud: 1.05, cut: 2900, pump: 0.6, turbo: 1.3 },
  loader: { n: 6, modes: [84, 168, 372, 660, 1180], knock: 1.8, loud: 0.95, cut: 2700, pump: 0.9, turbo: 0.9 },
  dozer: { n: 6, modes: [66, 131, 246, 470, 800], knock: 1.9, loud: 1.15, cut: 2500, pump: 0.7, turbo: 0.6 },
  tractor: { n: 4, modes: [96, 210, 430, 760, 1350], knock: 2.3, loud: 0.8, cut: 3400, pump: 0.5, turbo: 0.35 },
};

function peak(d, to) { let m = 1e-6; for (const v of d) { const a = Math.abs(v); if (a > m) m = a; } for (let i = 0; i < d.length; i++) d[i] *= to / m; return d; }
// Eight engine cycles of firing pulses at the reference speed, written round so the loop has no seam.
function engineLoop(c, E, hard) {
  const sr = c.sampleRate, cyc = 120 / REF, len = Math.round(sr * cyc * 8), buf = c.createBuffer(1, len, sr), d = buf.getChannelData(0), trim = Array.from({ length: E.n }, () => rnd(0.84, 1.16)), late = Array.from({ length: E.n }, () => rnd(-0.03, 0.03));
  const long = Math.floor(sr * 0.075), pulse = new Float32Array(long);
  for (let i = 0; i < long; i++) { const t = i / sr; let y = 0; for (let m = 0; m < E.modes.length; m++) y += Math.sin(TAU * E.modes[m] * t) * Math.exp(-t * (26 + m * 22) * (hard ? 0.8 : 1.15)) * (m ? 1 : 0.55) / (1 + m * (hard ? 0.12 : 0.3)); pulse[i] = hard ? Math.tanh(y * 1.9) * 0.85 + Math.exp(-t * 420) * 0.5 : y * 0.62; }
  const kl = Math.floor(sr * 0.014), ke = new Float32Array(kl); for (let i = 0; i < kl; i++) ke[i] = Math.exp(-i / sr * 460) * E.knock * (hard ? 1.1 : 1.35);
  for (let k = 0; k < 8 * E.n; k++) {
    const cyl = k % E.n, A = trim[cyl] * rnd(0.92, 1.08), s0 = Math.floor((k + late[cyl] + rnd(-0.012, 0.012)) * cyc / E.n * sr) + len; let kn = 0, kp = 0;
    for (let i = 0; i < long; i++) d[(s0 + i) % len] += pulse[i] * A;
    for (let i = 0; i < kl; i++) { kn += (Math.random() * 2 - 1 - kn) * 0.5; kp += (kn - kp) * 0.09; d[(s0 + i) % len] += (kn - kp) * ke[i] * A; }
  }
  let m = 0; for (const v of d) m += v / len; let lo = 0; for (let pass = 0; pass < 2; pass++) for (let i = 0; i < len; i++) { const x = d[i] - (pass ? 0 : m); lo += (x - lo) * 0.0075; if (pass) d[i] = x - lo; else d[i] = x; } // nothing below what a speaker can move
  peak(d, 0.9); return buf;
}
// A loop of many short random events. `one(put, seconds)` places each one.
function grainLoop(c, secs, count, one) {
  const sr = c.sampleRate, len = Math.round(sr * secs), buf = c.createBuffer(1, len, sr), d = buf.getChannelData(0);
  for (let k = 0; k < count; k++) { const s0 = Math.floor((k + Math.random()) / count * len), g = one(k); const n = Math.floor(g.dur * sr); let lp = 0, hp = 0; for (let i = 0; i < n; i++) { const t = i / sr; let y = 0; if (g.noise) { lp += ((Math.random() * 2 - 1) - lp) * g.noise; hp += (lp - hp) * 0.04; y += lp - hp; } if (g.f) for (const [f, a] of g.f) y += Math.sin(TAU * f * t * (1 + (g.bend || 0) * t)) * a; d[(s0 + i) % len] += y * Math.exp(-t * g.fall) * g.a * Math.min(1, i / 12); } }
  peak(d, 0.9); return buf;
}

export class Sound {
  constructor() { this.on = true; this.ctx = null; this.who = null; this.last = 0; this.wait = 6; }
  start(ctx) {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!ctx && !C) return;
    const c = this.ctx = ctx || new C(), out = this.out = c.createGain(), lim = c.createDynamicsCompressor(); out.gain.value = 0;
    lim.threshold.value = -12; lim.ratio.value = 5; lim.attack.value = 0.004; lim.release.value = 0.18; { const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 38; out.connect(hp).connect(lim).connect(c.destination); }
    const filt = (type, f, q = 0.7) => { const F = c.createBiquadFilter(); F.type = type; F.frequency.value = f; F.Q.value = q; return F; }, gain = v => { const g = c.createGain(); g.gain.value = v; return g; };
    // Machine sounds share one path: cab or open air, left or right, plus the echo off the quarry face.
    const bus = this.bus = gain(1), air = this.air = filt('lowpass', 9000), pan = this.pan = c.createStereoPanner ? c.createStereoPanner() : gain(1), echo = c.createConvolver(), wet = this.wet = gain(0.12);
    { const sr = c.sampleRate, n = Math.floor(sr * 1.1), ir = c.createBuffer(2, n, sr); for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let l = 0; for (let i = 0; i < n; i++) { const t = i / sr; l += ((Math.random() * 2 - 1) - l) * (0.5 - 0.35 * Math.min(1, t)); d[i] = l * Math.exp(-t * 5.5) * Math.min(1, t * 14) * 0.5; } for (const [t, a] of [[0.083, 0.5], [0.141, 0.36], [0.23, 0.24]]) d[Math.floor((t + ch * 0.007) * sr)] += a; } echo.buffer = ir; }
    bus.connect(air).connect(pan).connect(out); air.connect(wet).connect(echo).connect(out);
    const sr = c.sampleRate, len = sr * 3, white = this.white = c.createBuffer(1, len, sr), brown = c.createBuffer(1, len, sr), w = white.getChannelData(0), b = brown.getChannelData(0); let l = 0;
    for (let i = 0; i < len; i++) { w[i] = Math.random() * 2 - 1; l = (l + 0.02 * w[i]) / 1.02; b[i] = l * 3.2; } for (let i = 0; i < 2000; i++) b[i] = b[i] * i / 2000 + b[len - 2000 + i] * (1 - i / 2000);
    const loop = (buf, to, ...chain) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; if (buf === brown) s.loopEnd = (len - 2000) / sr; const g = gain(0); let n = s; for (const F of chain) n = n.connect(F); n.connect(g).connect(to); s.start(0, Math.random() * buf.duration * 0.9); return { g: g.gain, r: s.playbackRate, f: chain[0] && chain[0].frequency, s, node: g }; };
    const tone = (type, to, ...chain) => { const o = c.createOscillator(); o.type = type; const g = gain(0); let n = o; for (const F of chain) n = n.connect(F); n.connect(g).connect(to); o.start(); return { f: o.frequency, g: g.gain, q: chain[0] && chain[0].frequency }; };
    this.tools = { loop, gain, filt }; this.engines = {};
    this.fan = loop(white, bus, filt('bandpass', 420, 0.5)); this.turbo = tone('sine', bus); this.turboAir = loop(white, bus, filt('bandpass', 4200, 5));
    this.pump = tone('sawtooth', bus, filt('bandpass', 700, 2.2)); this.pump2 = tone('sine', bus); this.relief = loop(white, bus, filt('bandpass', 3100, 1.6)); this.gear = tone('triangle', bus, filt('lowpass', 1500));
    // Track plates: a clack per shoe, some of them dry pins that squeak.
    this.track = loop(grainLoop(c, 1.52, 24, k => ({ dur: 0.09, a: rnd(0.5, 1), fall: rnd(38, 70), noise: 0.45, f: [[rnd(310, 380), 0.5], [rnd(880, 1020), 0.4], [rnd(1900, 2300), 0.28], [rnd(3100, 3500), 0.12]] })), bus, filt('lowpass', 5200));
    this.squeak = loop(grainLoop(c, 3.1, 5, () => ({ dur: 0.22, a: rnd(0.3, 1), fall: 9, bend: rnd(-0.5, 0.8), f: [[rnd(1250, 1900), 0.6], [rnd(2500, 3700), 0.35]] })), bus);
    const grit = grainLoop(c, 2, 2600, () => ({ dur: rnd(0.002, 0.009), a: Math.random() ** 3, fall: rnd(300, 900), noise: rnd(0.2, 0.9) })), stones = grainLoop(c, 2.4, 300, () => ({ dur: 0.03, a: Math.random() ** 2, fall: rnd(120, 260), noise: 0.6, f: [[rnd(600, 2600), 0.4]] }));
    this.roll = loop(grit, bus, filt('lowpass', 2400)); this.crunch = loop(stones, bus, filt('lowpass', 4200)); this.squelch = loop(grainLoop(c, 2.2, 26, () => ({ dur: 0.16, a: rnd(0.3, 1), fall: 22, bend: 2.5, noise: 0.08, f: [[rnd(110, 260), 0.5]] })), bus);
    this.rumble = loop(brown, bus, filt('bandpass', 150, 0.6)); this.scrape = loop(grit, bus, filt('bandpass', 900, 0.6)); this.teeth = loop(stones, bus, filt('bandpass', 1700, 0.7));
    this.pour = loop(grit, bus, filt('highpass', 1500, 0.4)); this.hiss = loop(white, bus, filt('highpass', 3800, 0.4)); this.tray = loop(stones, bus, filt('bandpass', 420, 2.5)); this.slide = loop(brown, bus, filt('bandpass', 380, 0.5));
    const bub = grainLoop(c, 2.7, 190, () => { const f = rnd(320, 1500); return { dur: 0.06, a: Math.random() ** 2 * 300 / f, fall: rnd(50, 110), bend: rnd(2, 9), f: [[f, 1]] }; });
    this.flow = loop(brown, out, filt('bandpass', 620, 0.5)); this.fizz = loop(white, out, filt('bandpass', 2600, 0.5)); this.bubbles = loop(bub, out); this.splash = loop(white, bus, filt('bandpass', 1500, 0.6));
    this.rain = loop(white, out, filt('highpass', 4200, 0.3)); this.drops = loop(grainLoop(c, 2.3, 420, () => ({ dur: 0.02, a: Math.random() ** 3, fall: 260, noise: 0.7, f: [[rnd(700, 2400), 0.5]] })), out); this.wind = loop(brown, out, filt('lowpass', 300, 0.4)); this.crickets = loop(grainLoop(c, 2.05, 9, () => ({ dur: 0.09, a: rnd(0.4, 1), fall: 14, f: [[rnd(4300, 4500), 1]] })), out);
    this.beep = tone('square', bus, filt('bandpass', 1250, 3)); this.beep.f.value = 1250; this.horns = [277, 349, 415, 311, 392].map(f => { const h = tone('sawtooth', bus, filt('bandpass', f * 3.2, 0.7)); h.f.value = f; return h; });
  }
  engine(id) {
    if (this.engines[id]) return this.engines[id]; const c = this.ctx, E = ENGINES[id] || ENGINES.truck, { loop, filt } = this.tools, body = filt('peaking', E.modes[1] * 1.3, 1.1); body.gain.value = 5;
    return this.engines[id] = { E, easy: loop(engineLoop(c, E, false), this.bus, filt('lowpass', E.cut * 1.6), body), hard: loop(engineLoop(c, E, true), this.bus, filt('lowpass', E.cut)) };
  }
  shot(src, dur, vol, type, f0, f1 = f0, q = 1, at = 0) { // one short filtered noise burst
    const c = this.ctx, t = c.currentTime + at, s = c.createBufferSource(), F = c.createBiquadFilter(), g = c.createGain(); s.buffer = src; F.type = type; F.Q.value = q; F.frequency.setValueAtTime(f0, t); F.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(F).connect(g).connect(this.bus); s.start(t, Math.random() * 2, dur + 0.02);
  }
  ring(f, dur, vol, type = 'sine', at = 0, to = f) {
    const c = this.ctx, t = c.currentTime + at, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (to !== f) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g).connect(this.bus); o.start(t); o.stop(t + dur + 0.02);
  }
  // Something was struck: a dull blow plus the ringing modes of the material.
  impact(v, kind) {
    const c = this.ctx; if (!c || !this.on || c.currentTime - this.last < 0.07) return; this.last = c.currentTime; v = Math.min(1, v);
    const M = { barrel: [[196, 0.5], [331, 0.42], [540, 0.3], [905, 0.2]], log: [[142, 0.12], [365, 0.08], [610, 0.05]], crate: [[188, 0.1], [420, 0.08], [980, 0.05]], cone: [[120, 0.06]], rock: [[520, 0.05], [1370, 0.04]] }[kind] || [[93, 0.36], [214, 0.3], [447, 0.24], [811, 0.18], [1390, 0.12], [2230, 0.07]], k = rnd(0.94, 1.06);
    this.ring(105, 0.2, v * (kind === 'cone' ? 0.08 : 0.5), 'sine', 0, 36); M.forEach(([f, d], i) => this.ring(f * k * rnd(0.985, 1.015), d * (0.7 + 0.6 * v), v * 0.2 / (1 + i * 0.5)));
    this.shot(this.white, 0.05 + 0.06 * v, v * 0.3, 'bandpass', kind ? 1300 : 2400, 700, 0.8);
  }
  starter(E) { for (let i = 0; i < 5; i++) { this.ring(rnd(148, 158), 0.13, 0.05, 'sawtooth', i * 0.12, 118); this.shot(this.white, 0.1, 0.04, 'bandpass', 900, 600, 2, i * 0.12); } this.shot(this.white, 0.35, 0.12 * E.loud, 'lowpass', 700, 160, 0.7, 0.58); }
  bird() { const n = 2 + Math.floor(rnd(0, 5)), f = rnd(2500, 4300), up = rnd(0.75, 1.35); let t = 0; const bus = this.bus; this.bus = this.out; for (let i = 0; i < n; i++) { this.ring(f * rnd(0.95, 1.05), rnd(0.06, 0.13), rnd(0.006, 0.014), 'sine', t, f * up); t += rnd(0.09, 0.2); } this.bus = bus; }

  // view: { dist, pan, cab, night }
  update(m, sim, view, flow, horn, dt) {
    const c = this.ctx; if (!c || !m) return; const t = c.currentTime, set = (p, v, k = 0.05) => p.setTargetAtTime(v, t, k), near = view.cab ? 1 : 1 / (1 + view.dist * 0.032), id = m.spec.id, V = this.engine(id), E = V.E;
    set(this.out.gain, this.on ? 1.15 : 0, 0.08); set(this.air.frequency, view.cab ? 1500 : 11000 / (1 + view.dist * 0.035), 0.12); if (this.pan.pan) set(this.pan.pan, view.cab ? 0 : clamp(view.pan, -1, 1) * 0.7, 0.12); set(this.wet.gain, view.cab ? 0.02 : 0.08 + Math.min(0.12, view.dist * 0.003), 0.2);
    if (this.who !== m) { if (this.who) for (const k of Object.values(this.engines)) if (k !== V) { set(k.easy.g, 0, 0.3); set(k.hard.g, 0, 0.3); } if (m.on && m.rpm < 0.1 && this.on) this.starter(E); this.who = m; this.wasDrive = 0; this.joints = 0; }
    const r = m.rpm, L = clamp(m.loadF), run = clamp((r - 0.14) * 8), rpm = 240 + r * 1850, rate = rpm / REF, hunt = 1 + Math.sin(t * 5.1) * 0.004 * (1 - L);
    set(V.easy.r, rate * hunt); set(V.hard.r, rate * hunt); const loud = E.loud * near * run; set(V.easy.g, loud * (0.34 - 0.16 * L + 0.06 * r), 0.09); set(V.hard.g, loud * (0.05 + 0.10 * r + 0.42 * L * (0.5 + 0.5 * r)), 0.09); set(V.hard.f, E.cut * (0.4 + 0.5 * r + 0.55 * L), 0.09); set(V.easy.f, E.cut * (0.9 + 0.8 * r));
    set(this.fan.g, run * r * r * 0.035 * near); set(this.fan.f, 260 + r * 420); this.spool = (this.spool || 0) + (r * (0.35 + 0.65 * L) - (this.spool || 0)) * Math.min(1, dt * 1.6); set(this.turbo.f, 1500 + this.spool * 5200, 0.1); set(this.turbo.g, 0.010 * this.spool ** 2 * E.turbo * near); set(this.turboAir.f, 2200 + this.spool * 5200, 0.1); set(this.turboAir.g, 0.06 * this.spool ** 2 * E.turbo * near);
    // Hydraulics: a nine-piston pump note that sags under pressure, and a relief valve that screams when a cylinder stalls.
    const h = clamp(m.hyd), pf = rpm / 60 * 9 * 1.9 * (1 - 0.06 * clamp(m.stall || 0)); set(this.pump.f, pf); set(this.pump.q, pf * 1.9); set(this.pump.g, (0.02 * r + 0.2 * h) * E.pump * near * run); set(this.pump2.f, pf * 2); set(this.pump2.g, 0.03 * h * E.pump * near * run); set(this.relief.g, clamp(m.stall || 0) * 0.10 * near * run, 0.04); set(this.relief.f, 2700 + 500 * h);
    const busy = m.links.reduce((a, l) => a + (l.input && Math.abs(l.qd) > 0.02 ? 1 : 0), 0); if (this.on && busy < (this.joints || 0)) this.shot(this.white, 0.07, 0.035 * near, 'bandpass', 2400, 1200, 1.4); this.joints = busy;
    // Running gear.
    const i = sim.soil.idx(m.origin.x, m.origin.z), S = sim.soil, wet = i < 0 ? 0 : S.M[i], turf = i < 0 ? 0 : S.grass[i], stone = i < 0 ? 0 : S.G[i], mud = clamp((wet - 0.6) * 3), W = i < 0 ? 0 : sim.water.W[i], tr = m.spec.tracked ? (Math.abs(m.track[0].v) + Math.abs(m.track[1].v)) / 2 : 0, sp = m.spec.tracked ? tr : Math.abs(m.speed) + m.slip * 0.7, go = clamp(sp / 5);
    set(this.track.g, clamp(tr * 1.4) * 0.5 * near, 0.03); set(this.track.r, clamp(tr / 1.5, 0.25, 1.9), 0.05); set(this.squeak.g, clamp(tr * 1.5) * 0.05 * near * (1 - mud), 0.05); set(this.squeak.r, clamp(0.7 + tr * 0.25, 0.6, 1.3));
    set(this.roll.g, (0.05 + 0.75 * go) * clamp(sp * 2) * (1 - 0.55 * turf) * (1 - 0.7 * mud) * near); set(this.roll.r, 0.6 + go * 0.8); set(this.crunch.g, 0.6 * clamp(sp * 0.7) * (0.25 + 0.75 * stone) * (1 - turf * 0.8) * near); set(this.crunch.r, 0.45 + clamp(sp / 4) * 0.9); set(this.squelch.g, mud * clamp(sp) * 0.5 * near); set(this.squelch.r, 0.6 + go);
    set(this.gear.f, 60 + sp * (m.spec.tracked ? 210 : 74)); set(this.gear.g, clamp(sp * 0.8) * (0.012 + 0.018 * L) * near);
    // Tools in the ground: a deep groan, gritty shearing, stones on the teeth.
    const d = clamp(m.dig), sand = i < 0 ? 0.5 : S.zs[i]; set(this.rumble.g, d * 0.75 * near); set(this.rumble.f, 110 + 90 * d); set(this.scrape.g, d * (0.9 + 0.7 * sand) * near); set(this.scrape.f, 650 + 700 * sand + 300 * d); set(this.scrape.r, 0.6 + 0.6 * d); set(this.teeth.g, d * (0.95 - 0.35 * sand) * near);
    const G = sim.grains, fall = clamp(G.landed * 5), tray = clamp((G.tray || 0) * 9); set(this.pour.g, (fall * 0.7 + tray * 0.55) * near); set(this.hiss.g, (fall * 0.10 + tray * 0.09) * near); set(this.tray.g, tray * 1.2 * clamp(1.15 - (G.trayFill || 0), 0.15, 1) * near); set(this.slide.g, clamp(S.slide * 0.03) * 0.8 * near, 0.15);
    set(this.flow.g, clamp(flow, 0, 0.6) * 0.8); set(this.fizz.g, clamp(flow - 0.08, 0, 0.5) * 0.22); set(this.bubbles.g, clamp(flow * 2.4) * 0.22); set(this.splash.g, Math.min(0.2, G.splash * 0.13 + W * sp * 0.05) * near); set(this.rain.g, sim.water.rain * (view.cab ? 0.02 : 0.06)); set(this.drops.g, sim.water.rain * (view.cab ? 0.3 : 0.05));
    this.gust = (this.gust ?? 0.4) + (rnd(0, 1) - (this.gust ?? 0.4)) * Math.min(1, dt * 0.7); set(this.wind.g, view.cab ? 0.02 : 0.06 + 0.10 * this.gust, 0.8); set(this.wind.f, 180 + 260 * this.gust, 0.8); set(this.crickets.g, view.night && !sim.water.rain && !view.cab ? 0.012 : 0, 0.5);
    if (this.on && !view.night && !sim.water.rain && (this.wait -= dt) < 0) { this.wait = rnd(4, 13); this.bird(); }
    // Signals.
    const dr = m.on ? m.in.drive || 0 : 0, back = dr < -0.05 && id !== 'tractor'; set(this.beep.g, back && (t * 0.95 % 1) < 0.5 ? 0.05 * near : 0, 0.004); const H = { truck: [0, 1, 2], tractor: [3], excavator: [3, 4], loader: [3, 4], dozer: [0, 1] }[id]; this.horns.forEach((k, j) => set(k.g, horn && H.includes(j) ? 0.10 : 0, 0.012));
    if (this.on && !m.spec.tracked && id !== 'tractor' && Math.abs(this.wasDrive || 0) > 0.05 && Math.abs(dr) < 0.05 && Math.abs(m.speed) > 0.6) this.shot(this.white, 0.45, 0.07 * near, 'highpass', 2600, 4800, 0.5); this.wasDrive = dr; // air brakes
    if (m.clank) { this.impact(0.34 * m.clank * near); m.clank = 0; } const X = sim.world; if (X.hits > 0.8) this.impact(Math.min(1, X.hits * 0.09) * near, X.hitKind); X.hits = 0; X.hitTop = 0; X.hitKind = null;
  }
}
