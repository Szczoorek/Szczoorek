// Diesel engine, torque converter and gearbox (or hydrostatic drive for tracks).
//
//  - The crankshaft is a flywheel: fuel torque turns it, friction, pumps and the drive hold it back.
//  - Full torque needs boost, and the turbo takes a moment to spin up.
//  - Wheeled machines have a torque converter that multiplies torque at a standstill, a lock-up
//    clutch, and a powershift gearbox that changes up and down by itself.
//  - Tracked machines pump oil to their tracks. When the engine is pulled down too far the pumps ease off.
import { clamp } from './noise.js';

const RAD = Math.PI / 30, TOP = 2150, CURVE = [[0, 0.3], [600, 0.6], [900, 0.84], [1200, 1], [1500, 1], [1800, 0.93], [2000, 0.84], [2300, 0.7]];
// Full-load torque against its peak, at n rev/min
export const curve = n => { for (let i = 1; i < CURVE.length; i++) if (n < CURVE[i][0]) { const [a, p] = CURVE[i - 1], [b, q] = CURVE[i]; return p + (q - p) * (n - a) / (b - a); } return 0.7; };

export class Engine {
  constructor(spec) {
    this.power = spec.power / 0.9; this.peak = this.power / (0.84 * 2000 * RAD); this.J = this.peak / 560; this.gears = spec.gears || null; this.R = spec.gearR || 1;
    this.n = 0; this.fuel = 0; this.boost = 0; this.load = 0; this.gear = 1; this.shift = 0; this.since = 9; this.pedal = 0; this.lock = false; this.avail = 0; this.crank = 0; this.busy = 0; this.shifts = 0; this.Ka = 0.9 * this.peak / (1750 * RAD) ** 2;
  }
  get running() { return this.n > 500; }
  full() { return this.peak * curve(this.n) * (0.66 + 0.34 * this.boost); } // torque it can make right now
  ratio(g = this.gear) { return 2000 * RAD / this.gears[g - 1]; }           // turbine speed per m/s on the road

  // ask: { on, levers: any lever used, pump: hydraulic power W, v: wheel speed m/s, want: force the driver wants at the wheels N, dir, tracks: power W into the tracks }
  step(dt, ask) {
    const w = Math.max(this.n * RAD, 1), max = this.full(); const drag = this.peak * (0.03 + (0.04 + 0.08 * this.n / 2000) * (1 - this.fuel)); 
    // The pumps cut their stroke as the engine is dragged down, so a stalled bucket makes it labour but not die.
    let pull = Math.min(ask.pump / 0.8 / Math.max(w, 60), max * 0.96 * clamp((this.n - 800) / 400));
    if (this.gears) pull += this.drive(dt, ask, w, max); else pull += ask.tracks / 0.8 / Math.max(w, 60);
    // Governor: holds idle, or working speed while the levers are in use, and never lets it over-rev.
    this.busy = ask.levers ? 4 : Math.max(0, this.busy - dt); const hold = this.busy > 0 ? ask.work || 1800 : ask.ready ? 1500 : 760; // ready: held on the brake with the throttle down
    let fuel = ask.on && this.n > 220 ? Math.max(clamp((hold + 50 - this.n) / 110), this.pedal * clamp((TOP - this.n) / 90)) : 0;
    this.fuel += (fuel - this.fuel) * Math.min(1, dt * 14);
    this.crank = ask.on && this.n < 420 ? (this.crank + dt) % 4 : 0; const start = this.crank > 0 && this.crank < 3 ? this.peak * 0.32 * clamp((300 - this.n) / 160) : 0;
    this.n = Math.max(0, (w + (this.fuel * max + start - pull * clamp(this.n / 400) - (this.n > 3 ? drag : 0)) / this.J * dt) / RAD); if (!ask.on && this.n < 12) this.n = 0;
    this.load += (clamp(this.fuel * max / (this.peak * curve(this.n)) * 1.02) - this.load) * Math.min(1, dt * 12);
    const b = clamp(this.fuel * 1.05 * (this.n - 700) / 800); this.boost += (b - this.boost) * Math.min(1, dt * (b > this.boost ? 2.6 : 3));
  }
  drive(dt, ask, w, max) {
    const v = Math.abs(ask.v), nt = v * this.ratio() / RAD, go = Math.abs(ask.want) > 1; this.since += dt;
    if (ask.dir !== this.dir && ask.dir) { this.dir = ask.dir; if (this.gear > 1) { this.gear = 1; this.lock = false; } }
    // Shifts up near full speed when working hard, early when cruising
    const last = this.dir < 0 ? Math.min(3, this.gears.length) : this.gears.length;
    if (this.shift > 0) this.shift -= dt; else if (this.since > 0.7) {
      const up = 1450 + 450 * this.pedal, dn = 880 + 180 * this.pedal; let g = this.gear;
      if (nt > up && g < last && go) g++; else if (nt < dn && g > 1) g--;
      if (g !== this.gear) { this.gear = g; this.shift = 0.28; this.since = 0; this.shifts++; this.lock = false; }
    }
    const k = this.ratio(), wt = v * k, sr = wt / w; if (this.shift > 0 || wt < 95) this.lock = false; else if (sr > 0.84 && sr < 1.15 && this.since > 0.4) this.lock = true;
    let load, out; const cut = this.shift > 0 ? 0.25 : 1;
    if (this.lock) { load = clamp((w - wt) * this.J * 60, -this.peak * 0.4, this.peak * 1.5) * cut; out = load; }
    else { const tr = Math.max(1, 2.5 - 1.9 * sr), cap = clamp((1 - sr) * 3, -0.3, 1); load = go || v > 0.3 ? this.Ka * w * w * cap * cut * clamp((this.n - 450) / 250) : 0; out = load * tr; if (!go) load *= 0.15; }
    this.avail = Math.max(0, out * k * 0.9);  // force at the tyres
    // The driver presses the pedal until the machine gets the push it needs.
    const most = Math.max(1, max * (this.lock ? 1 : Math.max(1, 2.5 - 1.9 * sr)) * k * 0.9), p = go && ask.want > 0 ? clamp(ask.want / most * 1.08 + 0.04) : 0; this.pedal += (p - this.pedal) * Math.min(1, dt * (p > this.pedal ? 7 : 12)); if (this.shift > 0) this.pedal *= 0.9;
    return load;
  }
  // Hydraulic power there is for the arm at this speed
  get oil() { return this.full() * this.n * RAD * 0.8 * clamp((this.n - 800) / 400); }
  // Power the pumps of a hydrostatic drive may take without stalling the engine
  spare(pump) { return Math.max(0, this.full() * this.n * RAD * clamp((this.n - 1150) / 550) - pump / 0.8) * 0.8; }
}
