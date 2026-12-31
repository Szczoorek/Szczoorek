// Everything you hear is synthesised from simulation state; there are no recordings.
//
//  - Engines: every cylinder's exhaust pulse and knock is laid out over the crank cycle and looped at
//    engine speed. The pulses then pass through a fixed exhaust pipe and engine block, so the note
//    rises with the revs while the character of the machine stays put, as it does in a real one.
//  - Pumps and gears are loops of single pistons and teeth, each a little different, so they growl once per
//    turn instead of whistling like a synthesiser. They sound through the steel case around them.
//  - Slides, rolling things and waterfalls sound from where they are, as loud as the energy they lose.
//  - Blows and scrapes come from the collision solver: which materials met, how fast, how heavy and
//    where. Each material has its own ringing modes; big things ring lower and fast blows brighter.
//  - Track plates clack one by one as the track moves. Tyres, digging and falling soil are clouds of
//    short grains that follow the real speeds and volumes.
//  - High ground in between muffles a sound, and pit walls around you throw back more echo.
//  - Sound takes time to arrive, so a passing machine drops in pitch, and far ones lose their treble.
const TAU = Math.PI * 2, clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x, rnd = (a, b) => a + Math.random() * (b - a), REF = 1000, noise = () => Math.random() * 2 - 1;

// cylinders; pipe: exhaust length m; bore: how open it sounds; knock: diesel clatter; block: lowest block mode Hz
const ENGINES = {
  excavator: { n: 6, pipe: 1.7, bore: 0.55, knock: 0.8, block: 420, loud: 0.85, pump: 1, turbo: 0.7 },
  truck: { n: 6, pipe: 2.6, bore: 0.9, knock: 0.75, block: 340, loud: 1.05, pump: 0.6, turbo: 1.3 },
  loader: { n: 6, pipe: 2.0, bore: 0.7, knock: 0.9, block: 390, loud: 0.95, pump: 0.9, turbo: 0.9 },
  dozer: { n: 6, pipe: 2.9, bore: 1, knock: 0.9, block: 300, loud: 1.15, pump: 0.7, turbo: 0.6 },
  tractor: { n: 4, pipe: 1.5, bore: 0.8, knock: 1.25, block: 520, loud: 0.85, pump: 0.5, turbo: 0.35 },
};
// How things ring when struck: lowest mode Hz at a mass kg, mode ratios, seconds to die away, how much click
const RING = {
  steel: { f: 118, m: 900, k: [1, 1.52, 2.31, 3.17, 4.4, 6.1, 8.3, 11.2, 14.9], t: 0.42, click: 0.5 },
  drum: { f: 176, m: 38, k: [1, 1.38, 1.83, 2.41, 3.3, 4.52, 6.2, 8.7], t: 0.5, click: 0.35 },
  stone: { f: 640, m: 150, k: [1, 1.71, 2.6, 3.9, 5.3], t: 0.035, click: 1 },
  wood: { f: 205, m: 120, k: [1, 1.9, 2.75, 4.2, 6.4], t: 0.075, click: 0.45 },
  rubber: { f: 95, m: 7, k: [1, 1.6], t: 0.05, click: 0.12 }, tyre: { f: 58, m: 2500, k: [1, 1.7, 2.9], t: 0.09, click: 0.06 },
  earth: { f: 62, m: 600, k: [1, 1.45, 2.2], t: 0.06, click: 0.25 }, sand: { f: 48, m: 600, k: [1, 1.5], t: 0.05, click: 0.3 },
};

function peak(d, to) { let m = 1e-6; for (const v of d) { const a = Math.abs(v); if (a > m) m = a; } for (let i = 0; i < d.length; i++) d[i] *= to / m; return d; }
const mono = (c, secs, fill) => { const n = Math.max(1, Math.round(c.sampleRate * secs)), b = c.createBuffer(1, n, c.sampleRate); fill(b.getChannelData(0), c.sampleRate, n); return b; };
// Sum of decaying modes: [frequency, level, decay per second]
const modes = (c, secs, list, extra) => mono(c, secs, (d, sr, n) => { for (const [f, a, k] of list) { if (f > sr * 0.45) continue; const p = rnd(0, 0.4), w = TAU * f / sr, m = Math.min(n, Math.ceil(7 / k * sr)); for (let i = 0; i < m; i++) d[i] += a * Math.sin(w * i + p) * Math.exp(-k * i / sr); } extra?.(d, sr, n); });

// Pulses of `cycles` engine cycles at REF rev/min, laid out over crank angle and written round so the loop has no seam.
function exhaustLoop(c, E, cycles, hard) {
  const cyc = 120 / REF, even = Array.from({ length: E.n }, () => rnd(0.86, 1.14)), late = Array.from({ length: E.n }, () => rnd(-0.02, 0.02));
  return mono(c, cyc * cycles, (d, sr, len) => {
    const step = cyc / E.n; let turb = 0;
    for (let k = 0; k < cycles * E.n; k++) {
      const cyl = k % E.n, A = even[cyl] * rnd(0.78, 1.22), s0 = Math.floor((k + late[cyl] + rnd(-0.025, 0.025)) * step * sr) + len, w = cyc * (hard ? 0.026 : 0.036), n = Math.floor(cyc * 0.42 * sr);
      // Blow-down when the valve opens, then the piston pushes the rest out. A loaded engine opens on higher pressure: a steeper front and more hiss.
      for (let i = 0; i < n; i++) { const t = i / sr, up = 1 - Math.exp(-t / (hard ? 0.00022 : 0.0007)), a = up * Math.exp(-t / w), b = 0.28 * Math.sin(Math.min(1, t / (cyc * 0.4)) * Math.PI); turb += (noise() - turb) * 0.55; d[(s0 + i) % len] += A * (a + b * (hard ? 0.7 : 1) + turb * a * (hard ? 0.8 : 0.2)); }
    }
    let m = 0; for (const v of d) m += v / len; for (let i = 0; i < len; i++) d[i] -= m; peak(d, 0.9);
  });
}
function knockLoop(c, E, cycles) {
  const cyc = 120 / REF, even = Array.from({ length: E.n }, () => rnd(0.7, 1.2));
  return mono(c, cyc * cycles, (d, sr, len) => {
    const tap = (at, a, ms) => { const s0 = Math.floor(at * sr) + len, n = Math.floor(ms / 1000 * sr * 5); for (let i = 0; i < n; i++) d[(s0 + i) % len] += a * noise() * Math.exp(-i / sr * 1000 / ms); };
    for (let k = 0; k < cycles * E.n; k++) { const T = cyc / E.n, at = k * T, cyl = k % E.n; tap(at + rnd(0, 0.0006), even[cyl] * rnd(0.75, 1.25), 0.5); tap(at - T * 0.16, 0.22 * rnd(0.6, 1.2), 0.18); tap(at + T * 0.47, 0.2 * rnd(0.5, 1.3), 0.3); tap(at + T * 0.8, 0.12 * rnd(0.4, 1.4), 0.25); }
    peak(d, 0.9);
  });
}
// A pipe closed at the valve and open at the end: odd quarter waves in hot gas. The silencer eats the upper ones.
const pipeIR = (c, E) => modes(c, 0.32, Array.from({ length: 34 }, (_, k) => { const f = 500 / 4 / E.pipe * (2 * k + 1) * rnd(0.97, 1.03); return [f, (k % 4 === 2 ? 0.45 : 1) * f / (f + 260) / (1 + (f / (900 + 1100 * E.bore)) ** 1.3), 95 + f * 0.16]; }), (d, sr) => { for (let i = 0; i < sr * 0.004; i++) d[i] += 1.1 * E.bore * noise() * Math.exp(-i / sr * 900); });
const blockIR = (c, E) => modes(c, 0.07, Array.from({ length: 22 }, (_, k) => { const f = E.block * (1 + k * 0.42) * rnd(0.93, 1.07); return [f, rnd(0.5, 1) / (1 + (f / 1900) ** 2), 90 + f * 0.13]; }));

// Whirring parts at REF rev/min: every piston or tooth gives a push of its own strength, a little early or late, and the shaft runs slightly off centre.
function whirLoop(c, teeth, revs, width, rough) {
  const T = 60 / REF, amp = Array.from({ length: teeth }, () => rnd(1 - rough, 1 + rough)), late = Array.from({ length: teeth }, () => rnd(-0.12, 0.12) * rough);
  return mono(c, T * revs, (d, sr, len) => {
    let l = 0; for (let k = 0; k < revs * teeth; k++) { const q = k % teeth, t0 = (k + late[q]) * T / teeth * sr + len, n = Math.floor(T / teeth * width * sr * 4), a = amp[q] * rnd(0.94, 1.06) * (1 + 0.25 * Math.sin(TAU * k / teeth)); for (let i = 0; i < n; i++) { const x = i / n * 4; l += (noise() - l) * 0.5; d[(Math.floor(t0) + i) % len] += a * (x * Math.exp(1 - x * 2.2) * (1 + 0.5 * l)); } }
    let m = 0; for (const v of d) m += v / len; for (let i = 0; i < len; i++) d[i] -= m; peak(d, 0.9);
  });
}
// Air over spinning blades: a tone that wanders, in a breath of noise. Written round, so the loop has no seam.
const whistle = (c, f, secs) => mono(c, secs, (d, sr, n) => { const N = Math.round(f * secs), W = [3, 7, 11, 19, 31].map(k => [k, rnd(0, TAU), rnd(0, TAU)]); for (let i = 0; i < n; i++) { const t = TAU * i / n; let p = 0, a = 1; for (const [k, u, v] of W) { p += 1.1 * Math.sin(k * t + u); a += 0.16 * Math.sin((k + 2) * t + v); } d[i] = Math.sin(N * t + p) * a + 0.12 * Math.sin(2 * N * t + 2 * p) * a; } peak(d, 0.9); });
const caseIR = c => modes(c, 0.09, Array.from({ length: 16 }, (_, k) => { const f = 310 * (1 + k * 0.36) * rnd(0.94, 1.06); return [f, rnd(0.4, 1) / (1 + (f / 1500) ** 2), 70 + f * 0.09]; }), d => { d[0] += 1.2; });

// A loop of many short random events. `one(k)` describes each.
function grainLoop(c, secs, count, one) {
  return mono(c, secs, (d, sr, len) => {
    for (let k = 0; k < count; k++) { const s0 = Math.floor((k + Math.random()) / count * len), g = one(k), n = Math.floor(g.dur * sr); let lp = 0, hp = 0; for (let i = 0; i < n; i++) { const t = i / sr; let y = 0; if (g.noise) { lp += (noise() - lp) * g.noise; hp += (lp - hp) * 0.04; y += lp - hp; } if (g.f) for (const [f, a] of g.f) y += Math.sin(TAU * f * t * (1 + (g.bend || 0) * t)) * a; d[(s0 + i) % len] += y * Math.exp(-t * g.fall) * g.a * Math.min(1, i / 12); } }
    peak(d, 0.9);
  });
}

export class Sound {
  constructor() { this.on = true; this.ctx = null; this.who = null; this.wait = 6; this.busy = 0; }
  start(ctx) {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!ctx && !C) return;
    const c = this.ctx = ctx || new C(), out = this.out = c.createGain(), lim = c.createDynamicsCompressor(), sr = c.sampleRate; out.gain.value = 0;
    lim.threshold.value = -14; lim.ratio.value = 6; lim.attack.value = 0.003; lim.release.value = 0.22;
    const filt = (type, f, q = 0.7, g = 0) => { const F = c.createBiquadFilter(); F.type = type; F.frequency.value = f; F.Q.value = q; F.gain.value = g; return F; }, gain = v => { const g = c.createGain(); g.gain.value = v; return g; }, conv = b => { const n = c.createConvolver(); n.buffer = b; return n; };
    const soft = c.createWaveShaper(); soft.curve = Float32Array.from({ length: 2049 }, (_, i) => { const x = i / 1024 - 1, a = Math.abs(x); return a < 0.6 ? x : Math.sign(x) * (0.6 + 0.36 * Math.tanh((a - 0.6) / 0.36)); }); // bangs too quick for the limiter are rounded off
    out.connect(filt('highpass', 34)).connect(lim).connect(soft).connect(c.destination);
    // Echo off the quarry faces: a few late slaps, then a dull wash
    const ir = c.createBuffer(2, Math.floor(sr * 1.5), sr); for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let l = 0; for (let i = 0; i < d.length; i++) { const t = i / sr; l += (noise() - l) * (0.45 - 0.33 * Math.min(1, t)); d[i] = l * Math.exp(-t * 4.4) * Math.min(1, t * 9) * 0.5; } for (const [t, a] of [[0.09, 0.42], [0.152, 0.33], [0.236, 0.25], [0.34, 0.15]]) for (let i = 0; i < sr * 0.012; i++) d[Math.floor((t + ch * 0.009) * sr) + i] += a * noise() * Math.exp(-i / sr * 420) * 0.6; }
    const echo = this.echo = conv(ir), wet = this.wet = gain(0.12); wet.connect(echo).connect(out);
    this.tools = { filt, gain, conv }; this.engines = {};
    // The machine you drive: cab walls or open air, distance, left or right, echo
    this.near = this.path(); const bus = this.bus = this.near.in;
    const white = this.white = mono(c, 3, d => { for (let i = 0; i < d.length; i++) d[i] = noise(); }), cut = 2000, brown = mono(c, 3, d => { let l = 0; const n = d.length; for (let i = 0; i < n; i++) { l = (l + 0.02 * noise()) / 1.02; d[i] = l * 3.2; } for (let i = 0; i < cut; i++) d[i] = d[i] * i / cut + d[n - cut + i] * (1 - i / cut); });
    const loop = this.loop = (buf, to, ...chain) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; if (buf === brown) s.loopEnd = buf.duration - cut / sr; const g = gain(0); let n = s; for (const F of chain) n = n.connect(F); n.connect(g).connect(to); s.start(0, Math.random() * buf.duration * 0.9); return { g: g.gain, r: s.playbackRate, f: chain[0]?.frequency, node: g }; };
    const tone = (type, to, ...chain) => { const o = c.createOscillator(); o.type = type; const g = gain(0); let n = o; for (const F of chain) n = n.connect(F); n.connect(g).connect(to); o.start(); return { f: o.frequency, g: g.gain, q: chain[0]?.frequency }; };
    this.fan = loop(white, bus, filt('bandpass', 420, 0.5)); this.turbo = loop(whistle(c, 3000, 2.6), bus); this.turboAir = loop(white, bus, filt('bandpass', 4200, 5));
    const box = conv(caseIR(c)), box2 = conv(caseIR(c)); box.connect(filt('lowpass', 3400)).connect(bus); box2.connect(filt('lowpass', 2600)).connect(bus); this.pump = loop(whirLoop(c, 9, 40, 0.3, 0.28), box); this.oil = loop(white, bus, filt('bandpass', 1500, 1.1)); this.relief = loop(white, bus, filt('bandpass', 3100, 1.6)); this.gear = loop(whirLoop(c, 23, 34, 0.3, 0.2), box2); this.gear2 = loop(whirLoop(c, 11, 38, 0.35, 0.3), box2);
    // Things that ring: a few takes of each, so no two blows are the same
    this.bank = {}; for (const [k, R] of Object.entries(RING)) this.bank[k] = [0, 1, 2].map(() => modes(c, Math.min(1.6, R.t * 5 + 0.05), R.k.map((q, i) => [R.f * q * rnd(0.96, 1.04), rnd(0.6, 1) / (1 + i * 0.35), 1 / R.t * (1 + i * 0.4)]), (d, r, n) => { let l = 0; for (let i = 0; i < Math.min(n, r * 0.03); i++) { l += (noise() - l) * 0.7; d[i] += l * R.click * 3 * Math.exp(-i / r * 320); } for (let i = 0; i < 10; i++) d[i] *= i / 10; peak(d, 0.9); }));
    const plate = conv(modes(c, 0.5, Array.from({ length: 26 }, (_, k) => { const f = 210 * (k + 1) ** 0.95 * rnd(0.94, 1.06); return [f, 1 / (1 + k * 0.08), 9 + f * 0.007]; }))), bed = conv(modes(c, 0.45, Array.from({ length: 24 }, (_, k) => { const f = 74 * (k + 1) * rnd(0.92, 1.08); return [f, 1 / (1 + k * 0.12), 13 + f * 0.012]; }))); plate.connect(bus); bed.connect(bus);
    // Track shoes landing on the rollers, one clack each; some pins squeak
    this.clack = Array.from({ length: 7 }, () => modes(c, 0.2, [[rnd(150, 210), 0.9, 38], [rnd(330, 420), 0.8, 45], [rnd(830, 1020), 0.55, 55], [rnd(1700, 2300), 0.4, 70], [rnd(3000, 3600), 0.22, 90]], (d, r) => { for (let i = 0; i < r * 0.012; i++) d[i] += noise() * 1.2 * Math.exp(-i / r * 480); peak(d, 0.9); }));
    this.squeal = Array.from({ length: 5 }, () => { const f = rnd(980, 1750), up = rnd(-0.25, 0.5), len = rnd(0.12, 0.3); return mono(c, len, (d, r, n) => { let ph = 0; for (let i = 0; i < n; i++) { const t = i / n; ph += TAU * f * (1 + up * t + 0.02 * Math.sin(t * 40)) / r; d[i] = (Math.sin(ph) + 0.5 * Math.sin(2 * ph) + 0.35 * Math.sin(3 * ph)) * Math.sin(Math.PI * t) ** 0.7 * (0.75 + 0.25 * noise()); } peak(d, 0.9); }); });
    const grit = grainLoop(c, 2.3, 3200, () => ({ dur: rnd(0.002, 0.009), a: Math.random() ** 3, fall: rnd(300, 900), noise: rnd(0.2, 0.9) })), stones = grainLoop(c, 2.7, 330, () => ({ dur: 0.03, a: Math.random() ** 2, fall: rnd(120, 260), noise: 0.6, f: [[rnd(600, 2600), 0.4]] })), pebbles = grainLoop(c, 2.1, 150, () => ({ dur: 0.012, a: Math.random() ** 2, fall: 500, noise: 0.9 }));
    this.roll = loop(grit, bus, filt('lowpass', 2400)); this.crunch = loop(stones, bus, filt('lowpass', 4200)); this.lugs = loop(grainLoop(c, 1.2, 12, () => ({ dur: 0.09, a: rnd(0.7, 1), fall: 45, noise: 0.12, f: [[rnd(80, 100), 0.7]] })), bus, filt('lowpass', 900)); this.squelch = loop(grainLoop(c, 2.2, 26, () => ({ dur: 0.16, a: rnd(0.3, 1), fall: 22, bend: 2.5, noise: 0.08, f: [[rnd(110, 260), 0.5]] })), bus);
    this.rumble = loop(brown, bus, filt('bandpass', 150, 0.6)); this.scrape = loop(grit, bus, filt('bandpass', 900, 0.6)); this.teeth = loop(stones, bus, filt('bandpass', 1700, 0.7)); this.shell = loop(stones, plate, filt('lowpass', 2600));
    this.pour = loop(grit, bus, filt('highpass', 1300, 0.4)); this.hiss = loop(white, bus, filt('highpass', 3800, 0.4)); this.tray = loop(grit, bed, filt('lowpass', 1900)); this.pings = loop(pebbles, bed, filt('lowpass', 5200)); this.slide = loop(brown, bus, filt('bandpass', 380, 0.5));
    this.rubs = { metal: loop(grit, plate, filt('bandpass', 1500, 1.4)), grind: loop(stones, bus, filt('bandpass', 1100, 0.8)), wood: loop(grit, bus, filt('bandpass', 420, 2.5)), dirt: loop(grit, bus, filt('lowpass', 900)) };
    // Things out on the site, each with its own place: slides, whatever is rolling, falling water
    const spot = () => this.path(), sl = spot(), ro = spot(), fa = spot(); this.slip = { P: sl, hiss: loop(grit, sl.in, filt('lowpass', 2600)), run: loop(stones, sl.in, filt('bandpass', 900, 0.5)), deep: loop(brown, sl.in, filt('lowpass', 130, 0.8)) }; this.fall = { P: fa, body: loop(brown, fa.in, filt('bandpass', 420, 0.4)), top: loop(white, fa.in, filt('bandpass', 1900, 0.4)) };
    const turn = grainLoop(c, 1, 9, () => ({ dur: 0.06, a: rnd(0.35, 1), fall: 75, noise: 0.35 })); this.rolling = { P: ro }; for (const k of ['drum', 'wood', 'stone', 'rubber']) { const g = conv(this.bank[k][0]); g.connect(ro.in); this.rolling[k] = loop(turn, g); }
    // Water left and right of you: the rush, the fizz and the bubbles
    const bub = () => grainLoop(c, 2.7, 210, () => { const r = rnd(2.2, 10), f = 3260 / r; return { dur: 0.06, a: Math.random() ** 2 * r / 10, fall: 20 + f * 0.06, bend: rnd(1, 7), f: [[f, 1]] }; }), side = p => { if (!c.createStereoPanner) return out; const n = c.createStereoPanner(); n.pan.value = p; n.connect(out); return n; };
    this.water = [-0.75, 0.75].map(p => { const to = side(p); return { flow: loop(brown, to, filt('bandpass', 620, 0.5)), fizz: loop(white, to, filt('bandpass', 2600, 0.5)), bub: loop(bub(), to), lap: Math.random() * 9 }; }); this.splash = loop(white, bus, filt('bandpass', 1500, 0.6)); this.wade = loop(bub(), bus);
    this.rain = loop(white, out, filt('highpass', 4200, 0.3)); this.drops = loop(grainLoop(c, 2.3, 520, () => ({ dur: 0.02, a: Math.random() ** 3, fall: 260, noise: 0.7, f: [[rnd(700, 2400), 0.5]] })), out); this.roof = loop(grainLoop(c, 1.9, 260, () => ({ dur: 0.05, a: Math.random() ** 2, fall: 90, noise: 0.3, f: [[rnd(260, 700), 0.6]] })), out);
    this.wind = loop(brown, out, filt('lowpass', 300, 0.4)); this.leaves = loop(white, out, filt('bandpass', 3000, 0.4)); this.crickets = loop(grainLoop(c, 2.05, 9, () => ({ dur: 0.09, a: rnd(0.4, 1), fall: 14, f: [[rnd(4300, 4500), 1]] })), out);
    this.beep = tone('square', bus, filt('bandpass', 1250, 3)); this.beep.f.value = 1250; this.horns = [277, 349, 415, 311, 392].map(f => { const h = tone('sawtooth', bus, filt('bandpass', f * 3.2, 0.7)); h.f.value = f; return h; });
    if (!ctx) Object.keys(ENGINES).forEach((id, i) => setTimeout(() => this.parts(id), 400 + i * 350));
  }
  // From something in the scene to the ear: travel time (which makes the Doppler shift), air, cab, pan and echo.
  path() {
    const c = this.ctx, { filt, gain } = this.tools, I = gain(1), late = c.createDelay(0.5), air = filt('lowpass', 9000), boom = filt('peaking', 96, 1.3), pan = c.createStereoPanner ? c.createStereoPanner() : gain(1), send = gain(0.3), vol = gain(1);
    I.connect(late).connect(air).connect(boom).connect(vol).connect(pan).connect(this.out); air.connect(send).connect(this.wet); return { in: I, late: late.delayTime, air: air.frequency, boom: boom.gain, pan: pan.pan, vol: vol.gain, send: send.gain, d: -1 };
  }
  // own: the machine whose cab you sit in
  place(P, pos, view, t, own = false) {
    if (!P.n || t - P.n > 0.2) { P.n = t; P.dark = own ? 0 : this.shade(pos, view.ear); } const cab = view.cab && !own, k = (1 - 0.6 * P.dark) * (cab ? 0.4 : 1), top = (1 - 0.88 * P.dark) * (cab ? 0.09 : 1); view = own ? view : { ear: view.ear, right: view.right, cab: false };
    const e = view.ear, dx = pos.x - e.x, dy = pos.y - e.y, dz = pos.z - e.z, d = view.cab ? 1 : Math.hypot(dx, dy, dz), pan = view.cab ? 0 : (dx * view.right.x + dz * view.right.z) / Math.max(4, d), late = Math.min(0.45, d / 343);
    if (P.d < 0 || Math.abs(d - P.d) > 6) { P.late.cancelScheduledValues(t); P.late.setValueAtTime(late, t); P.vol.cancelScheduledValues(t); P.vol.setValueAtTime(0, t); } else P.late.setTargetAtTime(late, t, 0.06); P.d = d; // the view jumped: no swoop
    P.air.setTargetAtTime(view.cab ? 950 : 15000 / (1 + d * 0.04) * top, t, 0.12); P.boom.setTargetAtTime(view.cab ? 8 : 0, t, 0.12); P.pan?.setTargetAtTime(clamp(pan, -1, 1) * 0.75, t, 0.1); P.vol.setTargetAtTime(view.cab ? 0.95 : k / (1 + d * 0.032), t, 0.06); P.send.setTargetAtTime(view.cab || cab ? 0.02 : (0.25 + Math.min(1.1, d * 0.02)) * (0.6 + 1.6 * (this.walls || 0)), t, 0.2); return d;
  }
  // How far the ground sticks up into the line between two points, 0 to 1
  shade(a, b) {
    const S = this.soil; let m = 0; if (S) for (let k = 1; k < 9; k++) { const f = k / 9, h = S.heightAt(a.x + (b.x - a.x) * f, a.z + (b.z - a.z) * f) - (a.y + 0.6 + (b.y - a.y - 0.6) * f); if (h > m) m = h; } return clamp(m / 1.5);
  }
  // How much high ground stands around the listener, 0 to 1
  enclosed(e) { let n = 0; for (let k = 0; k < 12; k++) { const c = Math.cos(k * TAU / 12), s = Math.sin(k * TAU / 12); for (const r of [6, 12, 20]) if (this.soil.heightAt(e.x + c * r, e.z + s * r) > e.y + 0.5) { n++; break; } } return n / 12; }
  // Working out an engine's sound takes a moment, so it is done ahead of time, one machine at a time.
  parts(id) { const c = this.ctx, E = ENGINES[id] || ENGINES.truck, B = this.built || (this.built = {}); return B[id] || (B[id] = { pipe: pipeIR(c, E), block: blockIR(c, E), easy: exhaustLoop(c, E, 16, false), hard: exhaustLoop(c, E, 13, true), knock: knockLoop(c, E, 11) }); }
  engine(id) {
    if (this.engines[id]) return this.engines[id]; const c = this.ctx, E = ENGINES[id] || ENGINES.truck, { filt, conv, gain } = this.tools, P = this.path(), Q = this.parts(id), pipe = conv(Q.pipe), block = conv(Q.block), lid = filt('lowpass', 2000 + 2600 * E.bore, 0.5), hood = filt('lowpass', 3200);
    // (a tailpipe is too small to throw out the deepest notes)
    pipe.connect(lid).connect(filt('highpass', 95, 0.5)).connect(filt('highshelf', 700, 0.7, 11)).connect(P.in); block.connect(hood).connect(P.in); return this.engines[id] = { E, P, easy: this.loop(Q.easy, pipe), hard: this.loop(Q.hard, pipe), knock: this.loop(Q.knock, block), lid: lid.frequency, hood: hood.frequency, load: 0, n: 0 };
  }
  take(buf, vol, rate = 1, at = 0, cut = 0, to = this.bus) { // play a buffer once
    if (vol < 0.002 || this.busy > 40) return; const c = this.ctx, s = c.createBufferSource(), g = c.createGain(), t = c.currentTime + at; s.buffer = buf; s.playbackRate.value = rate; g.gain.value = vol; let n = s;
    if (cut) { const F = c.createBiquadFilter(); F.type = 'lowpass'; F.frequency.value = Math.min(cut, 18000); F.Q.value = 0.5; n = n.connect(F); } n.connect(g).connect(to); this.busy++; s.onended = () => { this.busy--; g.disconnect(); }; s.start(t);
  }
  shot(src, dur, vol, type, f0, f1 = f0, q = 1, at = 0, to = this.bus) { // one short filtered noise burst
    const c = this.ctx, t = c.currentTime + at, s = c.createBufferSource(), F = c.createBiquadFilter(), g = c.createGain(); s.buffer = src; F.type = type; F.Q.value = q; F.frequency.setValueAtTime(f0, t); F.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(F).connect(g).connect(to); s.start(t, Math.random() * 2, dur + 0.02);
  }
  ring(f, dur, vol, type = 'sine', at = 0, to = f, bus = this.bus) {
    const c = this.ctx, t = c.currentTime + at, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (to !== f) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g).connect(bus); o.start(t); o.stop(t + dur + 0.02);
  }
  // Two things met. Loudness follows the energy, pitch the size, brightness the speed.
  blow(h, view) {
    const c = this.ctx, e = view.ear, d = Math.hypot(h.x - e.x, h.y - e.y, h.z - e.z), vol = Math.min(1, 0.055 * (h.m * h.v * h.v) ** 0.36) / (1 + d * 0.035) * (view.cab ? 0.6 : 1); if (vol < 0.012) return;
    const g = c.createGain(), p = c.createStereoPanner ? c.createStereoPanner() : c.createGain(), at = d / 343; if (p.pan) p.pan.value = clamp(((h.x - e.x) * view.right.x + (h.z - e.z) * view.right.z) / Math.max(4, d)) * 0.8 || 0; g.connect(p).connect(this.out); g.connect(this.wet); setTimeout(() => { g.disconnect(); p.disconnect(); }, 3500);
    const cut = (view.cab ? 500 : 500 + 9000 * Math.min(1, h.v / 5) ** 0.8) / (1 + d * 0.02), soft = h.b === 'earth' || h.b === 'sand' || h.b === 'tyre' || h.b === 'rubber';
    if (h.b === 'water') { const big = clamp(Math.cbrt(h.m / 800), 0.2, 1.2); this.shot(this.white, 0.25 + 0.5 * big, vol * 0.8, 'lowpass', 3200, 500, 0.6, at, g); this.ring(210 / big, 0.22, vol * 0.7, 'sine', at + 0.05, 420 / big, g); return; }
    for (const [k, a, m] of [[h.a, soft ? 0.55 : 1, h.m], [h.b, soft ? 1 : 0.6, Math.max(300, h.m)]]) { const R = RING[k]; if (R) this.take(this.bank[k][Math.random() * 3 | 0], vol * a, clamp((R.m / m) ** 0.26, 0.5, 2.6) * rnd(0.96, 1.04), at, cut * (soft ? 0.55 : 1), g); }
    if (h.b === 'sand' || h.b === 'earth') this.shot(this.white, 0.12 + 0.2 * vol, vol * 0.35, 'bandpass', 1500, 400, 0.6, at, g);
  }
  starter(E) { for (let i = 0; i < 6; i++) { this.ring(rnd(148, 158), 0.12, 0.05, 'sawtooth', i * 0.1, 116); this.shot(this.white, 0.09, 0.04, 'bandpass', 900, 600, 2, i * 0.1); } }
  bird() { const n = 2 + Math.floor(rnd(0, 5)), f = rnd(2500, 4300), up = rnd(0.75, 1.35), c = this.ctx, p = c.createStereoPanner ? c.createStereoPanner() : c.createGain(); if (p.pan) p.pan.value = rnd(-0.9, 0.9); p.connect(this.out); p.connect(this.wet); let t = 0; for (let i = 0; i < n; i++) { this.ring(f * rnd(0.95, 1.05), rnd(0.06, 0.13), rnd(0.005, 0.012), 'sine', t, f * up, p); t += rnd(0.09, 0.2); } setTimeout(() => p.disconnect(), 4000); }

  // view: { ear, right: Vector3, cab, night }; flow: rushing water to the left and right
  update(m, sim, view, flow, horn, dt) {
    const c = this.ctx; if (!c || !m) return; const t = c.currentTime, set = (p, v, k = 0.05) => p.setTargetAtTime(v, t, k), id = m.spec.id, cab = view.cab, X = sim.world, bus = this.bus;
    set(this.out.gain, this.on ? 1.1 : 0, 0.08); const V = this.engine(id), E = V.E, eng = m.engine, dist = (this.soil = sim.soil, this.place(this.near, m.body.pos, view, t, true)); if (!(t < this.look)) { this.look = t + 0.3; this.walls = cab ? 0 : this.enclosed(view.ear); }
    if (this.who !== m) { this.who = m; this.wasDrive = 0; this.joints = 0; this.shifts = eng.shifts; this.shoes = null; if (eng.n < 60 && m.on && this.on) this.starter(E); }
    // Engines, the one you left still running down
    for (const k of sim.machines) {
      const v = this.engines[k.spec.id]; if (!v) continue; const g = k.engine, n = g.n, L = clamp(g.load), r = n / REF, live = clamp((n - 90) / 260), e = v.E; this.place(v.P, k.body.pos, view, t, k === m);
      v.sway = (v.sway || 0) * (1 - Math.min(1, dt * 5)) + rnd(-1, 1) * 0.0035 * Math.min(1, dt * 30); const wob = 1 + v.sway + Math.sin(t * 5.3) * 0.003 * (1 - L); // no engine runs perfectly even
      for (const q of [v.easy, v.hard, v.knock]) set(q.r, Math.max(0.05, r * wob), 0.03);
      const vol = e.loud * live, rev = clamp((n - 700) / 1400); set(v.easy.g, vol * (0.7 + 0.5 * rev) * (1 - 0.5 * L), 0.06); set(v.hard.g, vol * (0.06 + 0.3 * rev + 2.1 * L * L * (0.4 + 0.6 * g.boost)), 0.06); set(v.lid, (1700 + 2000 * e.bore) * (0.55 + 0.75 * L + 0.4 * rev), 0.08);
      // Diesels clatter most at idle and when fuel arrives before the boost does.
      set(v.knock.g, vol * e.knock * (0.4 + 0.25 * rev + 0.3 * L + 0.4 * clamp(g.fuel - g.boost)), 0.05); set(v.hood, 1900 + 2400 * rev + 900 * L);
    }
    const n = eng.n, L = clamp(eng.load), rev = clamp((n - 700) / 1400), run = clamp((n - 350) / 300);
    set(this.fan.g, run * (0.008 + 0.05 * rev ** 2)); set(this.fan.f, 260 + n * 0.22); const sp0 = Math.sqrt(clamp(eng.boost)) * (0.45 + 0.55 * rev); this.spool = (this.spool || 0) + (sp0 - (this.spool || 0)) * Math.min(1, dt * 3);
    set(this.turbo.r, (1300 + this.spool * 6200) / 3000, 0.08); set(this.turbo.g, 0.012 * this.spool ** 2 * E.turbo); set(this.turboAir.f, 2000 + this.spool * 5200, 0.08); set(this.turboAir.g, 0.07 * this.spool ** 2 * E.turbo);
    if (this.on && this.fed > 0.7 && eng.fuel < 0.25 && eng.boost > 0.5) { this.shot(this.white, 0.32, 0.09 * eng.boost * E.turbo, 'bandpass', 4200, 1500, 1.2); this.fed = 0; } else this.fed = Math.max(eng.fuel, (this.fed || 0) - dt * 4); // boost let go
    if (m.spec.gears && eng.shifts !== this.shifts) { this.shifts = eng.shifts; if (this.on) { this.take(this.bank.steel[Math.random() * 3 | 0], 0.10, 1.5, 0, 700); this.shot(this.white, 0.12, 0.05, 'bandpass', 1900, 700, 1); } }
    // Hydraulics: a nine-piston pump note that sags under pressure, oil rushing through the valves, and a relief valve that screams when a cylinder stalls.
    const h = clamp(m.hyd), st = clamp(m.stall || 0), pf = n / REF * (1 - 0.03 * st); set(this.pump.r, Math.max(0.05, pf)); set(this.pump.g, (0.02 * rev + 0.3 * h + 0.14 * st) * E.pump * run); set(this.relief.g, st * 0.11 * run, 0.04); set(this.relief.f, 2700 + 500 * h);
    const busy = m.links.reduce((a, l) => a + (l.input && Math.abs(l.qd) > 0.02 ? 1 : 0), 0); set(this.oil.g, (busy ? 0.012 + 0.03 * h : 0) * run, 0.04); if (this.on && busy < (this.joints || 0)) this.shot(this.white, 0.07, 0.03, 'bandpass', 2400, 1200, 1.4); this.joints = busy;
    // Running gear
    const S = sim.soil, i = S.idx(m.origin.x, m.origin.z), wet = i < 0 ? 0 : S.M[i], turf = i < 0 ? 0 : S.grass[i], stone = i < 0 ? 0 : S.G[i], loose = i < 0 ? 0 : clamp(S.L[i] * 6), mud = clamp((wet - 0.6) * 3), W = i < 0 ? 0 : sim.water.W[i], tracked = m.spec.tracked, tr = tracked ? (Math.abs(m.track[0].v) + Math.abs(m.track[1].v)) / 2 : 0, sp = tracked ? tr : Math.abs(m.speed) + m.slip * 0.7, go = clamp(sp / 5), air = m.units.reduce((a, u) => a + (u.N > 0 ? 1 : 0), 0) / m.units.length;
    if (tracked && this.on) { const P = 0.19, q = this.shoes || (this.shoes = m.track.map(k => k.s / P)); m.track.forEach((k, j) => { const now = k.s / P, a = Math.floor(q[j]), b = Math.floor(now), N = Math.min(4, Math.abs(b - a)), v = Math.abs(k.v); for (let z = 0; z < N; z++) { this.take(this.clack[Math.random() * 7 | 0], (0.05 + 0.13 * clamp(v / 2.5)) * rnd(0.5, 1.1) * (1 - 0.35 * loose) * (1 - 0.4 * mud), rnd(0.9, 1.12) * (id === 'dozer' ? 0.86 : 1), z / N * dt); if (Math.random() < 0.05 * (1 - mud) * (1 + 2 * Math.abs(m.track[0].v - m.track[1].v))) this.take(this.squeal[Math.random() * 5 | 0], rnd(0.006, 0.022), rnd(0.85, 1.15)); } q[j] = now; }); }
    set(this.roll.g, (0.05 + 0.7 * go) * clamp(sp * 2) * (1 - 0.55 * turf) * (1 - 0.7 * mud) * air); set(this.roll.r, 0.7 + go * 0.6); set(this.roll.f, 1400 + 2400 * go); set(this.crunch.g, 0.55 * clamp(sp * 0.7) * (0.25 + 0.75 * stone) * (1 - turf * 0.8) * air); set(this.crunch.r, 0.55 + clamp(sp / 4) * 0.7); set(this.squelch.g, mud * clamp(sp) * 0.5); set(this.squelch.r, 0.6 + go);
    set(this.lugs.g, tracked ? 0 : clamp(sp * 0.4) * 0.3 * (1 - loose * 0.7) * air); set(this.lugs.r, clamp(sp / 0.24 / 10, 0.1, 3.5)); // tyre lugs drumming on hard ground
    const ratio = m.spec.gears ? 2000 / m.spec.gears[eng.gear - 1] / 60 * 23 : 210; set(this.gear.r, clamp((20 + sp * ratio) / 383, 0.05, 5)); set(this.gear.g, clamp(sp * 0.8) * (0.02 + 0.06 * L)); set(this.gear2.r, clamp((20 + sp * (tracked ? 420 : 118)) / 183, 0.05, 6)); set(this.gear2.g, clamp(sp * 0.8) * 0.045 * (0.4 + L));
    // Loose steel rattles over bumps, an empty truck body most of all.
    const vy = m.body.vel.y, jolt = Math.abs(vy - (this.vy ?? vy)) / Math.max(dt, 0.01); this.vy = vy; if (this.on && jolt > 3.5 && t > (this.rat || 0)) { this.rat = t + rnd(0.07, 0.16); const k = clamp((jolt - 3.5) / 14), empty = id === 'truck' ? 1.5 * clamp(1 - m.containers[0].fill() * 1.6, 0.1) : 0.5; this.take(this.bank.steel[Math.random() * 3 | 0], (0.05 + 0.3 * k) * empty, rnd(0.8, 1.9), 0, 900 + 3000 * k); }
    // Tools in the ground: a deep groan, gritty shearing, stones on the teeth, the shell of the bucket ringing.
    const d = clamp(m.dig), sand = i < 0 ? 0.5 : S.zs[i]; set(this.rumble.g, d * 0.8); set(this.rumble.f, 95 + 90 * d); set(this.scrape.g, d * (0.9 + 0.6 * sand)); set(this.scrape.f, 650 + 700 * sand + 300 * d); set(this.scrape.r, 0.7 + 0.5 * d); set(this.teeth.g, d * (0.9 - 0.4 * sand)); set(this.shell.g, d * (0.5 - 0.3 * sand));
    const G = sim.grains, fall = clamp(G.landed * 5), tray = clamp((G.tray || 0) * 9), bare = clamp(1.1 - (G.trayFill || 0), 0.06, 1); set(this.pour.g, fall * 0.6 + tray * 0.5); set(this.hiss.g, fall * 0.08 + tray * 0.08); set(this.tray.g, tray * 1.5 * bare); set(this.pings.g, tray * (0.25 + 1.6 * (G.trayG || 0)) * bare); const ticks = Math.max(1, X.ticks) / 2, A = S.roar, rush = clamp((A.p / ticks / 4e4) ** 0.42, 0, 1.3), size = clamp(rush * 1.5 - 0.25), dry = 1 - 0.6 * clamp(A.wet * 1.4 - 0.4), Y = this.slip; if (rush > 0.01) this.place(Y.P, { x: A.x, y: sim.soil.heightAt(A.x, A.z) + 0.3, z: A.z }, view, t); A.p = 0; A.ear = view.ear; set(Y.hiss.g, rush * 0.75 * dry, 0.08); set(Y.hiss.f, 1500 + 2600 * dry * (0.4 + rush)); set(Y.run.g, rush * 0.6, 0.08); set(Y.run.r, 0.55 + 0.6 * rush); set(Y.deep.g, size * 1.1, 0.12); set(this.slide.g, clamp((S.slide - 0.05) * 0.03) * 0.15 * (rush > 0.05 ? 0 : 1), 0.15);
    const O = this.rolling, q0 = Object.entries(X.rolls).sort((a, b) => b[1].w - a[1].w)[0]; if (q0) this.place(O.P, q0[1], view, t); for (const k of ['drum', 'wood', 'stone', 'rubber']) { const on = q0 && q0[0] === k, r = on && q0[1]; set(O[k].g, on ? Math.min(1, 0.09 * r.w ** 0.3) * (k === 'rubber' ? 0.3 : 1) : 0, 0.05); if (on) set(O[k].r, clamp(r.spin / TAU * 1.4, 0.4, 2.6)); } X.rolls = {};
    const FL = sim.water.falls, nf = FL.length, D = this.fall; if (nf) { let x = 0, z = 0; for (const i of FL) { x += i % 512; z += i >> 9; } x = (x / nf + 0.5) * 0.2 - 51.2; z = (z / nf + 0.5) * 0.2 - 51.2; this.place(D.P, { x, y: S.heightAt(x, z) + 0.5, z }, view, t); } const fl = clamp(nf / 40); set(D.body.g, Math.sqrt(fl) * 1.3, 0.2); set(D.top.g, Math.sqrt(fl) * 0.16, 0.2);
    // Blows and scrapes from the collision solver
    if (this.on && X.hits.length) for (const q of X.hits.sort((a, b) => b.e - a.e).slice(0, 5)) this.blow(q, view); X.hits.length = 0;
    const R = { metal: 0, grind: 0, wood: 0, dirt: 0 }, RV = { metal: 0, grind: 0, wood: 0, dirt: 0 }; for (const [k, q] of Object.entries(X.rubs)) { const [a, b] = k.split(' '), far = Math.hypot(q.x - view.ear.x, q.z - view.ear.z), w = Math.sqrt(q.w / ticks / 2 / 1000) / (1 + far * 0.03) * (1 + dist * 0.032), y = /tyre|rubber/.test(k) || b === 'sand' ? 'dirt' : a === 'wood' || b === 'wood' ? 'wood' : /stone|earth/.test(k) ? 'grind' : 'metal'; if (w > R[y]) { R[y] = w; RV[y] = q.v; } } X.rubs = {}; X.ticks = 0;
    for (const k in R) { const o = this.rubs[k]; set(o.g, Math.min(0.9, R[k] * { metal: 0.32, grind: 0.26, wood: 0.3, dirt: 0.12 }[k]), 0.03); set(o.r, clamp(0.55 + RV[k] * 0.45, 0.5, 1.8), 0.05); }
    if (m.clank) { if (this.on) { this.take(this.bank.steel[Math.random() * 3 | 0], 0.26 * Math.min(1, m.clank), rnd(0.9, 1.1), 0, 1700); this.shot(this.white, 0.09, 0.06, 'bandpass', 1500, 600, 1); } m.clank = 0; }
    // Water, weather and wildlife
    this.water.forEach((w, j) => { const f = clamp(flow[j], 0, 0.7), lap = 0.8 + 0.2 * Math.sin(t * 0.9 + w.lap) + 0.12 * Math.sin(t * 2.3 + w.lap * 2); set(w.flow.g, f * 0.75 * lap, 0.15); set(w.fizz.g, clamp(f - 0.05, 0, 0.6) * 0.2 * lap, 0.15); set(w.bub.g, clamp(f * 2.6) * 0.2, 0.15); set(w.bub.r, 0.85 + 0.3 * f); });
    set(this.splash.g, Math.min(0.22, G.splash * 0.13 + W * sp * 0.05)); set(this.wade.g, clamp(W * 3) * clamp(sp) * 0.3); const wetness = sim.water.rain; set(this.rain.g, wetness * (cab ? 0.012 : 0.055)); set(this.drops.g, wetness * (cab ? 0.04 : 0.07)); set(this.roof.g, wetness * (cab ? 0.34 : 0.02));
    this.gust = (this.gust ?? 0.4) + (rnd(0, 1) - (this.gust ?? 0.4)) * Math.min(1, dt * 0.7); set(this.wind.g, cab ? 0.02 : 0.05 + 0.10 * this.gust, 0.8); set(this.wind.f, 180 + 260 * this.gust, 0.8); set(this.leaves.g, cab ? 0 : 0.009 * this.gust, 0.8); set(this.crickets.g, view.night && !wetness && !cab ? 0.012 : 0, 0.5);
    if (this.on && !view.night && !wetness && !cab && (this.wait -= dt) < 0) { this.wait = rnd(4, 13); this.bird(); }
    // Signals
    const dr = m.on ? m.in.drive || 0 : 0, back = dr < -0.05 && id !== 'tractor'; set(this.beep.g, back && (t * 0.95 % 1) < 0.5 ? 0.05 : 0, 0.004); const H = { truck: [0, 1, 2], tractor: [3], excavator: [3, 4], loader: [3, 4], dozer: [0, 1] }[id]; this.horns.forEach((k, j) => set(k.g, horn && H.includes(j) ? 0.34 : 0, 0.012));
    if (this.on && !tracked && id !== 'tractor' && Math.abs(this.wasDrive || 0) > 0.05 && Math.abs(dr) < 0.05 && Math.abs(m.speed) > 0.6) this.shot(this.white, 0.45, 0.07, 'highpass', 2600, 4800, 0.5); this.wasDrive = dr; // air brakes
  }
}
