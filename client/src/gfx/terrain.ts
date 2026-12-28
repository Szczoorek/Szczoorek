/**
 * Ground, water and grass. All chunks share one material: a wrapping 512x512 lookup texture holds the
 * ground id of every loaded tile, and the fragment shader blends the four nearest tiles through a
 * procedurally painted texture array. A chunk therefore costs a single cheap draw call.
 */
import * as THREE from 'three';
import { CHUNK, HEIGHT_UNIT } from '../../../shared/grid.ts';
import type { ChunkData } from '../../../shared/messages.ts';
import { ckey, type ClientWorld } from '../world.ts';
import { hash } from './kit.ts';
import { NOISE, U } from './shaders.ts';

const N = 512, H = CHUNK + 3, G = CHUNK + 2, T = 256;
const LAYERS = ['grass', 'dirt', 'sand', 'rock', 'snow', 'swamp', 'cobble', 'planks', 'tiles', 'cave'];

/** Paints the tileable material layers: rgb = tint-neutral detail (0.5 = unchanged), a = bump height. */
function paintLayers() {
  const data = new Uint8Array(T * T * 4 * LAYERS.length);
  const lattice = (n: number, seed: number) => Float32Array.from({ length: n * n }, (_, i) => hash(i % n, Math.floor(i / n), seed));
  const grids = new Map<string, Float32Array>();
  /** Value noise that repeats every texture. */
  const noise = (u: number, v: number, n: number, seed: number) => {
    const k = `${n}:${seed}`; let g = grids.get(k); if (!g) grids.set(k, (g = lattice(n, seed)));
    const x = u * n, y = v * n, xi = Math.floor(x), yi = Math.floor(y); let fx = x - xi, fy = y - yi; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const at = (a: number, b: number) => g[((b % n + n) % n) * n + ((a % n + n) % n)];
    return (at(xi, yi) * (1 - fx) + at(xi + 1, yi) * fx) * (1 - fy) + (at(xi, yi + 1) * (1 - fx) + at(xi + 1, yi + 1) * fx) * fy;
  };
  const fbm = (u: number, v: number, n: number, oct: number, seed: number) => { let s = 0, a = 0.5, t = 0; for (let i = 0; i < oct; i++) { s += noise(u, v, n << i, seed + i) * a; t += a; a *= 0.55; } return s / t; };
  /** Distance to the nearest and second nearest jittered cell centre: stones and pebbles. */
  const cells = (u: number, v: number, n: number, seed: number) => {
    const x = u * n, y = v * n, xi = Math.floor(x), yi = Math.floor(y); let a = 9, b = 9, id = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const cx = xi + i, cy = yi + j, wx = ((cx % n) + n) % n, wy = ((cy % n) + n) % n;
      const d = Math.hypot(cx + 0.5 + (hash(wx, wy, seed) - 0.5) * 0.75 - x, cy + 0.5 + (hash(wx, wy, seed + 9) - 0.5) * 0.75 - y);
      if (d < a) { b = a; a = d; id = hash(wx, wy, seed + 3); } else if (d < b) b = d;
    }
    return [a, b, id];
  };
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  LAYERS.forEach((name, layer) => {
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
      const u = x / T, v = y / T; let l = 0.5, h = 0.5, warm = 0;
      if (name === 'grass') { const f = fbm(u, v, 8, 4, 1), blade = noise(u, v, 128, 5) * 0.6 + noise(u * 1, v, 64, 6) * 0.4; l = 0.3 + f * 0.26 + blade * 0.16; h = f * 0.5 + blade * 0.5; warm = (noise(u, v, 6, 7) - 0.5) * 0.12; }
      else if (name === 'dirt') { const f = fbm(u, v, 6, 5, 11), [a, , id] = cells(u, v, 22, 12), peb = id > 0.72 ? clamp(1 - a * 2.6) : 0; l = 0.32 + f * 0.32 + peb * 0.16; h = f * 0.7 + peb * 0.6; warm = -peb * 0.05; }
      else if (name === 'sand') { const f = fbm(u, v, 5, 4, 21), rip = Math.sin((v * 14 + noise(u, v, 4, 22) * 1.6 + noise(u, v, 9, 23) * 0.5) * Math.PI * 2) * 0.5 + 0.5; l = 0.42 + f * 0.1 + rip * 0.07 + noise(u, v, 128, 24) * 0.04; h = rip * 0.6 + f * 0.4; }
      else if (name === 'rock') { const f = fbm(u, v, 5, 5, 31), [a, b] = cells(u + f * 0.12, v + f * 0.1, 6, 32), cr = clamp((b - a) * 6); l = 0.26 + f * 0.3 + cr * 0.1; h = cr * 0.6 + f * 0.5; warm = (noise(u, v, 4, 33) - 0.5) * 0.08; }
      else if (name === 'snow') { const f = fbm(u, v, 4, 4, 41); l = 0.44 + f * 0.09 + noise(u, v, 128, 42) * 0.02; h = f; warm = -0.02; }
      else if (name === 'swamp') { const f = fbm(u, v, 6, 5, 51), wet = clamp((noise(u, v, 7, 52) - 0.55) * 5); l = 0.28 + f * 0.36 - wet * 0.14; h = f * (1 - wet); warm = wet * 0.03; }
      else if (name === 'cobble') { const [a, b, id] = cells(u, v, 9, 61), e = clamp((b - a) * 4.2), f = fbm(u, v, 16, 3, 62); l = 0.2 + e * (0.2 + id * 0.12) + f * 0.12; h = Math.sqrt(e) * 0.9 + f * 0.1; warm = (id - 0.5) * 0.08; }
      else if (name === 'planks') { const n = 8, p = v * n, i = Math.floor(p), f = p - i, off = hash(i, 71), seam = Math.abs(((u * 2 + off) % 1) - 0.5) > 0.492 ? 1 : 0, edge = clamp(Math.min(f, 1 - f) * 14) * (1 - seam); const g = noise(u, v, 4, 72 + i) * 0.4 + Math.sin((p * 6 + noise(u, v, 8, 73) * 5) * 3) * 0.12 + 0.3; l = (0.32 + g * 0.2 + hash(i, Math.floor(u * 2 + off), 74) * 0.12) * (0.45 + edge * 0.55); h = edge; warm = (hash(i, 75) - 0.5) * 0.05; }
      else if (name === 'tiles') { const n = 4, a = u * n, b = v * n, i = Math.floor(a), j = Math.floor(b), e = clamp(Math.min(a - i, i + 1 - a, b - j, j + 1 - b) * 22), f = fbm(u, v, 10, 4, 81); l = (0.36 + f * 0.14 + hash(i, j, 82) * 0.09) * (0.55 + e * 0.45); h = e * 0.9 + f * 0.1; warm = (hash(i, j, 83) - 0.5) * 0.05; }
      else { const f = fbm(u, v, 5, 5, 91), [a, b] = cells(u + f * 0.1, v, 10, 92), cr = clamp((b - a) * 3); l = 0.26 + f * 0.34 + cr * 0.08; h = f * 0.7 + cr * 0.3; }
      const o = (layer * T * T + y * T + x) * 4;
      data[o] = clamp(l * (1 + warm)) * 255; data[o + 1] = clamp(l) * 255; data[o + 2] = clamp(l * (1 - warm)) * 255; data[o + 3] = clamp(h) * 255;
    }
  });
  const t = new THREE.DataArrayTexture(data, T, T, LAYERS.length);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

const lookup = (linear: boolean) => {
  const t = new THREE.DataTexture(new Uint8Array(N * N), N, N, THREE.RedFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = linear ? THREE.LinearFilter : THREE.NearestFilter;
  t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
};

export class TerrainView {
  group = new THREE.Group();
  grassDensity = 1;
  private world: ClientWorld;
  private ids = lookup(false);
  private levels = lookup(true);
  private palette = new THREE.DataTexture(new Uint8Array(256 * 4 * 2), 256, 2);
  private material: THREE.MeshStandardMaterial;
  private meshes = new Map<number, THREE.Mesh>();
  private grass = new Map<number, THREE.InstancedMesh>();
  private index: THREE.BufferAttribute;
  private blade: THREE.BufferGeometry;
  private grassMaterial: THREE.MeshStandardMaterial;
  water: THREE.Mesh;

  constructor(world: ClientWorld) {
    this.world = world;
    const idx: number[] = [];
    for (let y = 0; y < CHUNK; y++) for (let x = 0; x < CHUNK; x++) {
      const a = y * 33 + x, b = a + 1, c = a + 33, d = c + 1;
      // Alternate the diagonal so slopes do not all lean the same way.
      if ((x + y) & 1) idx.push(a, c, b, b, c, d); else idx.push(a, c, d, a, d, b);
    }
    this.index = new THREE.BufferAttribute(new Uint16Array(idx), 1);
    this.material = this.makeMaterial();
    this.blade = this.makeBlade();
    this.grassMaterial = this.makeGrassMaterial();
    this.water = this.makeWater();
    this.group.add(this.water);
  }

  setContent() {
    const p = this.palette.image.data as Uint8Array;
    for (const g of this.world.grounds) {
      p.set([(g.color >> 16) & 255, (g.color >> 8) & 255, g.color & 255, LAYERS.indexOf(g.texture)], g.id * 4);
      p.set([g.hard ? 255 : 0, g.water ? 255 : 0, 0, 255], (256 + g.id) * 4);
    }
    this.palette.needsUpdate = true;
  }

  private makeMaterial() {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
    const layers = paintLayers();
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, U, { tIds: { value: this.ids }, tPal: { value: this.palette }, tLayers: { value: layers } });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; varying vec3 vWn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(position, 1.0)).xyz; vWn = normal;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
          precision highp sampler2DArray;
          uniform sampler2D tIds, tPal; uniform sampler2DArray tLayers; uniform float uSea; uniform float uTime;
          varying vec3 vWp; varying vec3 vWn;
          ${NOISE}
          int gid(ivec2 t){ return int(texelFetch(tIds, t & ${N - 1}, 0).r * 255.0 + 0.5); }
          vec4 groundTex(int id, vec2 p, out float hard){
            vec4 c = texelFetch(tPal, ivec2(id, 0), 0), f = texelFetch(tPal, ivec2(id, 1), 0);
            hard = f.r;
            float layer = floor(c.a * 255.0 + 0.5);
            float scale = layer > 5.5 && layer < 8.5 ? 0.25 : 0.17;
            vec4 t = texture(tLayers, vec3(p * scale, layer));
            vec3 tint = pow(c.rgb, vec3(2.2));
            return vec4(tint * pow(t.rgb * 2.0, vec3(1.7)), t.a);
          }`)
        .replace('#include <color_fragment>', `
          vec2 wp = vWp.xz;
          vec2 q = wp - 0.5 + (vec2(vnoise(wp * 1.3), vnoise(wp * 1.3 + 40.0)) - 0.5) * 0.7 + (vec2(vnoise(wp * 5.0), vnoise(wp * 5.0 + 9.0)) - 0.5) * 0.22;
          ivec2 own = ivec2(floor(wp)), b = ivec2(floor(q)); vec2 f = fract(q);
          float hard; vec4 g = groundTex(gid(own), wp, hard);
          if (hard < 0.5) {
            vec4 sum = vec4(0.0); float tot = 0.0;
            for (int i = 0; i < 4; i++) {
              ivec2 o = ivec2(i & 1, i >> 1); float h;
              vec4 c = groundTex(gid(b + o), wp, h);
              float w = (o.x == 1 ? f.x : 1.0 - f.x) * (o.y == 1 ? f.y : 1.0 - f.y);
              w *= w * (0.35 + c.a) * (h > 0.5 ? 0.0 : 1.0);
              sum += c * w; tot += w;
            }
            if (tot > 0.0001) g = sum / tot;
          }
          // Steep faces show rock, projected from the side.
          float steep = smoothstep(0.80, 0.62, vWn.y + (g.a - 0.5) * 0.16);
          if (steep > 0.0) {
            vec3 an = abs(vWn); an /= an.x + an.z + 0.0001;
            vec4 r = texture(tLayers, vec3(vWp.zy * 0.2, 3.0)) * an.x + texture(tLayers, vec3(vWp.xy * 0.2, 3.0)) * an.z;
            float strata = 0.88 + 0.24 * vnoise(vec2(vWp.y * 2.6, dot(wp, vec2(0.13))));
            g = mix(g, vec4(vec3(0.33, 0.29, 0.25) * pow(r.rgb * 2.0, vec3(1.7)) * strata, r.a), steep);
          }
          vec3 ground = g.rgb * (0.82 + 0.36 * vnoise(wp * 0.11)) * (0.93 + 0.14 * vnoise(wp * 0.45 + 7.0));
          // Wet shore and murkier ground under water.
          float wet = smoothstep(uSea + 0.28, uSea - 0.05, vWp.y) * step(0.5, uSea);
          ground *= mix(1.0, 0.62, wet);
          diffuseColor.rgb = ground;`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, 0.45, wet);')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          { vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition); vec2 dh = vec2(dFdx(g.a), dFdy(g.a)) * 0.05;
            vec3 r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1);
            vec3 grad = sign(det) * (dh.x * r1 + dh.y * r2);
            normal = normalize(abs(det) * normal - grad); }`);
    };
    return m;
  }

  private makeBlade() {
    const pos: number[] = [], nor: number[] = [], k: number[] = [];
    for (let i = 0; i < 5; i++) {
      const a = i * 2.4 + 0.4, r = 0.1 + hash(i, 3) * 0.13, x = Math.cos(a) * r, z = Math.sin(a) * r, h = 0.2 + hash(i) * 0.2, w = 0.026, lx = Math.cos(a * 1.7) * 0.09, lz = Math.sin(a * 1.7) * 0.09, tx = -Math.sin(a) * w, tz = Math.cos(a) * w;
      pos.push(x - tx, 0, z - tz, x + tx, 0, z + tz, x + lx, h, z + lz);
      for (let j = 0; j < 3; j++) { nor.push(0, 1, 0); k.push(j === 2 ? 1 : 0); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('tip', new THREE.Float32BufferAttribute(k, 1));
    return g;
  }
  private makeGrassMaterial() {
    const m = new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide });
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, U);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec3 uFocus; attribute float tip; varying float vTip;')
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
        .replace('#include <begin_vertex>', `vec3 transformed = position; vTip = tip;
          vec3 root = instanceMatrix[3].xyz;
          float away = distance(root.xz, uFocus.xz);
          transformed *= 1.0 - smoothstep(22.0, 32.0, away);
          if (tip > 0.5) {
            float s1 = sin(uTime * 1.6 + root.x * 0.35 + root.z * 0.5), s2 = sin(uTime * 4.1 + root.x * 1.9);
            vec2 bend = vec2(0.09, 0.05) * s1 + vec2(0.02) * s2;
            vec2 push = (root.xz - uFocus.xz) / max(away, 0.05) * smoothstep(0.75, 0.15, away) * 0.4;
            mat3 im = mat3(instanceMatrix); float sc = dot(im[0], im[0]);
            vec3 off = vec3(bend.x + push.x, -length(push) * 0.45, bend.y + push.y);
            transformed += off * im / sc;
          }`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vTip;')
        .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= 0.55 + 0.75 * vTip;')
        // Blades are lit like the ground they grow on, from both sides.
        .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
    };
    return m;
  }

  private makeWater() {
    const geo = new THREE.PlaneGeometry(260, 260);
    geo.rotateX(-Math.PI / 2);
    const m = new THREE.MeshStandardMaterial({ color: 0x2f6f86, roughness: 0.12, metalness: 0.05, transparent: true });
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, U, { tLevels: { value: this.levels } });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(position, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform sampler2D tLevels; uniform float uSea, uTime; varying vec3 vWp;\n${NOISE}
          float wave(vec2 p){ return vnoise(p * 0.9 + uTime * vec2(0.22, 0.13)) * 0.6 + vnoise(p * 2.3 - uTime * vec2(0.31, 0.2)) * 0.3 + vnoise(p * 5.1 + uTime * vec2(0.1, 0.5)) * 0.1; }`)
        .replace('#include <color_fragment>', `
          float bed = texture2D(tLevels, (vWp.xz + 0.5) / ${N}.0).r * 255.0 * ${HEIGHT_UNIT};
          float depth = uSea - bed;
          float wv = wave(vWp.xz);
          vec3 shallow = vec3(0.16, 0.42, 0.40), deep = vec3(0.018, 0.09, 0.15);
          diffuseColor.rgb = mix(shallow, deep, smoothstep(0.1, 2.4, depth + wv * 0.3));
          float edge = depth + (wv - 0.5) * 0.28;
          float foam = smoothstep(0.24, 0.05, edge) * 0.85 + smoothstep(0.03, 0.0, abs(edge - 0.42 - sin(uTime * 0.8) * 0.08)) * 0.35;
          foam *= 0.55 + 0.45 * vnoise(vWp.xz * 7.0 + uTime * 0.4);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.93, 0.92), clamp(foam, 0.0, 1.0));
          diffuseColor.a = clamp(smoothstep(0.0, 1.3, depth) * 0.5 + 0.42 + foam * 0.4, 0.0, 0.97) * smoothstep(-0.12, 0.03, depth);`)
        .replace('#include <normal_fragment_maps>', `
          { float e = 0.12; float a = wave(vWp.xz), bx = wave(vWp.xz + vec2(e, 0.0)), bz = wave(vWp.xz + vec2(0.0, e));
            vec3 wn = normalize(vec3((a - bx) * 1.1, 1.0, (a - bz) * 1.1)); normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz); }`);
    };
    const w = new THREE.Mesh(geo, m);
    w.receiveShadow = true;
    w.renderOrder = 2;
    return w;
  }

  addChunk(c: ChunkData) {
    const k = ckey(c.cx, c.cy), ox = c.cx * CHUNK, oy = c.cy * CHUNK;
    this.removeMesh(k);
    const pos = new Float32Array(33 * 33 * 3), nor = new Float32Array(33 * 33 * 3), h = (x: number, y: number) => c.heights[(y + 1) * H + x + 1] * HEIGHT_UNIT;
    let lo = Infinity, hi = -Infinity;
    for (let y = 0; y <= CHUNK; y++) for (let x = 0; x <= CHUNK; x++) {
      const i = (y * 33 + x) * 3, v = h(x, y), nx = h(x - 1, y) - h(x + 1, y), nz = h(x, y - 1) - h(x, y + 1), l = Math.hypot(nx, 2, nz);
      pos[i] = x; pos[i + 1] = v; pos[i + 2] = y;
      nor[i] = nx / l; nor[i + 1] = 2 / l; nor[i + 2] = nz / l;
      lo = Math.min(lo, v); hi = Math.max(hi, v);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setIndex(this.index);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(16, (lo + hi) / 2, 16), Math.hypot(16, 16, (hi - lo) / 2));
    const m = new THREE.Mesh(g, this.material);
    m.position.set(ox, 0, oy);
    m.receiveShadow = true;
    m.castShadow = hi - lo > 1.5;
    m.matrixAutoUpdate = false; m.updateMatrix();
    this.group.add(m);
    this.meshes.set(k, m);
    // Border tiles are written too, so blending is right even before the neighbour arrives.
    const ids = this.ids.image.data as Uint8Array, lv = this.levels.image.data as Uint8Array;
    for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
      const at = ((oy + y - 1) & (N - 1)) * N + ((ox + x - 1) & (N - 1));
      ids[at] = c.grounds[y * G + x];
      lv[at] = c.heights[y * H + x];
    }
    this.ids.needsUpdate = this.levels.needsUpdate = true;
    this.plant(c);
  }
  /** (Re)grows the grass of one chunk. */
  plant(c: ChunkData) {
    const k = ckey(c.cx, c.cy), old = this.grass.get(k);
    if (old) { this.group.remove(old); old.dispose(); this.grass.delete(k); }
    if (c.z || !this.grassDensity) return;
    const at: number[] = [], per = 9 * this.grassDensity;
    for (let y = 0; y < CHUNK; y++) for (let x = 0; x < CHUNK; x++) {
      const g = this.world.grounds[c.grounds[(y + 1) * G + x + 1]];
      if (!g?.grass || this.world.objects[c.objects[y * CHUNK + x]]?.solid) continue;
      const wx = c.cx * CHUNK + x, wy = c.cy * CHUNK + y, patch = 0.45 + hash(wx >> 2, wy >> 2, 5) * 0.75;
      const n = Math.floor(per * g.grass * patch + hash(wx, wy, 1));
      for (let i = 0; i < n; i++) at.push(wx + hash(wx, wy, i + 2), wy + hash(wy, wx, i + 3), g.id, hash(wx + i, wy, 8));
    }
    const count = at.length / 4;
    if (!count) return;
    const mesh = new THREE.InstancedMesh(this.blade, this.grassMaterial, count), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const [x, z, id, r] = [at[i * 4], at[i * 4 + 1], at[i * 4 + 2], at[i * 4 + 3]];
      const s = 0.75 + r * 0.7;
      M.compose(P.set(x, this.world.heightAt(x, z) - 0.02, z), Q.setFromAxisAngle(up, r * 40), S.set(s, s * (0.8 + r * 0.5), s));
      mesh.setMatrixAt(i, M);
      C.setHex(this.world.grounds[id].color).multiplyScalar(0.72 + r * 0.35);
      if (r > 0.9) C.lerp(new THREE.Color(0xd8c878), 0.35);
      mesh.setColorAt(i, C);
    }
    mesh.computeBoundingSphere();
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    this.grass.set(k, mesh);
  }
  replant() { for (const c of this.world.chunks.values()) this.plant(c); }
  private removeMesh(k: number) {
    const m = this.meshes.get(k); if (m) { this.group.remove(m); m.geometry.dispose(); this.meshes.delete(k); }
    const g = this.grass.get(k); if (g) { this.group.remove(g); g.dispose(); this.grass.delete(k); }
  }
  dropChunk(c: ChunkData) {
    this.removeMesh(ckey(c.cx, c.cy));
    const lv = this.levels.image.data as Uint8Array;
    for (let y = 0; y < CHUNK; y++) for (let x = 0; x < CHUNK; x++) lv[((c.cy * CHUNK + y) & (N - 1)) * N + ((c.cx * CHUNK + x) & (N - 1))] = 0;
    this.levels.needsUpdate = true;
  }
  tileChanged(x: number, y: number) {
    const c = this.world.chunkAt(x, y); if (!c) return;
    (this.ids.image.data as Uint8Array)[(y & (N - 1)) * N + (x & (N - 1))] = c.grounds[((y & 31) + 1) * G + (x & 31) + 1];
    this.ids.needsUpdate = true;
  }
  update(focus: THREE.Vector3) {
    this.water.visible = this.world.z === 0;
    this.water.position.set(Math.round(focus.x), this.world.sea, Math.round(focus.z));
    for (const [k, g] of this.grass) { const cx = (k % 4096) * CHUNK + 16, cy = Math.floor(k / 4096) * CHUNK + 16; g.visible = Math.hypot(cx - focus.x, cy - focus.z) < 56; }
  }
}
