// Shallow water on the soil grid.
//
// The Saint-Venant equations on a staggered grid: gravity waves, Manning bed friction,
// the water's own momentum (so jets shoot out, surges run ahead and waves run up banks)
// and strict volume conservation on wet/dry fronts.
// The flow picks up soil above a critical speed, carries it and drops it again.
import { N, DX, CELL, TILE, TN } from './soil.js';
import { HALF, POND, BASIN } from './worldgen.js';

const G = 9.81, EPS = 1e-4, TH = 0.97, TC = (1 - TH) / 2;

export class Water {
  constructor(soil) {
    const n = N * N, f = () => new Float32Array(n);
    this.soil = soil;
    this.W = f(); this.qx = f(); this.qz = f(); this.lim = f(); this.ux = f(); this.uz = f(); this.ox = f(); this.oz = f(); this.hx = f(); this.hz = f();
    this.S = f(); this.cs = f(); this.foam = f(); this.cf = f(); // suspended soil and foam: amount, concentration
    this.D = f(); this.dcells = [];            // depth displaced by bodies
    this.tex = new Float32Array(n * 4);        // depth, vx, vz, foam
    this.sed = new Uint8Array(n);
    this.wet = new Uint8Array(TN * TN); this.active = []; this.was = new Uint8Array(TN * TN); this.dirty = new Uint8Array(TN * TN).fill(1);
    soil.W = this.W;
    this.springs = []; this.inflow = 0.16; this.rain = 0; this.outflow = 0; this.falls = [];
    for (let i = 0; i < n; i++) {
      const x = (i % N + 0.5) * DX - HALF, z = ((i / N | 0) + 0.5) * DX - HALF;
      if (Math.hypot(x - POND.x, z - POND.z) < POND.r + 1.2 && soil.H[i] < POND.level) this.W[i] = POND.level - soil.H[i];
      if (Math.hypot(x - BASIN.x, z - BASIN.z) < BASIN.r && soil.H[i] < -2.42) this.W[i] = -2.42 - soil.H[i];
      if (Math.hypot(x + 34, z + 38) < 1.2) this.springs.push(i);
      if (this.W[i] > EPS) { this.wet[tileOf(i)] = 1; soil.M[i] = 1; soil.grass[i] = 0; }
    }
  }
  wake(i) { this.wet[tileOf(i)] = 1; }
  add(i, v) { if (i >= 0) { this.W[i] += v / CELL; this.wake(i); } }
  take(i, d) { const w = this.W[i]; if (d > w) d = w; this.W[i] = w - d; return d * CELL; }
  level(x, z) { const i = this.soil.idx(x, z); return i < 0 || this.W[i] < 0.005 ? -1e9 : this.soil.H[i] + this.W[i]; }
  vel(i, out) { const h = Math.max(this.W[i], 0.03); out.x = 0.5 * (this.qx[i] + this.qx[i - 1]) / h; out.z = 0.5 * (this.qz[i] + this.qz[i - N]) / h; return out; }
  displace(i, d) { if (d > 0 && this.W[i] > 0.01) { if (this.D[i] === 0) this.dcells.push(i); if (d > this.D[i]) this.D[i] = d; } }
  // Equal and opposite: water receives the horizontal impulse a body lost to drag, but is never pushed past the body's own speed.
  push(i, vx, vz, jx, jz) {
    const h = this.W[i]; if (h < 0.01) return; const m = 1 / (1000 * CELL), { qx, qz } = this;
    const a = vx * h - qx[i], b = vz * h - qz[i], c = -jx * m, d = -jz * m;
    if (a * c > 0) qx[i] += Math.abs(c) < Math.abs(a) ? c : a; if (b * d > 0) qz[i] += Math.abs(d) < Math.abs(b) ? d : b;
  }

  step(dt) {
    const { soil, W, qx, qz, lim, S, cs, foam, cf, D, active, wet, was } = this, H = soil.H;
    if (this.inflow > 0) for (const i of this.springs) { W[i] += this.inflow * dt / (CELL * this.springs.length); this.wake(i); }
    if (this.rain > 0) {
      const r = this.rain * 4e-6 * dt * 60;    // ponds quickly enough to be seen
      for (let i = 0; i < N * N; i++) W[i] += soil.M[i] > 0.6 ? r : 0;
      wet.fill(1);
    }
    active.length = 0;
    for (let t = 0; t < TN * TN; t++) {
      const x = t % TN;
      const on = wet[t] || (x > 0 && wet[t - 1]) || (x < TN - 1 && wet[t + 1]) || (t >= TN && wet[t - TN]) || (t < TN * TN - TN && wet[t + TN]) ||
        (x > 0 && t >= TN && wet[t - TN - 1]) || (x < TN - 1 && t >= TN && wet[t - TN + 1]) || (x > 0 && t < TN * TN - TN && wet[t + TN - 1]) || (x < TN - 1 && t < TN * TN - TN && wet[t + TN + 1]);
      if (on) { active.push(t); was[t] = 1; }
      else if (was[t]) { was[t] = 0; this.clearTile(t); }
    }
    const c = G * dt / DX, calm = 1 - 0.06 * dt; // small eddies die out in still water
    const spans = this.spans(active);
    // 1. Momentum on cell faces: pressure, bed friction, and the momentum that the water carries along with it.
    const ux = this.ux, uz = this.uz, ox = this.ox, oz = this.oz, hx = this.hx, hz = this.hz; // speed on each face, flow and depth of the last step
    for (let n = 0; n < spans.length; n += 2) for (let i = spans[n], e = spans[n + 1]; i < e; i++) {
      const a = qx[i], b = qz[i]; ox[i] = a; oz[i] = b; ux[i] = a !== 0 && hx[i] > 0 ? a / hx[i] : 0; uz[i] = b !== 0 && hz[i] > 0 ? b / hz[i] : 0;
    }
    const kc = 0.5 * dt / DX;
    for (let a = 0; a < 2; a++) {
      const o = a ? N : 1, l = a ? 1 : N, q = a ? qz : qx, u = a ? uz : ux, Q = a ? oz : ox, P = a ? ox : oz, F = a ? hz : hx; // l, P: across the flow
      for (let n = 0; n < spans.length; n += 2) for (let i = spans[n], e = spans[n + 1]; i < e; i++) {
        const j = i + o, wi = W[i], wj = W[j];
        if (wi < EPS && wj < EPS) { q[i] = F[i] = 0; continue; }
        const hi = H[i], hj = H[j], ei = hi + wi + D[i], ej = hj + wj + D[j], h = (ei > ej ? ei : ej) - (hi > hj ? hi : hj);
        if (h < EPS) { q[i] = F[i] = 0; continue; }
        F[i] = h > 0.004 ? h : 0.004; const v = Q[i], nm = h < 0.05 ? 0.034 : 0.028, ui = u[i];
        let r = h * ((ui + TC * ((Q[i - o] !== 0 ? u[i - o] - ui : 0) + (Q[j] !== 0 ? u[j] - ui : 0))) * calm - c * (ej - ei));
        // Upwind, in the momentum-conserving form of Stelling and Duinmeijer (2003), which gets dam breaks right.
        let k = 0, g = 0, f = Q[i - o] + v; if (f > 0) { k = f; g = f * u[i - o]; }
        f = v + Q[j]; if (f < 0) { k -= f; g -= f * u[j]; }
        f = P[i - l] + P[j - l]; if (f > 0) { k += f; g += f * u[i - l]; }
        f = P[i] + P[j]; if (f < 0) { k -= f; g -= f * u[i + l]; }
        if (k > 0) { let m = 2 * kc / (wi + wj); if (m * k > 0.9) m = 0.9 / k; r += h * m * (g - k * ui); }
        if (v !== 0) r /= 1 + G * dt * nm * nm * (v < 0 ? -v : v) / (h * h * (h > 0.4 ? 0.62 + 0.42 * h : 0.19 + 1.5 * h)); // h^(7/3)
        let m = 3 * Math.sqrt(G * h) + 0.1; m = h * (m > 8 ? 8 : m);
        q[i] = r > m ? m : r < -m ? -m : r;
      }
    }
    // 2. No cell may give away more water than it holds.
    const s = dt / DX;
    for (let n = 0; n < spans.length; n += 2) for (let i = spans[n], e = spans[n + 1]; i < e; i++) {
      const w = W[i];
      if (w <= 0) { lim[i] = 0; cs[i] = cf[i] = 0; continue; }
      let out = 0, v;
      v = qx[i]; if (v > 0) out += v; v = qx[i - 1]; if (v < 0) out -= v;
      v = qz[i]; if (v > 0) out += v; v = qz[i - N]; if (v < 0) out -= v;
      out *= s; lim[i] = out > w ? w / out : 1;
      if (w > 1e-3) { const inv = 1 / w; cs[i] = S[i] * inv; cf[i] = foam[i] * inv; } else cs[i] = cf[i] = 0;
    }
    for (let n = 0; n < spans.length; n += 2) for (let i = spans[n], e = spans[n + 1]; i < e; i++) {
      const a = qx[i], b = qz[i];
      if (a !== 0) qx[i] = a * (a > 0 ? lim[i] : lim[i + 1]);
      if (b !== 0) qz[i] = b * (b > 0 ? lim[i] : lim[i + N]);
    }
    // 3. Continuity, transport, erosion and deposition.
    wet.fill(0); this.falls.length = 0;
    const tex = this.tex, sed = this.sed, dirty = this.dirty;
    for (let n = 0; n < spans.length; n += 2) {
      let any = 0; const i0 = spans[n], i1 = spans[n + 1], t = tileOf(i0);
      for (let i = i0; i < i1; i++) {
        const l = qx[i - 1], r = qx[i], u = qz[i - N], d = qz[i], net = l - r + u - d;
        let w = W[i] + s * net;
        const p = i * 4;
        if (w < EPS) {
          if (w <= 0 && tex[p] === 0) { W[i] = 0; continue; }
          if (w > 0 && S[i] > 0) this.settle(i, Math.min(S[i], w));
          S[i] = 0; foam[i] = 0; W[i] = w <= 0 ? 0 : Math.max(0, w - 2e-5 * dt * 60);
          tex[p] = W[i]; tex[p + 1] = tex[p + 2] = tex[p + 3] = 0;
          if (W[i] > 0) any = 1;
          continue;
        }
        any = 1;
        let sd = S[i] + s * (l * cs[l > 0 ? i - 1 : i] - r * cs[r > 0 ? i : i + 1] + u * cs[u > 0 ? i - N : i] - d * cs[d > 0 ? i : i + N]);
        let fo = foam[i] + s * (l * cf[l > 0 ? i - 1 : i] - r * cf[r > 0 ? i : i + 1] + u * cf[u > 0 ? i - N : i] - d * cf[d > 0 ? i : i + N]);
        const h = w > 0.03 ? w : 0.03, vx = 0.5 * (l + r) / h, vz = 0.5 * (u + d) / h, sp = Math.sqrt(vx * vx + vz * vz);
        const div = (net < 0 ? -net : net) / DX;
        let drop = 0;
        if (sp > 0.7) {
          const e0 = H[i] + w, a = W[i + 1] > 0.01 ? Math.abs(e0 - H[i + 1] - W[i + 1]) : 0, b = W[i + N] > 0.01 ? Math.abs(e0 - H[i + N] - W[i + N]) : 0;
          drop = a > b ? a : b;
        }
        // Foam grows in fast, breaking or plunging water.
        if (sp > 1.1 || div > 0.25 || fo > 0) {
          fo += dt * (Math.max(0, sp - 1.1) * 0.5 + Math.max(0, div - 0.25) * 1.2 + (drop > 0.12 ? 2.5 : 0)) * Math.min(1, w * 6);
          fo *= 1 - dt * 0.55; if (fo > w) fo = w; if (fo < 0) fo = 0;
        }
        if (drop > 0.16 && sp > 1.2 && w > 0.03 && this.falls.length < 60) this.falls.push(i);
        // Bed exchange.
        if (sp > 0.42) {
          const loose = soil.L[i] > 0.002, // The creek and the pond's spillway are armoured with coarse gravel.
            crit = loose ? 0.42 + 2.4 * soil.G[i] * soil.G[i] + 0.35 * soil.K[i] : 0.7 + 0.5 * soil.grass[i] + 0.4 * (1 - soil.zs[i]) + 3 * soil.zg[i] * soil.zg[i];
          // Deep water carries more, and so does thin water running down a steep face: that is how a trickle over a bank cuts back into a gully.
          const steep = w < 0.2 && sp > crit ? Math.hypot(H[i + 1] - H[i - 1], H[i + N] - H[i - N]) / (2 * DX) : 0, cap = Math.max(0, sp - crit) * 0.2 * Math.min(1, Math.max(w * 5, steep * 1.6)) * w;
          if (sd < cap) {
            let e = Math.min((sp - crit) * (loose ? 0.05 : 0.03) * dt, 0.004, cap - sd);
            if (!loose) e = soil.loosen(i, e);
            e = Math.min(e, soil.L[i]);
            if (e > 1e-7) { soil.L[i] -= e; H[i] = soil.C[i] + soil.L[i]; w += e; sd += e; soil.touch(i); }
          }
        }
        if (sd > 1e-7 && sp < 0.9) {
          const e = Math.min(sd, (0.006 + 0.03 * sd / w) * dt * (1 - sp / 0.9), w * 0.5);
          sd -= e; w -= e; this.settle(i, e);
        }
        if (w < 0.02) w -= Math.min(w, 7e-5 * dt); // seepage
        W[i] = w; S[i] = sd < 0 ? 0 : sd; foam[i] = fo;
        tex[p] = w; tex[p + 1] = vx; tex[p + 2] = vz; tex[p + 3] = fo / w;
        const tb = sd / w * 620; sed[i] = tb > 255 ? 255 : tb;
      }
      if (any) wet[t] = 1;
      dirty[t] = 1;
    }
    // Water leaves the map where the creek does.
    for (let k = 3; k < N - 3; k++) for (const i of [(N - 4) * N + k, 3 * N + k, k * N + 3, k * N + N - 4]) if (W[i] > 0) { const o = W[i] * 0.35; this.outflow += o * CELL; W[i] -= o; S[i] *= 0.65; }
    for (const i of this.dcells) D[i] = 0; this.dcells.length = 0;
  }
  spans(tiles) {                               // [start, end) index pairs covering the given tiles
    const o = this.sp || (this.sp = []); o.length = 0;
    for (const t of tiles) {
      const tz = t / TN | 0, tx = t % TN;
      const x0 = Math.max(2, tx * TILE), x1 = Math.min(N - 2, tx * TILE + TILE), z0 = Math.max(2, tz * TILE), z1 = Math.min(N - 2, tz * TILE + TILE);
      for (let j = z0; j < z1; j++) o.push(j * N + x0, j * N + x1);
    }
    return o;
  }
  settle(i, e) {                               // sediment drops out as a sandy silt
    const soil = this.soil; soil.mix(i, e, 0.35, 0.1, 0, 1); soil.L[i] += e; soil.H[i] = soil.C[i] + soil.L[i];
    soil.dirtyH[tileOf(i)] = 1; soil.dirtyM[tileOf(i)] = 1; if (e > 2e-4) soil.touch(i);
  }
  clearTile(t) {
    const q = this.spans([t]);
    for (let n = 0; n < q.length; n += 2) for (let i = q[n]; i < q[n + 1]; i++) {
      this.qx[i] = this.qz[i] = this.ux[i] = this.uz[i] = this.ox[i] = this.oz[i] = this.hx[i] = this.hz[i] = this.W[i] = this.S[i] = this.foam[i] = 0;
      this.tex.fill(0, i * 4, i * 4 + 4);
    }
    this.dirty[t] = 1;
  }
  volume() { let v = 0; for (let i = 0; i < N * N; i++) v += this.W[i]; return v * CELL; }
}

export function tileOf(i) { return ((i / N | 0) >> 4) * TN + ((i % N) >> 4); }

