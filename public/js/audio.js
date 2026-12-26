// All sound is synthesised, so there is nothing to download. Browsers only allow it after a click or key press.
export class Audio {
  constructor() { this.muted = localStorage.getItem('gw-mute') === '1'; this.focus = { x: 0, z: 0 }; this.lastAt = {}; this.intensity = 0; }
  get on() { return this.ctx?.state === 'running'; }
  unlock() {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return; const c = this.ctx = new C(); this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : 0.8;
    const lim = c.createDynamicsCompressor(); lim.threshold.value = -14; lim.ratio.value = 6; this.master.connect(lim).connect(c.destination); this.sfx = c.createGain(); this.sfx.gain.value = 0.75; this.sfx.connect(this.master); this.mus = c.createGain(); this.mus.gain.value = 0.34; this.mus.connect(this.master);
    const n = c.sampleRate * 2, b = this.noise = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const len = c.sampleRate * 2.6, ir = c.createBuffer(2, len, c.sampleRate); for (let k = 0; k < 2; k++) { const q = ir.getChannelData(k); for (let i = 0; i < len; i++) q[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3; } this.rev = c.createConvolver(); this.rev.buffer = ir; const rg = c.createGain(); rg.gain.value = 0.5; this.rev.connect(rg).connect(this.master); const send = c.createGain(); send.gain.value = 0.18; this.sfx.connect(send).connect(this.rev); this.musSend = c.createGain(); this.musSend.gain.value = 0.7; this.mus.connect(this.musSend).connect(this.rev);
    this.next = c.currentTime + 0.1; this.step = 0; this.timer = setInterval(() => this.music(), 60);
  }
  mute() { this.muted = !this.muted; localStorage.setItem('gw-mute', this.muted ? '1' : '0'); if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime, 0.05); return this.muted; }
  out(o, vol) { const c = this.ctx, g = c.createGain(); g.gain.value = vol; if (o && o.x !== undefined && c.createStereoPanner) { const p = c.createStereoPanner(), dx = o.x - this.focus.x, d = Math.hypot(dx, (o.z ?? 0) - this.focus.z); p.pan.value = Math.max(-0.8, Math.min(0.8, dx / 22)); g.gain.value = vol * Math.max(0, 1 - Math.max(0, d - 12) / 32); g.connect(p).connect(this.sfx); } else g.connect(this.sfx); return g; }
  tone(dst, { f = 440, to = f, t = 0.2, type = 'sine', v = 0.3, at = 0, a = 0.004 }) { const c = this.ctx, s = c.currentTime + at, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, s); if (to !== f) o.frequency.exponentialRampToValueAtTime(Math.max(18, to), s + t); g.gain.setValueAtTime(0.0001, s); g.gain.linearRampToValueAtTime(v, s + a); g.gain.exponentialRampToValueAtTime(0.0001, s + t); o.connect(g).connect(dst); o.start(s); o.stop(s + t + 0.02); }
  hiss(dst, { f = 1500, to = f, q = 1, t = 0.15, v = 0.4, type = 'bandpass', at = 0, a = 0.004 }) { const c = this.ctx, s = c.currentTime + at, n = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); n.buffer = this.noise; b.type = type; b.Q.value = q; b.frequency.setValueAtTime(f, s); b.frequency.exponentialRampToValueAtTime(Math.max(30, to), s + t); g.gain.setValueAtTime(0.0001, s); g.gain.linearRampToValueAtTime(v, s + a); g.gain.exponentialRampToValueAtTime(0.0001, s + t); n.connect(b).connect(g).connect(dst); n.start(s, Math.random()); n.stop(s + t + 0.02); }

  play(k, at, vol = 1) {
    if (!this.on || this.muted) return; const now = this.ctx.currentTime, gap = GAP[k] ?? 0.03; if (now - (this.lastAt[k] || 0) < gap) return; this.lastAt[k] = now; const o = this.out(at, vol), r = 0.92 + Math.random() * 0.16, T = (p) => this.tone(o, p), H = (p) => this.hiss(o, p);
    switch (k) {
      case 'swing': H({ f: 900 * r, to: 3200, t: 0.13, v: 0.22, q: 1.4, a: 0.03 }); break;
      case 'swingHeavy': H({ f: 350 * r, to: 1700, t: 0.26, v: 0.42, q: 1.1, a: 0.07 }); T({ f: 95, to: 60, t: 0.2, v: 0.14 }); break;
      case 'hit': H({ f: 2100 * r, to: 500, t: 0.09, v: 0.5, q: 0.8 }); T({ f: 190 * r, to: 70, t: 0.1, v: 0.4, type: 'triangle' }); break;
      case 'crit': H({ f: 3400, to: 500, t: 0.16, v: 0.6 }); T({ f: 260, to: 55, t: 0.2, v: 0.55, type: 'triangle' }); T({ f: 1650 * r, to: 1300, t: 0.22, v: 0.12, type: 'square' }); break;
      case 'block': T({ f: 880 * r, to: 740, t: 0.16, v: 0.16, type: 'square' }); T({ f: 1370 * r, t: 0.24, v: 0.12, type: 'triangle' }); H({ f: 5200, t: 0.05, v: 0.3 }); break;
      case 'bones': for (let i = 0; i < 5; i++) { T({ f: (420 + Math.random() * 700), to: 260, t: 0.06, v: 0.2, type: 'square', at: i * 0.035 + Math.random() * 0.02 }); } H({ f: 1300, to: 300, t: 0.25, v: 0.26 }); break;
      case 'squish': H({ f: 700, to: 120, t: 0.26, v: 0.6, type: 'lowpass' }); T({ f: 240, to: 50, t: 0.2, v: 0.3, type: 'sawtooth' }); break;
      case 'wail': T({ f: 620 * r, to: 180, t: 0.7, v: 0.16, a: 0.05 }); T({ f: 633 * r, to: 172, t: 0.75, v: 0.14, a: 0.05, type: 'triangle' }); break;
      case 'bolt': H({ f: 2600, to: 700, t: 0.1, v: 0.45, q: 0.7 }); T({ f: 320 * r, to: 90, t: 0.1, v: 0.34, type: 'triangle' }); break;
      case 'boltS': H({ f: 3300 * r, to: 1200, t: 0.055, v: 0.26 }); T({ f: 430 * r, to: 170, t: 0.05, v: 0.18, type: 'triangle' }); break;
      case 'fire': H({ f: 400, to: 1500, t: 0.3, v: 0.4, q: 0.7, a: 0.03 }); T({ f: 180, to: 360, t: 0.2, v: 0.12, type: 'sawtooth' }); break;
      case 'frost': for (let i = 0; i < 3; i++) T({ f: (1500 + i * 420) * r, to: 2600, t: 0.13, v: 0.08, at: i * 0.02 }); H({ f: 6000, to: 8500, t: 0.12, v: 0.15 }); break;
      case 'spirit': T({ f: 520 * r, to: 880, t: 0.26, v: 0.12, a: 0.03 }); T({ f: 780 * r, to: 1310, t: 0.3, v: 0.08, a: 0.05 }); break;
      case 'zap': H({ f: 4600, to: 900, t: 0.18, v: 0.5, q: 3 }); T({ f: 110 * r, to: 60, t: 0.16, v: 0.28, type: 'sawtooth' }); T({ f: 1900 * r, to: 300, t: 0.1, v: 0.12, type: 'square' }); break;
      case 'light': T({ f: 660, to: 1320, t: 0.35, v: 0.14, a: 0.02 }); T({ f: 990, to: 1980, t: 0.4, v: 0.08, a: 0.04 }); break;
      case 'boom': T({ f: 130, to: 28, t: 0.6, v: 0.9 }); H({ f: 1400, to: 70, t: 0.6, v: 0.85, type: 'lowpass' }); H({ f: 3000, to: 800, t: 0.08, v: 0.5 }); break;
      case 'meteor': T({ f: 1300, to: 130, t: 0.95, v: 0.16, type: 'sawtooth', a: 0.2 }); H({ f: 2600, to: 280, t: 0.95, v: 0.35, a: 0.3 }); break;
      case 'bash': T({ f: 210, to: 40, t: 0.5, v: 0.85 }); T({ f: 700, to: 520, t: 0.7, v: 0.16, type: 'triangle' }); H({ f: 1700, to: 200, t: 0.35, v: 0.6 }); break;
      case 'roar': T({ f: 95, to: 150, t: 0.55, v: 0.32, type: 'sawtooth', a: 0.08 }); H({ f: 500, to: 900, t: 0.5, v: 0.3, a: 0.08 }); break;
      case 'volley': for (let i = 0; i < 4; i++) H({ f: 1400, to: 3000, t: 0.12, v: 0.25, at: i * 0.05, a: 0.03 }); break;
      case 'blink': T({ f: 240, to: 1500, t: 0.17, v: 0.2, a: 0.01 }); H({ f: 700, to: 4600, t: 0.2, v: 0.3 }); break;
      case 'dodge': H({ f: 500, to: 1500, t: 0.16, v: 0.24, a: 0.04 }); break;
      case 'throw': H({ f: 700, to: 1500, t: 0.12, v: 0.25, a: 0.03 }); break;
      case 'fuse': H({ f: 5200, to: 7600, t: 0.7, v: 0.2, a: 0.05 }); T({ f: 300, to: 900, t: 0.7, v: 0.09, type: 'square', a: 0.1 }); break;
      case 'hex': T({ f: 330 * r, to: 150, t: 0.35, v: 0.16, type: 'sawtooth' }); T({ f: 495 * r, to: 210, t: 0.35, v: 0.1 }); break;
      case 'bite': H({ f: 1700, to: 500, t: 0.08, v: 0.4 }); break;
      case 'spit': H({ f: 900, to: 260, t: 0.22, v: 0.42, q: 2 }); T({ f: 260, to: 90, t: 0.16, v: 0.2 }); break;
      case 'hurt': T({ f: 170, to: 65, t: 0.18, v: 0.5, type: 'triangle' }); H({ f: 700, to: 220, t: 0.14, v: 0.4 }); break;
      case 'down': T({ f: 330, to: 80, t: 0.9, v: 0.34, type: 'triangle' }); T({ f: 247, to: 60, t: 1.1, v: 0.26, at: 0.12 }); break;
      case 'revive': [392, 523, 659, 784].forEach((f, i) => T({ f, t: 0.5, v: 0.16, at: i * 0.07 })); break;
      case 'coin': T({ f: 1250 * r, t: 0.07, v: 0.09, type: 'square' }); T({ f: 1880 * r, t: 0.16, v: 0.08, type: 'square', at: 0.05 }); break;
      case 'heal': [523, 784, 1047].forEach((f, i) => T({ f, t: 0.5, v: 0.14, at: i * 0.06, a: 0.03 })); break;
      case 'chest': [330, 440, 554, 740].forEach((f, i) => T({ f, t: 0.32, v: 0.14, at: 0.1 + i * 0.08, type: 'triangle' })); H({ f: 500, to: 220, t: 0.25, v: 0.35 }); break;
      case 'take': T({ f: 440, to: 660, t: 0.14, v: 0.18, type: 'triangle' }); T({ f: 880, t: 0.26, v: 0.13, at: 0.08, type: 'triangle' }); H({ f: 4000, t: 0.08, v: 0.2 }); break;
      case 'swap': H({ f: 3200, to: 4800, t: 0.08, v: 0.2 }); break;
      case 'join': T({ f: 440, t: 0.16, v: 0.18, type: 'triangle' }); T({ f: 660, t: 0.28, v: 0.18, at: 0.1, type: 'triangle' }); break;
      case 'horn': [[146.8, 0], [220, 0.32], [146.8, 0.75]].forEach(([f, d]) => { T({ f, t: 0.8, v: 0.22, type: 'sawtooth', at: d, a: 0.07 }); T({ f: f * 1.005, t: 0.85, v: 0.16, type: 'sawtooth', at: d, a: 0.09 }); }); break;
      case 'clear': [392, 494, 587, 784, 988].forEach((f, i) => T({ f, t: 0.9, v: 0.15, at: i * 0.09, a: 0.01, type: 'triangle' })); break;
      case 'over': [294, 277, 233, 147].forEach((f, i) => T({ f, t: 1.3, v: 0.22, at: i * 0.34, type: 'triangle', a: 0.03 })); break;
      case 'bossRoar': T({ f: 70, to: 42, t: 1.5, v: 0.75, type: 'sawtooth', a: 0.15 }); T({ f: 104, to: 58, t: 1.4, v: 0.4, type: 'square', a: 0.2 }); H({ f: 420, to: 130, t: 1.5, v: 0.7, a: 0.15, q: 0.6 }); break;
      case 'bossDie': T({ f: 160, to: 22, t: 2.4, v: 0.9, type: 'sawtooth' }); H({ f: 2400, to: 60, t: 2.3, v: 0.8, type: 'lowpass' }); break;
      default:
    }
  }
  /** A slow D-minor pulse; drums and strings join as the fight heats up. */
  music() {
    const c = this.ctx; if (!this.on) return; const beat = 60 / 104 / 2; if (this.next < c.currentTime - 1) this.next = c.currentTime + 0.05;
    while (this.next < c.currentTime + 0.18) {
      const s = this.step++, at = this.next - c.currentTime, bar = Math.floor(s / 16), i = s % 16, I = this.intensity, ch = [[146.8, 174.6, 220], [116.5, 146.8, 174.6], [130.8, 164.8, 196], [110, 138.6, 164.8]][Math.floor(bar / 2) % 4], m = this.mus;
      if (i === 0) for (const f of ch) { this.tone(m, { f: f / 2, t: beat * 17, v: 0.075, type: 'sawtooth', at, a: 1.1 }); this.tone(m, { f: f * 1.003, t: beat * 17, v: 0.06, type: 'triangle', at, a: 1.4 }); }
      if (I < 0.3 ? s % 4 === 0 && (s * 7) % 5 < 3 : true) { const f = ch[(s * 5 + (s >> 3)) % 3] * (I < 0.3 ? 4 : (s % 8 < 6 ? 2 : 4)); this.tone(m, { f, t: I < 0.3 ? 1.4 : 0.22, v: I < 0.3 ? 0.07 : 0.035 + I * 0.045, type: I < 0.3 ? 'sine' : 'triangle', at }); }
      if (I > 0.25) { if (i % 8 === 0 || (I > 0.6 && i % 8 === 3)) { this.tone(m, { f: 105, to: 36, t: 0.28, v: 0.55 * I + 0.15, at }); } if (i % 8 === 4) this.hiss(m, { f: 1700, to: 700, t: 0.16, v: 0.16 + I * 0.16, at }); if (I > 0.5) this.hiss(m, { f: 8500, t: 0.035, v: i % 2 ? 0.05 : 0.1, type: 'highpass', at }); if (i % 4 === 0 || (I > 0.75 && i % 4 === 2)) this.tone(m, { f: ch[0] / 2, t: 0.22, v: 0.16 + I * 0.1, type: 'sawtooth', at }); }
      this.next += beat;
    }
  }
}
const GAP = { hit: 0.035, bones: 0.05, coin: 0.05, swing: 0.05, boom: 0.06, zap: 0.06, block: 0.07, boltS: 0.05, hurt: 0.08, hex: 0.06 };
