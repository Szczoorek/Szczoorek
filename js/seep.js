// Groundwater: Darcy flow through the soil on a coarse grid (0.8 m), after Boussinesq.
//
// Every node has a water table. Ponds and the creek leak into it through their silty beds, it spreads
// faster in sand than in clay, and it comes out wherever the ground is dug below it. The sand is as
// permeable as fine, clean gravel, so that a pit fills while you watch.
import { N, CELL } from './soil.js';

const Q = 4, M = N / Q, A = CELL * Q * Q, SY = 0.22, FLOOR = -5.5, FAR = -1.25, SLICE = 10; // SY: share of the soil that is drainable pores

export class Seep {
  constructor(soil, water) {
    this.soil = soil; this.water = water; this.row = 1; this.lost = 0; this.inflow = 0;
    const h = this.h = new Float32Array(M * M), K = this.K = new Float32Array(M * M), low = new Float32Array(M * M), pin = new Uint8Array(M * M);
    for (let b = 0; b < M; b++) for (let a = 0; a < M; a++) {
      const n = b * M + a; let s = 1e9, w = 0, l = 0, z = 0;
      for (let j = 0; j < Q; j++) for (let k = 0; k < Q; k++) { const i = (b * Q + j) * N + a * Q + k; z += soil.zs[i] / 16; s = Math.min(s, soil.H[i] + water.W[i]); if (water.W[i] > 0.05) { w++; l += soil.H[i] + water.W[i]; } }
      K[n] = 1.5e-4 + 0.005 * z * z * z; low[n] = s; const edge = a < 1 || b < 1 || a > M - 2 || b > M - 2; pin[n] = w > 4 || edge ? 1 : 0; h[n] = w > 4 ? l / w : Math.min(FAR, s - 0.1);
    }
    // Where the table settles over the years, before anyone digs
    for (let it = 0; it < 260; it++) for (let n = M + 1; n < M * M - M; n++) if (!pin[n]) { const c = K[n], e = c * K[n + 1] / (c + K[n + 1]), w = c * K[n - 1] / (c + K[n - 1]), s = c * K[n + M] / (c + K[n + M]), t = c * K[n - M] / (c + K[n - M]); let v = (e * h[n + 1] + w * h[n - 1] + s * h[n + M] + t * h[n - M]) / (e + w + s + t); v = h[n] + 1.6 * (v - h[n]); h[n] = v < low[n] - 0.05 ? v : low[n] - 0.05; }
    this.h0 = h.slice();
  }
  at(i) { return this.h[((i / N | 0) >> 2) * M + ((i % N) >> 2)]; }
  // A band of rows per call; all of the ground every SLICE steps.
  step(DT) {
    const { h, K, soil, water } = this, H = soil.H, W = water.W, dt = DT * SLICE, rows = Math.ceil(M / SLICE);
    for (let r = 0; r < rows; r++) {
      const b = this.row = this.row >= M - 2 ? 1 : this.row + 1; if (b === 1) this.inflow *= 0.7;
      for (let a = 1; a < M - 1; a++) {
        const n = b * M + a, k = K[n];
        for (let m = n + 1; ; m = n + M) { const t = 2 * k * K[m] / (k + K[m]) * (Math.max(h[n], h[m]) - FLOOR), v = t * (h[n] - h[m]) * dt / (SY * A); h[n] -= v; h[m] += v; if (m !== n + 1) break; }
        const t = h[n], tile = (b >> 2) * (M >> 2) + (a >> 2); if (!water.wet[tile] && t < soil.H[(b * Q + 1) * N + a * Q + 1] - 4) continue;
        let gain = 0;
        for (let j = 0; j < Q; j++) for (let c = 0; c < Q; c++) {
          const i = (b * Q + j) * N + a * Q + c, s = H[i] + W[i];
          if (t > s + 0.004) { let v = Math.min(k * (t - s) / 0.4 * dt, 0.2 * SY * (t - s)); if (v < 4e-4) v = Math.random() * 4e-4 < v ? 4e-4 : 0; // (seeps in drops)
            if (v) { W[i] += v; gain -= v; water.wake(i); this.inflow += v * CELL; } }
          else if (W[i] > 0.004 && t < s) { const v = Math.min(W[i] * 0.5, Math.min(3e-4, 1e-3 * (s - t)) * (0.02 + 0.98 * soil.zs[i]) * dt); W[i] -= v; gain += v; }
        }
        if (gain) h[n] += gain / (16 * SY);
      }
    }
    // Beyond the site the table stays where it is.
    for (let q = 0; q < M; q++) for (const n of [q, (M - 1) * M + q, q * M, q * M + M - 1]) { this.lost += (h[n] - this.h0[n]) * SY * A; h[n] = this.h0[n]; }
  }
  // Water taken up by the ground since the start, m3
  volume() { let v = 0; for (let n = 0; n < M * M; n++) v += this.h[n] - this.h0[n]; return v * SY * A + this.lost; }
}
