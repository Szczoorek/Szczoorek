/** Renderer, camera, sun, sky colours, shadows and post-processing. */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { smooth } from '../util.ts';
import { U } from './shaders.ts';

export type Quality = 'low' | 'medium' | 'high';
interface Hour { h: number; sun: number; sunI: number; sky: number; ground: number; ambI: number; fog: number; }
/** Light through the day, interpolated between these hours. */
const DAY: Hour[] = [
  { h: 0, sun: 0x8fa8e0, sunI: 1.25, sky: 0x5a70ac, ground: 0x343a52, ambI: 1.35, fog: 0x151c30 },
  { h: 4.8, sun: 0x8fa8e0, sunI: 1.2, sky: 0x5c70a8, ground: 0x363a50, ambI: 1.3, fog: 0x1c2338 },
  { h: 6.3, sun: 0xffa870, sunI: 2.0, sky: 0x9aa4c4, ground: 0x5a4a48, ambI: 1.05, fog: 0xb08f86 },
  { h: 8.5, sun: 0xffdcaa, sunI: 2.7, sky: 0xa4c0e4, ground: 0x6c6048, ambI: 0.9, fog: 0xa8bcc4 },
  { h: 13, sun: 0xffeccb, sunI: 2.5, sky: 0xa0c0e8, ground: 0x70664c, ambI: 0.88, fog: 0xa8c4d2 },
  { h: 17, sun: 0xffdca4, sunI: 2.8, sky: 0xacc0e0, ground: 0x745e42, ambI: 0.95, fog: 0xc8bca4 },
  { h: 19.2, sun: 0xff9a5a, sunI: 2.0, sky: 0x9a8fb4, ground: 0x5e4640, ambI: 0.85, fog: 0xa8786a },
  { h: 20.8, sun: 0x8a90d0, sunI: 1.2, sky: 0x6068a4, ground: 0x383850, ambI: 1.3, fog: 0x2c2c46 },
  { h: 24, sun: 0x8fa8e0, sunI: 1.25, sky: 0x5a70ac, ground: 0x343a52, ambI: 1.35, fog: 0x151c30 },
];

export class Stage {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(30, 1, 1, 260);
  sun = new THREE.DirectionalLight(0xffffff, 3);
  sky = new THREE.HemisphereLight(0xffffff, 0x888888, 1);
  focus = new THREE.Vector3();
  yaw = Math.PI / 4; yawGoal = Math.PI / 4;
  pitch = 0.88;
  zoom = 24; zoomGoal = 24;
  night = 0;
  shake = 0;
  quality: Quality = 'high';
  private composer!: EffectComposer;
  private bloom!: UnrealBloomPass;
  private grade!: ShaderPass;
  private w = 1; private h = 1;
  /** Render scale, lowered automatically when frames take too long. */
  scale = 1;
  adaptive = true;
  private frameMs = 16;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.scene.fog = new THREE.Fog(0xb8d0da, 40, 110);
    this.scene.background = new THREE.Color(0xb8d0da);
    this.scene.environment = this.environment();
    this.scene.environmentIntensity = 0.35;
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.035; this.sun.shadow.radius = 2.2;
    this.scene.add(this.sun, this.sun.target, this.sky);
    this.setQuality('high');
  }
  /** A small gradient sky for soft reflections on water and metal. */
  private environment() {
    const s = new THREE.Scene(), m = new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'varying vec3 d; void main(){ float y = normalize(d).y; vec3 c = mix(vec3(0.62, 0.6, 0.55), vec3(0.28, 0.45, 0.72), smoothstep(0.0, 0.6, y)); c = mix(vec3(0.2, 0.17, 0.13), c, smoothstep(-0.08, 0.04, y)); gl_FragColor = vec4(c, 1.0); }' });
    s.add(new THREE.Mesh(new THREE.SphereGeometry(10, 24, 16), m));
    const g = new THREE.PMREMGenerator(this.renderer), t = g.fromScene(s, 0.02).texture;
    g.dispose();
    return t;
  }
  setQuality(q: Quality) {
    this.quality = q;
    const sh = this.sun.shadow, size = q === 'high' ? 2048 : 1024;
    this.sun.castShadow = q !== 'low';
    if (sh.mapSize.x !== size) { sh.mapSize.set(size, size); sh.map?.dispose(); sh.map = null; }
    this.composer?.dispose();
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: q === 'high' ? 4 : q === 'medium' ? 2 : 0 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.55, 1.05);
    this.bloom.enabled = q !== 'low';
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uHurt: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D tDiffuse; uniform float uHurt; varying vec2 vUv; void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb; float l = dot(c, vec3(0.3, 0.59, 0.11)); c = mix(vec3(l), c, 1.16); c = mix(c, c * c * (3.0 - 2.0 * c), 0.32); vec2 p = vUv * 2.0 - 1.0; float v = dot(p * vec2(0.62, 0.72), p * vec2(0.62, 0.72)); c *= 1.0 - v * 0.32; c = mix(c, vec3(0.55, 0.04, 0.02), clamp(uHurt * smoothstep(0.35, 1.1, v), 0.0, 0.75)); gl_FragColor = vec4(c, 1.0); }',
    });
    this.composer.addPass(this.grade);
    this.resize(this.w, this.h);
  }
  set hurt(v: number) { this.grade.uniforms.uHurt.value = v; }
  resize(w: number, h: number) {
    this.w = w; this.h = h;
    const dpr = Math.min(window.devicePixelRatio || 1, this.quality === 'high' ? 2 : this.quality === 'medium' ? 1.5 : 1) * this.scale;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    // Portrait screens need a wider view to see as much of the surroundings.
    this.camera.fov = w < h ? 40 : 30;
    this.camera.updateProjectionMatrix();
  }
  get pixelScale() { return (this.h * this.renderer.getPixelRatio()) / (2 * Math.tan((this.camera.fov * Math.PI) / 360)); }

  /** `day`: 0..1 time of day. `under`: below ground. */
  update(dt: number, day: number, under: boolean) {
    this.yaw += (this.yawGoal - this.yaw) * Math.min(1, dt * 9);
    this.zoom += (this.zoomGoal - this.zoom) * Math.min(1, dt * 9);
    const cp = Math.cos(this.pitch), c = this.camera, f = this.focus;
    this.shake = Math.max(0, this.shake - dt * 2.5);
    const sx = Math.sin(U.uTime.value * 61) * this.shake * 0.12, sy = Math.sin(U.uTime.value * 47) * this.shake * 0.12;
    c.position.set(f.x + Math.sin(this.yaw) * cp * this.zoom + sx, f.y + 0.8 + Math.sin(this.pitch) * this.zoom + sy, f.z + Math.cos(this.yaw) * cp * this.zoom);
    c.lookAt(f.x + sx, f.y + 0.8 + sy, f.z);
    c.updateMatrixWorld();

    const h = day * 24, i = Math.max(1, DAY.findIndex(d => d.h >= h)), a = DAY[i - 1], b = DAY[i], t = (h - a.h) / (b.h - a.h || 1);
    const mix = (x: number, y: number) => new THREE.Color(x).lerp(new THREE.Color(y), t), num = (x: number, y: number) => x + (y - x) * t;
    const fog = this.scene.fog as THREE.Fog, bg = this.scene.background as THREE.Color;
    if (under) {
      this.night = 1;
      this.sun.color.setHex(0x9aa8c8); this.sun.intensity = 0.85;
      this.sky.color.setHex(0x7a82a0); this.sky.groundColor.setHex(0x4a4040); this.sky.intensity = 1.25;
      fog.color.setHex(0x0e0d12); this.scene.environmentIntensity = 0.06;
      fog.near = this.zoom + 4; fog.far = this.zoom + 24;
    } else {
      this.night = 1 - smooth(5.4, 7.4, h) * (1 - smooth(18.4, 20.6, h));
      this.sun.color.copy(mix(a.sun, b.sun)); this.sun.intensity = num(a.sunI, b.sunI);
      this.sky.color.copy(mix(a.sky, b.sky)); this.sky.groundColor.copy(mix(a.ground, b.ground)); this.sky.intensity = num(a.ambI, b.ambI);
      fog.color.copy(mix(a.fog, b.fog)); this.scene.environmentIntensity = 0.38 - this.night * 0.28;
      fog.near = this.zoom + 24; fog.far = this.zoom + 72;
    }
    bg.copy(fog.color);
    U.uNight.value = this.night;
    U.uEye.value.copy(c.position);
    U.uFocus.value.set(f.x, f.y + 0.9, f.z);

    // The sun crosses the sky by day; the moon stands still. Snapping to shadow texels stops edges from crawling.
    const s = this.night > 0.5 ? 0.6 : (h - 6) / 13, ang = Math.PI * Math.min(0.84, Math.max(0.16, s)), dir = new THREE.Vector3(Math.cos(ang) * 0.85, Math.sin(ang) * 0.9 + 0.35, 0.55).normalize();
    const R = Math.min(46, 13 + this.zoom * 0.95), cam = this.sun.shadow.camera, texel = (R * 2) / this.sun.shadow.mapSize.x;
    if (cam.right !== R) { cam.left = -R; cam.right = R; cam.top = R; cam.bottom = -R; cam.near = 1; cam.far = 130; cam.updateProjectionMatrix(); }
    const z = dir, x = new THREE.Vector3(0, 1, 0).cross(z).normalize(), y = z.clone().cross(x), px = Math.round(f.dot(x) / texel) * texel, py = Math.round(f.dot(y) / texel) * texel, pz = f.dot(z);
    const at = x.multiplyScalar(px).add(y.multiplyScalar(py)).add(z.clone().multiplyScalar(pz));
    this.sun.target.position.copy(at); this.sun.position.copy(at).addScaledVector(dir, 65);
    this.sun.target.updateMatrixWorld();
  }
  render(ms: number) {
    this.renderer.info.reset();
    this.composer.render();
    if (!this.adaptive) return;
    this.frameMs += (Math.min(100, ms) - this.frameMs) * 0.03;
    if (this.frameMs > 26 && this.scale > 0.55) { this.scale -= 0.1; this.frameMs = 18; this.resize(this.w, this.h); }
    else if (this.frameMs < 11 && this.scale < 1) { this.scale = Math.min(1, this.scale + 0.1); this.frameMs = 14; this.resize(this.w, this.h); }
  }
}
