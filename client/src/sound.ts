/** Small synthesised sound effects, so there are no audio files to ship. */
import { store } from './util.ts';
type Voice = { type?: OscillatorType; f: [number, number]; d: number; v: number; noise?: number; at?: number; q?: number };
const SOUNDS: Record<string, Voice[]> = {
  step: [{ f: [190, 90], d: 0.06, v: 0.035, noise: 1 }],
  swing: [{ f: [900, 300], d: 0.13, v: 0.09, noise: 1, q: 1.4 }], shoot: [{ type: 'triangle', f: [420, 150], d: 0.1, v: 0.12 }, { f: [2200, 800], d: 0.1, v: 0.06, noise: 1 }], cast: [{ type: 'sine', f: [320, 760], d: 0.22, v: 0.08 }],
  hit: [{ f: [420, 120], d: 0.1, v: 0.2, noise: 1 }], blood: [{ f: [520, 110], d: 0.12, v: 0.22, noise: 1 }, { type: 'triangle', f: [150, 60], d: 0.1, v: 0.16 }], block: [{ type: 'triangle', f: [1450, 1180], d: 0.12, v: 0.07 }, { f: [3400, 2400], d: 0.06, v: 0.07, noise: 1 }],
  hurt: [{ type: 'triangle', f: [190, 80], d: 0.17, v: 0.24 }], die: [{ type: 'sawtooth', f: [210, 46], d: 0.4, v: 0.08 }, { f: [300, 80], d: 0.3, v: 0.12, noise: 1, at: 0.12 }],
  fire: [{ f: [900, 160], d: 0.42, v: 0.2, noise: 1, q: 0.6 }], ice: [{ type: 'sine', f: [2100, 1250], d: 0.24, v: 0.06 }, { type: 'sine', f: [2800, 1900], d: 0.2, v: 0.05, at: 0.05 }], energy: [{ type: 'sawtooth', f: [1300, 180], d: 0.16, v: 0.06 }, { f: [4200, 1200], d: 0.12, v: 0.1, noise: 1 }],
  earth: [{ f: [260, 60], d: 0.32, v: 0.28, noise: 1 }], holy: [{ type: 'sine', f: [880, 1320], d: 0.35, v: 0.07 }, { type: 'sine', f: [1320, 1760], d: 0.35, v: 0.05, at: 0.07 }], death: [{ type: 'sawtooth', f: [120, 50], d: 0.45, v: 0.09 }],
  heal: [{ type: 'sine', f: [523, 784], d: 0.26, v: 0.08 }, { type: 'sine', f: [784, 1046], d: 0.3, v: 0.06, at: 0.1 }], buff: [{ type: 'triangle', f: [330, 660], d: 0.3, v: 0.09 }], teleport: [{ type: 'sine', f: [260, 1400], d: 0.45, v: 0.09 }], poof: [{ f: [700, 200], d: 0.2, v: 0.09, noise: 1 }], splash: [{ f: [1500, 400], d: 0.28, v: 0.13, noise: 1 }],
  level: [523, 659, 784, 1046].map((f, i) => ({ type: 'triangle' as const, f: [f, f] as [number, number], d: 0.34, v: 0.13, at: i * 0.11 })), quest: [659, 784, 988].map((f, i) => ({ type: 'sine' as const, f: [f, f] as [number, number], d: 0.3, v: 0.1, at: i * 0.1 })),
  door: [{ type: 'sawtooth', f: [95, 150], d: 0.24, v: 0.05 }, { f: [420, 120], d: 0.09, v: 0.16, noise: 1, at: 0.22 }], coin: [{ type: 'square', f: [1760, 1760], d: 0.05, v: 0.03 }, { type: 'square', f: [2350, 2350], d: 0.12, v: 0.03, at: 0.05 }], click: [{ type: 'triangle', f: [720, 520], d: 0.035, v: 0.06 }], error: [{ type: 'triangle', f: [170, 130], d: 0.14, v: 0.12 }],
};
export class Sounds {
  volume = store.get('volume', 0.6);
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private last = new Map<string, number>();
  /** Browsers allow audio only after the first click or key press. */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    try {
      this.ctx = new AudioContext();
      this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch { /* no audio device */ }
  }
  at(name: string, distance: number) { if (distance < 15) this.play(name, 1 - distance / 16); }
  play(name: string, gain = 1) {
    const c = this.ctx, def = SOUNDS[name], v = this.volume * gain;
    if (!c || !def || v < 0.02 || c.state !== 'running') return;
    const now = c.currentTime;
    if (now - (this.last.get(name) ?? -1) < 0.05) return;
    this.last.set(name, now);
    const detune = 0.93 + Math.random() * 0.14;
    for (const s of def) {
      const t = now + (s.at ?? 0), g = c.createGain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(s.v * v, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + s.d);
      g.connect(c.destination);
      if (s.noise) {
        const n = c.createBufferSource(), f = c.createBiquadFilter();
        n.buffer = this.noise; n.loop = true; f.type = 'bandpass'; f.Q.value = s.q ?? 0.8;
        f.frequency.setValueAtTime(s.f[0] * detune, t); f.frequency.exponentialRampToValueAtTime(s.f[1] * detune, t + s.d);
        n.connect(f).connect(g); n.start(t, Math.random()); n.stop(t + s.d);
      } else {
        const o = c.createOscillator(); o.type = s.type ?? 'sine';
        o.frequency.setValueAtTime(s.f[0] * detune, t); o.frequency.exponentialRampToValueAtTime(s.f[1] * detune, t + s.d);
        o.connect(g); o.start(t); o.stop(t + s.d);
      }
    }
  }
}
