// Modelling toolkit: bevelled plates, castings, tyres, track shoes, hoses and
// weathered materials. Everything is generated; there are no external assets.
import * as THREE from '../vendor/three.module.min.js';
import { rng } from './noise.js';

const { Vector2, Vector3, Matrix4, Euler, Quaternion } = THREE;
const _m = new Matrix4(), _q = new Quaternion(), _e = new Euler(), ONE = new Vector3(1, 1, 1);
export const mat = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) => new Matrix4().compose(new Vector3(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), typeof s === 'number' ? new Vector3(s, s, s) : s);

export function merge(geos) {                  // non-indexed merge of position/normal/uv
  let n = 0; geos = geos.map(g => g.index ? g.toNonIndexed() : g); for (const g of geos) n += g.attributes.position.count;
  const out = new THREE.BufferGeometry();
  for (const [k, w] of [['position', 3], ['normal', 3], ['uv', 2]]) {
    const a = new Float32Array(n * w); let o = 0;
    for (const g of geos) { const s = g.attributes[k]; if (s) a.set(s.array.subarray(0, s.count * w), o); o += g.attributes.position.count * w; }
    out.setAttribute(k, new THREE.BufferAttribute(a, w));
  }
  return out;
}

// Collects parts by material, then bakes one mesh per material.
export class Kit {
  constructor() { this.map = new Map(); }
  add(material, geo, m) { const g = geo.clone(); if (m) g.applyMatrix4(m); if (m && m.determinant() < 0) flip(g); if (!this.map.has(material)) this.map.set(material, []); this.map.get(material).push(g); return this; }
  mirror(fn) { fn(1); fn(-1); return this; }
  build(group = new THREE.Group()) {
    for (const [m, gs] of this.map) { const mesh = new THREE.Mesh(merge(gs), m); mesh.castShadow = !m.transparent; mesh.receiveShadow = !m.transparent; if (m.transparent) mesh.renderOrder = 5; group.add(mesh); }
    return group;
  }
}
function flip(g) { const n = g.index ? null : g.attributes.position.count; if (!n) return; for (const k in g.attributes) { const a = g.attributes[k], w = a.itemSize; for (let i = 0; i < n; i += 3) for (let c = 0; c < w; c++) { const t = a.array[(i + 1) * w + c]; a.array[(i + 1) * w + c] = a.array[(i + 2) * w + c]; a.array[(i + 2) * w + c] = t; } } }

function rounded(pts, r, seg = 4) {            // polygon with rounded corners
  const s = new THREE.Path(), n = pts.length, P = pts.map(p => new Vector2(p[0], p[1])), R = i => { const v = pts[i][2] ?? r; const a = P[(i + n - 1) % n].distanceTo(P[i]), b = P[(i + 1) % n].distanceTo(P[i]); return Math.min(v, a * 0.48, b * 0.48); };
  const out = [];
  for (let i = 0; i < n; i++) {
    const q = R(i), a = P[(i + n - 1) % n], b = P[i], c = P[(i + 1) % n]; if (q < 1e-3) { out.push(b.clone()); continue; }
    const p0 = b.clone().add(a.clone().sub(b).setLength(q)), p2 = b.clone().add(c.clone().sub(b).setLength(q));
    for (let k = 0; k <= seg; k++) { const t = k / seg; out.push(new Vector2((1 - t) ** 2 * p0.x + 2 * t * (1 - t) * b.x + t * t * p2.x, (1 - t) ** 2 * p0.y + 2 * t * (1 - t) * b.y + t * t * p2.y)); }
  }
  s.setFromPoints(out); return out;
}
// Side profile in XY extruded along Z, centred. Points may carry their own corner radius.
export function prism(pts, depth, o = {}) {
  const b = Math.min(o.bevel ?? 0.012, depth * 0.3), sh = new THREE.Shape(rounded(pts, o.r ?? 0.03, o.seg ?? 4));
  for (const h of o.holes || []) { const p = new THREE.Path(); if (h.length === 3 && typeof h[0] === 'number') p.absarc(h[0], h[1], h[2], 0, Math.PI * 2, true); else p.setFromPoints(rounded(h, o.hr ?? 0.03).reverse()); sh.holes.push(p); }
  const g = new THREE.ExtrudeGeometry(sh, { depth: depth - 2 * b, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: o.bs ?? 2, curveSegments: o.cs ?? 14, steps: 1 });
  g.translate(0, 0, -(depth - 2 * b) / 2); return g;
}
export const plan = (pts, h, o) => prism(pts, h, o).applyMatrix4(mat(0, 0, 0, Math.PI / 2)); // profile in XZ, thickness along Y
export const box = (w, h, d, bevel = 0.012, r) => prism([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], d, { bevel, r: r ?? bevel });
export const cyl = (r, len, seg = 20, r2 = r) => { const c = Math.min(0.008, r * 0.12, len * 0.2); return lathe([[0, -len / 2], [r - c, -len / 2], [r, -len / 2 + c], [r2, len / 2 - c], [r2 - c, len / 2], [0, len / 2]], seg); }; // along Z
export const cylY = (...a) => cyl(...a).applyMatrix4(mat(0, 0, 0, -Math.PI / 2));
export const cylX = (...a) => cyl(...a).applyMatrix4(mat(0, 0, 0, 0, Math.PI / 2));
export function lathe(pts, seg = 32) {         // [radius, z] profile spun round Z, hard edges at sharp corners
  const gs = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [r0, z0] = pts[i], [r1, z1] = pts[i + 1]; if (Math.hypot(r1 - r0, z1 - z0) < 1e-5) continue;
    const g = new THREE.CylinderGeometry(r1, r0, 1, seg, 1, true), p = g.attributes.position; for (let k = 0; k < p.count; k++) p.setY(k, p.getY(k) > 0 ? z1 : z0);
    const nr = (z1 - z0), nz = -(r1 - r0), l = Math.hypot(nr, nz), nn = g.attributes.normal, uv = g.attributes.uv;
    for (let k = 0; k < p.count; k++) { const a = uv.getX(k) * Math.PI * 2; nn.setXYZ(k, Math.sin(a) * nr / l, nz / l, Math.cos(a) * nr / l); }
    gs.push(g.toNonIndexed());
  }
  return merge(gs).applyMatrix4(mat(0, 0, 0, Math.PI / 2));
}
// Smooth lathe for tyres.
export function latheSmooth(pts, seg = 48) { return new THREE.LatheGeometry(pts.map(p => new Vector2(p[0], p[1])), seg).applyMatrix4(mat(0, 0, 0, Math.PI / 2)); }
export function tube(pts, r = 0.02, seg, rs = 8) { const c = new THREE.CatmullRomCurve3(pts.map(p => new Vector3(...p)), false, 'catmullrom', 0.35); return new THREE.TubeGeometry(c, seg ?? pts.length * 7, r, rs, false); }
export function rail(pts, r = 0.018) { return merge(pts.slice(1).map((p, i) => between(pts[i], p, r)).concat(pts.map(p => new THREE.SphereGeometry(r, 8, 6).translate(...p)))); }
export function between(a, b, r, seg = 10) { const A = new Vector3(...a), B = new Vector3(...b), g = new THREE.CylinderGeometry(r, r, A.distanceTo(B), seg, 1); return g.applyMatrix4(new Matrix4().compose(A.clone().add(B).multiplyScalar(0.5), new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), B.clone().sub(A).normalize()), ONE)); }
export const bolt = (r = 0.016) => new THREE.CylinderGeometry(r, r, r * 0.9, 6).applyMatrix4(mat(0, 0, 0, Math.PI / 2));
export function bolts(R, n, z, r = 0.016) { return merge(Array.from({ length: n }, (_, i) => bolt(r).translate(Math.cos(i / n * 6.2832) * R, Math.sin(i / n * 6.2832) * R, z))); }

// Louvred grille in the XY plane facing +Z.
export function louvres(w, h, n) { return merge(Array.from({ length: n }, (_, i) => box(w, h / n * 0.55, 0.012, 0.003).applyMatrix4(mat(0, (i + 0.5) / n * h - h / 2, 0, -0.55)))); }

// ---- running gear
export function gear(r, teeth, w, hole = 0) { const p = []; for (let i = 0; i < teeth; i++) for (const [t, q] of [[-0.3, 0.86], [-0.14, 1], [0.14, 1], [0.3, 0.86]]) { const a = (i + t) / teeth * Math.PI * 2; p.push([Math.cos(a) * r * q, Math.sin(a) * r * q, 0.01]); } return prism(p, w, { r: 0.01, seg: 1, bevel: 0.01, bs: 1, holes: hole ? Array.from({ length: 5 }, (_, i) => [Math.cos(i * 1.2566) * r * 0.52, Math.sin(i * 1.2566) * r * 0.52, hole]) : [] }); }

export function shoe(w, pitch, t = 0.035, grousers = 3) { // one track plate with its chain links; plate at -y
  const g = [box(pitch * 0.97, t, w, 0.006).translate(0, -t / 2, 0)], h = grousers === 1 ? 0.075 : 0.032;
  for (let i = 0; i < grousers; i++) { const x = grousers === 1 ? pitch * 0.36 : (i / (grousers - 1) - 0.5) * pitch * 0.72; g.push(prism([[x - 0.016, -t], [x + 0.016, -t], [x + 0.008, -t - h], [x - 0.008, -t - h]], w * 0.985, { r: 0.003, bevel: 0.003, bs: 1, seg: 1 })); }
  for (const z of [-0.085, 0.085]) { g.push(prism([[-pitch * 0.62, 0], [pitch * 0.45, 0], [pitch * 0.55, 0.05], [pitch * 0.4, 0.085], [-pitch * 0.5, 0.085], [-pitch * 0.62, 0.05]], 0.034, { r: 0.012, bevel: 0.004, bs: 1, seg: 2 }).translate(0, 0, z)); for (const x of [-0.045, 0.045]) g.push(new THREE.CylinderGeometry(0.014, 0.014, 0.015, 6).translate(x, -t - 0.005, z * 1.5)); }
  g.push(cyl(0.024, 0.22, 10).translate(pitch * 0.5, 0.045, 0)); return merge(g);
}

export function tyre(R, w, rim, kind) {        // kind: 'rock' (earthmover) or 'ag' (chevron lugs)
  const h = w / 2, s = R - rim, rub = [], lug = kind === 'ag' ? 0.05 * R / 0.9 : 0.036, Rt = R - lug;
  rub.push(latheSmooth([[rim * 0.98, -h * 0.72], [rim + s * 0.08, -h * 0.82], [rim + s * 0.4, -h * 0.99], [rim + s * 0.66, -h * 0.98], [Rt - s * 0.1, -h * 0.9], [Rt - s * 0.02, -h * 0.74], [Rt, -h * 0.4], [Rt + 0.004, 0], [Rt, h * 0.4], [Rt - s * 0.02, h * 0.74], [Rt - s * 0.1, h * 0.9], [rim + s * 0.66, h * 0.98], [rim + s * 0.4, h * 0.99], [rim + s * 0.08, h * 0.82], [rim * 0.98, h * 0.72]], 64));
  for (const z of [-1, 1]) for (const q of [0.3, 0.52]) rub.push(new THREE.TorusGeometry(rim + s * q, 0.006, 4, 48).translate(0, 0, z * h * (q < 0.4 ? 0.955 : 1.0)));
  const n = kind === 'ag' ? 19 : 22, bent = (z0, z1, a0, a1, wd, ht) => {      // tread bar wrapped on the crown
    const seg = 7, pos = [], idx = [];
    for (let i = 0; i <= seg; i++) {
      const t = i / seg, z = z0 + (z1 - z0) * t, a = a0 + (a1 - a0) * (kind === 'ag' ? t ** 0.85 : t), e = Math.min(1, Math.abs(z) / h), r0 = Rt - s * 0.22 * Math.max(0, e - 0.55) ** 1.6 * 2.2 - 0.02, r1 = r0 + 0.02 + ht, d = wd / R * (0.85 + 0.35 * e);
      for (const [rr, k] of [[r0, -0.62], [r1, -0.44], [r1, 0.44], [r0, 0.62]]) pos.push(Math.cos(a + k * d) * rr, Math.sin(a + k * d) * rr, z);
      if (i) { const p = (i - 1) * 4, q = i * 4; for (let k = 0; k < 3; k++) idx.push(p + k, q + k, q + k + 1, p + k, q + k + 1, p + k + 1); }
    }
    const e = seg * 4; idx.push(0, 1, 2, 0, 2, 3, e, e + 2, e + 1, e, e + 3, e + 2);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); if (z1 < z0) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]]; g.setIndex(idx); const f = g.toNonIndexed(); f.computeVertexNormals(); f.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(f.attributes.position.count * 2), 2)); return f;
  };
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2, d = Math.PI * 2 / n;
    if (kind === 'ag') { rub.push(bent(-h * 0.06, h * 1.0, a, a - d * 1.25, 0.055, lug), bent(h * 0.06, -h * 1.0, a + d / 2, a + d / 2 - d * 1.25, 0.055, lug)); }
    else { rub.push(bent(h * 0.1, h * 1.0, a, a + d * 0.45, 0.115, lug), bent(-h * 0.1, -h * 1.0, a + d / 2, a + d * 0.95, 0.115, lug)); if (i % 2) rub.push(bent(-h * 0.24, h * 0.24, a + d * 0.2, a + d * 0.3, 0.07, lug * 0.8)); }
  }
  return merge(rub);
}
export function rim(r, w, off = 0) {           // dished wheel centre with nuts; outboard is +Z
  const h = w / 2; return { disc: merge([lathe([[r * 0.99, -h * 0.74], [r * 1.05, -h * 0.76], [r * 1.05, -h * 0.7], [r * 0.93, -h * 0.55], [r * 0.9, h * 0.1], [r * 0.93, h * 0.55], [r * 1.05, h * 0.7], [r * 1.05, h * 0.76], [r * 0.99, h * 0.74], [r * 0.9, h * 0.52], [r * 0.86, h * 0.1 + off], [r * 0.62, h * 0.02 + off], [r * 0.5, h * 0.16 + off], [0, h * 0.16 + off]], 40), lathe([[r * 0.9, -h * 0.5], [r * 0.6, -h * 0.2], [0, -h * 0.2]], 40)]), hub: merge([cyl(r * 0.33, h * 0.5, 24).translate(0, 0, h * 0.3 + off), cyl(r * 0.2, h * 0.3, 16).translate(0, 0, h * 0.6 + off), bolts(r * 0.41, 12, h * 0.2 + off, 0.02), bolts(r * 0.27, 8, h * 0.56 + off, 0.012)]) };
}

// ---- hydraulic cylinder between two moving frames
export class Ram {
  constructor(scene, M, A, pa, B, pb, r, len, z = 0) {
    this.A = A; this.B = B; this.pa = new Vector3(pa[0], pa[1], z); this.pb = new Vector3(pb[0], pb[1], z); this.g = new THREE.Group(); this.rod = new THREE.Group(); this.g.matrixAutoUpdate = this.rod.matrixAutoUpdate = false;
    new Kit().add(M.paintDark, lathe([[0, 0.02], [r * 0.9, 0.02], [r, 0.05], [r, len - 0.09], [r * 1.16, len - 0.08], [r * 1.16, len - 0.01], [r * 0.9, len], [r * 0.6, len]], 20)).add(M.steel, cyl(r * 0.95, r * 2.1, 16).applyMatrix4(mat(0, 0, 0, 0, Math.PI / 2))).add(M.hose, tube([[0, r * 0.9, 0.12], [0, r * 1.7, 0.2], [0, r * 1.5, len * 0.5], [0, r * 1.6, len * 0.85], [0, r, len - 0.05]], 0.016, 20, 6)).add(M.steel, bolts(r * 0.9, 8, len, 0.01)).build(this.g);
    new Kit().add(M.chrome, cyl(r * 0.55, 1, 18).translate(0, 0, -0.5)).build(this.rod); this.rod.children[0].castShadow = true;
    this.eye = new THREE.Group(); this.eye.matrixAutoUpdate = false; new Kit().add(M.steel, cyl(r * 0.85, r * 1.9, 16).applyMatrix4(mat(0, 0, 0, 0, Math.PI / 2))).add(M.steel, cyl(r * 0.7, r * 1.4, 14).translate(0, 0, -r)).build(this.eye);
    scene.add(this.g, this.rod, this.eye); this.len = len;
  }
  update() {
    const a = A1.copy(this.pa).applyMatrix4(this.A.matrix), b = B1.copy(this.pb).applyMatrix4(this.B.matrix), d = D1.subVectors(b, a), L = d.length(); d.divideScalar(L);
    X1.set(this.A.matrix.elements[8], this.A.matrix.elements[9], this.A.matrix.elements[10]); Y1.crossVectors(d, X1).normalize(); X1.crossVectors(Y1, d);
    this.g.matrix.makeBasis(X1, Y1, d).setPosition(a); this.eye.matrix.makeBasis(X1, Y1, d).setPosition(b);
    this.rod.matrix.makeBasis(X1, Y1, d).scale(D1.set(1, 1, Math.max(0.05, L - this.len + 0.15))).setPosition(b);
    this.g.matrixWorldNeedsUpdate = this.rod.matrixWorldNeedsUpdate = this.eye.matrixWorldNeedsUpdate = true;
  }
}
const A1 = new Vector3(), B1 = new Vector3(), D1 = new Vector3(), X1 = new Vector3(), Y1 = new Vector3();

// ---- materials
let noiseTex = null; export const setNoise = t => { noiseTex = t; };
export function weathered(o, wear = {}) {
  const m = new THREE.MeshStandardMaterial(o), u = m.userData.u = { uNoise: { value: noiseTex }, uDirt: { value: 0.35 }, uGround: { value: 0 }, uWet: { value: 0 }, uWear: { value: new THREE.Vector4(wear.chips ?? 0.3, wear.dirt ?? 1, wear.edge ?? 0, wear.streak ?? 0.4) } };
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOP; varying vec3 vON; varying float vWY;').replace('#include <project_vertex>', '#include <project_vertex>\nvOP = position; vON = normal; vWY = (modelMatrix * vec4(position, 1.0)).y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vOP; varying vec3 vON; varying float vWY; uniform sampler2D uNoise; uniform float uDirt, uGround, uWet; uniform vec4 uWear; float gDirt, gChip;
      vec4 tri(vec3 p, vec3 n) { n = abs(n); return n.y > n.x && n.y > n.z ? texture2D(uNoise, p.xz) : n.x > n.z ? texture2D(uNoise, p.zy) : texture2D(uNoise, p.xy); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      { vec4 a = tri(vOP * 0.37, vON), b = tri(vOP * 1.9 + 0.31, vON); float up = clamp(normalize(vON).y, 0.0, 1.0);
        gChip = smoothstep(0.0, 0.035, a.r * 0.62 + b.r * 0.38 + (tri(vOP * 4.3, vON).g - 0.5) * 0.13 - 0.735 + uWear.x * 0.085) * step(0.01, uWear.x);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.115, 0.105), gChip * 0.85);
        diffuseColor.rgb *= 0.86 + 0.28 * a.r;
        float low = smoothstep(1.9, 0.15, vWY - uGround), st = tri(vOP * vec3(1.7, 0.12, 1.7), vON).r;
        gDirt = clamp((low * 1.15 + up * 0.5 + st * uWear.w * 0.5 + 0.12) * uDirt * uWear.y * 1.5 - (1.0 - (a.r * 0.6 + b.r * 0.4)) * 0.75, 0.0, 1.0); gDirt = smoothstep(0.02, 0.5, gDirt);
        vec3 mud = mix(vec3(0.36, 0.27, 0.17), vec3(0.25, 0.17, 0.1), b.r) * (0.75 + 0.5 * b.g); diffuseColor.rgb = mix(diffuseColor.rgb, mud * mix(1.0, 0.5, uWet), gDirt * 0.93); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(clamp(roughnessFactor + (tri(vOP * 0.9, vON).r - 0.5) * 0.25, 0.05, 1.0), mix(0.95, 0.45, uWet), max(gDirt, gChip * 0.35)); roughnessFactor = mix(roughnessFactor, 0.12, uWet * 0.5 * (1.0 - gDirt));')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(max(metalnessFactor, gChip * 0.6), 0.0, gDirt);');
  };
  m.customProgramCacheKey = () => 'weathered'; return m;
}
export function materials(paint, dark = 0x2b2c2e) {
  const S = THREE.DoubleSide;
  const M = {
    paint: weathered({ color: paint, roughness: 0.38, metalness: 0.0 }, { chips: 0.35 }), paintDark: weathered({ color: dark, roughness: 0.5, metalness: 0.1 }, { chips: 0.3 }),
    frame: weathered({ color: 0x26272a, roughness: 0.62, metalness: 0.25, side: S }, { chips: 0.4, dirt: 1.25 }), steel: weathered({ color: 0x6d6a66, roughness: 0.42, metalness: 0.85 }, { chips: 0, dirt: 0.8 }),
    track: weathered({ color: 0x4b4641, roughness: 0.5, metalness: 0.75 }, { chips: 0.2, dirt: 0.95 }), tool: weathered({ color: 0x8a8580, roughness: 0.34, metalness: 0.9, side: S }, { chips: 0.1, dirt: 0.55 }),
    bucket: weathered({ color: paint, roughness: 0.5, metalness: 0.15, side: S }, { chips: 0.75, dirt: 0.95 }), rubber: weathered({ color: 0x1b1b1c, roughness: 0.86, metalness: 0 }, { chips: 0, dirt: 1.05, streak: 0.2 }),
    hose: weathered({ color: 0x17181a, roughness: 0.55, metalness: 0 }, { chips: 0, dirt: 0.5 }), black: weathered({ color: 0x141517, roughness: 0.55, metalness: 0.05 }, { chips: 0, dirt: 0.5 }),
    interior: new THREE.MeshStandardMaterial({ color: 0x3a3b3d, roughness: 0.8 }), seat: new THREE.MeshStandardMaterial({ color: 0x202124, roughness: 0.9 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xe9ecee, roughness: 0.09, metalness: 1 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x9fb4b0, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.24, side: S, depthWrite: false, envMapIntensity: 1.6 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.15, emissive: 0xfff1d8, emissiveIntensity: 0.25 }), red: new THREE.MeshStandardMaterial({ color: 0x8c1410, roughness: 0.3, emissive: 0xff2010, emissiveIntensity: 0.1 }),
    beacon: new THREE.MeshStandardMaterial({ color: 0xff8a1a, roughness: 0.2, emissive: 0xff7a10, emissiveIntensity: 0.2, transparent: true, opacity: 0.9 }),
    vest: new THREE.MeshStandardMaterial({ color: 0xe8641b, roughness: 0.85 }), skin: new THREE.MeshStandardMaterial({ color: 0xb98562, roughness: 0.7 }), cloth: new THREE.MeshStandardMaterial({ color: 0x27364d, roughness: 0.9 }), helmet: new THREE.MeshStandardMaterial({ color: 0xf2f3f1, roughness: 0.35 }), reflect: new THREE.MeshStandardMaterial({ color: 0xdfe6b8, roughness: 0.4 }), screen: new THREE.MeshStandardMaterial({ color: 0x0a1518, emissive: 0x2d8f9c, emissiveIntensity: 0.7, roughness: 0.2 }),
  };
  return M;
}
export function decal(text, w, h, o = {}) {    // painted lettering or hazard stripes
  const c = document.createElement('canvas'); c.width = 512; c.height = Math.round(512 * h / w); const x = c.getContext('2d');
  if (o.hazard) { x.fillStyle = '#d9a514'; x.fillRect(0, 0, 512, c.height); x.fillStyle = '#17181a'; const s = c.height * 0.9; for (let i = -4; i < 512 / s + 4; i++) { x.beginPath(); x.moveTo(i * s, c.height); x.lineTo(i * s + s / 2, c.height); x.lineTo(i * s + s / 2 + c.height, 0); x.lineTo(i * s + c.height, 0); x.fill(); } }
  else { x.fillStyle = o.color || '#17181a'; x.font = `${o.italic === false ? '' : 'italic '}900 ${c.height * 0.82}px "Arial Black", Arial, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; const k = Math.min(1, 490 / x.measureText(text).width); x.translate(256, c.height * 0.54); x.scale(k, 1); x.fillText(text, 0, 0); }
  const r = rng(text.length * 7 + 3); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 90; i++) { x.globalAlpha = r(); x.beginPath(); x.arc(r() * 512, r() * c.height, r() * 2.6, 0, 7); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false })); m.receiveShadow = true; return m;
}
export { THREE };
