// Everything you hear is synthesised from simulation state: engine load, pump
// flow, track speed, soil shear, falling grains, moving water and impacts.
export class Sound {
  constructor() { this.on = true; this.ctx = null; }
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    const c = this.ctx = new C(), out = this.out = c.createGain(); out.gain.value = 0.55; const lim = c.createDynamicsCompressor(); out.connect(lim).connect(c.destination);
    const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0), brown = c.createBuffer(1, len, c.sampleRate), b = brown.getChannelData(0); let l = 0;
    for (let i = 0; i < len; i++) { d[i] = Math.random() * 2 - 1; l = (l + 0.02 * d[i]) / 1.02; b[i] = l * 3.2; }
    this.buf = buf;
    const noise = (src, type, f, q) => { const s = c.createBufferSource(); s.buffer = src; s.loop = true; const F = c.createBiquadFilter(); F.type = type; F.frequency.value = f; F.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(F).connect(g).connect(out); s.start(0, Math.random()); return { g: g.gain, f: F.frequency, s }; };
    const osc = (type, to) => { const o = c.createOscillator(); o.type = type; const g = c.createGain(); g.gain.value = 0; o.connect(g).connect(to); o.start(); return { f: o.frequency, g: g.gain }; };
    const lp = this.lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 300; lp.Q.value = 1.2; const sh = c.createWaveShaper(); sh.curve = new Float32Array(257).map((_, i) => Math.tanh((i / 128 - 1) * 2.6)); const eg = this.eng = c.createGain(); eg.gain.value = 0; sh.connect(lp).connect(eg).connect(out);
    this.e = [osc('sawtooth', sh), osc('square', sh), osc('sawtooth', sh)]; this.rattle = noise(buf, 'bandpass', 900, 1.4); this.turbo = osc('sine', out); this.pump = osc('triangle', out); this.pump2 = osc('sine', out);
    this.track = noise(buf, 'bandpass', 1500, 5); this.scrape = noise(brown, 'bandpass', 420, 0.7); this.pour = noise(buf, 'highpass', 2600, 0.4); this.flow = noise(brown, 'bandpass', 700, 0.5); this.splash = noise(buf, 'bandpass', 1500, 0.6); this.rain = noise(buf, 'highpass', 4200, 0.3); this.wind = noise(brown, 'lowpass', 260, 0.4); this.beep = osc('square', out); this.horn = osc('sawtooth', this.lp2 = (() => { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1400; f.connect(out); return f; })()); this.horn.f.value = 310; this.beep.f.value = 1180; this.ph = 0;
  }
  thump(v) {
    const c = this.ctx; if (!c || !this.on) return; const o = c.createOscillator(), g = c.createGain(), t = c.currentTime; o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.16); g.gain.setValueAtTime(Math.min(0.5, v), t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.24); o.connect(g).connect(this.out); o.start(); o.stop(t + 0.26);
    const s = c.createBufferSource(), f = c.createBiquadFilter(), h = c.createGain(); s.buffer = this.buf; f.type = 'bandpass'; f.frequency.value = 1900; f.Q.value = 6; h.gain.setValueAtTime(Math.min(0.22, v * 0.5), t); h.gain.exponentialRampToValueAtTime(0.001, t + 0.09); s.connect(f).connect(h).connect(this.out); s.start(t, Math.random(), 0.1);
  }
  update(m, sim, dist, flow, horn, dt) {
    const c = this.ctx; if (!c) return; const t = c.currentTime, set = (p, v, k = 0.05) => p.setTargetAtTime(v, t, k); set(this.out.gain, this.on ? 0.55 : 0);
    const near = 1 / (1 + dist * 0.035), r = m ? m.rpm : 0, L = m ? m.loadF : 0, f = 12 + r * 52; // firing frequency
    set(this.e[0].f, f); set(this.e[1].f, f * 0.5); set(this.e[2].f, f * 2.01 + 3); set(this.e[0].g, 0.5); set(this.e[1].g, 0.4); set(this.e[2].g, 0.12 + L * 0.15); set(this.lp.frequency, 130 + r * 420 + L * 520); set(this.eng.gain, r > 0.02 ? (0.10 + r * 0.14 + L * 0.13) * near : 0, 0.1);
    set(this.rattle.g, r > 0.02 ? (0.012 + 0.02 * r + 0.012 * L) * near : 0); set(this.rattle.f, 700 + r * 900); set(this.turbo.f, 1800 + r * 3600 + L * 700, 0.25); set(this.turbo.g, 0.004 * r * L * near, 0.2);
    const h = m ? m.hyd : 0; set(this.pump.f, 240 + h * 190 + r * 110, 0.08); set(this.pump2.f, 485 + h * 390 + r * 210, 0.08); set(this.pump.g, Math.min(0.045, h * 0.05) * near); set(this.pump2.g, Math.min(0.02, h * 0.02) * near);
    const tr = m && m.spec.tracked ? (Math.abs(m.track[0].v) + Math.abs(m.track[1].v)) / 2 : 0; this.ph += tr * dt / 0.19; set(this.track.g, tr > 0.05 ? (Math.sin(this.ph * 6.283) > 0.35 ? 0.05 : 0.01) * Math.min(1, tr) * near : 0, 0.01);
    set(this.scrape.g, m ? Math.min(0.5, m.dig * 0.55) * near : 0); set(this.scrape.f, 300 + (m ? m.dig : 0) * 380); set(this.pour.g, Math.min(0.11, sim.grains.landed * 0.6 + Math.min(0.05, sim.soil.slide * 0.012)) * near); set(this.flow.g, Math.min(0.55, flow)); set(this.splash.g, Math.min(0.16, sim.grains.splash * 0.13) * near); set(this.rain.g, sim.water.rain * 0.07); set(this.wind.g, 0.05 + 0.03 * Math.sin(t * 0.31));
    const back = m && m.on && (m.in.drive || 0) < -0.05; set(this.beep.g, back && (t * 1.6 % 1) < 0.5 ? 0.012 * near : 0, 0.004); set(this.horn.g, horn ? 0.09 : 0, 0.01);
    if (m && m.clank) { this.thump(0.25 * m.clank * near); m.clank = 0; } if (sim.world.hits > 0.8) this.thump(Math.min(0.5, sim.world.hits * 0.05) * near); sim.world.hits = 0;
  }
}
