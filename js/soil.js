// Deformable ground: bedrock + compact soil + loose soil on a 512x512 grid of 20 cm cells.
//
//  - Digging turns compact soil into loose soil and it swells by 20 %, as real ground does.
//  - Loose soil avalanches. It starts to slide at a steeper angle than the one it stops at
//    (static/dynamic friction hysteresis), and both angles depend on grain type and moisture:
//    damp sand stands up, dry sand runs, saturated sand slumps.
//  - A big slide has momentum. The loose layer then flows like a shallow, frictional fluid (Savage and
//    Hutter, 1989): it takes time to get going, runs out over flat ground and piles up against things.
//  - Compact walls stand steeply but fail once they pass their cohesion limit. Ground that
//    was dug and tamped again never gets back the strength of undisturbed ground.
//  - Every operation conserves mass.
import { height, geology, grassiness, HALF } from './worldgen.js';
export { HALF };
import { clamp } from './noise.js';

export const N = 512, DX = 0.2, CELL = DX * DX, TILE = 16, TN = N / TILE, BULK = 1.2;
export const RHO = 1650;                       // loose soil density, kg/m3
const DIAG = Math.SQRT2 * DX, G = 9.81, DT = 1 / 60, FILM = 0.03; // thinner layers trickle rather than slide

const rowsOf = (t, f) => { const x = (t % TN) * TILE, z = (t / TN | 0) * TILE; for (let j = z; j < z + TILE; j++) f(j * N + x, j * N + x + TILE); };

export class Soil {
  constructor() {
    const n = N * N, f = () => new Float32Array(n);
    this.R = f(); this.C = f(); this.L = f(); this.H = f();
    this.E = f(); this.K = f(); this.G = f();  // loose composition: earth, clay, gravel (rest is sand)
    this.M = f();                              // moisture 0..1
    this.F = f();                              // fluidity: recently moving grains
    this.T = f();                              // tamped: how far wheels have already pressed the loose soil down, m
    this.grass = f();
    this.I = f();                              // top of the undisturbed ground
    this.jit = f(); this.hot = new Uint8Array(TN * TN); this.run = new Uint8Array(TN * TN); this.flows = []; // tiles with a slide in them, and for how many more steps
    this.ux = f(); this.uz = f(); this.ax = f(); this.az = f(); this.lm = f(); this.ph = f(); this.pt = new Int32Array(N * N).fill(-9); // speed of the sliding layer across each cell's far faces
    this.H0 = f(); this.zs = f(); this.zg = f();
    this.act = new Uint8Array(TN * TN);
    this.dirtyH = new Uint8Array(TN * TN).fill(1);
    this.dirtyM = new Uint8Array(TN * TN).fill(1);
    this.matA = new Uint8Array(n * 4); this.matB = new Uint8Array(n * 4);
    this.tmp = { e: 0, k: 0, g: 0, m: 0, v: 0 };
    this.erase = [];                           // cells whose tyre marks must be wiped
    this.frame = 0; this.roar = { p: 0, x: 0, z: 0, wet: 0, ear: null }; this.slide = 0; this.moistRow = 0;
    for (let j = 0, i = 0; j < N; j++) for (let k = 0; k < N; k++, i++) {
      const x = (k + 0.5) * DX - HALF, z = (j + 0.5) * DX - HALF, y = height(x, z), g = geology(x, z);
      this.zs[i] = g.sand; this.zg[i] = g.gravel; this.H0[i] = y; this.H[i] = y;
      this.R[i] = Math.min(y - 1.2, -4.2 + 0.03 * Math.abs(x));
      const loose = 0.03 + 0.5 * g.sand * clamp((y > 0.02 ? 0.35 : 0.2)) + 0.04 * g.gravel;
      this.L[i] = loose; this.C[i] = this.I[i] = y - loose; this.jit[i] = 0.87 + 0.26 * ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
      this.M[i] = 0.18 + 0.1 * (1 - g.sand);
      this.grass[i] = grassiness(x, z, g.sand, g.gravel);
      this.strata(i, 0); this.E[i] = this.tmp.e; this.K[i] = this.tmp.k; this.G[i] = this.tmp.g;
    }
  }

  // Ground composition `d` metres below the original surface.
  strata(i, d) {
    const s = this.zs[i], g = this.zg[i], t = this.tmp;
    let e, k, v;
    if (d < 0.32) { e = 1 - g; k = 0; v = g; }
    else if (d < 1.9) { const a = clamp((d - 0.32) * 5); e = 0.25 + 0.75 * (1 - a); k = 0.75 * a; v = 0; }
    else { e = 0.15; k = 0.25; v = 0.45; }
    const q = 1 - s;
    t.e = e * q; t.k = k * q; t.g = v * q + s * (((this.H0[i] - d) * 1.7 % 1 + 1) % 1 < 0.12 ? 0.35 : 0.03);
    return t;
  }

  idx(x, z) {
    const k = Math.floor((x + HALF) / DX), j = Math.floor((z + HALF) / DX);
    return k < 2 || j < 2 || k > N - 3 || j > N - 3 ? -1 : j * N + k;
  }
  firmAt(x, z) { return this.heightAt(x, z, this.C); } // top of the compact soil
  heightAt(x, z, H = this.H) {
    let u = (x + HALF) / DX - 0.5, v = (z + HALF) / DX - 0.5;
    u = u < 0 ? 0 : u > N - 1.001 ? N - 1.001 : u; v = v < 0 ? 0 : v > N - 1.001 ? N - 1.001 : v;
    const k = u | 0, j = v | 0, fx = u - k, fz = v - j, i = j * N + k;
    return (H[i] * (1 - fx) + H[i + 1] * fx) * (1 - fz) + (H[i + N] * (1 - fx) + H[i + N + 1] * fx) * fz;
  }
  normalAt(x, z, out, r = DX) {
    const dx = this.heightAt(x + r, z) - this.heightAt(x - r, z), dz = this.heightAt(x, z + r) - this.heightAt(x, z - r);
    return out.set(-dx, 2 * r, -dz).normalize();
  }
  touch(i, matter = true) {
    const t = ((i / N | 0) >> 4) * TN + ((i % N) >> 4);
    if (this.act[t] < 24) this.act[t] = 24;
    this.dirtyH[t] = 1; if (matter) this.dirtyM[t] = 1;
  }

  mix(i, a, e, k, g, m) {                      // blend material of thickness a into the top layer
    const l = this.L[i], w = a / ((l < 0.18 ? l : 0.18) + a + 1e-6); this.T[i] *= 1 - w;
    this.E[i] += (e - this.E[i]) * w; this.K[i] += (k - this.K[i]) * w;
    this.G[i] += (g - this.G[i]) * w; this.M[i] += (m - this.M[i]) * w;
  }
  loosen(i, a) {                               // compact -> loose in place
    const max = this.C[i] - this.R[i]; if (a > max) a = max; if (a <= 0) return 0;
    const t = this.strata(i, Math.max(0, this.H0[i] - this.C[i]));
    this.mix(i, a * BULK, t.e, t.k, t.g, Math.max(this.M[i], 0.3));
    this.C[i] -= a; if (this.C[i] < this.I[i]) this.I[i] = this.C[i]; this.L[i] += a * BULK; this.H[i] = this.C[i] + this.L[i];
    this.grass[i] = Math.max(0, this.grass[i] - a * 12);
    return a;
  }
  compact(i, a) {                              // loose -> compact under a wheel or track
    const l = this.L[i]; if (a > l) a = l; if (a <= 0) return;
    this.L[i] -= a; this.C[i] += a / BULK; this.H[i] = this.C[i] + this.L[i];
  }
  // Remove up to `a` metres from the top. Returns swollen (loose) volume and composition in tmp.
  cut(i, a) {
    const t = this.tmp; let need = a - this.L[i];
    if (need > 0) this.loosen(i, need / BULK + 0.002);
    if (a > this.L[i]) a = this.L[i];
    if (a < 0) a = 0;
    this.L[i] -= a; this.H[i] = this.C[i] + this.L[i];
    t.e = this.E[i]; t.k = this.K[i]; t.g = this.G[i]; t.m = this.M[i]; t.v = a * CELL;
    if (a > 1e-4) { this.T[i] = Math.max(0, this.T[i] - a); this.grass[i] = Math.max(0, this.grass[i] - a * 14); this.touch(i); if (a > 0.004) this.wipe(i); }
    return t;
  }
  add(i, v, e, k, g, m) {
    const a = v / CELL; if (a <= 0) return;
    this.mix(i, a, e, k, g, m);
    this.L[i] += a; this.H[i] = this.C[i] + this.L[i]; this.F[i] = 1;
    this.grass[i] = Math.max(0, this.grass[i] - a * 10); this.touch(i);
    if (a > 0.006) this.wipe(i);
  }
  addAt(x, z, v, e, k, g, m) {                 // spread over the four nearest cells
    const u = clamp((x + HALF) / DX - 0.5, 2, N - 4), w = clamp((z + HALF) / DX - 0.5, 2, N - 4);
    const a = u | 0, b = w | 0, fx = u - a, fz = w - b, i = b * N + a;
    this.add(i, v * (1 - fx) * (1 - fz), e, k, g, m); this.add(i + 1, v * fx * (1 - fz), e, k, g, m);
    this.add(i + N, v * (1 - fx) * fz, e, k, g, m); this.add(i + N + 1, v * fx * fz, e, k, g, m);
  }
  // Soil shoved off a tool. It lands on the lowest ground within reach ahead of the
  // tool (d = unit direction), so it spreads as a bow wave and never stacks into a spike.
  shed(x, z, dx, dz, v, e, k, g, m, near = 0.3) {
    let bx = x + dx * near, bz = z + dz * near, low = 1e9;
    for (let q = 0; q < 7; q++) {
      const r = near + (q % 4) * 0.17, s = (q < 4 ? 1 : -1) * (Math.random() * 0.45), a = x + dx * r - dz * s, b = z + dz * r + dx * s, h = this.heightAt(a, b) + 0.12 * r;
      if (h < low) { low = h; bx = a; bz = b; }
    }
    this.addAt(bx, bz, v, e, k, g, m);
  }
  wipe(i) { if (this.erase.length < 700) this.erase.push(i); }

  // Tangent of the angle at which loose soil in this cell comes to rest.
  repose(i) {
    const m = this.M[i], base = (0.6 + 0.12 * this.E[i] + 0.2 * this.K[i] + 0.14 * this.G[i]) * this.jit[i];
    if (this.W && this.W[i] > 0.12) return base * 0.95; // under water grains weigh less but rest at the same angle; it is when the water drains away that wet banks slump
    // Capillary bridges peak in damp soil and vanish when it is dry or saturated.
    const c = m < 0.45 ? 1 + 2.2 * m * m : m < 0.8 ? 1.445 - (m - 0.45) * 1.55 : 0.9 - (m - 0.8) * 1.9;
    return base * (this.G[i] > 0.6 ? 1 : c);
  }
  wallLimit(i) {                               // how steep compact soil can stand
    const s = this.zs[i], m = this.M[i];
    if (this.C[i] - this.I[i] > 0.02) return 1.05;
    return (3.4 - 2.1 * s) * (m > 0.8 ? 1 - (m - 0.8) * 3.4 : 1);
  }

  slip(a, b, dist) {
    const H = this.H; let d = H[a] - H[b], s = a, t = b;
    if (d < 0) { d = -d; s = b; t = a; }
    if (d < 0.3 * dist) return;
    if (this.L[s] > 1e-4 && !(this.fluid && this.L[s] > FILM)) {
      const F = this.F, stop = this.repose(s) * dist * this.held(s);
      const thr = stop * (1.28 - 0.28 * (F[s] > F[t] ? F[s] : F[t]));
      if (d > thr) {
        let q = (d - stop) * 0.21; if (q > this.L[s]) q = this.L[s];
        if (q > 1e-5) {
          this.mix(t, q, this.E[s], this.K[s], this.G[s], this.M[s]);
          this.L[s] -= q; H[s] -= q; this.L[t] += q; H[t] += q;
          if (q > 0.008) this.hot[((s / N | 0) >> 4) * TN + ((s % N) >> 4)] = 1;
          if (q > 0.0006) { F[s] = 1; F[t] = 1; this.slide += q; }
          this.grass[t] = Math.max(0, this.grass[t] - q * 5);
          this.touch(s); this.touch(t);
        }
      }
    }
    const wall = this.C[s] - H[t];
    if (wall > 0.25 * dist) {
      const over = wall - this.wallLimit(s) * dist; // below 4 mm a face holds, so that settled ground can go to sleep
      if (over > 0.004) { this.loosen(s, Math.min(0.05, over * 0.3)); this.F[s] = 1; this.touch(s); }
    }
  }

  relax() {
    this.slide = 0; this.sweep(false); this.flow();
  }
  // What stands on a cell, as metres of extra soil. Friction grows with it, so sand under a track stays put instead of running out from below.
  bear(i, head) { if (this.pt[i] === this.frame && this.ph[i] > head) return; this.pt[i] = this.frame; this.ph[i] = head; }
  held(i) { return this.frame - this.pt[i] < 3 ? 1 + this.ph[i] / (this.L[i] + 0.02) : 1; }
  // Speed of the sliding surface in cell i, taken off the velocity v of whatever touches it. Slides carry things along.
  // The slide moves along the slope, so for tracks and wheels standing on one (`slope`) it has a downward part too; a body punching into sand makes its own hollow. Something heavy that sinks `sink` metres in stands partly on the firm ground below a thin slide.
  drift(i, v, sink = 0, slope = false) {
    if (!this.run[((i / N | 0) >> 4) * TN + ((i % N) >> 4)]) return v; const H = this.H, k = sink > 0 ? this.L[i] / (this.L[i] + sink) : 1, x = k * 0.5 * (this.ux[i] + this.ux[i - 1]), z = k * 0.5 * (this.uz[i] + this.uz[i - N]);
    v.x -= x; v.z -= z; if (slope) v.y -= (x * (H[i + 1] - H[i - 1]) + z * (H[i + N] - H[i - N])) / (2 * DX); return v;
  }
  // Slides with momentum, in the tiles where the slow creep above cannot keep up.
  flow() {
    const { run, flows, hot, L, H, F, ux, uz, ax, az, lm } = this; flows.length = 0;
    for (let t = 0; t < TN * TN; t++) if (hot[t]) { hot[t] = 0; const x = t % TN, z = t / TN | 0; for (let b = Math.max(0, z - 1); b <= Math.min(TN - 1, z + 1); b++) for (let a = Math.max(0, x - 1); a <= Math.min(TN - 1, x + 1); a++) run[b * TN + a] = Math.max(run[b * TN + a], b === z && a === x ? 12 : 3); }
    for (let t = 0; t < TN * TN; t++) if (run[t]) flows.push(t); if (!flows.length) return;
    const each = f => { for (const t of flows) { const tz = t / TN | 0, tx = t % TN, x1 = Math.min(N - 4, tx * TILE + TILE), z1 = Math.min(N - 4, tz * TILE + TILE); for (let j = Math.max(3, tz * TILE); j < z1; j++) f(j * N + Math.max(3, tx * TILE), j * N + x1, t); } };
    const c = G * DT / DX, k = DT / DX;
    // Pressure and carried momentum. Slopes steeper than 1:1 push no harder than free fall allows.
    each((a, b) => { for (let i = a; i < b; i++) for (let d = 0; d < 2; d++) {
      const o = d ? N : 1, l = d ? 1 : N, u = d ? uz : ux, v = d ? ux : uz, out = d ? az : ax, j = i + o, dh = H[i] - H[j], s = dh > 0 ? i : j; if (L[s] < FILM) { out[i] = 0; continue; }
      const ui = u[i]; let w = ui + c * dh;
      if (ui !== 0) { const q = 0.25 * (v[i] + v[j] + v[i - l] + v[j - l]); w -= k * (ui > 0 ? ui * (ui - u[i - o]) : ui * (u[j] - ui)) + k * (q > 0 ? q * (ui - u[i - l]) : q * (u[i + l] - ui)); }
      out[i] = w;
    } });
    // Friction, against the direction of motion. Ground at rest has to be steeper to let go than to keep sliding.
    each((a, b) => { for (let i = a; i < b; i++) for (let d = 0; d < 2; d++) {
      const o = d ? N : 1, l = d ? 1 : N, u = d ? uz : ux; let w = (d ? az : ax)[i]; const p = d ? ax : az; if (w === 0) { u[i] = 0; continue; }
      const j = i + o, q = 0.25 * (p[i] + p[j] + p[i - l] + p[j - l]), V = Math.sqrt(w * w + q * q), s = w > 0 ? i : j, still = u[i] === 0;
      if (this.W && this.W[s] > 0.1) w *= 0.94; // water holds a slide back
      const m = this.repose(s) * this.held(s) * (still ? 1.28 - 0.28 * F[s] : 1) * G * DT; let r = V > m ? w * (1 - m / V) : 0; if (r < 0.006 && r > -0.006) r = 0; const cap = 1.6 * Math.sqrt(G * L[s]) + 0.2; u[i] = r > cap ? cap : r < -cap ? -cap : r;
    } });
    each((a, b) => { for (let i = a; i < b; i++) { let o = 0; if (ux[i] > 0) o += ux[i]; if (ux[i - 1] < 0) o -= ux[i - 1]; if (uz[i] > 0) o += uz[i]; if (uz[i - N] < 0) o -= uz[i - N]; o *= k; lm[i] = o > 0.9 ? 0.9 / o : 1; } });
    const R = this.roar; let P = 0, X = 0, Z = 0, Mo = 0; // what the slide grinds away as heat, W per m2 of cell, and where, for the sound
    each((a, b, t) => { let fast = 0; const near = R.ear ? 1 / (1 + (((t % TN + 0.5) * TILE * DX - HALF - R.ear.x) ** 2 + (((t / TN | 0) + 0.5) * TILE * DX - HALF - R.ear.z) ** 2) / 300) : 1; for (let i = a; i < b; i++) for (let d = 0; d < 2; d++) {
      const u = (d ? uz : ux)[i]; if (u === 0) continue; const j = i + (d ? N : 1), s = u > 0 ? i : j, r = u > 0 ? j : i, v = u > 0 ? u : -u, q = v * k * L[s] * lm[s]; if (q < 1e-7) continue;
      this.mix(r, q, this.E[s], this.K[s], this.G[s], this.M[s]); L[s] -= q; H[s] -= q; L[r] += q; H[r] += q; this.slide += q; const e = q * v * near; P += e; X += e * (i % N); Z += e * (i / N | 0); Mo += e * this.M[s]; F[s] = F[r] = 1; if (v > fast) fast = v;
      if (q > 1e-4) this.grass[r] = Math.max(0, this.grass[r] - q * 5); this.touch(s); this.touch(r);
    } if (fast > 0.12) run[t] = Math.max(run[t], 10); });
    if (P > 0) { R.p += P * CELL * RHO / DT; R.x = X / P * DX - HALF; R.z = Z / P * DX - HALF; R.wet = Mo / P; }
    for (const t of flows) if (!--run[t]) rowsOf(t, (a, b) => { ux.fill(0, a, b); uz.fill(0, a, b); });
  }
  sweep() {
    const act = this.act, F = this.F, run = this.run, flip = this.frame++ & 1;
    for (let q = 0; q < TN * TN; q++) {
      const t = flip ? TN * TN - 1 - q : q;
      if (!act[t]) continue; act[t]--; this.fluid = run[t] > 0;
      const tz = t / TN | 0, tx = t % TN;
      const x0 = Math.max(2, tx * TILE), x1 = Math.min(N - 3, tx * TILE + TILE), z0 = Math.max(2, tz * TILE), z1 = Math.min(N - 3, tz * TILE + TILE);
      for (let b = z0; b < z1; b++) {
        const j = flip ? z1 - 1 - (b - z0) : b;
        for (let a = x0; a < x1; a++) {
          const i = j * N + (flip ? x1 - 1 - (a - x0) : a);
          this.slip(i, i + 1, DX); this.slip(i, i + N, DX);
          this.slip(i, i + N + 1, DIAG); this.slip(i + 1, i + N, DIAG);
          F[i] *= 0.9;
        }
      }
      this.dirtyM[t] = 1;
    }
  }

  // Wetting by water, capillary spread and slow drying; a band of rows per call.
  moisture(W, rain, dt) {
    const M = this.M, H = this.H, rows = 16, table = this.table;
    for (let n = 0; n < rows; n++) {
      const j = this.moistRow = this.moistRow >= N - 3 ? 2 : this.moistRow + 1;
      for (let k = 2; k < N - 2; k++) {
        const i = j * N + k; let m = M[i], o = m;
        if (W[i] > 0.004) m += (1 - m) * 0.3;
        else {
          let s = 0;                           // capillary rise from wetter neighbours
          for (const q of [i - 1, i + 1, i - N, i + N]) { const y = H[q] + W[q] + 0.5 - H[i]; if (M[q] > m && y > 0) s += (M[q] * 0.86 - m) * (y > 0.5 ? 1 : y * 2); }
          if (s > 0) m += s * 0.05;
          if (table) { const y = H[i] - table.at(i); if (y < 0.55) { const d = y < 0.02 ? 1 : 0.78 - Math.max(0, y - 0.1) * 1.1; if (d > m) m += (d - m) * 0.15; } }
          m += rain * 0.02 * (1 - m);
          m -= (m - 0.16) * 0.0012;
        }
        if (Math.abs(m - o) > 2e-4) { M[i] = m; const t = (j >> 4) * TN + (k >> 4); this.dirtyM[t] = 1; if (m > 0.75 && o <= 0.75) this.touch(i); }
      }
    }
  }

  pack(t) {                                    // sim fields -> texture bytes for one tile
    const tz = t / TN | 0, tx = t % TN, A = this.matA, B = this.matB;
    for (let j = tz * TILE; j < tz * TILE + TILE; j++) for (let k = tx * TILE; k < tx * TILE + TILE; k++) {
      const i = j * N + k, p = i * 4, l = clamp(this.L[i] * 30);
      let e = this.E[i], c = this.K[i], g = this.G[i];
      if (l < 1) { const s = this.strata(i, Math.max(0, this.H0[i] - this.C[i])); e = s.e + (e - s.e) * l; c = s.k + (c - s.k) * l; g = s.g + (g - s.g) * l; }
      A[p] = e * 255; A[p + 1] = c * 255; A[p + 2] = g * 255; A[p + 3] = clamp(this.L[i] * 8) * 255;
      B[p] = this.M[i] * 255; B[p + 1] = this.grass[i] * 255; B[p + 2] = this.F[i] * 255; B[p + 3] = clamp(Math.abs(this.H[i] - this.H0[i]) * 6) * l * 255; // turned over
    }
  }
  volume() { let v = 0; for (let i = 0; i < N * N; i++) v += this.L[i] + this.C[i] * BULK; return v * CELL; } // loose-equivalent m3
}
