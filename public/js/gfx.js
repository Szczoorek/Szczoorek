// Renderer and post pipeline: HDR scene -> half-res AO -> mist + lamp halos -> bloom -> grade.
import * as THREE from 'three';

export const QUALITY = {
  low:    { label: 'Low',    scale: 0.75, maxW: 1280, msaa: 0, ao: 0, shadow: 1024, lights: 3, fx: 1, grass: 6000,  bloom: 4, crowd: 24, particles: 1200 },
  medium: { label: 'Medium', scale: 1,    maxW: 1600, msaa: 2, ao: 0, shadow: 2048, lights: 5, fx: 2, grass: 16000, bloom: 5, crowd: 30, particles: 2200 },
  high:   { label: 'High',   scale: 1,    maxW: 1920, msaa: 4, ao: 1, shadow: 2048, lights: 8, fx: 3, grass: 34000, bloom: 6, crowd: 36, particles: 3600 },
  ultra:  { label: 'Ultra',  scale: 1.5,  maxW: 3840, msaa: 4, ao: 1, shadow: 4096, lights: 10, fx: 4, grass: 60000, bloom: 6, crowd: 44, particles: 5000 },
};
const ORDER = ['low', 'medium', 'high', 'ultra'];
export const MAX_LIGHTS = 10;

const VERT = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';

const AO_FRAG = `
varying vec2 vUv; uniform sampler2D tDepth; uniform mat4 uIP; uniform vec2 uPx; uniform float uProj, uRad;
vec3 vp(vec2 uv){ float z=texture2D(tDepth,uv).r; vec4 p=uIP*vec4(vec3(uv,z)*2.-1.,1.); return p.xyz/p.w; }
void main(){
  vec3 P=vp(vUv);
  if(P.z<-180.){ gl_FragColor=vec4(1.); return; }
  vec3 l=P-vp(vUv-vec2(uPx.x,0.)), r=vp(vUv+vec2(uPx.x,0.))-P, d=P-vp(vUv-vec2(0.,uPx.y)), u=vp(vUv+vec2(0.,uPx.y))-P;
  vec3 dx=abs(l.z)<abs(r.z)?l:r, dy=abs(d.z)<abs(u.z)?d:u;
  vec3 N=normalize(cross(dx,dy));
  ivec2 c=ivec2(gl_FragCoord.xy)&3; float n=(float((c.x*7+c.y*5+c.x*c.y*3)&15)+.5)/16.;
  float R=uRad*uProj/-P.z, occ=0.;
  for(int i=0;i<12;i++){
    float a=(float(i)+n)*2.39996, q=sqrt((float(i)+n)/12.);
    vec3 S=vp(vUv+vec2(cos(a),sin(a))*q*R*vec2(uPx.x/uPx.y,1.));
    vec3 v=S-P; float dd=dot(v,v);
    occ+=max(0.,dot(v,N)-.03-.002*-P.z)/(dd+.06)*smoothstep(uRad*uRad*1.6,0.,dd)*uRad;
  }
  gl_FragColor=vec4(clamp(1.-occ/12.*2.1,0.,1.),-P.z,0.,1.);
}`;

const COMPOSE_FRAG = `
varying vec2 vUv; uniform sampler2D tScene,tDepth,tAO; uniform float uAO; uniform vec2 uAOPx; uniform mat4 uIVP; uniform vec3 uCam;
uniform vec3 uFogA,uFogB,uSun; uniform float uFogStart,uFogDen,uMist,uMistY,uTime;
uniform vec4 uL[${MAX_LIGHTS}]; uniform vec3 uLC[${MAX_LIGHTS}]; uniform int uLN;
float h2(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+1.),f.x),f.y); }
void main(){
  vec3 c=texture2D(tScene,vUv).rgb; float z=texture2D(tDepth,vUv).r;
  vec4 w4=uIVP*vec4(vec3(vUv,z)*2.-1.,1.); vec3 wp=w4.xyz/w4.w; vec3 rd=wp-uCam; float t=length(rd); rd/=t;
  bool sky=z>=.99999;
  if(uAO>0.&&!sky){
    float s=0.,ws=0.,ref=-1.;
    vec2 center=vUv; float d0=texture2D(tAO,center).g;
    for(int y=-2;y<2;y++)for(int x=-2;x<2;x++){ vec2 a=texture2D(tAO,center+(vec2(x,y)+.5)*uAOPx).rg; float w=exp(-abs(a.g-d0)*1.8)+1e-4; s+=a.r*w; ws+=w; }
    float ao=mix(1.,s/ws,uAO);
    // Tint occlusion instead of only darkening, so shaded areas stay colourful.
    float lum=dot(c,vec3(.3,.6,.1)); c*=mix(mix(vec3(.32,.26,.42),vec3(1.),ao),vec3(1.),smoothstep(1.2,3.,lum));
  }
  float tt=sky?140.:t;
  float k=.42; float y0=uCam.y-uMistY; float ry=abs(rd.y)<1e-3?1e-3:rd.y;
  float dens=exp(-clamp(y0*k,-6.,20.))*(1.-exp(-clamp(tt*ry*k,-20.,20.)))/(ry*k);
  float n=vn(wp.xz*.045+vec2(uTime*.13,uTime*.05))*.65+vn(wp.xz*.13-vec2(uTime*.18,0.))*.35;
  float mist=1.-exp(-uMist*dens*smoothstep(.12,.85,n)*2.);
  float far=1.-exp(-pow(max(0.,tt-uFogStart)*uFogDen,1.4));
  if(sky) { far*=smoothstep(.35,-.05,rd.y); mist*=smoothstep(.2,-.1,rd.y); }
  float sunA=pow(max(0.,dot(rd,uSun)),6.);
  vec3 fogC=mix(uFogA,uFogB,sunA);
  c=mix(c,fogC,clamp(mist+far-mist*far,0.,1.));
  for(int i=0;i<uLN;i++){
    vec3 q=uCam-uL[i].xyz; float b=dot(rd,q), cc=dot(q,q)-b*b; float s=1./sqrt(max(cc,.03));
    float a=s*(atan((min(tt,120.)+b)*s)-atan(b*s));
    c+=uLC[i]*max(0.,a-.12)*(.35+.65*n);
  }
  gl_FragColor=vec4(min(c,vec3(60.)),1.);
}`;

const DOWN_FRAG = `
varying vec2 vUv; uniform sampler2D t; uniform vec2 uPx; uniform float uFirst;
vec3 s(vec2 o){ return texture2D(t,vUv+o*uPx).rgb; }
vec3 k(vec3 c){ if(uFirst<.5) return c; float l=max(c.r,max(c.g,c.b)); float q=max(0.,l-1.05); c*=q/max(l,1e-4); return c/(1.+l*.12); }
void main(){
  vec3 a=k(s(vec2(-1,-1)))+k(s(vec2(1,-1)))+k(s(vec2(-1,1)))+k(s(vec2(1,1)));
  vec3 b=k(s(vec2(-2,0)))+k(s(vec2(2,0)))+k(s(vec2(0,-2)))+k(s(vec2(0,2)));
  vec3 d=k(s(vec2(-2,-2)))+k(s(vec2(2,-2)))+k(s(vec2(-2,2)))+k(s(vec2(2,2)));
  gl_FragColor=vec4(a*.125+k(s(vec2(0)))*.125+b*.0625+d*.03125,1.);
}`;
const UP_FRAG = `
varying vec2 vUv; uniform sampler2D t,tB; uniform vec2 uPx; uniform float uW;
void main(){ vec3 c=vec3(0.); for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ float w=(x==0?2.:1.)*(y==0?2.:1.); c+=texture2D(t,vUv+vec2(x,y)*uPx).rgb*w; }
  gl_FragColor=vec4(texture2D(tB,vUv).rgb+c/16.*uW,1.); }`;

const FINAL_FRAG = `
varying vec2 vUv; uniform sampler2D t,tBloom; uniform float uBloom,uExp,uTime,uVig,uSat,uHurt,uFade; uniform vec3 uTintS,uTintH; uniform vec2 uRes;
vec3 aces(vec3 v){
  v=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777)*v;
  vec3 a=v*(v+.0245786)-.000090537, b=v*(.983729*v+.4329510)+.238081; v=a/b;
  return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*v,0.,1.); }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
void main(){
  vec2 q=vUv-.5; float r2=dot(q,q);
  vec2 ca=q*r2*.006; vec3 c=vec3(texture2D(t,vUv-ca).r,texture2D(t,vUv).g,texture2D(t,vUv+ca).b);
  c+=texture2D(tBloom,vUv).rgb*uBloom;
  c=aces(c*uExp*1.55);
  c=pow(c,vec3(1./2.2));
  float l=dot(c,vec3(.299,.587,.114));
  c=mix(vec3(l),c,uSat);
  c=mix(c+uTintS*(1.-smoothstep(0.,.5,l)),c*uTintH,smoothstep(.35,1.,l));
  c=mix(c,c*c*(3.-2.*c),.22);
  c*=1.-uVig*smoothstep(.12,.62,r2*1.25);
  c=mix(c,vec3(.55,.02,.03),uHurt*smoothstep(.1,.5,r2));
  c*=uFade; c+=(ign(gl_FragCoord.xy+fract(uTime)*61.)-.5)/160.;
  gl_FragColor=vec4(c,1.);
}`;

export class Gfx {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
    const r = this.renderer;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.NoToneMapping; r.info.autoReset = false;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.5, 420);
    this.quad = new THREE.Mesh(new THREE.BufferGeometry(), null);
    this.quad.geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad.geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad.frustumCulled = false;
    this.fsScene = new THREE.Scene(); this.fsScene.add(this.quad);
    this.fsCam = new THREE.Camera();
    const mk = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false });
    const u = (value) => ({ value });
    this.look = { fogA: new THREE.Color(), fogB: new THREE.Color(), sun: new THREE.Vector3(0, 1, 0), fogStart: 42, fogDen: 0.011, mist: 0.5, mistY: 0.2, exp: 1, bloom: 0.8, vig: 0.5, sat: 1.1, tintS: new THREE.Vector3(), tintH: new THREE.Vector3(1, 1, 1) };
    const L = this.look;
    this.mAO = mk(AO_FRAG, { tDepth: u(null), uIP: u(null), uPx: u(new THREE.Vector2()), uProj: u(1), uRad: u(1.1) });
    this.lightPos = Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4()); this.lightCol = Array.from({ length: MAX_LIGHTS }, () => new THREE.Color(0, 0, 0));
    this.mCompose = mk(COMPOSE_FRAG, { tScene: u(null), tDepth: u(null), tAO: u(null), uAO: u(1), uAOPx: u(new THREE.Vector2()), uIVP: u(new THREE.Matrix4()), uCam: u(new THREE.Vector3()), uFogA: u(L.fogA), uFogB: u(L.fogB), uSun: u(L.sun), uFogStart: u(0), uFogDen: u(0), uMist: u(0), uMistY: u(0), uTime: u(0), uL: u(this.lightPos), uLC: u(this.lightCol), uLN: u(0) });
    this.mDown = mk(DOWN_FRAG, { t: u(null), uPx: u(new THREE.Vector2()), uFirst: u(0) });
    this.mUp = mk(UP_FRAG, { t: u(null), tB: u(null), uPx: u(new THREE.Vector2()), uW: u(1) });
    this.mFinal = mk(FINAL_FRAG, { t: u(null), tBloom: u(null), uBloom: u(1), uExp: u(1), uTime: u(0), uVig: u(0.5), uSat: u(1), uHurt: u(0), uFade: u(1), uTintS: u(L.tintS), uTintH: u(L.tintH), uRes: u(new THREE.Vector2()) });
    this.hurt = 0; this.fade = 1; this.dyn = 1; this.targets = []; this.onQuality = null;
    this.frames = 0; this.acc = 0; this.slow = 0; this.fast = 0;
    const saved = localStorage.getItem('gw-quality');
    this.auto = !QUALITY[saved];
    const tv = /SMART-TV|SmartTV|Tizen|Web0S|webOS|AFT[A-Z]|BRAVIA|GoogleTV|Android TV|CrKey|HbbTV|VIDAA/i.test(navigator.userAgent);
    this.level = QUALITY[saved] ? saved : tv ? 'low' : 'high';
    this.q = QUALITY[this.level];
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  setQuality(level, manual = true) {
    if (level === 'auto') { localStorage.removeItem('gw-quality'); this.auto = true; return; }
    if (manual) { localStorage.setItem('gw-quality', level); this.auto = false; }
    this.level = level; this.q = QUALITY[level]; this.dyn = 1;
    this.resize(); this.onQuality?.(this.q);
  }
  cycleQuality() { this.setQuality(ORDER[(ORDER.indexOf(this.level) + 1) % ORDER.length]); }

  resize() {
    const W = Math.max(320, innerWidth), H = Math.max(180, innerHeight), dpr = Math.min(devicePixelRatio || 1, 2);
    let w = W * (this.q.scale > 1 ? Math.max(dpr, 1) : Math.min(dpr, 1.25)) * Math.min(this.q.scale, 1);
    w = Math.min(w, this.q.maxW) * this.dyn;
    const h = Math.round(w * H / W); w = Math.round(w);
    this.w = w; this.h = h;
    this.renderer.setPixelRatio(1); this.renderer.setSize(w, h, false);
    this.camera.aspect = W / H; this.camera.updateProjectionMatrix();
    for (const t of this.targets) { t.depthTexture?.dispose(); t.dispose(); }
    const hf = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false };
    const depth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.tScene = new THREE.WebGLRenderTarget(w, h, { ...hf, depthBuffer: true, samples: this.q.msaa, depthTexture: depth });
    this.tComp = new THREE.WebGLRenderTarget(w, h, hf);
    this.tAO = new THREE.WebGLRenderTarget(Math.ceil(w / 2), Math.ceil(h / 2), { ...hf, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.down = []; this.up = [];
    for (let i = 0, a = w, b = h; i < this.q.bloom; i++) {
      a = Math.max(2, a >> 1); b = Math.max(2, b >> 1);
      this.down.push(new THREE.WebGLRenderTarget(a, b, hf)); if (i < this.q.bloom - 1) this.up.push(new THREE.WebGLRenderTarget(a, b, hf));
    }
    this.targets = [this.tScene, this.tComp, this.tAO, ...this.down, ...this.up];
    this.mFinal.uniforms.uRes.value.set(w, h);
  }

  pass(mat, target) { this.quad.material = mat; this.renderer.setRenderTarget(target); this.renderer.render(this.fsScene, this.fsCam); }

  render(time) {
    const { renderer: r, camera: cam, look: L, w, h } = this;
    r.info.reset();
    cam.updateMatrixWorld();
    r.setRenderTarget(this.tScene); r.render(this.scene, cam);
    r.shadowMap.autoUpdate = false;
    const dt = this.tScene.depthTexture;
    if (this.q.ao) {
      const u = this.mAO.uniforms; u.tDepth.value = dt; u.uIP.value = cam.projectionMatrixInverse; u.uPx.value.set(1 / w, 1 / h); u.uProj.value = cam.projectionMatrix.elements[5] * 0.5;
      this.pass(this.mAO, this.tAO);
    }
    const c = this.mCompose.uniforms;
    c.tScene.value = this.tScene.texture; c.tDepth.value = dt; c.tAO.value = this.tAO.texture; c.uAO.value = this.q.ao;
    c.uAOPx.value.set(1 / this.tAO.width, 1 / this.tAO.height);
    c.uIVP.value.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse); c.uCam.value.copy(cam.position);
    c.uFogStart.value = L.fogStart; c.uFogDen.value = L.fogDen; c.uMist.value = L.mist; c.uMistY.value = L.mistY; c.uTime.value = time;
    this.pass(this.mCompose, this.tComp);
    const d = this.mDown.uniforms; let src = this.tComp;
    this.down.forEach((t, i) => { d.t.value = src.texture; d.uPx.value.set(1 / src.width, 1 / src.height); d.uFirst.value = i ? 0 : 1; this.pass(this.mDown, t); src = t; });
    const p = this.mUp.uniforms;
    for (let i = this.up.length - 1; i >= 0; i--) {
      p.t.value = src.texture; p.tB.value = this.down[i].texture; p.uPx.value.set(1 / src.width, 1 / src.height); p.uW.value = 0.92;
      this.pass(this.mUp, this.up[i]); src = this.up[i];
    }
    const f = this.mFinal.uniforms;
    f.t.value = this.tComp.texture; f.tBloom.value = src.texture; f.uBloom.value = L.bloom * 0.34; f.uExp.value = L.exp; f.uTime.value = time;
    f.uVig.value = L.vig; f.uSat.value = L.sat; f.uHurt.value = this.hurt; f.uFade.value = this.fade;
    this.pass(this.mFinal, null);
    r.shadowMap.autoUpdate = true;
  }

  /** Keeps the frame rate up: first shrink the internal resolution, then drop a quality level. */
  adapt(dt) {
    if (!this.auto || document.hidden || dt > 0.5) return;
    this.acc += dt; this.frames++;
    if (this.acc < 2) return;
    const fps = this.frames / this.acc; this.acc = 0; this.frames = 0; this.fps = fps;
    if (fps < 42) { this.slow++; this.fast = 0; } else { this.slow = 0; if (fps > 57) this.fast++; else this.fast = 0; }
    if (this.slow >= 2) {
      this.slow = 0;
      const i = ORDER.indexOf(this.level);
      if (this.dyn > 0.8 || (i === 0 && this.dyn > 0.55)) { this.dyn = Math.max(0.5, this.dyn - (fps < 25 ? 0.2 : 0.1)); this.resize(); }
      else if (i > 0) this.setQuality(ORDER[i - 1], false);
    } else if (this.fast >= 8 && this.dyn < 1) { this.fast = 0; this.dyn = Math.min(1, this.dyn + 0.1); this.resize(); }
  }
}
