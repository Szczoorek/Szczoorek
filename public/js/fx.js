// Particles, slashes, ground decals, lightning, floating numbers and screen shake.
import * as THREE from 'three';

const _c = new THREE.Color();
export const TYPE = { glow: 0, spark: 1, smoke: 2, chunk: 3, leaf: 4, star: 5 };

export class Fx {
  constructor(gfx, world) {
    this.gfx = gfx; this.world = world; this.scene = gfx.scene; this.shakeV = 0; this.texts = [];
    this.particles(gfx.q.particles); this.slashes(); this.decals(); this.bolts(); this.ambient();
  }
  // ---------- particles ----------
  particles(n) {
    this.n = n; this.head = 0; const f = (k) => new Float32Array(n * k); this.pp = f(3); this.pv = f(3); this.pc = f(4); this.pd = f(4); this.life = f(1); this.max = f(1); this.sz = f(2); this.grav = f(1); this.drag = f(1); this.alpha = f(1); this.spin = f(1);
    const g = new THREE.BufferGeometry(), dyn = (a, k) => { const b = new THREE.BufferAttribute(a, k); b.setUsage(THREE.DynamicDrawUsage); return b; };
    g.setAttribute('position', dyn(this.pp, 3)); g.setAttribute('col', dyn(this.pc, 4)); g.setAttribute('dat', dyn(this.pd, 4)); // dat: size, type, rotation, age
    this.pu = { uH: { value: 1080 } };
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: this.pu, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
      vertexShader: `attribute vec4 col,dat; varying vec4 vC; varying vec3 vD; uniform float uH; void main(){ vC=col; vD=dat.yzw; vec4 p=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*p; gl_PointSize=dat.x>0.?clamp(uH*.5*projectionMatrix[1][1]*dat.x/-p.z,1.,900.):0.; if(dat.x<=0.) gl_Position=vec4(9.,9.,9.,1.); }`,
      fragmentShader: `varying vec4 vC; varying vec3 vD; float h(vec2 p){ return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5); } float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y); }
void main(){ vec2 q=gl_PointCoord*2.-1.; float c=cos(vD.y),s=sin(vD.y); q=mat2(c,-s,s,c)*q; float r=length(q),a; int t=int(vD.x+.5);
 if(t==0) a=pow(max(0.,1.-r),2.); else if(t==1) a=smoothstep(1.,.2,r); else if(t==2){ a=smoothstep(1.,.15,r+n(q*2.+vD.y*9.)*.7-.25)*.9; }
 else if(t==3){ vec2 d=abs(q); a=step(max(d.x,d.y),.62); } else if(t==4){ a=step(abs(q.x)+q.y*q.y*.9,.55)*step(abs(q.y),.8); } else { a=max(0.,1.-r)*(smoothstep(.12,0.,abs(q.x))+smoothstep(.12,0.,abs(q.y)))+pow(max(0.,1.-r),6.)*2.; }
 if(a<=.003) discard; gl_FragColor=vec4(vC.rgb*a,vC.a*a); }` });
    const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = 6; this.scene.add(p); this.pg = g;
  }
  /** alpha 0 = additive light, 1 = solid. Colours may exceed 1 to bloom. */
  spawn(x, y, z, vx, vy, vz, o) {
    const i = this.head; this.head = (i + 1) % this.n; const a = i * 3; this.pp[a] = x; this.pp[a + 1] = y; this.pp[a + 2] = z; this.pv[a] = vx; this.pv[a + 1] = vy; this.pv[a + 2] = vz;
    this.life[i] = this.max[i] = (o.life || 0.5) * (0.7 + Math.random() * 0.6); const s = (o.size || 0.3) * (0.7 + Math.random() * 0.6); this.sz[i * 2] = s; this.sz[i * 2 + 1] = s * (o.end ?? 0); this.grav[i] = o.grav || 0; this.drag[i] = o.drag || 0; this.alpha[i] = o.alpha || 0; this.spin[i] = (Math.random() - 0.5) * (o.spin ?? 6);
    _c.set(o.color || '#fff').multiplyScalar((o.bright || 1) * (0.8 + Math.random() * 0.4)); const b = i * 4; this.pc[b] = _c.r; this.pc[b + 1] = _c.g; this.pc[b + 2] = _c.b; this.pc[b + 3] = this.alpha[i]; this.pd[b] = s; this.pd[b + 1] = TYPE[o.type || 'glow']; this.pd[b + 2] = Math.random() * 6.28;
    this.cr ??= new Float32Array(this.n * 3); this.cr[a] = _c.r; this.cr[a + 1] = _c.g; this.cr[a + 2] = _c.b;
  }
  burst(x, y, z, o) {
    const n = o.n || 10, sp = o.speed || 4, up = o.up ?? 0.5, R = o.radius || 0;
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, e = Math.random(), k = sp * (0.3 + 0.7 * Math.random()), h = Math.sqrt(1 - e * e) * k; let vx = Math.cos(a) * h, vz = Math.sin(a) * h; if (o.dx !== undefined) { vx += o.dx * sp * 0.9; vz += o.dz * sp * 0.9; } this.spawn(x + Math.cos(a) * R * Math.random(), y + (o.h ? Math.random() * o.h : 0), z + Math.sin(a) * R * Math.random(), vx, e * k * up * 2, vz, o); }
  }
  explode(x, y, z, r, color, world = true) {
    this.burst(x, y, z, { n: 22, speed: r * 3.2, size: r * 0.42, end: 0.1, life: 0.38, color, bright: 5, drag: 4 }); this.burst(x, y, z, { n: 14, speed: r * 1.6, size: r * 0.6, end: 1.9, life: 1.0, color: '#2a2320', alpha: 0.6, type: 'smoke', grav: -1.2, drag: 2.6 });
    this.burst(x, y, z, { n: 18, speed: r * 4.4, size: 0.13, life: 0.7, color, bright: 7, type: 'spark', grav: 12, up: 1.1 }); this.spawn(x, y + 0.2, z, 0, 0, 0, { size: r * 2.6, end: 0.4, life: 0.16, color, bright: 3 });
    this.ring(x, z, r * 1.25, color, 0.38); if (world) { this.scorch(x, z, r * 0.8); this.world.flashLight(x, y + 1.2, z, color, 160 * Math.min(2, r / 2.5), 0.35); }
  }
  // ---------- melee arcs ----------
  slashes() {
    const N = 28, pos = [], uv = [], idx = []; for (let i = 0; i <= N; i++) for (let j = 0; j < 2; j++) { pos.push(i / N, 0, j); uv.push(i / N, j); } for (let i = 0; i < N; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    this.sl = Array.from({ length: 18 }, () => {
      const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uA: { value: 2 }, uR: { value: 3 }, uK: { value: 0 }, uCol: { value: new THREE.Color() } },
        vertexShader: 'varying vec2 vU; uniform float uA,uR,uK; void main(){ vU=uv; float a=(uv.x-.5)*uA; float r=mix(uR*.42,uR,uv.y); vec3 p=vec3(sin(a)*r,(uv.x-.5)*.5,cos(a)*r); gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }',
        fragmentShader: 'varying vec2 vU; uniform float uK; uniform vec3 uCol; void main(){ float h=uK*1.75; float t=h-vU.x; float a=smoothstep(0.,.05,t)*smoothstep(.75,.0,t); a*=pow(vU.y,2.2)*smoothstep(1.,.93,vU.y)*(1.-smoothstep(.75,1.,uK)); float e=smoothstep(.8,.95,vU.y); gl_FragColor=vec4((uCol*(1.4+e*4.)+e*1.2)*a,1.); }' });
      const q = new THREE.Mesh(g, m); q.visible = false; q.frustumCulled = false; q.renderOrder = 7; this.scene.add(q); return { q, t: 0, d: 1 };
    }); this.si = 0;
  }
  slash(x, y, z, yaw, range, arc, color, dur = 0.24, flip = false, tilt = 0) {
    const s = this.sl[this.si = (this.si + 1) % this.sl.length], u = s.q.material.uniforms; s.t = 0; s.d = dur; s.q.visible = true; s.q.position.set(x, y, z); s.q.rotation.set(0, yaw, tilt, 'YXZ'); s.q.scale.set(flip ? -1 : 1, 1, 1); u.uA.value = arc; u.uR.value = range; u.uK.value = 0; u.uCol.value.set(color);
  }
  // ---------- ground decals ----------
  decals() {
    const g = new THREE.PlaneGeometry(2, 2, 18, 18); g.rotateX(-Math.PI / 2);
    this.dc = Array.from({ length: 64 }, () => {
      const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        uniforms: { tH: { value: this.world.tHeight }, uP: { value: new THREE.Vector4() }, uK: { value: 0 }, uMode: { value: 0 }, uArc: { value: 6.3 }, uCol: { value: new THREE.Color() }, uTime: this.world.occ.uTime, uAsp: { value: 1 } },
        vertexShader: 'varying vec2 vU; uniform sampler2D tH; uniform vec4 uP; uniform float uAsp; void main(){ vec2 q=position.xz; vU=q; q.x*=uAsp; float c=cos(uP.w),s=sin(uP.w); vec2 w=uP.xy+vec2(c*q.x+s*q.y,-s*q.x+c*q.y)*uP.z; float h=texture2D(tH,(w+160.)/320.).r; gl_Position=projectionMatrix*viewMatrix*vec4(w.x,h+.09,w.y,1.); }',
        fragmentShader: `varying vec2 vU; uniform float uK,uArc,uTime,uAsp; uniform int uMode; uniform vec3 uCol; float h(vec2 p){ return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5); } float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y); }
void main(){ float r=length(vU),a=0.,al=0.; vec3 c=uCol;
 if(uMode==0||uMode==1){ float in_=1.; float edge=smoothstep(.9,.97,r)*step(r,1.); if(uMode==1){ float an=abs(atan(vU.x,vU.y)); in_=step(an,uArc*.5); edge=max(edge,smoothstep(.05,.0,(uArc*.5-an)*r)*step(r,1.)); }
   float f=step(r,uK); a=in_*step(r,1.)*(.16+.3*f+.5*edge+smoothstep(.07,0.,abs(r-uK))*.9)*smoothstep(0.,.12,uK); al=a*.35; a*=1.5; }
 else if(uMode==2){ float w=mix(.32,.05,uK); a=smoothstep(w,0.,abs(r-uK*.95))*(1.-uK)*2.2; }
 else if(uMode==3){ a=smoothstep(.09,.0,abs(r-.82))*1.15+smoothstep(.82,.2,r)*.1; float an=atan(vU.x,vU.y); a+=smoothstep(.22,.0,abs(an))*smoothstep(.1,0.,abs(r-.94)-.03)*1.4; }
 else if(uMode==4){ float k=smoothstep(1.,.25,r+n(vU*4.+uArc)*.55-.1); al=k*(1.-smoothstep(.6,1.,uK))*.72; a=0.; c=vec3(0.); gl_FragColor=vec4(uCol*smoothstep(.3,0.,uK)*k*n(vU*9.),al); return; }
 else if(uMode==5){ float f=step(vU.y*.5+.5,uK); float e=max(smoothstep(.86,.97,abs(vU.x)),smoothstep(.97,1.,abs(vU.y))); a=(.16+.3*f+.5*e)*smoothstep(0.,.12,uK); al=a*.35; a*=1.5; }
 else if(uMode==6){ float s=n(vU*3.+vec2(0.,-uTime*.5))*.6+.4; a=smoothstep(1.,.6,r)*s*.5*min(1.,(1.-uK)*4.)+smoothstep(.06,0.,abs(r-.95))*.8*min(1.,(1.-uK)*4.); al=a*.2; }
 if(a+al<.004) discard; gl_FragColor=vec4(c*a*1.6,al); }` });
      const q = new THREE.Mesh(g, m); q.visible = false; q.frustumCulled = false; q.renderOrder = 2; this.scene.add(q); return { q, u: m.uniforms, t: 0, d: 1, on: false };
    });
  }
  decal(mode, x, z, r, color, dur, { yaw = 0, arc = 6.3, asp = 1, bright = 1, hold = false } = {}) {
    let s = this.dc.find((d) => !d.on); if (!s) s = this.dc.reduce((a, b) => (a.u.uMode.value === 4 && !(b.u.uMode.value === 4 && b.t / b.d > a.t / a.d) ? a : b));
    s.on = true; s.t = 0; s.d = dur; s.hold = hold; s.q.visible = true; s.u.uMode.value = mode; s.u.uP.value.set(x, z, r, yaw); s.u.uArc.value = arc; s.u.uAsp.value = asp; s.u.uK.value = 0; s.u.uCol.value.set(color).multiplyScalar(bright); s.gen = (s.gen || 0) + 1; return s;
  }
  telegraph(x, z, r, dur, o = {}) { return this.decal(o.line ? 5 : o.arc ? 1 : 0, x, z, r, o.color || '#ff2a18', dur, o); }
  ring(x, z, r, color, dur = 0.4) { return this.decal(2, x, z, r, color, dur, { bright: 2 }); }
  scorch(x, z, r) { return this.decal(4, x, z, r, '#ff5a14', 7, { arc: Math.random() * 20, yaw: Math.random() * 6 }); }
  // ---------- lightning ----------
  bolts() {
    this.lb = Array.from({ length: 14 }, () => { const g = new THREE.BufferGeometry(), N = 26; g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 6), 3).setUsage(THREE.DynamicDrawUsage)); const uv = []; for (let i = 0; i < N; i++) uv.push(i / N, 0, i / N, 1); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); const ix = []; for (let i = 0; i < N - 1; i++) { const a = i * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } g.setIndex(ix);
      const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uCol: { value: new THREE.Color() }, uK: { value: 0 } }, vertexShader: 'varying vec2 vU; void main(){ vU=uv; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec2 vU; uniform vec3 uCol; uniform float uK; void main(){ float d=abs(vU.y-.5)*2.; float a=pow(1.-d,3.)*1.2+smoothstep(.22,.0,d)*3.; gl_FragColor=vec4(uCol*a*(1.-uK)*2.4,1.); }' });
      const q = new THREE.Mesh(g, m); q.visible = false; q.frustumCulled = false; q.renderOrder = 8; this.scene.add(q); return { q, t: 1, d: 0.2 }; }); this.li = 0;
  }
  lightning(ax, ay, az, bx, by, bz, color, w = 0.32, dur = 0.2) {
    const s = this.lb[this.li = (this.li + 1) % this.lb.length], p = s.q.geometry.attributes.position, n = p.count / 2, len = Math.hypot(bx - ax, by - ay, bz - az), j = Math.min(0.7, len * 0.09), nx = -(bz - az) / (len || 1), nz = (bx - ax) / (len || 1); let o = 0, v = 0;
    for (let i = 0; i < n; i++) { const t = i / (n - 1), e = Math.sin(t * Math.PI); o = o * 0.55 + (Math.random() - 0.5) * j * 2; v = v * 0.55 + (Math.random() - 0.5) * j * 2; const x = ax + (bx - ax) * t + nx * o * e, y = ay + (by - ay) * t + v * e, z = az + (bz - az) * t + nz * o * e, k = w * 0.5; p.setXYZ(i * 2, x - nx * k, y - k * 0.6, z - nz * k); p.setXYZ(i * 2 + 1, x + nx * k, y + k * 0.6, z + nz * k); }
    p.needsUpdate = true; s.t = 0; s.d = dur; s.q.visible = true; s.q.material.uniforms.uCol.value.set(color);
  }
  // ---------- drifting leaves and fireflies ----------
  ambient() {
    const n = 420, a = new Float32Array(n * 4); for (let i = 0; i < a.length; i++) a[i] = Math.random(); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('aO', new THREE.BufferAttribute(a, 4));
    this.au = { uTime: this.world.occ.uTime, uC: { value: new THREE.Vector3() }, uH: this.pu.uH, uNight: this.world.sky.uNight, tH: { value: this.world.tHeight } };
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: this.au, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `attribute vec4 aO; varying vec4 vC; varying float vT,vR; uniform float uTime,uH,uNight; uniform vec3 uC; uniform sampler2D tH; void main(){ float S=64.; bool fly=aO.w>.55; vT=fly?1.:0.; vec2 b=aO.xy*S+(fly?vec2(sin(uTime*.5+aO.z*40.),cos(uTime*.4+aO.x*50.))*2.:vec2(uTime*1.7+sin(uTime+aO.z*30.),uTime*.6)); vec2 w=b+S*floor((uC.xz-b)/S+.5); float h=texture2D(tH,(w+160.)/320.).r; float y=fly?.6+aO.z*2.4+sin(uTime*.8+aO.y*30.)*.5:9.-mod(uTime*(.7+aO.z*.5)+aO.w*40.,9.);
 vec4 p=viewMatrix*vec4(w.x,h+y,w.y,1.); gl_Position=projectionMatrix*p; float bl=fly?pow(max(0.,sin(uTime*(.8+aO.x)+aO.y*60.)),3.)*(.15+uNight):1.; gl_PointSize=uH*.5*projectionMatrix[1][1]*(fly?.34:.26)/-p.z; vR=uTime*(1.+aO.z*2.)+aO.x*9.; vC=fly?vec4(vec3(1.4,1.9,.4)*bl*1.5,0.):vec4(mix(vec3(.55,.16,.02),vec3(.6,.36,.05),aO.z)*(.75-.45*uNight),1.); }`,
      fragmentShader: 'varying vec4 vC; varying float vT,vR; void main(){ vec2 q=gl_PointCoord*2.-1.; float a; if(vT>.5) a=pow(max(0.,1.-length(q)),2.5); else { float c=cos(vR),s=sin(vR); q=mat2(c,-s,s,c)*q; q.x/=.35+.65*abs(sin(vR*1.7)); a=step(abs(q.x)+q.y*q.y*.9,.6)*step(abs(q.y),.8); } if(a<.01) discard; gl_FragColor=vC*a; }' });
    const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = 6; this.scene.add(p);
  }
  // ---------- misc ----------
  text(x, y, z, str, color = '#fff', size = 1) { if (this.texts.length > 70) this.texts.shift(); this.texts.push({ x: x + (Math.random() - 0.5) * 0.7, y, z, str, color, size, t: 0, vx: (Math.random() - 0.5) * 1.4 }); }
  shake(a) { this.shakeV = Math.min(1, Math.max(this.shakeV, a)); }

  update(dt, focus) {
    this.pu.uH.value = this.gfx.h; this.au.uC.value.copy(focus); this.shakeV = Math.max(0, this.shakeV - dt * 2.2);
    const { pp, pv, pd, pc, life, max, sz } = this;
    for (let i = 0; i < this.n; i++) {
      if (life[i] <= 0) continue; life[i] -= dt; const a = i * 3, b = i * 4; if (life[i] <= 0) { pd[b] = 0; continue; }
      const k = 1 - life[i] / max[i], d = 1 - Math.min(0.9, this.drag[i] * dt); pv[a] *= d; pv[a + 1] = pv[a + 1] * d - this.grav[i] * dt; pv[a + 2] *= d; pp[a] += pv[a] * dt; pp[a + 1] += pv[a + 1] * dt; pp[a + 2] += pv[a + 2] * dt;
      if (this.grav[i] > 5) { const h = this.world.height(pp[a], pp[a + 2]) + 0.05; if (pp[a + 1] < h) { pp[a + 1] = h; pv[a + 1] *= -0.35; pv[a] *= 0.6; pv[a + 2] *= 0.6; } }
      pd[b] = sz[i * 2] + (sz[i * 2 + 1] - sz[i * 2]) * k; pd[b + 2] += this.spin[i] * dt; const f = k < 0.7 ? 1 : (1 - k) / 0.3; pc[b] = this.cr[a] * f; pc[b + 1] = this.cr[a + 1] * f; pc[b + 2] = this.cr[a + 2] * f; pc[b + 3] = this.alpha[i] * f;
    }
    const at = this.pg.attributes; at.position.needsUpdate = at.col.needsUpdate = at.dat.needsUpdate = true;
    for (const s of this.sl) if (s.q.visible) { s.t += dt; s.q.material.uniforms.uK.value = Math.min(1, s.t / s.d); if (s.t >= s.d) s.q.visible = false; }
    for (const s of this.dc) if (s.on && !s.hold) { s.t += dt; s.u.uK.value = Math.min(1, s.t / s.d); if (s.t >= s.d) { s.on = false; s.q.visible = false; } }
    for (const s of this.lb) if (s.q.visible) { s.t += dt; s.q.material.uniforms.uK.value = Math.min(1, s.t / s.d); if (s.t >= s.d) s.q.visible = false; }
    for (let i = this.texts.length - 1; i >= 0; i--) { const t = this.texts[i]; t.t += dt; t.y += dt * (2.6 - t.t * 2.4); t.x += t.vx * dt; if (t.t > 0.85) this.texts.splice(i, 1); }
  }
}
