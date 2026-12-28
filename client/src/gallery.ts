/** Developer page (/gallery.html): shows every model. ?set=bodies|objects|items & act=, walk=, dead=, hour= */
import * as THREE from 'three';
import { Actor, CreatureView } from './gfx/creatures.ts';
import { BODIES } from './gfx/bodies.ts';
import { GEAR, GEAR_VIEW, gearMesher } from './gfx/gear.ts';
import { Mesher } from './gfx/kit.ts';
import { MODELS } from './gfx/models.ts';
import { propMaterial, U } from './gfx/shaders.ts';
import { Stage } from './gfx/stage.ts';

const q = new URLSearchParams(location.search), set = q.get('set') ?? 'bodies';
const stage = new Stage(document.getElementById('c') as HTMLCanvasElement);
stage.adaptive = false;
stage.setQuality('high');
const names = document.getElementById('n')!, labels: { at: THREE.Vector3; e: HTMLElement }[] = [];
const label = (t: string, x: number, y: number, z: number) => { const e = document.createElement('span'); e.textContent = t; names.append(e); labels.push({ at: new THREE.Vector3(x, y, z), e }); };
const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x6f7f56, roughness: 1 }));
floor.receiveShadow = true; stage.scene.add(floor);
const actors: Actor[] = [], view = new CreatureView();
stage.scene.add(view.group);
let zoom = Number(q.get('zoom') ?? 24);
if (set === 'bodies') {
  const only = q.get('only')?.split(',');
  if (q.has('pitch')) stage.pitch = Number(q.get('pitch'));
  const list = only ?? Object.keys(BODIES), n = Math.ceil(Math.sqrt(list.length));
  list.forEach((k, i) => {
    const a = new Actor(k), gap = Number(q.get('gap') ?? 3);
    const u = (i % n) - (n - 1) / 2, v = Math.floor(i / n) - (n - 1) / 2;
    a.pos.set((u + v) * gap * 0.72, 0, (v - u) * gap * 0.72); a.yaw = a.targetYaw = Number(q.get('yaw') ?? 45) * Math.PI / 180;
    if (k === 'human') a.dress({ skin: 0xe0b08c, hair: 0x5a3a22, style: i % 5, shirt: 0x7a3b2e, pants: 0x40382e, boots: 0x33261b }, {
      hand: { key: '', model: q.get('hand') ?? 'sword', color: 0xc6ccd4, color2: 0x7a5a34, slot: 'hand', weapon: 'melee' }, offhand: { key: '', model: 'shield', color: 0x8f2f2a, color2: 0xc9a24a, slot: 'offhand', weapon: '' }, body: q.has('armor') ? { key: '', model: q.get('armor')!, color: 0x9aa3ad, color2: 0x8a6a3a, slot: 'body', weapon: '' } : undefined, head: q.has('head') ? { key: '', model: q.get('head')!, color: 0x9aa3ad, color2: 0x8a6a3a, slot: 'head', weapon: '' } : undefined });
    else a.colors(({ skeleton: [0xd8d0b8, 0x5a5040, 0x3a3630], goblin: [0x7f9c4a, 0x6b4a2c, 0x3f2d1c], troll: [0x7f9a7a, 0x5a4632, 0x3a2d20], golem: [0x8a8680, 0x6a665f, 0x7fd0ff], wraith: [0x4a4a66, 0x2a2a3a, 0x9fe8ff], rat: [0x7a6a5a, 0xc99a90, 0x222222], wolf: [0x7c7f86, 0xb8b4aa, 0x2a2a2a], bear: [0x6a4a30, 0x8a6a48, 0x1c1410], boar: [0x5a4636, 0x3a2c20, 0xe8dcc0], deer: [0xa8764a, 0xe8d8b8, 0x6a5238], spider: [0x3a2f33, 0x9a2f2a, 0xff5a3a], scorpion: [0xb07a3a, 0x7a4a20, 0x3a2010], bat: [0x4a3a48, 0x6a4a5a, 0xffc040], slime: [0x6fbf4a, 0x3f7f2a, 0xd8ff9a], dragon: [0x9a2f22, 0xd8a860, 0xffc040] } as any)[k] ?? [0x888888, 0x666666, 0x444444]);
    if (q.has('walk')) a.motion.walk = 1;
    if (q.has('dead')) a.motion.dead = Number(q.get('dead') || 1);
    actors.push(a); label(k, a.pos.x, a.body.height + 0.5, a.pos.z);
  });
} else {
  const mat = propMaterial({ reveal: false }), keys = set === 'items' ? Object.keys(GEAR) : Object.keys(MODELS), n = Math.ceil(Math.sqrt(keys.length)), gap = set === 'items' ? 1.5 : 4;
  keys.forEach((k, i) => {
    let g: THREE.BufferGeometry;
    if (set === 'items') g = gearMesher(k, { c: 0xb8402f }, { c: 0xc9a24a }).build();
    else { const m = new Mesher(); MODELS[k].build(m, { d: { model: k, color: 0x8a7a63, color2: 0x5b4a38, scale: 1, height: 0, light: 0 } as any, seed: 0.3, mask: 1 }); g = m.build(); }
    const mesh = new THREE.Mesh(g, mat), u = (i % n) - (n - 1) / 2, v = Math.floor(i / n) - (n - 1) / 2;
    mesh.position.set((u + v) * gap * 0.72, set === 'items' ? 0.5 : 0, (v - u) * gap * 0.72); mesh.castShadow = mesh.receiveShadow = true;
    if (set === 'items') { const w = GEAR_VIEW[k]; mesh.rotation.set(0, Math.PI / 4, w?.r ?? 0, 'YXZ'); }
    stage.scene.add(mesh); label(k, mesh.position.x, set === 'items' ? 0 : -0.2, mesh.position.z);
  });
}
const resize = () => stage.resize(innerWidth, innerHeight);
addEventListener('resize', resize); resize();
let last = performance.now(), t = Number(q.get('t') ?? 0);
const act = q.get('act');
stage.focus.set(Number(q.get('x') ?? 0), 0, Number(q.get('z') ?? 0));
function frame() {
  const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now; t += dt;
  U.uTime.value = t;
  stage.zoom = stage.zoomGoal = zoom;
  for (const a of actors) { a.update(dt, q.has('walk') ? 3 : 0); if (act) { a.motion.act = Number(q.get('at') ?? (t % 1)); a.motion.kind = Number(act); } }
  view.render(actors);
  stage.update(dt, Number(q.get('hour') ?? 11) / 24, false);
  stage.render(16);
  for (const l of labels) { const p = l.at.clone().project(stage.camera); l.e.style.left = `${(p.x + 1) * 50}%`; l.e.style.top = `${(1 - p.y) * 50}%`; }
  (window as any).ready = true;
  requestAnimationFrame(frame);
}
addEventListener('wheel', e => { zoom *= Math.exp(e.deltaY * 0.001); });
frame();
