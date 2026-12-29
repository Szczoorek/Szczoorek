// Tileable noise used by every ground, water and paint shader.
// R smooth fbm, G fine grain, B pebble cells, A ridges and cracks.
import { THREE } from './parts.js';

const S = 512;
function perlin(P, seed) {                     // periodic gradient noise sampler
  const g = new Float32Array(P * P * 2); let s = seed; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < P * P; i++) { const a = r() * 6.2832; g[i * 2] = Math.cos(a); g[i * 2 + 1] = Math.sin(a); }
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const d = (i, j) => { const k = (((yi + j) % P + P) % P * P + ((xi + i) % P + P) % P) * 2; return g[k] * (fx - i) + g[k + 1] * (fy - j); };
    const a = d(0, 0), b = d(1, 0), c = d(0, 1), e = d(1, 1); return (a + (b - a) * u + (c - a) * v + (a - b - c + e) * u * v) * 1.5;
  };
}
export function noiseTexture() {
  const data = new Uint8Array(S * S * 4), n = [4, 8, 16, 32, 64, 128].map((p, i) => perlin(p, 11 + i * 97)), m = [8, 16, 32].map((p, i) => perlin(p, 991 + i * 31));
  const C = 26, px = new Float32Array(C * C), py = new Float32Array(C * C), pr = new Float32Array(C * C); let s = 77; const r = () => (s = (s * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < C * C; i++) { px[i] = r(); py[i] = r(); pr[i] = 0.55 + 0.45 * r(); }
  for (let y = 0, o = 0; y < S; y++) for (let x = 0; x < S; x++, o += 4) {
    const u = x / S, v = y / S; let f = 0, a = 0.5; for (let k = 0; k < 6; k++) { f += a * n[k](u * (4 << k), v * (4 << k)); a *= 0.52; }
    let q = 0; a = 0.5; for (let k = 0; k < 3; k++) { q += a * (1 - Math.abs(m[k](u * (8 << k), v * (8 << k))) * 2); a *= 0.5; }
    const cx = u * C, cy = v * C, ix = Math.floor(cx), iy = Math.floor(cy); let d1 = 9, w = 1;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const k = ((iy + j + C) % C) * C + (ix + i + C) % C, dx = ix + i + px[k] - cx, dy = iy + j + py[k] - cy, d = Math.sqrt(dx * dx + dy * dy) / pr[k]; if (d < d1) { d1 = d; w = pr[k]; } }
    data[o] = 255 * Math.min(1, Math.max(0, 0.5 + f * 0.95)); data[o + 1] = 255 * Math.min(1, Math.max(0, 0.5 + 0.55 * n[5](u * 128, v * 128) + 0.35 * (r() - 0.5)));
    data[o + 2] = 255 * Math.sqrt(Math.max(0, 1 - d1 * d1 * 1.7)) * (0.5 + 0.5 * w); data[o + 3] = 255 * Math.min(1, Math.max(0, q));
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}
