// Renders the live soil grid: GPU-displaced chunks with level of detail, material
// shading by composition and moisture, persistent tyre and track marks, and grass.
import { THREE, merge } from './parts.js';
import { N, DX, TILE, TN } from './soil.js';
import { HALF, height, geology, grassiness } from './worldgen.js';
import { GROUND } from './shaders.js';
import { fbm, clamp } from './noise.js';

const CH = 64, CN = N / CH;

export const HGT = /* glsl */`
uniform highp sampler2D uH;
float hAt(ivec2 c) { return texelFetch(uH, clamp(c, ivec2(0), ivec2(${N - 1})), 0).r; }
ivec2 cellOf(vec2 xz) { return ivec2(floor((xz + ${HALF.toFixed(1)}) / ${DX.toFixed(1)})); }
float hLin(vec2 xz) { vec2 u = (xz + ${HALF.toFixed(1)}) / ${DX.toFixed(1)} - 0.5, f = fract(u); ivec2 c = ivec2(floor(u)); return mix(mix(hAt(c), hAt(c + ivec2(1, 0)), f.x), mix(hAt(c + ivec2(0, 1)), hAt(c + ivec2(1, 1)), f.x), f.y); }`;

function dataTex(arr, fmt, type, filter) { const t = new THREE.DataTexture(arr, N, N, fmt, type); t.minFilter = t.magFilter = filter; t.generateMipmaps = false; t.needsUpdate = true; return t; }

// Uploads only the 16x16 tiles that changed.
export class TileUploader {
  constructor(renderer) { this.r = renderer; this.gl = renderer.getContext(); }
  push(tex, arr, tiles, fmt, type, comps) {
    const p = this.r.properties.get(tex); if (!p.__webglTexture) { tex.needsUpdate = true; return; }
    const gl = this.gl, st = this.r.state; this.r.state.activeTexture(gl.TEXTURE0); this.r.state.bindTexture(gl.TEXTURE_2D, p.__webglTexture);
    st.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); st.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); st.pixelStorei(gl.UNPACK_ALIGNMENT, comps === 1 && type === gl.UNSIGNED_BYTE ? 1 : 4); st.pixelStorei(gl.UNPACK_ROW_LENGTH, N);
    for (let z = 0; z < TN; z++) {             // merge horizontal runs of tiles
      let a = -1; for (let x = 0; x <= TN; x++) { const on = x < TN && tiles[z * TN + x]; if (on && a < 0) a = x; else if (!on && a >= 0) { st.pixelStorei(gl.UNPACK_SKIP_PIXELS, a * TILE); st.pixelStorei(gl.UNPACK_SKIP_ROWS, z * TILE); gl.texSubImage2D(gl.TEXTURE_2D, 0, a * TILE, z * TILE, (x - a) * TILE, TILE, fmt, type, arr); a = -1; } }
    }
    for (const k of [gl.UNPACK_SKIP_PIXELS, gl.UNPACK_SKIP_ROWS, gl.UNPACK_ROW_LENGTH]) st.pixelStorei(k, 0); st.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  }
}

export function chunkGeometry(step, skirt = true) {
  const n = CH / step, pos = [], idx = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) pos.push(i * step * DX, 0, j * step * DX);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1; if ((i + j) & 1) idx.push(a, c, b, b, c, d); else idx.push(a, c, d, a, d, b); }
  if (skirt) for (const [f, s] of [[i => [i, 0], 1], [i => [i, n], -1], [i => [0, i], -1], [i => [n, i], 1]]) { let o = pos.length / 3; for (let i = 0; i <= n; i++) { const [x, y] = f(i); pos.push(x * step * DX, -1, y * step * DX); if (i) { const [px, py] = f(i - 1), a = py * (n + 1) + px, b = y * (n + 1) + x, c = o + i - 1, d = o + i; if (s > 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d); } } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(CH * DX / 2, 1.5, CH * DX / 2), 12.5); return g;
}

const FRAG_HEAD = /* glsl */`
varying vec3 vW; varying vec3 vN2; ${GROUND}
uniform float uTime;
vec3 gN; float gR, gWet;`;

// Adds procedural ground shading to a standard material. `get` fills weights, looseness, moisture, grass.
export function groundMaterial(u, o) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, side: o.side ?? THREE.FrontSide });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vW; varying vec3 vN2;\n${o.vHead || ''}`)
      .replace('#include <beginnormal_vertex>', o.vNormal || '#include <beginnormal_vertex>').replace('#include <begin_vertex>', `${o.vPos || '#include <begin_vertex>'}\nvN2 = objectNormal; vW = ${o.vWorld || '(modelMatrix * vec4(transformed, 1.0)).xyz'};`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${FRAG_HEAD}\n${o.fHead || ''}`)
      .replace('#include <color_fragment>', /* glsl */`
      { vec4 w; float loose, wet, grass, flow; ${o.get}
        { vec3 nz = vec3(texture2D(uNoise, vW.xz * 0.47).r, texture2D(uNoise, vW.zx * 0.53 + 0.4).r, texture2D(uNoise, vW.xz * 1.9).b) - 0.5; w = max(vec4(0.0), w + w * (1.0 - w) * vec4(nz, -nz.x) * 3.4); }
        w /= max(dot(w, vec4(1.0)), 1e-3); vec3 n = normalize(vN2); gWet = wet;
        float dist = length(vViewPosition), fade = (1.0 - smoothstep(18.0, 60.0, dist)) * smoothstep(-0.05, 0.4, dot(normalize(vN2), normalize(cameraPosition - vW)));
        vec3 aw = abs(n); vec2 sp = aw.x > aw.z ? vec2(vW.z, vW.y) : vec2(vW.x, vW.y); float steep = smoothstep(0.62, 0.45, aw.y);
        vec2 p = mix(vW.xz, sp, step(0.5, steep));
        // Where soil is on the move its grains run downhill: two copies of the pattern, each fading out before it jumps back.
        float mv = smoothstep(0.12, 0.6, flow), ph = fract(uTime * 1.5), kf = abs(ph * 2.0 - 1.0); vec2 dn = steep > 0.5 ? vec2(0.0, -1.0) : n.xz / max(length(n.xz), 0.08), p2 = p - dn * (fract(ph + 0.5) - 0.5) * 0.7 * mv; p -= dn * (ph - 0.5) * 0.7 * mv;
        // Hide tiling with a second, rotated, larger sample.
        Gnd g = ground(p, w, loose, wet), g2 = ground(mv > 0.01 ? p2 : mat2(0.8, -0.6, 0.6, 0.8) * p * 0.31 + 3.7, w, loose, wet); float bl = smoothstep(0.35, 0.65, texture2D(uNoise, p * 0.037).r);
        g.col = mix(g.col, g2.col, mix(0.25 + 0.45 * bl, kf, mv)); g.rough = mix(g.rough, g2.rough, 0.4);
        vec3 bump = vec3(0.0);
        if (fade > 0.01) { float e = 0.012 + dist * 0.0006, h0 = groundHeight(p, w, loose), hx = groundHeight(p + vec2(e, 0.0), w, loose), hy = groundHeight(p + vec2(0.0, e), w, loose);
          vec2 d = vec2(hx - h0, hy - h0) / e * (1.0 - 0.7 * kf * mv) * (1.0 - 0.55 * smoothstep(0.8, 1.0, wet)); bump = step(0.5, steep) > 0.5 ? (aw.x > aw.z ? vec3(0.0, d.y, d.x) : vec3(d.x, d.y, 0.0)) : vec3(d.x, 0.0, d.y); }
        ${o.marks || ''}
        // Turf.
        float gn = texture2D(uNoise, vW.xz * 0.9).r, gf = texture2D(uNoise, vW.xz * 5.3).g, big = texture2D(uNoise, vW.xz * 0.023).r;
        vec3 turf = mix(vec3(0.075, 0.115, 0.028), vec3(0.20, 0.225, 0.07), gn * 0.7 + gf * 0.35) * (0.7 + 0.6 * big); turf = mix(turf, vec3(0.27, 0.235, 0.10), smoothstep(0.52, 0.75, big) * 0.6);
        float gm = smoothstep(0.25, 0.6, grass + (gf - 0.5) * 0.5) * smoothstep(0.55, 0.8, aw.y); g.col = mix(g.col, turf * mix(1.0, 0.7, wet), gm); g.rough = mix(g.rough, 0.9, gm);
        gN = normalize(n - bump * fade * 1.15); gR = g.rough; diffuseColor.rgb = g.col; ${o.post || ''} }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gR;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(gN, 0.0)).xyz);');
  };
  m.customProgramCacheKey = () => o.key; return m;
}

export class Terrain {
  constructor(scene, renderer, soil, water, noise, quality) {
    this.soil = soil; this.water = water; this.up = new TileUploader(renderer); this.r = renderer;
    this.tH = dataTex(soil.H, THREE.RedFormat, THREE.FloatType, THREE.NearestFilter); for (let t = 0; t < TN * TN; t++) soil.pack(t);
    this.tA = dataTex(soil.matA, THREE.RGBAFormat, THREE.UnsignedByteType, THREE.LinearFilter); this.tB = dataTex(soil.matB, THREE.RGBAFormat, THREE.UnsignedByteType, THREE.LinearFilter);
    this.tW = dataTex(water.tex, THREE.RGBAFormat, THREE.FloatType, THREE.NearestFilter); this.tS = dataTex(water.sed, THREE.RedFormat, THREE.UnsignedByteType, THREE.LinearFilter);
    const MR = this.MR = quality > 0 ? 4096 : 2048;
    this.marks = new THREE.WebGLRenderTarget(MR, MR, { format: THREE.RGBAFormat, type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: false }); this.setupMarks();
    const u = this.u = { uH: { value: this.tH }, uA: { value: this.tA }, uB: { value: this.tB }, uNoise: { value: noise }, uMarks: { value: this.marks.texture }, uTime: { value: 0 } };
    const disp = /* glsl */`vec3 transformed = position; { vec2 xz = (modelMatrix * vec4(position, 1.0)).xz; transformed.y = hAt(cellOf(xz)) - (position.y < 0.0 ? 0.6 : 0.0); }`;
    const mat = this.material = groundMaterial(u, {
      key: 'terrain', vHead: HGT, vPos: disp,
      vNormal: /* glsl */`ivec2 gc = cellOf((modelMatrix * vec4(position, 1.0)).xz); vec3 objectNormal = normalize(vec3(hAt(gc - ivec2(1, 0)) - hAt(gc + ivec2(1, 0)), ${(2 * DX).toFixed(2)}, hAt(gc - ivec2(0, 1)) - hAt(gc + ivec2(0, 1))));`,
      fHead: 'uniform sampler2D uA, uB, uMarks;',
      get: /* glsl */`vec2 uv = (vW.xz + ${HALF.toFixed(1)}) / ${(2 * HALF).toFixed(1)}; vec4 A = texture2D(uA, uv), B = texture2D(uB, uv); w = vec4(A.rgb, max(0.0, 1.0 - A.r - A.g - A.b)); loose = A.a; wet = B.r; grass = B.g; flow = B.b; gTurn = B.a;`,
      marks: /* glsl */`{ float mf = 1.0 - smoothstep(14.0, 45.0, dist), px = ${(1 / MR).toFixed(8)}; vec4 mk = texture2D(uMarks, uv);
          if (mf > 0.01) { vec2 d = vec2(texture2D(uMarks, uv + vec2(px, 0.0)).r - texture2D(uMarks, uv - vec2(px, 0.0)).r, texture2D(uMarks, uv + vec2(0.0, px)).r - texture2D(uMarks, uv - vec2(0.0, px)).r); bump.xz += d * 1.35 * mf * (1.0 - steep); }
          g.col *= 1.0 - 0.32 * mk.g * (1.0 - steep) + (mk.r - 0.5) * 0.35 * mf; grass *= 1.0 - 0.75 * mk.g; }`,
      post: 'diffuseColor.rgb *= 1.0 + flow * 0.10 * (gf - 0.3);',
    });
    this.depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); this.depthMat.onBeforeCompile = s => { s.uniforms.uH = u.uH; s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${HGT}`).replace('#include <begin_vertex>', disp); };
    this.geos = [1, 2, 4].map(s => chunkGeometry(s)); this.wgeos = [1, 2, 4].map(s => chunkGeometry(s, false)); this.chunks = [];
    for (let j = 0; j < CN; j++) for (let i = 0; i < CN; i++) { const c = new THREE.Mesh(this.geos[1], mat); c.customDepthMaterial = this.depthMat; c.position.set(i * CH * DX - HALF + DX / 2, 0, j * CH * DX - HALF + DX / 2); c.updateMatrixWorld(); c.matrixAutoUpdate = false; c.castShadow = c.receiveShadow = true; c.i = i; c.j = j; scene.add(c); this.chunks.push(c); }
    this.outer(scene, noise); this.grass(scene, noise, quality); this.clods(scene, quality);
  }
  outer(scene, noise) {                        // static landscape beyond the work area
    const L = [], E = HALF - 0.8; for (let v = E, s = 1.6; v < 760; v += s, s *= 1.105) L.push(v); const xs = [...L.map(v => -v).reverse()]; for (let v = -E + 1.6; v < E - 0.1; v += 1.6) xs.push(v); xs.push(...L);
    const n = xs.length, pos = [], wt = [], idx = []; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = xs[i], z = xs[j], inside = Math.max(Math.abs(x), Math.abs(z)) < E + 0.1, g = geology(x, z); pos.push(x, height(x, z) - (inside ? 0.25 : 0.02), z); wt.push(g.sand * 0.8, g.gravel, grassiness(x, z, g.sand, g.gravel) * 0.9 + 0.1 + 0.4 * clamp(fbm(x * 0.03, z * 0.03, 3) + 0.4)); }
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const cx = (xs[i] + xs[i + 1]) / 2, cz = (xs[j] + xs[j + 1]) / 2; if (Math.max(Math.abs(cx), Math.abs(cz)) < E) continue; const a = j * n + i; idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('wt', new THREE.Float32BufferAttribute(wt, 3)); g.setIndex(idx); g.computeVertexNormals();
    const m = groundMaterial({ uNoise: { value: noise } }, { key: 'outer', vHead: 'attribute vec3 wt; varying vec3 vWt;', vPos: '#include <begin_vertex>\nvWt = wt;', fHead: 'varying vec3 vWt;', get: 'float q = 1.0 - vWt.x; w = vec4((1.0 - vWt.y) * q, 0.0, vWt.y * q, vWt.x); loose = 0.15; wet = 0.22; grass = vWt.z; flow = 0.0;' });
    const o = new THREE.Mesh(g, m); o.receiveShadow = true; scene.add(o);
  }
  setupMarks() {
    const n = this.maxM = 900, g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1, 1); g.index = q.index; g.attributes.position = q.attributes.position;
    this.ma = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); this.mb = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); g.setAttribute('a', this.ma); g.setAttribute('b', this.mb);
    const m = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `attribute vec4 a, b; varying vec2 vP; varying vec4 vB; varying float vS; void main() { vP = position.xy * b.xy; vB = b; float c = cos(a.z), s = sin(a.z); vec2 p = a.xy + vec2(vP.x * c - vP.y * s, vP.x * s + vP.y * c); vS = a.w; gl_Position = vec4(p / ${HALF.toFixed(1)}, 0.0, 1.0); }`,
      fragmentShader: `varying vec2 vP; varying vec4 vB; varying float vS; void main() { vec2 q = vP / vB.xy; float e = smoothstep(0.5, 0.42, abs(q.y)) * smoothstep(0.5, 0.45, abs(q.x));
        if (vB.w < 0.5) { gl_FragColor = vec4(0.5, 0.0, 0.0, 0.8 * smoothstep(0.5, 0.2, length(q))); return; }
        float h; if (vB.w > 1.5) { h = smoothstep(0.25, 0.4, abs(fract(vS / 0.19 + vP.x / 0.19) - 0.5)); } else { float y = abs(vP.y), k = fract((vP.x + y * 0.75) / 0.17 + step(0.0, vP.y) * 0.5); h = smoothstep(0.2, 0.32, abs(k - 0.5)); }
        gl_FragColor = vec4(mix(0.5, mix(0.18, 0.62, h), vB.z), vB.z, 0.0, e * 0.92); }` });
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; this.mScene = new THREE.Scene(); this.mScene.add(mesh); this.mMesh = mesh; this.mCam = new THREE.Camera(); this.first = true;
  }
  stamp(machines) {
    let n = 0; const A = this.ma.array, B = this.mb.array, put = (x, z, a, s, l, w, k, t) => { if (n >= this.maxM) return; A.set([x, z, a, s], n * 4); B.set([l, w, k, t], n * 4); n++; };
    for (const i of this.soil.erase) put((i % N + 0.5) * DX - HALF, ((i / N | 0) + 0.5) * DX - HALF, 0, 0, 0.42, 0.42, 0, 0); this.soil.erase.length = 0;
    for (const m of machines) { for (const k of m.marks) put(k.x, k.z, k.a, 0, k.l, k.w, k.k, k.tr ? 2 : 1); m.marks.length = 0; }
    if (!n && !this.first) return;
    const r = this.r, rt = r.getRenderTarget(), ac = r.autoClear; r.setRenderTarget(this.marks); r.autoClear = false; if (this.first) { r.setClearColor(new THREE.Color().setRGB(0.5, 0, 0), 0); r.clear(true, false, false); this.first = false; }
    this.mMesh.geometry.instanceCount = n; this.ma.needsUpdate = this.mb.needsUpdate = true; if (n) r.render(this.mScene, this.mCam); r.setRenderTarget(rt); r.autoClear = ac;
  }
  grass(scene, noise, quality) {
    const n = this.gn = [12000, 34000, 60000][quality], R = [15, 19, 23][quality], g = new THREE.InstancedBufferGeometry(), pos = [], idx = [];
    for (let b = 0; b < 6; b++) { const a = b * 1.7, dx = Math.cos(a), dz = Math.sin(a), o = pos.length / 3, ox = Math.cos(a * 2.3) * 0.07, oz = Math.sin(a * 2.3) * 0.07; for (const [s, y] of [[-1, 0], [1, 0], [-0.7, 0.5], [0.7, 0.5], [0, 1]]) pos.push(ox + dx * s * 0.0055, y, oz + dz * s * 0.0055); idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); const off = new Float32Array(n * 3); for (let i = 0; i < n; i++) { off[i * 3] = Math.random() * 2 * R; off[i * 3 + 1] = Math.random() * 2 * R; off[i * 3 + 2] = Math.random(); } g.setAttribute('off', new THREE.InstancedBufferAttribute(off, 3)); g.instanceCount = n;
    const m = new THREE.MeshStandardMaterial({ roughness: 0.75, side: THREE.DoubleSide }), u = this.gu = { uH: this.u.uH, uB: this.u.uB, uMarks: this.u.uMarks, uCam: { value: new THREE.Vector2() }, uTime: this.u.uTime, uNoise: { value: noise } };
    m.onBeforeCompile = s => { Object.assign(s.uniforms, u); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec3 off; uniform vec2 uCam; uniform float uTime; uniform sampler2D uB, uMarks, uNoise; varying float vT; varying float vR; ${HGT}`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(vec3(position.x * 6.0, 1.0, position.z * 6.0));')
      .replace('#include <begin_vertex>', /* glsl */`vec2 q = uCam + mod(off.xy - uCam, vec2(${(2 * R).toFixed(1)})) - ${R.toFixed(1)}; vec2 uv = (q + ${HALF.toFixed(1)}) / ${(2 * HALF).toFixed(1)}; float gr = texture2D(uB, uv).g * (1.0 - 0.85 * texture2D(uMarks, uv).g);
        float d = length(q - uCam) / ${R.toFixed(1)}, sc = smoothstep(0.35, 0.8, gr + (off.z - 0.5) * 0.4) * (1.0 - smoothstep(0.65, 1.0, d)); if (abs(q.x) > 51.0 || abs(q.y) > 51.0) sc = 0.0;
        float big = texture2D(uNoise, q * 0.045).r, ht = (0.07 + 0.15 * off.z * off.z + 0.12 * smoothstep(0.5, 0.75, big)) * sc; float wd = sin(uTime * 1.7 + q.x * 0.6 + q.y * 0.4) * 0.5 + sin(uTime * 3.9 + q.x * 2.0) * 0.2;
        float a = off.z * 40.0; vec2 pr = mat2(cos(a), -sin(a), sin(a), cos(a)) * position.xz; vec3 transformed = vec3(q.x, hLin(q), q.y) + vec3(pr.x * (1.0 + sc), position.y * ht, pr.y * (1.0 + sc)); transformed.xz += position.y * position.y * (vec2(0.35, 0.12) * wd + (vec2(fract(a), fract(a * 1.7)) - 0.5) * 1.3) * ht; if (sc < 0.02) transformed.y -= 5.0; vT = position.y; vR = off.z * 0.6 + big * 0.5;`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vT; varying float vR;').replace('#include <color_fragment>', 'diffuseColor.rgb = mix(vec3(0.06, 0.09, 0.022), mix(vec3(0.17, 0.245, 0.055), vec3(0.42, 0.37, 0.15), smoothstep(0.55, 0.95, vR)), vT) * 1.15;'); };
    m.customProgramCacheKey = () => 'grass'; const me = new THREE.Mesh(g, m); me.frustumCulled = false; me.receiveShadow = true; scene.add(me);
  }
  // Lumps and stones on ground that has been turned over. They ride the surface, roll with a slide,
  // and disappear where it is tamped down again.
  clods(scene, quality) {
    const n = [2500, 6000, 11000][quality], R = [9, 11, 13][quality], ico = new THREE.IcosahedronGeometry(1, 0), g = new THREE.InstancedBufferGeometry(), P = ico.attributes.position.array.slice();
    for (let i = 0; i < P.length; i += 3) { const k = 0.74 + 0.5 * (Math.abs(Math.sin(P[i] * 12.9 + P[i + 1] * 78.2 + P[i + 2] * 37.7) * 43758.5) % 1); P[i] *= k * 1.15; P[i + 1] *= k * 0.8; P[i + 2] *= k; }
    ico.setAttribute('position', new THREE.BufferAttribute(P, 3)); ico.computeVertexNormals(); g.setAttribute('position', ico.attributes.position); g.setAttribute('normal', ico.attributes.normal);
    const off = new Float32Array(n * 4).map(() => Math.random()); for (let i = 0; i < n; i++) { off[i * 4] *= 2 * R; off[i * 4 + 1] *= 2 * R; } g.setAttribute('off', new THREE.InstancedBufferAttribute(off, 4)); g.instanceCount = n;
    const u = this.cu = { uH: this.u.uH, uA: this.u.uA, uB: this.u.uB, uMarks: this.u.uMarks, uCam: this.gu.uCam, uTime: this.u.uTime }, head = /* glsl */`attribute vec4 off; uniform vec2 uCam; uniform float uTime; uniform sampler2D uA, uB, uMarks; varying vec3 vC; ${HGT}
      mat3 spin(vec3 a) { vec3 c = cos(a), s = sin(a); return mat3(c.y * c.z, c.y * s.z, -s.y, s.x * s.y * c.z - c.x * s.z, s.x * s.y * s.z + c.x * c.z, s.x * c.y, c.x * s.y * c.z + s.x * s.z, c.x * s.y * s.z - s.x * c.z, c.x * c.y); }`,
      place = /* glsl */`vec2 q = uCam + mod(off.xy - uCam, vec2(${(2 * R).toFixed(1)})) - ${R.toFixed(1)}, uv = (q + ${HALF.toFixed(1)}) / ${(2 * HALF).toFixed(1)}; vec4 A = texture2D(uA, uv), B = texture2D(uB, uv);
        vec2 gr = vec2(hLin(q + vec2(0.15, 0.0)) - hLin(q - vec2(0.15, 0.0)), hLin(q + vec2(0.0, 0.15)) - hLin(q - vec2(0.0, 0.15))) / 0.3; float mv = smoothstep(0.15, 0.6, B.b), ph = fract(uTime * (1.1 + off.w) + off.z * 7.0);
        q -= gr / max(length(gr), 0.2) * (ph - 0.5) * 0.45 * mv; float sand = max(0.0, 1.0 - A.r - A.g - A.b), kind = fract(off.z * 17.0);
        float sz = mix(0.014, 0.08, pow(off.w, 4.0)) + 0.012 * off.z, keep = B.a * (1.0 - 0.9 * smoothstep(0.1, 0.6, texture2D(uMarks, uv).g)) * mix(1.0, 0.28 + 0.6 * smoothstep(0.22, 0.5, B.r), sand);
        sz *= smoothstep(0.0, 0.25, keep - kind * 0.75) * mix(1.0, 0.6, sand) * mix(1.0, sin(3.14159 * ph), mv) * (1.0 - smoothstep(0.8, 1.0, length(q - uCam) / ${R.toFixed(1)})); if (abs(q.x) > 51.0 || abs(q.y) > 51.0) sz = 0.0;
        mat3 rot = spin(off.zwz * 40.0 + vec3(gr.y, 0.0, -gr.x) * ph * 9.0 * mv);`;
    const m = new THREE.MeshStandardMaterial({ roughness: 0.97, flatShading: true });
    m.onBeforeCompile = s => { Object.assign(s.uniforms, u); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${head}`).replace('#include <beginnormal_vertex>', `${place}\nvec3 objectNormal = rot * normal;`)
      .replace('#include <begin_vertex>', /* glsl */`vec3 transformed = vec3(q.x, hLin(q) + sz * 0.12, q.y) + rot * position * sz; float st = step(kind, A.b * 0.9);
        vC = mix(vec3(0.17, 0.115, 0.07) * A.r + vec3(0.38, 0.22, 0.115) * A.g + vec3(0.17, 0.12, 0.08) * A.b + vec3(0.50, 0.365, 0.205) * sand, vec3(0.33, 0.30, 0.26), st) * (0.72 + 0.5 * fract(off.w * 31.0)) * mix(1.0, 0.46, smoothstep(0.15, 0.7, B.r));`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vC;').replace('#include <color_fragment>', 'diffuseColor.rgb = vC;'); };
    m.customProgramCacheKey = () => 'clods'; const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    dm.onBeforeCompile = s => { Object.assign(s.uniforms, u); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${head}`).replace('#include <begin_vertex>', `${place}\nvec3 transformed = vec3(q.x, hLin(q) + sz * 0.12, q.y) + rot * position * sz; vC = vec3(0.0);`); };
    const me = new THREE.Mesh(g, m); me.customDepthMaterial = dm; me.frustumCulled = false; me.castShadow = quality > 0; me.receiveShadow = true; scene.add(me);
  }
  update(cam, focus, time) {
    const { soil, water, up } = this, gl = up.gl; this.u.uTime.value = time; this.gu.uCam.value.set(focus.x, focus.z);
    let any = false; for (let t = 0; t < TN * TN; t++) if (soil.dirtyM[t]) { soil.pack(t); any = true; }
    if (any) { up.push(this.tA, soil.matA, soil.dirtyM, gl.RGBA, gl.UNSIGNED_BYTE, 4); up.push(this.tB, soil.matB, soil.dirtyM, gl.RGBA, gl.UNSIGNED_BYTE, 4); soil.dirtyM.fill(0); }
    up.push(this.tH, soil.H, soil.dirtyH, gl.RED, gl.FLOAT, 1); soil.dirtyH.fill(0);
    up.push(this.tW, water.tex, water.dirty, gl.RGBA, gl.FLOAT, 4); up.push(this.tS, water.sed, water.dirty, gl.RED, gl.UNSIGNED_BYTE, 1); water.dirty.fill(0);
    for (const c of this.chunks) { const d = Math.hypot(cam.x - c.position.x - 6.4, (cam.y - 1) * 1.2, cam.z - c.position.z - 6.4); c.lod = d < 26 ? 0 : d < 52 ? 1 : 2; c.geometry = this.geos[c.lod]; }
  }
}
export { CH, CN, merge };
