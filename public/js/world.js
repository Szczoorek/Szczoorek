// The Gravewood: terrain, props, water, grass, lamps and sky.
import * as THREE from 'three';
import { A } from './assets.js';
import { Nav, rng, HALF } from './nav.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const S = 320, HS = S / 2, WATER = -0.95;
const LAKE = { x: -76, z: 74, r: 25 };
export const ZONES = [
  { id: 'camp', name: "Hunters' Camp", x: 0, z: 0, r: 17, level: 0 },
  { id: 'graveyard', name: 'The Old Graveyard', x: -72, z: -64, r: 34, level: 1.2 },
  { id: 'ruins', name: 'Castle Ruins', x: 74, z: -64, r: 34, level: 1.8 },
  { id: 'farm', name: 'The Pumpkin Fields', x: 74, z: 66, r: 32, level: 0.6 },
  { id: 'swamp', name: "Giant's Mire", x: -72, z: 68, r: 34, level: 0.1 },
  { id: 'altar', name: 'The Sunken Altar', x: 0, z: -92, r: 23, level: 0.8 },
  { id: 'glow', name: 'Glowcap Hollow', x: 2, z: 90, r: 24, level: 0.5 },
];
const zone = (id) => ZONES.find((z) => z.id === id);

// ---------- noise ----------
const P = (() => { const r = rng(77), p = new Uint8Array(512), a = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } for (let i = 0; i < 512; i++) p[i] = a[i & 255]; return p; })();
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function grad(h, x, y) { switch (h & 7) { case 0: return x + y; case 1: return x - y; case 2: return -x + y; case 3: return -x - y; case 4: return x * 1.41; case 5: return -x * 1.41; case 6: return y * 1.41; default: return -y * 1.41; } }
function perlin(x, y, wrap = 256) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = fade(xf), v = fade(yf);
  const X = ((xi % wrap) + wrap) % wrap, Y = ((yi % wrap) + wrap) % wrap, X1 = (X + 1) % wrap, Y1 = (Y + 1) % wrap;
  return lerp(lerp(grad(P[P[X] + Y], xf, yf), grad(P[P[X1] + Y], xf - 1, yf), u), lerp(grad(P[P[X] + Y1], xf, yf - 1), grad(P[P[X1] + Y1], xf - 1, yf - 1), u), v);
}
const fbm = (x, y, o = 4) => { let s = 0, a = 0.5; for (let i = 0; i < o; i++) { s += perlin(x, y) * a; x = x * 2 + 13.1; y = y * 2 + 7.7; a *= 0.5; } return s; };

function rawHeight(x, z) {
  let h = fbm(x * 0.016 + 5, z * 0.016 + 9) * 6.5 + fbm(x * 0.07, z * 0.07, 2) * 0.7;
  for (const q of ZONES) { const w = sstep(q.r * 1.35, q.r * 0.7, Math.hypot(x - q.x, z - q.z)); if (w) h = lerp(h, q.level + fbm(x * 0.09, z * 0.09, 2) * 0.5, w); }
  const ld = Math.hypot((x - LAKE.x) * 0.85, z - LAKE.z) + fbm(x * 0.06, z * 0.06, 2) * 9;
  h = lerp(h, -3.2, sstep(LAKE.r, LAKE.r * 0.45, ld));
  const e = Math.max(Math.abs(x), Math.abs(z)) * 0.8 + Math.hypot(x, z) * 0.2;
  return h + sstep(HALF - 6, HS, e) * (13 + fbm(x * 0.05, z * 0.05) * 14);
}

function detailTexture() {
  const n = 512, d = new Uint8Array(n * n * 4), cells = 24, r = rng(5), pts = [];
  for (let i = 0; i < cells * cells; i++) pts.push([r(), r(), r()]);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n, v = y / n; let f = 0, a = 0.5;
    for (let o = 0, s = 6; o < 5; o++, s *= 2) { f += perlin(u * s, v * s, s) * a; a *= 0.55; }
    const cx = u * cells, cy = v * cells, ix = Math.floor(cx), iy = Math.floor(cy); let d1 = 9, d2 = 9, id = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const p = pts[((iy + j + cells) % cells) * cells + ((ix + i + cells) % cells)], q = Math.hypot(ix + i + p[0] - cx, iy + j + p[1] - cy);
      if (q < d1) { d2 = d1; d1 = q; id = p[2]; } else if (q < d2) d2 = q;
    }
    const k = (y * n + x) * 4;
    d[k] = Math.max(0, Math.min(255, (f * 0.9 + 0.5) * 255)); d[k + 1] = Math.min(255, (d2 - d1) * 300); d[k + 2] = (perlin(u * 128, v * 128, 128) * 0.5 + 0.5) * 255; d[k + 3] = id * 255;
  }
  const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

const GROUND_GLSL = `
uniform sampler2D tSplat,tDet;
vec3 groundCol(vec2 p,out float rough,out float bump){
  vec4 s=texture2D(tSplat,(p+${HS}.)/${S}.);
  vec4 a=texture2D(tDet,p*.021), b=texture2D(tDet,p*.09), c=texture2D(tDet,p*.31+.3), l=texture2D(tDet,p*.055+.7);
  float j=(b.r-.5)*.9+(c.r-.5)*.35;
  vec3 g=mix(vec3(.075,.105,.03),vec3(.19,.175,.045),smoothstep(.3,.7,a.r)); g*=.7+.6*c.b; g=mix(g,vec3(.12,.075,.03),smoothstep(.55,.75,b.r)*.5);
  rough=.95; bump=c.r*.5+c.b*.3;
  float leaf=smoothstep(.18,.42,l.g)*step(.42,l.a+(c.r-.5)*.5)*smoothstep(.15,.6,s.g+j*.6);
  vec3 lc=mix(vec3(.36,.1,.018),vec3(.5,.24,.03),fract(l.a*7.3)); lc=mix(lc,vec3(.16,.07,.03),step(.6,fract(l.a*13.7)));
  g=mix(g,vec3(.1,.06,.03),smoothstep(.3,.8,s.g+j*.4)*.55);
  g=mix(g,lc*(.65+.6*c.r),leaf*.85); bump+=leaf*.5;
  float pk=smoothstep(.34,.6,s.r+j*.45);
  vec3 dirt=mix(vec3(.105,.068,.042),vec3(.215,.15,.095),b.r*.6+c.b*.4); float peb=smoothstep(.5,.9,c.g)*step(.8,c.a);
  dirt=mix(dirt,vec3(.24,.22,.2),peb*.7);
  g=mix(g,dirt,pk); bump=mix(bump,c.r*.6+peb*.6,pk);
  float ck=smoothstep(.4,.62,s.a+j*.3); float st=smoothstep(.12,.34,b.g);
  vec3 cob=mix(vec3(.05,.048,.045),mix(vec3(.17,.175,.19),vec3(.27,.255,.24),b.a)*(.75+.5*c.r),st);
  g=mix(g,cob,ck); bump=mix(bump,st*1.5+c.r*.3,ck); rough=mix(rough,mix(.95,.62,st),ck);
  float mk=smoothstep(.3,.7,s.b+j*.35); g=mix(g,vec3(.045,.038,.026)*(.7+.8*b.r),mk); rough=mix(rough,mix(.55,.18,smoothstep(.5,.3,b.r)),mk); bump=mix(bump,b.r*.8,mk);
  return g;
}
float groundBump(vec2 p){
  vec4 s=texture2D(tSplat,(p+${HS}.)/${S}.), b=texture2D(tDet,p*.09), c=texture2D(tDet,p*.31+.3), l=texture2D(tDet,p*.055+.7);
  float j=(b.r-.5)*.9+(c.r-.5)*.35, h=c.r*.5+c.b*.25+smoothstep(.18,.42,l.g)*smoothstep(.15,.6,s.g+j*.6)*.35;
  h=mix(h,c.r*.6+smoothstep(.5,.9,c.g)*step(.8,c.a)*.5,smoothstep(.34,.6,s.r+j*.45));
  h=mix(h,smoothstep(.1,.42,b.g)*1.3+c.r*.35,smoothstep(.4,.62,s.a+j*.3)); return mix(h,b.r*.8,smoothstep(.3,.7,s.b+j*.35));
}`;

export class World {
  constructor(gfx) {
    this.gfx = gfx; this.scene = gfx.scene; this.nav = new Nav(); this.rnd = rng(20261);
    this.emitters = []; this.chests = []; this.shrines = []; this.time = 0; this.flash = [];
    this.occ = { uOcc: { value: Array.from({ length: 8 }, () => new THREE.Vector4(9, 9, 0, 0)) }, uRes: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 } };
    this.sky = { uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uSunC: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uNight: { value: 0 }, uTime: this.occ.uTime };
  }

  async build(step) {
    await step('Raising the hills'); this.heights();
    await step('Laying the paths'); this.splat(); this.ground();
    await step('Planting the Gravewood'); this.batches(); this.layout(); this.trees(); this.finishBatches();
    this.nav.wet = (x, z) => this.height(x, z) < WATER - 0.55; this.nav.bake();
    await step('Lighting the lanterns'); this.water(); this.skyDome(); this.halos(); this.lights(); this.setGrass(this.gfx.q.grass); this.minimap();
  }

  // ---------- terrain ----------
  heights() {
    const n = S + 1; this.H = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) this.H[j * n + i] = rawHeight(i - HS, j - HS);
  }
  height(x, z) {
    const n = S + 1, fx = Math.min(S - 0.001, Math.max(0, x + HS)), fz = Math.min(S - 0.001, Math.max(0, z + HS)), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * n + i, H = this.H;
    return lerp(lerp(H[k], H[k + 1], u), lerp(H[k + n], H[k + n + 1], u), v);
  }
  splat() {
    const n = 512, sc = n / S, cv = document.createElement('canvas'); cv.width = cv.height = n; const g = cv.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#000'; g.fillRect(0, 0, n, n); g.strokeStyle = '#fff'; g.lineCap = 'round';
    const px = (v) => (v + HS) * sc;
    const roads = [['camp', 'graveyard', -18, -48], ['camp', 'ruins', 42, -20], ['camp', 'farm', 24, 48], ['camp', 'swamp', -48, 22], ['camp', 'altar', 9, -48], ['camp', 'glow', -9, 46], ['graveyard', 'altar', -34, -98], ['altar', 'ruins', 36, -98], ['ruins', 'farm', 96, 2], ['farm', 'glow', 40, 98], ['glow', 'swamp', -34, 100], ['swamp', 'graveyard', -99, 4]];
    this.roads = [];
    for (const [a, b, mx, mz] of roads) { const p = zone(a), q = zone(b); const pts = []; for (let t = 0; t <= 1.001; t += 0.04) { const w = (1 - t) ** 2, u = 2 * t * (1 - t), v = t * t; pts.push([p.x * w + mx * u + q.x * v + fbm(t * 5 + p.x, q.z * 0.1, 2) * 5, p.z * w + mz * u + q.z * v + fbm(q.x * 0.1, t * 5 + p.z, 2) * 5]); } this.roads.push(pts); }
    for (let k = 0; k < 8; k++) { // soft-edged strokes without canvas filters, which some TV browsers lack
      g.globalAlpha = 0.2; g.lineWidth = (8.2 - k * 0.75) * sc;
      for (const pts of this.roads) { g.beginPath(); pts.forEach(([x, z], i) => (i ? g.lineTo(px(x), px(z)) : g.moveTo(px(x), px(z)))); g.stroke(); }
    }
    const img = g.getImageData(0, 0, n, n).data, out = new Uint8Array(n * n * 4), hd = new Uint16Array(n * n * 4), hf = THREE.DataUtils.toHalfFloat;
    this.road = (x, z) => { const i = Math.min(n - 1, Math.max(0, Math.round(px(x)))), j = Math.min(n - 1, Math.max(0, Math.round(px(z)))); return img[(j * n + i) * 4] / 255; };
    const farm = zone('farm'), ruins = zone('ruins'), gy = zone('graveyard');
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = (j * n + i) * 4, x = (i + 0.5) / sc - HS, z = (j + 0.5) / sc - HS, h = this.height(x, z);
      let path = img[k] / 255, litter = sstep(0.15, 0.75, this.forest(x, z) + fbm(x * 0.04, z * 0.04, 2) * 0.6 + 0.12), mud = sstep(WATER + 1.3, WATER + 0.1, h), cob = 0;
      const c = Math.hypot(x, z); cob = Math.max(cob, sstep(11.5, 8, c)); path = Math.max(path, sstep(17, 11, c) * 0.8);
      cob = Math.max(cob, sstep(18, 13, Math.hypot(x - zone('altar').x, z - zone('altar').z)));
      if (Math.abs(x - farm.x) < 24 && Math.abs(z - farm.z) < 20) path = Math.max(path, 0.55 + 0.4 * Math.sin(z * 1.57));
      path = Math.max(path, sstep(30, 20, Math.hypot(x - ruins.x, z - ruins.z)) * 0.7, sstep(30, 16, Math.hypot(x - gy.x, z - gy.z)) * 0.42);
      out[k] = path * 255; out[k + 1] = litter * 255; out[k + 2] = mud * 255; out[k + 3] = cob * 255;
      const dens = Math.max(0, 1 - path * 1.9 - cob * 2.2 - mud * 1.8) * (0.6 + 0.5 * sstep(-0.3, 0.12, fbm(x * 0.05 + 40, z * 0.05, 2))) * (1 - litter * 0.3);
      hd[k] = hf(h); hd[k + 1] = hf(dens); hd[k + 2] = 0; hd[k + 3] = hf(1);
    }
    const mk = (d, type) => { const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat, type); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
    this.tSplat = mk(out, THREE.UnsignedByteType); this.tHeight = mk(hd, THREE.HalfFloatType); this.tDet = detailTexture();
  }
  /** 0..1 how wooded a spot is. */
  forest(x, z) {
    let f = 0.52 + fbm(x * 0.028 + 3, z * 0.028 + 8, 3) * 1.5;
    for (const q of ZONES) f -= sstep(q.r * 1.15, q.r * 0.8, Math.hypot(x - q.x, z - q.z)) * 2;
    return Math.max(f, sstep(HALF - 14, HALF + 2, Math.max(Math.abs(x), Math.abs(z))) * 1.2);
  }
  ground() {
    const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
    mat.onBeforeCompile = (s) => {
      s.uniforms.tSplat = { value: this.tSplat }; s.uniforms.tDet = { value: this.tDet };
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vXZ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvXZ=position.xz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vXZ;' + GROUND_GLSL + '\nfloat gR,gB;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb=groundCol(vXZ,gR,gB);')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gR;')
        .replace('#include <normal_fragment_maps>', `float h0=groundBump(vXZ), hx=groundBump(vXZ+vec2(.045,0.)), hz=groundBump(vXZ+vec2(0.,.045));
          vec3 gb=vec3(hx-h0,0.,hz-h0)*1.5; normal=normalize(normal-(viewMatrix*vec4(gb,0.)).xyz);`);
    };
    const C = 32, idx = []; for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) { const a = j * (C + 1) + i; idx.push(a, a + C + 1, a + 1, a + 1, a + C + 1, a + C + 2); }
    const index = new THREE.BufferAttribute(new Uint16Array(idx), 1), h = (x, z) => this.height(x, z);
    for (let cj = 0; cj < S / C; cj++) for (let ci = 0; ci < S / C; ci++) {
      const pos = [], nor = []; const v = new THREE.Vector3();
      for (let j = 0; j <= C; j++) for (let i = 0; i <= C; i++) { const x = ci * C + i - HS, z = cj * C + j - HS; pos.push(x, h(x, z), z); v.set(h(x - 1, z) - h(x + 1, z), 2, h(x, z - 1) - h(x, z + 1)).normalize(); nor.push(v.x, v.y, v.z); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(index);
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.matrixAutoUpdate = false; this.scene.add(m);
    }
  }

  // ---------- props ----------
  propMaterial(map) {
    const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.78, metalness: 0, side: THREE.DoubleSide });
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.occ);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 fx; varying float vFx; varying float vWy; uniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
vFx=fx.x;
#ifdef USE_BATCHING
  vec3 oP=batchingMatrix[3].xyz; float ph=uTime*1.3+oP.x*.21+oP.z*.17;
  transformed.x+=fx.y*(sin(ph)+.45*sin(ph*2.7+transformed.y))*.9; transformed.z+=fx.y*cos(ph*.83)*.7; vWy=transformed.y;
#endif`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying float vFx; varying float vWy; uniform vec4 uOcc[8]; uniform vec2 uRes;
float bay(vec2 p){ return fract(52.9829189*fract(dot(floor(p),vec2(.06711056,.00583715)))); }`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
vec2 sc=gl_FragCoord.xy/uRes; float hide=0.;
for(int i=0;i<8;i++){ vec4 o=uOcc[i]; if(o.w>0.&&vViewPosition.z<o.z-1.4){ vec2 d=(sc-o.xy)*vec2(uRes.x/uRes.y,1.); hide=max(hide,1.-smoothstep(o.w*.5,o.w,length(d))); } }
if(hide*.94*smoothstep(.5,1.4,vWy)>bay(gl_FragCoord.xy)) discard;`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vFx>1.5?vec3(5.,1.75,.28):diffuseColor.rgb*vFx*5.5;');
    };
    return mat;
  }
  batches() {
    this.batch = {}; this.geoIds = {}; this.pending = { forest: [], ruins: [] };
    this.custom();
  }
  /** UV of the atlas texel closest to a colour, so built shapes share the packs' palette. */
  swatch(set, r, g, b) {
    const img = A.tex[set].image, c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, 128, 128);
    const d = x.getImageData(0, 0, 128, 128).data; let best = 1e9, at = 0;
    for (let i = 0; i < 128 * 128; i++) { const e = (d[i * 4] - r) ** 2 + (d[i * 4 + 1] - g) ** 2 + (d[i * 4 + 2] - b) ** 2; if (e < best) { best = e; at = i; } }
    return [((at % 128) + 0.5) / 128, (((at / 128) | 0) + 0.5) / 128];
  }
  custom() {
    const paint = (geo, set, rgb, glow = 0) => {
      const g = geo.index ? geo.toNonIndexed() : geo; g.computeVertexNormals(); const n = g.attributes.position.count, uv = this.swatch(set, ...rgb), u = new Float32Array(n * 2), f = new Float32Array(n * 2), ix = new Uint32Array(n);
      for (let i = 0; i < n; i++) { u[i * 2] = uv[0]; u[i * 2 + 1] = uv[1]; f[i * 2] = glow; ix[i] = i; }
      const o = new THREE.BufferGeometry(); o.setAttribute('position', g.attributes.position); o.setAttribute('normal', g.attributes.normal); o.setAttribute('uv', new THREE.BufferAttribute(u, 2)); o.setAttribute('fx', new THREE.BufferAttribute(f, 2)); o.setIndex(new THREE.BufferAttribute(ix, 1)); return o;
    };
    const reg = (name, set, parts) => { const geo = mergeGeometries(parts); geo.computeBoundingBox(); geo.computeBoundingSphere(); A.props[name] = { geo, set }; };
    // Tents
    for (const [nm, col] of [['tent_red', [200, 60, 50]], ['tent_blue', [70, 130, 210]], ['tent_cream', [230, 215, 185]]]) {
      const parts = []; const w = 2.3, h = 3, d = 2.6;
      for (const s of [-1, 1]) { const q = new THREE.BoxGeometry(0.1, Math.hypot(w, h) + 0.5, d * 2, 1, 1, 4); q.translate(0, 0, 0); q.rotateZ(s * Math.atan2(w, h)); q.translate(s * w * 0.5, h * 0.5 - 0.12, 0); parts.push(paint(q, 'ruins', col)); }
      const back = new THREE.BufferGeometry(); back.setAttribute('position', new THREE.Float32BufferAttribute([-w, 0, -d + 0.2, 0, h, -d + 0.2, w, 0, -d + 0.2], 3)); parts.push(paint(back, 'ruins', col.map((c) => c * 0.7)));
      for (const z of [-d, d]) { const p = new THREE.CylinderGeometry(0.09, 0.11, h + 0.7, 6); p.translate(0, h / 2 + 0.3, z); parts.push(paint(p, 'ruins', [120, 70, 45])); }
      reg(nm, 'ruins', parts);
    }
    // Campfire logs and stones
    { const parts = []; for (let i = 0; i < 6; i++) { const l = new THREE.CylinderGeometry(0.15, 0.19, 1.9, 7); l.translate(0, 0.75, 0); l.rotateZ(0.95); l.rotateY((i / 6) * 6.283); l.translate(Math.cos((i / 6) * 6.283) * 0.85, 0.02, -Math.sin((i / 6) * 6.283) * 0.85); parts.push(paint(l, 'ruins', [105, 60, 40])); }
      for (let i = 0; i < 11; i++) { const s = new THREE.DodecahedronGeometry(0.34 + (i % 3) * 0.06); s.scale(1, 0.75, 1); s.rotateY(i); s.translate(Math.cos(i * 0.571) * 1.75, 0.12, Math.sin(i * 0.571) * 1.75); parts.push(paint(s, 'ruins', [120, 125, 135])); }
      reg('campfire', 'ruins', parts); }
    // Glowcaps
    for (const [nm, col, k] of [['glowcap_a', [30, 90, 190], 1], ['glowcap_b', [30, 150, 90], 0.8]]) {
      const lathe = (pts, n) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), n);
      const stem = lathe([[0.34, 0], [0.24, 0.5], [0.19, 1.4], [0.26, 2.1]], 8), cap = lathe([[0, 3.05], [0.5, 2.95], [1.0, 2.6], [1.28, 2.12], [1.2, 1.98]], 12), gill = lathe([[1.2, 1.98], [0.7, 2.14], [0.22, 2.08]], 12);
      const parts = [paint(stem, 'ruins', [225, 215, 200], 0.03), paint(cap, 'ruins', col, 0.12 * k), paint(gill, 'ruins', col, 0.85 * k)];
      for (let i = 0; i < 7; i++) { const s = new THREE.SphereGeometry(0.13 + (i % 3) * 0.04, 7, 5), a = i * 2.4, q = 0.35 + (i % 4) * 0.2; s.translate(Math.cos(a) * q, 3.0 - q * q * 0.48, Math.sin(a) * q); parts.push(paint(s, 'ruins', col, 1.0 * k)); }
      reg(nm, 'ruins', parts);
    }
  }
  put(name, x, z, rot = 0, scale = 1, o = {}) {
    const p = A.props[name]; if (!p) throw new Error('unknown prop ' + name);
    const y = (o.y ?? 0) + (o.abs ? 0 : this.height(x, z));
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx || 0, rot, o.rz || 0, 'YXZ')), new THREE.Vector3(scale, scale * (o.sy || 1), scale));
    this.pending[p.set].push([name, m]);
    const c = o.solid === false ? null : SOLID[name];
    if (c?.posts) { for (const k of [-1, 1]) this.nav.circle(x + Math.cos(rot) * c.posts * k * scale, z - Math.sin(rot) * c.posts * k * scale, c.r * scale); } else if (c) { if (c.r) this.nav.circle(x, z, c.r * scale, c.low); else this.nav.box(x, z, c.hx * scale, c.hz * scale, rot, c.low); }
    const L = LAMP[name];
    if (L && !o.dark) { const v = new THREE.Vector3(...L.at).applyMatrix4(m); this.lamp(v.x, v.y, v.z, L.color, L.power * (o.power || 1), L.size * scale); }
    return m;
  }
  lamp(x, y, z, color, power, size = 1) { this.emitters.push({ x, y, z, c: new THREE.Color(color), power, size, ph: this.rnd() * 50 }); }

  layout() {
    const R = this.rnd, put = (...a) => this.put(...a), rr = (a, b) => a + (b - a) * R(), pick = (a) => a[(R() * a.length) | 0], T = Math.PI * 2;
    // --- Camp
    put('campfire', 0, 0); this.nav.circle(0, 0, 1.7, true); this.lamp(0, 1.5, 0, '#ff8a34', 95, 5);
    for (let i = 0; i < 5; i++) { const a = (i / 5) * T + 0.6; put('bench', Math.sin(a) * 5, Math.cos(a) * 5, a); }
    for (let i = 0; i < 6; i++) { const a = (i / 6) * T + 0.25; put('post_lantern', Math.sin(a) * 13.5, Math.cos(a) * 13.5, a + Math.PI / 2 + Math.PI / 2); }
    [['tent_red', -10, -7, 1.0], ['tent_blue', 10.5, -6.5, -1.0], ['tent_cream', 10, 8, -2.2]].forEach(([n, x, z, r]) => put(n, x, z, r, 1.12));
    put('crates_stacked', -12, 3, 0.4); put('barrel_small_stack', -11, 6, 1.2); put('keg_decorated', -8.5, 10, 2.4); put('table_medium_decorated_A', -6, 10.8, 0.3); put('box_large', 13, 1.5, 0.3); put('barrel_large', 12.6, -1.2); put('coin_stack_small', 13, 1.5, 0, 1, { y: 1.5 });
    this.shrine(0, -10.5, 0); this.chest(7, 11.5, 2.6);
    // --- Graveyard
    { const g = zone('graveyard'), W = 28, D = 22;
      const side = (x0, z0, dx, dz, n, rot, gate) => { for (let i = 0; i < n; i++) { const x = g.x + x0 + dx * (i + 0.5) * 4, z = g.z + z0 + dz * (i + 0.5) * 4; if (i === gate) { put('arch', x, z, rot, 1.05); continue; } put(R() < 0.17 ? 'fence_broken' : 'fence', x, z, rot); } };
      side(-W, D, 1, 0, 14, 0, 9); side(-W, -D, 1, 0, 14, 0, 10); side(W, -D, 0, 1, 11, Math.PI / 2, 7); side(-W, -D, 0, 1, 11, Math.PI / 2, 6);
      put('crypt', g.x - 17, g.z - 13, 0); put('crypt', g.x, g.z - 14, 0); put('crypt', g.x + 20, g.z - 12, -0.35);
      for (let r = 0; r < 4; r++) for (let c = 0; c < 9; c++) { if ((c === 4) || R() < 0.14) continue; const x = g.x - 21 + c * 5.2 + rr(-0.5, 0.5), z = g.z - 3 + r * 5.6 + rr(-0.5, 0.5); put(pick(['grave_A', 'grave_A', 'grave_B', 'gravestone', 'gravestone', 'grave_A_destroyed', 'gravemarker_A', 'gravemarker_B']), x, z, rr(-0.14, 0.14), 1.1); if (R() < 0.24) put(pick(['candle_triple', 'candle_melted', 'skull_candle', 'pumpkin_orange_jackolantern']), x + rr(-1, 1), z + 1.3, rr(-0.5, 0.5), 0.9); }
      put('coffin', g.x + 9.5, g.z - 9, 0.7); put('coffin', g.x - 9, g.z - 8, -0.5);
      for (const [x, z] of [[-24, -5], [23, 12], [-23, 16], [11, -17], [25, -1]]) put('tree_dead_large', g.x + x, g.z + z, R() * T, 1.35);
      for (const [x, z, r] of [[-6, 4, 0], [6, 16, 3], [18, 5, 1.6], [-18, 7, 4.7]]) put('post_lantern', g.x + x, g.z + z, r);
      this.shrine(g.x - 1, g.z + 10, Math.PI); this.chest(g.x + 11, g.z - 17.5, 0); this.chest(g.x - 25, g.z - 18, 0.8); }
    // --- Ruins
    { const g = zone('ruins'), wall = () => pick(['wall', 'wall_cracked', 'wall_broken', 'wall_archedwindow_open', 'wall_window_open', 'wall']);
      const run = (x0, z0, dx, dz, n, rot, gaps) => { for (let i = 0; i < n; i++) { const x = g.x + x0 + dx * (i + 0.5) * 4, z = g.z + z0 + dz * (i + 0.5) * 4; if (gaps.includes(i)) { if (R() < 0.5) put('rubble_half', x, z, rot + R(), 0.6, { solid: false }); continue; } put(wall(), x, z, rot, 1, { y: -0.1 }); } };
      run(-24, 20, 1, 0, 12, 0, [2, 5, 6, 9]); run(-24, -20, 1, 0, 12, Math.PI, [3, 8]); run(24, -20, 0, 1, 10, Math.PI / 2, [4, 5, 8]); run(-24, -20, 0, 1, 10, -Math.PI / 2, [1, 4, 5]);
      for (const [x, z] of [[-24, -20], [24, -20], [-24, 20], [24, 20]]) put('pillar_decorated', g.x + x, g.z + z, 0, 1.35);
      run(-10, -8, 1, 0, 5, 0, [2]); run(-10, -20, 0, 1, 3, Math.PI / 2, []); run(10, -20, 0, 1, 3, Math.PI / 2, [1]);
      for (let i = -5; i <= 5; i++) for (let j = -4; j <= 4; j++) if (R() < 0.72) put(R() < 0.14 ? 'floor_tile_large_rocks' : 'floor_tile_large', g.x + i * 4, g.z + j * 4, ((R() * 4) | 0) * Math.PI / 2, 1, { y: 0.03 + R() * 0.03 });
      for (const [x, z] of [[-14, 0], [-14, 9], [14, 0], [14, 9], [-5, 13], [5, 13]]) { const b = R() < 0.35; put(b ? 'column' : 'pillar', g.x + x, g.z + z, 0, b ? 1.5 : 1.2); if (!b) for (const s of [0, 1]) put('torch_mounted', g.x + x + (s ? 1 : -1) * 0.95, g.z + z, (s ? 1 : -1) * Math.PI / 2, 1, { y: 2.6, power: s ? 1 : 0.6 }); }
      for (const x of [-7.9, 7.9]) { put('banner_patternA_red', g.x + x, g.z - 7.35, 0); }
      put('banner_shield_red', g.x, g.z - 19.4, 0); put('stairs_wide', g.x, g.z - 17.2, 0, 0.55); this.nav.box(g.x, g.z - 17.2, 2, 1.4, 0, true);
      put('rubble_large', g.x - 19, g.z + 12, 0.7); put('rubble_large', g.x + 19, g.z - 13, 2.1); put('table_long_broken', g.x + 6, g.z - 12, 0.6); put('crates_stacked', g.x - 7.5, g.z - 11, 0.2); put('barrel_large', g.x + 21, g.z + 5); put('barrel_small_stack', g.x - 21, g.z - 8, 1);
      this.shrine(g.x, g.z + 4, Math.PI); this.chest(g.x - 6, g.z - 17.8, 0.3); this.chest(g.x + 20.5, g.z + 16.5, -2.3); }
    // --- Farm
    { const g = zone('farm');
      for (let r = 0; r < 9; r++) for (let c = 0; c < 15; c++) { if (c === 7 || r === 4 || R() < 0.22) continue; const x = g.x - 21 + c * 3 + rr(-0.6, 0.6), z = g.z - 16 + r * 4 + rr(-0.3, 0.3), big = R() < 0.09; put(big ? pick(['pumpkin_orange_jackolantern', 'pumpkin_yellow_jackolantern']) : pick(['pumpkin_orange', 'pumpkin_orange', 'pumpkin_yellow', 'pumpkin_orange_small', 'pumpkin_yellow_small']), x, z, R() * T, big ? rr(1, 1.7) : rr(0.9, 1.35), { solid: big }); }
      for (let i = 0; i < 13; i++) for (const s of [-1, 1]) { if (i === 6 || R() < 0.12) continue; put('fence_seperate', g.x - 24 + i * 4, g.z + s * 20.5, 0, 0.8, {}); }
      for (let i = 0; i < 10; i++) { if (i === 4 || i === 5) continue; put('fence_seperate', g.x - 26, g.z - 18 + i * 4, Math.PI / 2, 0.8); if (i % 3) put('fence_seperate', g.x + 26, g.z - 18 + i * 4, Math.PI / 2, 0.8); }
      for (const [x, z] of [[-12, -8], [12, 8], [13, -9], [-13, 9]]) put('post_skull', g.x + x, g.z + z, R() * T, 1.1);
      put('pumpkin_orange_jackolantern', g.x, g.z, 0.3, 3.6, { power: 3 }); put('box_stacked', g.x + 21, g.z - 15, 0.4); put('barrel_large', g.x + 17.5, g.z - 16.5); put('bench', g.x - 21, g.z + 13, 1.2);
      for (const [x, z, r] of [[-3, -19, 0], [3, 19, 3.1], [-24, 3, 1.5], [24, -3, 4.7]]) put('post_lantern', g.x + x, g.z + z, r);
      this.shrine(g.x + 6, g.z + 13, Math.PI); this.chest(g.x + 22, g.z + 15, -2.4); this.chest(g.x - 20, g.z - 17, 0.5); }
    // --- Swamp
    { const g = zone('swamp');
      put('ribcage', g.x + 16, g.z - 6, 0.6, 7.5, { y: 2.2, rx: -1.25, solid: false }); this.nav.circle(g.x + 16, g.z - 6, 2.4); put('skull', g.x + 9.5, g.z - 14, 0.9, 5.2, { y: -0.5 });
      put('bone_A', g.x + 24, g.z + 2, 1, 4.5, { y: 0.2 }); put('bone_C', g.x + 23, g.z - 14, 2.2, 5, { y: 0.2 }); put('bone_B', g.x + 14, g.z + 8, 0.3, 4, { y: 0.1 });
      for (let i = 0; i < 46; i++) { const a = R() * T, q = rr(14, 40), x = g.x + Math.cos(a) * q, z = g.z + Math.sin(a) * q, h = this.height(x, z); if (h < WATER - 0.7 || this.road(x, z) > 0.15 || Math.hypot(x - g.x - 14, z - g.z + 8) < 11) continue; put(pick(['tree_dead_large', 'tree_dead_medium', 'tree_dead_small']), x, z, R() * T, rr(1, 1.7), { rz: rr(-0.1, 0.1) }); }
      for (const [x, z, r] of [[3, -21, 0], [27, 10, 3], [-24, -18, 1.2]]) put('post_lantern', g.x + x, g.z + z, r); for (const [x, z] of [[6, -9], [19, -14], [22, 7]]) put('skull_candle', g.x + x, g.z + z, R() * T, 1.2);
      this.shrine(g.x + 26, g.z - 7, -Math.PI / 2); this.chest(g.x + 13, g.z - 1.5, 1.1); this.chest(g.x - 26, g.z - 23, 0.7); }
    // --- Altar
    { const g = zone('altar');
      for (let i = 0; i < 12; i++) { const a = (i / 12) * T + T / 24; if (i % 3 === 1 && i !== 4) { put('arch', g.x + Math.sin(a) * 17, g.z + Math.cos(a) * 17, a, 1.35); continue; } put('pillar', g.x + Math.sin(a) * 17, g.z + Math.cos(a) * 17, a, 1); if (i % 2) put('candle_triple', g.x + Math.sin(a) * 15.5, g.z + Math.cos(a) * 15.5, a, 1.2); }
      put('plaque_candles', g.x, g.z, 0, 1.9); for (let i = 0; i < 6; i++) { const a = (i / 6) * T; put('shrine_candles', g.x + Math.sin(a) * 9.5, g.z + Math.cos(a) * 9.5, a, 1.15); }
      this.shrine(g.x, g.z + 13, Math.PI); this.chest(g.x + 13, g.z - 9, -0.8); }
    // --- Glowcap Hollow
    { const g = zone('glow');
      for (let i = 0; i < 95; i++) { const a = R() * T, q = Math.sqrt(R()) * 27, x = g.x + Math.cos(a) * q, z = g.z + Math.sin(a) * q; if (q < 7 || this.road(x, z) > 0.12) continue; const s = i < 16 ? rr(1.5, 2.5) : rr(0.25, 0.8), big = s > 1.2; const nm = R() < 0.6 ? 'glowcap_a' : 'glowcap_b'; put(nm, x, z, R() * T, s, { rz: rr(-0.12, 0.12), rx: rr(-0.12, 0.12), solid: big }); if (big) this.lamp(x, this.height(x, z) + 1.7 * s, z, nm === 'glowcap_a' ? '#3fc4ff' : '#5dffb0', 30, 2.4); }
      this.shrine(g.x, g.z + 5, Math.PI); this.chest(g.x - 12, g.z + 14, 0.9); }
    // --- Roadside dressing
    for (const pts of this.roads) for (let i = 3; i < pts.length - 3; i += 1) {
      const [x, z] = pts[i], [x2, z2] = pts[i + 1], d = Math.hypot(x2 - x, z2 - z), nx = -(z2 - z) / d, nz = (x2 - x) / d, s = R() < 0.5 ? 1 : -1;
      if (ZONES.some((q) => Math.hypot(x - q.x, z - q.z) < q.r * 0.95)) continue;
      if (i % 5 === 0) put('post_lantern', x + nx * s * 4.2, z + nz * s * 4.2, Math.atan2(nx * s, nz * s) + Math.PI);
      else if (R() < 0.4) put(pick(['path_A', 'path_B', 'path_C', 'path_D']), x + nx * rr(-1.4, 1.4), z + nz * rr(-1.4, 1.4), R() * T, 1.1, { y: -0.02 });
      else if (R() < 0.4) put(pick(['pumpkin_orange_small', 'pumpkin_yellow_small', 'bone_A', 'bone_B', 'gravemarker_A', 'fence_seperate_broken', 'pumpkin_orange']), x + nx * s * rr(4, 6), z + nz * s * rr(4, 6), R() * T, rr(0.9, 1.3));
    }
  }
  trees() {
    const R = this.rnd, step = 3.9;
    for (let z = -HS + 8; z < HS - 8; z += step) for (let x = -HS + 8; x < HS - 8; x += step) {
      const px = x + (R() - 0.5) * 3, pz = z + (R() - 0.5) * 3, roll = R(), kind = R(), rot = R() * 6.28, sc = 0.85 + R() * 0.55;
      const edge = Math.max(Math.abs(px), Math.abs(pz)), f = this.forest(px, pz);
      if (roll > f * 0.62 || this.road(px, pz) > 0.06 || this.height(px, pz) < WATER + 0.3) continue;
      if (this.nav.near(px, pz).some((s) => Math.hypot(s.x - px, s.z - pz) < 2.4)) continue;
      const hue = fbm(px * 0.022 + 60, pz * 0.022, 2) + (R() - 0.5) * 0.25 > 0 ? 'orange' : 'yellow', size = edge > HALF - 8 ? (kind < 0.7 ? 'large' : 'medium') : kind < 0.42 ? 'large' : kind < 0.75 ? 'medium' : 'small';
      this.put(kind > 0.95 ? 'tree_dead_large' : `tree_pine_${hue}_${size}`, px, pz, rot, sc * (size === 'large' ? 1.12 : 1), { rz: (R() - 0.5) * 0.07, sy: 0.92 + R() * 0.25 });
    }
  }
  finishBatches() {
    const white = new THREE.Color(), hsl = new THREE.Color();
    for (const set of ['forest', 'ruins']) {
      const list = this.pending[set], names = [...new Set(list.map((l) => l[0]))]; let v = 0, ix = 0;
      for (const n of names) { v += A.props[n].geo.attributes.position.count; ix += A.props[n].geo.index.count; }
      const b = new THREE.BatchedMesh(list.length, v, ix, this.propMaterial(A.tex[set])), ids = {};
      for (const n of names) ids[n] = b.addGeometry(A.props[n].geo);
      for (const [n, m] of list) { const id = b.addInstance(ids[n]); b.setMatrixAt(id, m); const k = 0.82 + this.rnd() * 0.3; hsl.setRGB(k * (0.97 + this.rnd() * 0.08), k, k * (0.94 + this.rnd() * 0.1)); b.setColorAt(id, /^tree/.test(n) ? hsl : white); }
      b.sortObjects = false; b.perObjectFrustumCulled = true; b.frustumCulled = false; b.castShadow = b.receiveShadow = true; b.computeBoundingSphere(); this.scene.add(b); this.batch[set] = b;
    }
    this.pending = null;
  }

  // ---------- interactables ----------
  chest(x, z, rot) {
    const g = new THREE.Group(), m = new THREE.Mesh(A.props.trunk_large_A.geo, this._chestMat ??= this.propMaterial(A.tex.ruins)); m.castShadow = m.receiveShadow = true; m.scale.setScalar(1.25); g.add(m);
    g.position.set(x, this.height(x, z), z); g.rotation.y = rot; this.scene.add(g); this.nav.circle(x, z, 0.85, true);
    this.chests.push({ x, z, obj: g, open: false, t: 0 });
  }
  shrine(x, z, rot) {
    this.put('shrine', x, z, rot, 1.3); this.put('plaque', x, z, rot, 1.25, { y: -0.1, solid: false }); const y = this.height(x, z);
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0).scale(1, 1.6, 1), new THREE.MeshStandardMaterial({ color: '#123', emissive: '#4dffb8', emissiveIntensity: 3, roughness: 0.2 }));
    crystal.position.set(x, y + 4, z); this.scene.add(crystal); const e = { x, y: y + 4, z, c: new THREE.Color('#4dffb8'), power: 13, size: 1.7, ph: 1 }; this.emitters.push(e); this.shrines.push({ x, z, obj: crystal, y: y + 4, ready: true, e });
  }

  // ---------- water, sky, lamps ----------
  water() {
    const g = new THREE.PlaneGeometry(92, 80, 1, 1); g.rotateX(-Math.PI / 2); g.translate(LAKE.x - 2, WATER, LAKE.z);
    this.waterU = { tHeight: { value: this.tHeight }, tDet: { value: this.tDet }, uTime: this.occ.uTime, uTop: this.sky.uTop, uHor: this.sky.uHor, uSunC: this.sky.uSunC, uSun: this.sky.uSun };
    const m = new THREE.ShaderMaterial({ uniforms: this.waterU, transparent: true, depthWrite: true,
      vertexShader: 'varying vec3 vW; void main(){ vW=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }',
      fragmentShader: `varying vec3 vW; uniform sampler2D tHeight,tDet; uniform float uTime; uniform vec3 uTop,uHor,uSunC,uSun;
void main(){ float dep=${WATER.toFixed(2)}-texture2D(tHeight,(vW.xz+${HS}.)/${S}.).r; if(dep<0.) discard;
 vec2 p=vW.xz; float e=.012;
 #define W(q) (texture2D(tDet,(q)*.045+uTime*vec2(.006,.009)).r+texture2D(tDet,(q)*.11-uTime*vec2(.013,.006)).r*.6+texture2D(tDet,(q)*.3+uTime*.02).r*.18)
 float a=W(p); vec3 n=normalize(vec3(a-W(p+vec2(.25,0.)),.42,a-W(p+vec2(0.,.25))));
 vec3 v=normalize(cameraPosition-vW), r=reflect(-v,n); float f=.04+.96*pow(1.-max(0.,dot(v,n)),4.);
 vec3 sky=mix(uHor,uTop,smoothstep(0.,.7,r.y)); vec3 deep=mix(vec3(.05,.075,.05),vec3(.008,.02,.022),smoothstep(0.,1.6,dep));
 vec3 c=mix(deep*(uTop+uHor)*1.6,sky,clamp(f*1.6+.06,0.,1.))+uSunC*pow(max(0.,dot(r,uSun)),260.)*6.;
 float foam=smoothstep(.34,.0,dep+(a-.85)*.5)*.5; c+=foam*(uHor+uTop)*.5;
 float lily=smoothstep(.62,.66,texture2D(tDet,p*.028+.4).r)*smoothstep(.16,.3,texture2D(tDet,p*.05).g)*smoothstep(.2,.5,dep)*smoothstep(2.4,1.2,dep); c=mix(c,vec3(.045,.1,.03)*(uHor+uTop+.25)*2.2,lily);
 gl_FragColor=vec4(c,smoothstep(0.,.5,dep)*.94); }` });
    const mesh = new THREE.Mesh(g, m); mesh.renderOrder = 1; this.scene.add(mesh);
  }
  skyDome() {
    const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: this.sky, vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }',
      fragmentShader: `varying vec3 vD; uniform vec3 uTop,uHor,uSunC,uSun; uniform float uNight,uTime;
float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5); } float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y); }
void main(){ vec3 d=normalize(vD); float y=max(0.,d.y); vec3 c=mix(uHor,uTop,pow(smoothstep(-.02,.55,d.y),.7)); float s=max(0.,dot(d,uSun));
 c+=uSunC*(pow(s,10.)*.12+pow(s,120.)*.5+smoothstep(.9988,.9992,s)*7.);
 vec2 q=d.xz/(y+.12); float k=n(q*1.3+uTime*.01)*.5+n(q*2.9-uTime*.013)*.3+n(q*6.3)*.2; c=mix(c,(uHor*1.1+uSunC*pow(s,4.)*.25),smoothstep(.5,.85,k)*smoothstep(.02,.25,y)*.7);
 vec2 g=floor(d.xz/(1.+y)*260.); float st=step(.9965,h(g))*h(g+3.)*uNight*smoothstep(.05,.3,y)*(1.-smoothstep(.45,.6,k)); c+=st*1.6;
 gl_FragColor=vec4(c,1.); }` });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(200, 32, 20), m); this.dome.frustumCulled = false; this.dome.renderOrder = -1; this.scene.add(this.dome);
  }
  halos() {
    const n = this.emitters.length, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), ex = new Float32Array(n * 2);
    this.emitters.forEach((e, i) => { pos.set([e.x, e.y, e.z], i * 3); col.set([e.c.r, e.c.g, e.c.b], i * 3); ex.set([e.size, e.ph], i * 2); });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('col', new THREE.BufferAttribute(col, 3)); g.setAttribute('ex', new THREE.BufferAttribute(ex, 2));
    this.haloU = { uTime: this.occ.uTime, uH: { value: 1080 } };
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: this.haloU,
      vertexShader: 'attribute vec3 col; attribute vec2 ex; varying vec3 vC; uniform float uTime,uH; void main(){ float f=.82+.12*sin(uTime*7.+ex.y)+.08*sin(uTime*17.3+ex.y*2.); vC=col*f; vec4 p=modelViewMatrix*vec4(position,1.); p.z+=.6; gl_Position=projectionMatrix*p; gl_PointSize=uH*projectionMatrix[1][1]*ex.x*.75/-p.z; }',
      fragmentShader: 'varying vec3 vC; void main(){ float r=length(gl_PointCoord-.5)*2.; float a=max(0.,1.-r); gl_FragColor=vec4(vC*(a*a*a*.7+pow(a,14.)*3.),1.); }' });
    const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = 5; this.scene.add(p); this.halo = p;
  }
  lights() {
    this.sun = new THREE.DirectionalLight('#fff', 3); this.sun.castShadow = true; this.scene.add(this.sun, this.sun.target);
    const c = this.sun.shadow.camera; c.left = c.bottom = -38; c.right = c.top = 38; c.near = 10; c.far = 190; this.sun.shadow.bias = -0.0014; this.sun.shadow.normalBias = 0.09; this.sun.shadow.radius = 2.2;
    this.hemi = new THREE.HemisphereLight('#fff', '#333', 1); this.scene.add(this.hemi);
    this.lampPool = []; this.fxPool = []; this.applyQuality(this.gfx.q);
  }
  applyQuality(q) {
    const s = this.sun.shadow; if (s.mapSize.x !== q.shadow) { s.mapSize.set(q.shadow, q.shadow); s.map?.dispose(); s.map = null; }
    for (const [pool, n] of [[this.lampPool, q.lights], [this.fxPool, q.fx]]) {
      while (pool.length > n) { const l = pool.pop(); this.scene.remove(l); l.dispose(); }
      while (pool.length < n) { const l = new THREE.PointLight('#fff', 0, 17, 1.7); l.life = 0; this.scene.add(l); pool.push(l); }
    }
    if (this.grass && this.grassN !== q.grass) this.setGrass(q.grass);
  }
  flashLight(x, y, z, color, power, life = 0.25) {
    if (!this.fxPool.length) return; const l = this.fxPool.reduce((a, b) => (a.life < b.life ? a : b));
    l.position.set(x, y, z); l.color.set(color); l.p0 = power; l.life = l.max = life;
  }

  setGrass(count) {
    this.grassN = count;
    if (this.grass) { this.scene.remove(this.grass); this.grass.geometry.dispose(); }
    const g = new THREE.InstancedBufferGeometry(), pos = [], idx = [], R = rng(9);
    for (let b = 0; b < 4; b++) { const a = b * 1.7, ox = Math.cos(a * 2.1) * 0.16, oz = Math.sin(a * 2.1) * 0.16, w = 0.062, h = 0.62 + (b % 3) * 0.17, lx = Math.cos(a) * 0.16, lz = Math.sin(a) * 0.16, dx = -Math.sin(a) * w, dz = Math.cos(a) * w, o = pos.length / 3;
      pos.push(ox - dx, 0, oz - dz, ox + dx, 0, oz + dz, ox + lx * 0.35 - dx * 0.75, h * 0.55, oz + lz * 0.35 - dz * 0.75, ox + lx * 0.35 + dx * 0.75, h * 0.55, oz + lz * 0.35 + dz * 0.75, ox + lx, h, oz + lz); idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(idx);
    const off = new Float32Array(count * 4); for (let i = 0; i < off.length; i++) off[i] = R(); g.setAttribute('aO', new THREE.InstancedBufferAttribute(off, 4)); g.instanceCount = count;
    this.grassU ??= { tHeight: { value: this.tHeight }, tSplat: { value: this.tSplat }, tDet: { value: this.tDet }, uTime: this.occ.uTime, uC: { value: new THREE.Vector2() }, uSz: { value: 66 }, uFeet: { value: Array.from({ length: 8 }, () => new THREE.Vector3(0, -99, 0)) } };
    if (!this.grassM) {
      this.grassM = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide });
      this.grassM.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, this.grassU);
        s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
attribute vec4 aO; varying vec3 vG; varying float vH; uniform sampler2D tHeight; uniform float uTime,uSz; uniform vec2 uC; uniform vec3 uFeet[8];${GROUND_GLSL}`)
          .replace('#include <begin_vertex>', `vec2 cl=aO.xy*uSz; vec2 wp=cl+uSz*floor((uC-cl)/uSz+.5); vec4 hd=texture2D(tHeight,(wp+${HS}.)/${S}.);
float ds=length(wp-uC); float k=smoothstep(aO.z*.9,aO.z*.9+.12,hd.g)*(.55+.75*fract(aO.w*7.7))*smoothstep(uSz*.5,uSz*.4,ds);
float ca=cos(aO.w*6.283),sa=sin(aO.w*6.283); vec3 transformed=position*vec3(1.25,k,1.25)*step(.04,k); transformed.xz=mat2(ca,-sa,sa,ca)*transformed.xz; float hh=transformed.y;
float gu=sin(wp.x*.09+uTime*1.1+sin(wp.y*.07+uTime*.6)*2.)*.5+.5; vec2 bend=vec2(.22+.42*gu,.1+.2*gu)*(.8+.2*sin(uTime*5.+aO.w*40.));
for(int i=0;i<8;i++){ vec2 d=wp-uFeet[i].xz; float q=length(d); if(q<1.35&&uFeet[i].y>-50.){ bend+=d/max(q,.1)*(1.35-q)*1.6; } }
transformed.xz+=bend*hh*hh*1.1; transformed.y-=dot(bend,bend)*hh*.22; transformed+=vec3(wp.x,hd.r-.03,wp.y); vH=position.y;
float r_,b_; vG=groundCol(wp,r_,b_);`);
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vG; varying float vH;')
          .replace('#include <color_fragment>', 'vec3 tip=mix(vG*2.1,vec3(.34,.27,.07),.45); diffuseColor.rgb=mix(vG*.55,tip,smoothstep(.0,.75,vH));')
          .replace('#include <normal_fragment_begin>', 'float faceDirection=1.; vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;')
          .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=diffuseColor.rgb*.02;');
      };
    }
    this.grass = new THREE.Mesh(g, this.grassM); this.grass.frustumCulled = false; this.grass.receiveShadow = true; this.scene.add(this.grass);
  }

  /** Paints the static part of the HUD map once. */
  minimap() {
    const n = 256, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'), im = g.createImageData(n, n), d = this.tSplat.image.data;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = (i / n - 0.5) * 2 * HALF, z = (j / n - 0.5) * 2 * HALF, k = (j * n + i) * 4, s = (Math.floor(((z + HS) / S) * 512) * 512 + Math.floor(((x + HS) / S) * 512)) * 4, h = this.height(x, z), f = Math.min(1, this.forest(x, z));
      let r = 74 - f * 26, q = 76 - f * 22, b = 50 - f * 14; const p = Math.max(d[s], d[s + 3]) / 255; r += p * 90; q += p * 66; b += p * 46;
      if (h < WATER) { r = 38; q = 70; b = 84; } im.data.set([r, q, b, 255], k);
    }
    g.putImageData(im, 0, 0); g.fillStyle = 'rgba(30,24,34,.85)'; const s = n / (2 * HALF); for (const b of this.nav.boxes) { g.save(); g.translate((b.x + HALF) * s, (b.z + HALF) * s); g.rotate(-Math.atan2(b.sin, b.cos)); g.fillRect(-b.hx * s, -Math.max(0.6, b.hz * s), b.hx * 2 * s, Math.max(1.2, b.hz * 2 * s)); g.restore(); }
    this.map = c;
  }

  // ---------- mood ----------
  /** Moods: 0 sunset, 1 moonlit night, 2 blood moon. */
  setMood(m, instant = false) { this.moodTo = MOODS[m]; if (instant || !this.mood) { this.mood = cloneMood(this.moodTo); this.applyMood(); this.bakeEnv(); } else this.moodT = 6; }
  bakeEnv() {
    this.pm ??= new THREE.PMREMGenerator(this.gfx.renderer); const s = new THREE.Scene(), d = this.dome.clone(); s.add(d); const t = this.pm.fromScene(s, 0.03, 1, 300);
    this.scene.environment = t.texture; this.envRT?.dispose(); this.envRT = t;
  }
  applyMood() {
    const m = this.mood, L = this.gfx.look, k = this.sky; k.uTop.value.copy(m.top); k.uHor.value.copy(m.hor); k.uSunC.value.copy(m.sunC); k.uSun.value.copy(m.dir).normalize(); k.uNight.value = m.n[0];
    this.sun.color.copy(m.sunC); this.sun.intensity = m.n[1]; this.hemi.color.copy(m.sk); this.hemi.groundColor.copy(m.gr); this.hemi.intensity = m.n[2]; this.scene.environmentIntensity = m.n[3];
    L.exp = m.n[4]; L.mist = m.n[5]; L.sat = m.n[6]; L.bloom = m.n[7]; this.lampK = m.n[8]; L.vig = m.n[9]; L.fogA.copy(m.fogA); L.fogB.copy(m.fogB); L.sun.copy(k.uSun.value); L.tintS.set(m.ts.r, m.ts.g, m.ts.b); L.tintH.set(m.th.r, m.th.g, m.th.b);
  }

  update(dt, focus, cam, heroes) {
    this.time += dt; this.occ.uTime.value = this.time; const r = this.occ.uRes.value.set(this.gfx.w, this.gfx.h); this.haloU.uH.value = r.y; this.dome.position.copy(cam.position); this.dome.updateMatrixWorld();
    if (this.moodT > 0) { this.moodT -= dt; const k = 1 - Math.exp(-dt * 0.9); mixMood(this.mood, this.moodTo, this.moodT <= 0 ? 1 : k); this.applyMood(); if (this.moodT <= 0) this.bakeEnv(); }
    // Shadow box follows the action, snapped to its own texels so edges don't crawl.
    const s = this.sun, dir = this.sky.uSun.value, tx = 76 / s.shadow.mapSize.x, V = (this._v ??= new THREE.Vector3()), M = (this._m ??= new THREE.Matrix4()), I = (this._i ??= new THREE.Matrix4()); M.lookAt(dir, V.set(0, 0, 0), THREE.Object3D.DEFAULT_UP); I.copy(M).invert();
    V.copy(focus).applyMatrix4(I); V.x = Math.round(V.x / tx) * tx; V.y = Math.round(V.y / tx) * tx; V.applyMatrix4(M); s.target.position.copy(V); s.position.copy(V).addScaledVector(dir, 95); s.updateMatrixWorld(); s.target.updateMatrixWorld();
    // Nearest lamps get the real lights; brightness fades to zero at the swap distance so nothing pops.
    const near = []; for (const e of this.emitters) { if (e.power <= 0) continue; const d = (e.x - focus.x) ** 2 + (e.z - focus.z) ** 2; if (d < 2900) near.push([d / Math.max(0.5, e.power / 30), e]); } near.sort((a, b) => a[0] - b[0]);
    const n = this.lampPool.length, cut = near[n] ? Math.sqrt(near[n][0]) : 60, P = this.gfx.lightPos, C = this.gfx.lightCol, K = this.lampK;
    for (let i = 0; i < n; i++) { const l = this.lampPool[i], q = near[i]; if (!q) { l.intensity = 0; C[i].setRGB(0, 0, 0); continue; } const e = q[1], f = Math.min(1, Math.max(0, (cut - Math.sqrt(q[0])) / 5)) * (0.86 + 0.09 * Math.sin(this.time * 9 + e.ph) + 0.05 * Math.sin(this.time * 23 + e.ph * 3)); l.position.set(e.x, e.y, e.z); l.color.copy(e.c); l.intensity = e.power * f * K * 1.6; P[i].set(e.x, e.y, e.z, 1); C[i].copy(e.c).multiplyScalar(e.power * f * 0.0045 * K); }
    this.gfx.mCompose.uniforms.uLN.value = n;
    for (const l of this.fxPool) { if (l.life > 0) l.life -= dt; l.intensity = l.life > 0 ? l.p0 * (l.life / l.max) ** 1.5 : 0; }
    this.grassU.uC.value.set(focus.x, focus.z + 2);
    for (let i = 0; i < 8; i++) { const h = heroes[i], o = this.occ.uOcc.value[i], f = this.grassU.uFeet.value[i]; if (!h) { o.w = 0; f.y = -99; continue; } f.set(h.x, h.y, h.z); V.set(h.x, h.y + 1.1, h.z).applyMatrix4(cam.matrixWorldInverse); const z = -V.z; V.applyMatrix4(cam.projectionMatrix); o.set(V.x * 0.5 + 0.5, V.y * 0.5 + 0.5, z, Math.min(0.24, 5.2 / z)); }
    for (const q of this.shrines) { q.obj.rotation.y += dt * (q.ready ? 1.1 : 0.2); q.obj.position.y = q.y + Math.sin(this.time * 1.6 + q.x) * 0.15; q.obj.material.emissiveIntensity = q.ready ? 3 : 0.08; q.e.power = q.ready ? 13 : 0; }
    for (const c of this.chests) if (c.open && c.t < 1) { c.t = Math.min(1, c.t + dt * 1.6); const s2 = Math.max(0.001, 1 - c.t * c.t); c.obj.scale.setScalar(s2); if (c.t >= 1) c.obj.visible = false; }
  }
  /** New wave: shrines recharge and chests come back. */
  restock() { for (const s of this.shrines) s.ready = true; for (const c of this.chests) if (c.open) { c.open = false; c.t = 0; c.obj.visible = true; c.obj.scale.setScalar(1); } }
  zoneAt(x, z) { let best = null, bd = 1e9; for (const q of ZONES) { const d = Math.hypot(x - q.x, z - q.z) - q.r; if (d < bd) { bd = d; best = q; } } return bd < 4 ? best : null; }
}

const C = (h) => new THREE.Color(h);
// n: night, sun, hemisphere, environment, exposure, mist, saturation, bloom, lamps, vignette
const MOODS = [
  { top: C('#3d4a86'), hor: C('#f08a4e'), sunC: C('#ffb070'), dir: new THREE.Vector3(-0.62, 0.62, 0.42), sk: C('#a9a4d8'), gr: C('#6b4a35'), fogA: C('#8d6a72'), fogB: C('#ffb27a'), ts: C('#07040f'), th: C('#fff6ea'), n: [0.05, 5.2, 0.8, 0.45, 1.0, 0.1, 1.14, 0.7, 0.55, 0.4] },
  { top: C('#0b1433'), hor: C('#2b4470'), sunC: C('#9dbcff'), dir: new THREE.Vector3(-0.45, 0.8, 0.36), sk: C('#6d86d6'), gr: C('#2f3350'), fogA: C('#1f3157'), fogB: C('#5c7fc4'), ts: C('#03060f'), th: C('#f4f8ff'), n: [1, 3.3, 1.2, 0.9, 1.15, 0.3, 1.1, 1.0, 1.2, 0.5] },
  { top: C('#1c0d22'), hor: C('#6b2a2e'), sunC: C('#ffa088'), dir: new THREE.Vector3(-0.4, 0.72, 0.5), sk: C('#9a7ab0'), gr: C('#3c2c38'), fogA: C('#3f1f33'), fogB: C('#e0604a'), ts: C('#090310'), th: C('#fff4ee'), n: [0.7, 3.6, 1.05, 0.8, 1.08, 0.34, 1.12, 1.05, 1.1, 0.6] },
];
const KEYS = ['top', 'hor', 'sunC', 'sk', 'gr', 'fogA', 'fogB', 'ts', 'th'];
const cloneMood = (m) => { const o = { dir: m.dir.clone(), n: [...m.n] }; for (const k of KEYS) o[k] = m[k].clone(); return o; };
function mixMood(a, b, k) { for (const c of KEYS) a[c].lerp(b[c], k); a.dir.lerp(b.dir, k); a.n = a.n.map((v, i) => v + (b.n[i] - v) * k); }

// Collision footprints, in the props' own units. low: shots fly over.
const SOLID = {
  bench: { hx: 1, hz: 0.45, low: 1 }, bench_decorated: { hx: 1, hz: 0.45, low: 1 }, post_lantern: { r: 0.3, low: 1 }, post_skull: { r: 0.3, low: 1 }, crypt: { hx: 3, hz: 3.9 }, fence: { hx: 2, hz: 0.28, low: 1 }, fence_broken: { hx: 2, hz: 0.28, low: 1 }, fence_seperate: { hx: 2, hz: 0.18, low: 1 }, fence_seperate_broken: { hx: 2, hz: 0.18, low: 1 },
  grave_A: { hx: 0.95, hz: 0.5, low: 1 }, grave_A_destroyed: { hx: 0.95, hz: 0.5, low: 1 }, grave_B: { hx: 0.95, hz: 0.5, low: 1 }, gravestone: { hx: 0.65, hz: 0.3, low: 1 }, gravemarker_A: { r: 0.25, low: 1 }, gravemarker_B: { r: 0.25, low: 1 }, coffin: { hx: 1, hz: 1.5, low: 1 }, pillar: { r: 0.62 }, column: { r: 0.4, low: 1 }, pillar_decorated: { r: 0.75 },
  pumpkin_orange_jackolantern: { r: 0.7, low: 1 }, pumpkin_yellow_jackolantern: { r: 0.7, low: 1 }, shrine: { r: 0.6 }, shrine_candles: { r: 0.55, low: 1 }, plaque_candles: { r: 0.95, low: 1 }, skull: { r: 0.42 }, bone_A: { r: 0.2, low: 1 },
  tree_dead_large: { r: 0.32 }, tree_dead_medium: { r: 0.28 }, tree_dead_small: { r: 0.22 }, tree_pine_orange_large: { r: 0.5 }, tree_pine_yellow_large: { r: 0.5 }, tree_pine_orange_medium: { r: 0.4 }, tree_pine_yellow_medium: { r: 0.4 }, tree_pine_orange_small: { r: 0.32 }, tree_pine_yellow_small: { r: 0.32 },
  wall: { hx: 2, hz: 0.5 }, wall_broken: { hx: 2, hz: 0.5 }, wall_cracked: { hx: 2, hz: 0.5 }, wall_archedwindow_open: { hx: 2, hz: 0.5 }, wall_window_open: { hx: 2, hz: 0.5 }, rubble_large: { hx: 3.6, hz: 1.3 },
  barrel_large: { r: 0.9, low: 1 }, barrel_small_stack: { r: 0.9, low: 1 }, box_large: { hx: 0.75, hz: 0.75, low: 1 }, box_stacked: { hx: 1.7, hz: 1.7 }, crates_stacked: { hx: 1, hz: 1.05, low: 1 }, keg_decorated: { r: 0.9, low: 1 }, table_medium_decorated_A: { hx: 1, hz: 1, low: 1 }, table_long_broken: { hx: 1.6, hz: 0.9, low: 1 }, arch: { posts: 1.75, r: 0.42 },
  tent_red: { hx: 1.9, hz: 2.5 }, tent_blue: { hx: 1.9, hz: 2.5 }, tent_cream: { hx: 1.9, hz: 2.5 }, glowcap_a: { r: 0.32 }, glowcap_b: { r: 0.32 },
};
const F = '#ffab4a';
const LAMP = {
  post_lantern: { at: [0, 2.32, 0.95], color: F, power: 34, size: 2 }, torch_mounted: { at: [0, 0.6, 0.32], color: '#ff8c38', power: 24, size: 1.9 }, candle_triple: { at: [0, 0.95, 0], color: F, power: 9, size: 0.9 }, candle_melted: { at: [0, 0.75, 0], color: F, power: 5, size: 0.6 }, skull_candle: { at: [0, 1.35, 0], color: F, power: 9, size: 0.9 },
  pumpkin_orange_jackolantern: { at: [0, 0.55, 0.1], color: '#ff8a2a', power: 11, size: 1.3 }, pumpkin_yellow_jackolantern: { at: [0, 0.55, 0.1], color: '#ffb03a', power: 11, size: 1.3 }, shrine_candles: { at: [0, 1.75, 0], color: F, power: 13, size: 1.1 }, plaque_candles: { at: [0, 1.1, 0], color: F, power: 24, size: 1.4 }, bench_decorated: { at: [0, 1.2, 0], color: F, power: 14, size: 1.1 },
};
