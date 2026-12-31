import { THREE, setNoise, materials } from './parts.js';
import { noiseTexture } from './textures.js';
import { Sim, DT } from './sim.js';
import { Renderer, buildProps, buildTrees, buildSite } from './render.js';
import { Model } from './models.js';
import { Sound } from './audio.js';
import { makeJobs } from './jobs.js';
import { clamp } from './noise.js';

const $ = id => document.getElementById(id), { Vector3 } = THREE;
const store = { get(k, d) { try { return localStorage.getItem('qw.' + k) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('qw.' + k, v); } catch { /* private mode */ } } };
const coarse = matchMedia('(pointer: coarse)').matches, params = new URLSearchParams(location.search);
const quality = clamp(+(params.get('q') ?? store.get('quality', coarse ? 0 : 1)), 0, 2);
const tick = () => new Promise(r => setTimeout(r, 16));
const progress = (f, t) => { $('loadBar').style.width = f * 100 + '%'; $('loadText').textContent = t; };

// Axis bindings: [negative key, positive key].
const DRIVE = { drive: ['KeyS', 'KeyW'], steer: ['KeyA', 'KeyD'], fast: [null, 'ShiftLeft'] };
const ARMS = { slew: ['KeyQ', 'KeyE'], lift: ['KeyK', 'KeyI'], curl: ['KeyL', 'KeyJ'], stick: ['KeyP', 'KeyO'], aux: ['KeyO', 'KeyP'] };
const HELP = {
  excavator: [['W S A D', 'Drive and steer'], ['Q E', 'Swing the cab'], ['I K', 'Boom up / down'], ['O P', 'Stick out / in'], ['J L', 'Bucket curl / dump']],
  truck: [['W S A D', 'Drive and steer'], ['I K', 'Body up / down']],
  loader: [['W S A D', 'Drive and steer'], ['I K', 'Arms up / down'], ['J L', 'Bucket tilt back / dump']],
  dozer: [['W S A D', 'Drive and steer'], ['I K', 'Blade up / down'], ['G', 'Hold blade height'], ['O P', 'Ripper down / up']],
  tractor: [['W S A D', 'Drive and steer'], ['I K', 'Arms up / down'], ['J L', 'Bucket tilt back / dump'], ['O P', 'Plough down / up']],
};
// Shown once per machine: [keyboard, touch].
const TIPS = {
  excavator: ['To dig: open the bucket (L), lower the boom (K), pull the stick in (P), then curl (J) and lift (I).', 'To dig: open the bucket and lower the boom with the right stick, press Stick in, then curl and lift.'],
  truck: ['Park next to a digger to be loaded. Tip the body with I once you reach the drop zone.', 'Park next to a digger to be loaded. Tip the body with the right stick at the drop zone.'],
  loader: ['Lower the arms (K), drive into the pile, then tilt back (J) and lift (I). To load the truck, hold I to full height and come at its side.', 'Lower the arms, drive into the pile, then tilt back and lift with the right stick. To load the truck, lift fully and come at its side.'],
  dozer: ['Lower the blade (K) and push. G holds the blade at its current height for a level cut.', 'Lower the blade with the right stick and push. Hold height keeps the cut level.'],
  tractor: ['Drop the plough with O on open field, then drive straight.', 'Press Plough down on open field, then drive straight.'],
};
const COMMON = [['Shift', 'Travel fast'], ['1 to 5', 'Switch machine'], ['Drag, wheel', 'Look, zoom'], ['C', 'Change view'], ['R', 'Set machine upright'], ['B', 'Driving aids on or off'], ['H', 'Horn'], ['T', 'Time of day'], ['N', 'Rain'], ['M', 'Sound'], ['F1', 'This list']];
const TIMES = [['morning', 'Morning'], ['noon', 'Noon'], ['sunset', 'Sunset'], ['overcast', 'Overcast'], ['night', 'Night']], CAMS = ['Chase', 'Cab', 'Implement', 'Site'];
const kbds = s => s.split(' ').map(k => /^[A-Z0-9]\d?$|^Shift$/.test(k) ? `<kbd>${k}</kbd>` : k).join(' ');

async function boot() {
  await tick(); progress(0.08, 'Mixing ground textures'); await tick(); const noise = noiseTexture(); setNoise(noise);
  progress(0.25, 'Shaping the quarry'); await tick(); const sim = new Sim();
  progress(0.5, 'Compiling shaders'); await tick(); const R = new Renderer($('view'), sim, noise, quality);
  progress(0.62, 'Assembling machines'); await tick(); const models = []; for (const m of sim.machines) { const v = new Model(R.scene, m); models.push(v); for (const c of m.containers) R.addLoad(c, v.links[c.link.id]); progress(0.62 + 0.05 * models.length, `Assembling machines`); await tick(); }
  progress(0.9, 'Planting trees'); await tick(); const M = materials(0xe3a008); M.noise = noise; M.siteLamp = M.lamp.clone(); const props = buildProps(R.scene, sim, M); buildTrees(R.scene, quality, R.sky.uTime); buildSite(R.scene, M);
  progress(1, 'Ready'); return { sim, R, models, props, M };
}

function game({ sim, R, models, props, M }) {
  const ear = new Vector3(), sound = new Sound(), jobs = makeJobs(sim), keys = new Set(), touch = {}, cam = { mode: 0, yaw: 0.6, pitch: 0.3, dist: 13, focus: new Vector3(), head: 0, look: 0, tilt: 0 };
  let cur = 0, playing = false, acc = 0, last = performance.now(), time = 0, timeI = 0, openJob = 1, pr = Math.min(devicePixelRatio || 1, [1, 1.5, 2][quality]), slow = 0, jobT = 0, hudT = 0, noteT = 0, horn = false; const flow = [0, 0];
  const m = () => sim.machines[cur], v = () => models[cur];
  // Exhaust thickens with engine load.
  const ep = new Vector3(); sim.world.exhaust = (k, dt) => { const o = models[sim.machines.indexOf(k)].r.exhaust; const E = k.engine, soot = Math.min(1, Math.max(0, E.fuel - E.boost) * 1.3) * Math.min(1, E.n / 700); if (E.n < 200 || Math.random() > dt * (5 + k.loadF * 22 + soot * 26)) return; // black smoke when fuel arrives before the turbo does
    ep.set(...o.p).applyMatrix4(k.by[o.link].world); const d = 0.44 - 0.12 * Math.min(1, k.loadF) - 0.28 * soot; sim.grains.puff(ep.x, ep.y, ep.z, k.body.vel.x * 0.4, 1.4 + k.rpm * 1.6, k.body.vel.z * 0.4, 0.07, 0.55, 0.9 + Math.random() * 0.6, d, d, d * 1.03, 0.05 + 0.1 * Math.min(1, k.loadF) ** 2 + 0.3 * soot); };

  const note = (t, s = 4) => { $('note').textContent = t; $('note').hidden = false; noteT = s; };
  const told = new Set(), tip = () => { const id = m().spec.id; if (told.has(id)) return; told.add(id); note(TIPS[id][document.body.classList.contains('touch') ? 1 : 0], 9); };
  const select = i => { if (!sim.machines[i]) return; const o = m(); o.in = {}; o.on = false; o.grade = null; cur = i; m().on = playing; $('note').hidden = true; const id = m().spec.id;
    $('mName').textContent = m().name; $('fleet').querySelectorAll('button').forEach((b, k) => b.setAttribute('aria-selected', k === i)); $('keys').innerHTML = HELP[id].concat([['Shift', 'Fast'], ['C', 'View'], ['R', 'Set upright']]).map(([k, t]) => `<span>${kbds(k)}</span><span>${t}</span>`).join('');
    $('payRow').hidden = !m().containers.length; $('edgeRow').hidden = id === 'truck'; const T = { excavator: [['slew', -1, 'Slew left'], ['slew', 1, 'Slew right'], ['stick', 1, 'Stick out'], ['stick', -1, 'Stick in']], dozer: [['aux', -1, 'Ripper down'], ['aux', 1, 'Ripper up'], ['grade', 1, 'Hold height']], tractor: [['aux', -1, 'Plough down'], ['aux', 1, 'Plough up']] }[id] || [];
    ['tA1', 'tA2', 'tB1', 'tB2'].forEach((b, k) => { const t = T[k]; $(b).hidden = !t; if (t) { $(b).dataset.ax = t[0]; $(b).dataset.v = t[1]; $(b).textContent = t[2]; } }); cam.head = heading(); if (playing) tip(); };
  $('fleet').innerHTML = sim.machines.map((k, i) => `<button role="tab" id="f${i}"><small>${i + 1}</small>${k.name}</button>`).join(''); $('fleet').onclick = e => { const b = e.target.closest('button'); if (b) { select(+b.id.slice(1)); b.blur(); } };

  const setCam = i => { cam.mode = i % CAMS.length; $('camName').textContent = CAMS[cam.mode]; cam.look = 0; cam.tilt = 0; }, setTime = i => { timeI = i % TIMES.length; R.setTime(TIMES[timeI][0]); $('timeName').textContent = TIMES[timeI][1]; M.siteLamp.emissiveIntensity = R.dark ? 14 : 0.1; };
  const rain = () => { const on = !sim.water.rain; sim.water.rain = on ? 1 : 0; $('bRain').setAttribute('aria-pressed', on); $('bRain').querySelector('b').textContent = on ? 'on' : 'off'; if (on && timeI < 3) setTime(3); }, mute = () => { sound.on = !sound.on; $('bSound').setAttribute('aria-pressed', sound.on); $('bSound').querySelector('b').textContent = sound.on ? 'on' : 'off'; };
  const help = () => { if ($('help').open) $('help').close(); else { $('help').showModal(); $('help').scrollTop = 0; } }; const grade = () => { const k = m(); if (k.spec.id !== 'dozer') return; k.grade = k.grade === null ? k.tools[0].edgeY() : null; note(k.grade === null ? 'Blade height released' : `Blade holding ${k.grade >= 0 ? '+' : ''}${k.grade.toFixed(2)} m`); };
  $('helpBody').innerHTML = sim.machines.map(k => `<div><h3>${k.name}</h3>${HELP[k.spec.id].map(([a, b]) => `<div><span>${b}</span><span>${kbds(a)}</span></div>`).join('')}</div>`).join('') + `<div><h3>Everywhere</h3>${COMMON.map(([a, b]) => `<div><span>${b}</span><span>${kbds(a)}</span></div>`).join('')}</div><div><h3>Gamepad</h3>${[['Left stick', 'Drive, or swing and stick with LB held'], ['Right stick', 'Boom and bucket'], ['RB', 'Travel fast']].map(([a, b]) => `<div><span>${b}</span><span>${a}</span></div>`).join('')}</div>`;
  $('helpClose').onclick = help; $('bHelp').onclick = help; $('bCam').onclick = () => setCam(cam.mode + 1); $('bTime').onclick = () => setTime(timeI + 1); $('bRain').onclick = rain; $('bSound').onclick = mute; $('tools').addEventListener('click', e => e.target.closest('button')?.blur());

  const drawJobs = () => { $('jobList').innerHTML = jobs.map((j, i) => `<li class="${j.done ? 'done' : ''}"><button id="job${i}" aria-expanded="${openJob === i}"><span>${j.t}</span><small>${j.done ? 'done' : Math.floor(j.p) + ' / ' + j.goal}</small><i class="bar"><b style="width:${clamp(j.p / j.goal) * 100}%"></b></i></button>${openJob === i ? `<p>${j.how} <b>${j.who}.</b> Counts ${j.unit}.</p>` : ''}</li>`).join(''); };
  $('jobList').onclick = e => { const b = e.target.closest('button'); if (b) { const i = +b.id.slice(3); openJob = openJob === i ? -1 : i; drawJobs(); } }; const foldJobs = h => { $('jobList').hidden = h; $('jobsToggle').setAttribute('aria-expanded', !h); }; $('jobsToggle').onclick = e => { foldJobs(!$('jobList').hidden); e.target.blur(); }; foldJobs(coarse || params.has('touch') || innerWidth <= 900 || innerHeight <= 560);
  const WARN = { front: 'Machine ahead. Raise the bucket over it', back: 'Machine behind. Lift the bucket clear before backing', above: 'Bucket is under another machine. Back off first', lean: 'Leaning too far. Lowering the arms', tip: 'About to tip. Swing back, or pull the load in', edge: 'Too close to the edge. Steer away or back off', along: 'Taking the safest line along the edge', shunt: 'No safe way ahead. Backing up for a new line' }; let warnT = 0;
  const checkJobs = () => { for (const j of jobs) { if (j.done) continue; j.p = j.v(); if (j.p >= j.goal) { j.done = true; note(`Job done: ${j.t}`, 6); } else { const h = j.hint?.(j.p); if (h) note(h, 6); } } drawJobs(); };

  addEventListener('keydown', e => { if (!playing || e.ctrlKey || e.metaKey || e.altKey) return; if (e.code === 'F1') { e.preventDefault(); help(); return; } if ($('help').open) return; if (e.repeat) return; keys.add(e.code); const d = /^Digit([1-5])$/.exec(e.code); if (d) select(+d[1] - 1); const f = { KeyC: () => setCam(cam.mode + 1), KeyT: () => setTime(timeI + 1), KeyN: rain, KeyM: mute, KeyR: () => m().reset(), KeyG: grade, KeyH: () => { horn = true; }, KeyB: () => { m().assist = !m().assist; note(m().assist ? 'Driving aids on: bucket keeps its angle' : 'Driving aids off: bucket follows the arm'); } }[e.code]; if (f) f(); if (/^(Arrow|Space)/.test(e.code)) e.preventDefault(); });
  addEventListener('keyup', e => { keys.delete(e.code); if (e.code === 'KeyH') horn = false; }); addEventListener('blur', () => { keys.clear(); horn = false; });
  // Mouse / finger look.
  const ptr = new Map(); let pinch = 0; const c = $('view'); c.addEventListener('pointerdown', e => { c.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); }); for (const t of ['pointerup', 'pointercancel']) c.addEventListener(t, e => { ptr.delete(e.pointerId); pinch = 0; });
  c.addEventListener('pointermove', e => { const p = ptr.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY; if (ptr.size === 2) { const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) cam.dist = clamp(cam.dist * pinch / d, 4, 60); pinch = d; return; } if (cam.mode === 1) { cam.look = clamp(cam.look - dx * 0.004, -2.6, 2.6); cam.tilt = clamp(cam.tilt - dy * 0.004, -1.1, 0.8); } else { cam.yaw -= dx * 0.005; cam.pitch = clamp(cam.pitch + dy * 0.004, -0.05, 1.45); } });
  c.addEventListener('wheel', e => { e.preventDefault(); cam.dist = clamp(cam.dist * Math.exp(e.deltaY * 0.001), 4, 60); }, { passive: false });
  if (coarse || params.has('touch')) { document.body.classList.add('touch'); $('touch').hidden = false; const stick = (el, fx, fy, sx, sy) => { const k = el.firstElementChild; const mv = e => { const r = el.getBoundingClientRect(), x = clamp((e.clientX - r.left) / r.width * 2 - 1, -1, 1), y = clamp((e.clientY - r.top) / r.height * 2 - 1, -1, 1); k.style.transform = `translate(${x * 38}px,${y * 38}px)`; const dz = q => Math.abs(q) < 0.16 ? 0 : q; touch[fx] = dz(x) * sx; touch[fy] = dz(y) * sy; }; el.onpointerdown = e => { el.setPointerCapture(e.pointerId); mv(e); }; el.onpointermove = e => { if (e.buttons) mv(e); }; el.onpointerup = el.onpointercancel = () => { k.style.transform = ''; touch[fx] = touch[fy] = 0; }; }; stick($('sL'), 'steer', 'drive', 1, -1); stick($('sR'), 'curl', 'lift', -1, -1); touch.fast = 1; document.querySelectorAll('.pads button').forEach(b => { b.onpointerdown = () => { if (b.dataset.ax === 'grade') grade(); else touch[b.dataset.ax] = +b.dataset.v; }; b.onpointerup = b.onpointercancel = b.onpointerleave = () => { touch[b.dataset.ax] = 0; }; }); }

  const input = () => { const I = m().in; for (const [a, [n, p]] of Object.entries({ ...DRIVE, ...ARMS })) I[a] = (p && keys.has(p) ? 1 : 0) - (n && keys.has(n) ? 1 : 0) || touch[a] || 0; if (keys.has('ShiftRight')) I.fast = 1; for (const [k, a, s] of [['ArrowUp', 'drive', 1], ['ArrowDown', 'drive', -1], ['ArrowLeft', 'steer', -1], ['ArrowRight', 'steer', 1]]) if (keys.has(k)) I[a] = s;
    const g = navigator.getGamepads?.()[0]; if (g) { const x = i => Math.abs(g.axes[i] || 0) > 0.14 ? g.axes[i] : 0, lb = g.buttons[4]?.pressed; if (lb) { I.slew ||= x(0); I.stick ||= -x(1); I.aux ||= -x(1); } else { I.steer ||= x(0); I.drive ||= -x(1); } I.lift ||= x(3); I.curl ||= -x(2); if (g.buttons[5]?.pressed) I.fast = 1; } if (m().grade !== null && Math.abs(I.lift) > 0.05) m().grade = m().tools[0].edgeY(); };
  const X = new Vector3(), Y = new Vector3(), want = new Vector3(), heading = () => { const e = v().r.eye, l = m().by[e.link].world.elements; return Math.atan2(-l[2], l[0]); };

  const camera = dt => {
    const C = R.camera, k = v(), e = k.links[k.r.eye.link].matrix.elements, h = Math.atan2(-e[2], e[0]); let d = h - cam.head; d -= Math.round(d / 6.28318) * 6.28318; cam.head += d * Math.min(1, dt * (cam.mode === 1 ? 60 : 3.2)); const g = (x, z) => sim.soil.heightAt(x, z);
    if (cam.mode === 1) { k.point({ link: k.r.eye.link, p: [k.r.eye.p[0] + 0.12, k.r.eye.p[1], k.r.eye.p[2]] }, C.position); C.up.set(e[4], e[5], e[6]); X.set(Math.cos(cam.look) * Math.cos(cam.tilt - 0.12), Math.sin(cam.tilt - 0.12), -Math.sin(cam.look) * Math.cos(cam.tilt - 0.12)).transformDirection(k.links[k.r.eye.link].matrix); C.lookAt(Y.copy(C.position).add(X)); cam.focus.copy(C.position).addScaledVector(X, 5); C.fov = 68; C.updateProjectionMatrix(); return; }
    C.up.set(0, 1, 0); C.fov = 46; C.updateProjectionMatrix(); const T = m().tools[0]; let dist = cam.dist * Math.max(1, 1.45 / Math.max(0.9, C.aspect));
    if (cam.mode === 2) { if (T.c) want.setFromMatrixPosition(T.c.mat); else want.set(2.4, 0, 0).applyMatrix4(k.links.blade.matrix); dist *= 0.62; } else if (cam.mode === 3) { want.set(m().body.pos.x * 0.6, 1, m().body.pos.z * 0.6); dist *= 3.4; } else { want.copy(m().body.pos); want.y += 0.9; if (T.c) want.lerp(Y.setFromMatrixPosition(T.c.mat), 0.28); }
    cam.focus.lerp(want, cam.focus.distanceToSquared(want) > 900 ? 1 : 1 - Math.exp(-dt * 7)); const a = (cam.mode === 3 ? 0 : cam.head) + Math.PI + cam.yaw, p = cam.mode === 3 ? Math.max(0.5, cam.pitch) : cam.pitch; C.position.set(cam.focus.x + Math.cos(a) * Math.cos(p) * dist, cam.focus.y + Math.sin(p) * dist, cam.focus.z - Math.sin(a) * Math.cos(p) * dist);
    const lv = sim.water.level(C.position.x, C.position.z); C.position.y = Math.max(C.position.y, g(C.position.x, C.position.z) + 0.55, lv + 0.35); C.lookAt(cam.focus);
  };
  const hud = () => {
    const k = m(), b = $('gLoad'); b.style.width = clamp(k.loadF) * 100 + '%'; b.className = k.loadF > 0.92 ? 'hot' : ''; $('gSpeed').textContent = (Math.abs(k.speed) * 3.6).toFixed(1) + ' km/h' + (k.slip > 0.9 ? ', slipping' : ''); const u = k.frame.elements; $('gTilt').textContent = Math.round(Math.acos(clamp(u[5], -1, 1)) * 57.3) + '°';
    if (k.containers[0]) { const c = k.containers[0], w = c.vol * 1650 * (1 + 0.15 * c.m) + c.water * 1000; $('gPay').textContent = (w / 1000).toFixed(1) + ' t' + (c.water > 0.02 ? ' with water' : ''); $('gPayBar').style.width = clamp(c.fill() + c.water / c.capacity) * 100 + '%'; }
    const T = k.tools[0]; if (T.edgeY) { const y = T.edgeY(); $('gEdge').textContent = (y >= 0 ? '+' : '') + y.toFixed(2) + ' m' + (k.grade !== null ? ', held' : ''); }
    const i = sim.soil.idx(k.body.pos.x, k.body.pos.z); if (i >= 0) { const s = sim.soil, w = sim.water.W[i], q = s.M[i]; $('gSoil').textContent = w > 0.05 ? `Water ${w.toFixed(1)} m` : (q > 0.75 ? 'Wet ' : q > 0.4 ? 'Damp ' : 'Dry ') + (s.zs[i] > 0.5 ? 'sand' : s.zg[i] > 0.5 ? 'gravel' : 'soil') + (s.L[i] > 0.12 ? ', loose' : ''); }
  };
  const flowNear = () => { const s = sim.water, p = R.camera.position, f = [0, 0], d = ear.set(1, 0, 0).applyQuaternion(R.camera.quaternion); // rushing water to the left and right
    for (let n = 0; n < 260; n++) { const a = n * 2.4, r = Math.sqrt(n) * 1.35, i = sim.soil.idx(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r); if (i >= 0 && s.W[i] > 0.02) { const q = Math.min(3, Math.hypot(s.tex[i * 4 + 1], s.tex[i * 4 + 2])) ** 1.5 * Math.min(0.5, s.W[i]) / (1 + r * 0.25) * 0.02, w = r < 2 ? 0.5 : 0.5 + 0.45 * (Math.cos(a) * d.x + Math.sin(a) * d.z); f[0] += q * (1 - w); f[1] += q * w; } } return f; };

  const frame = now => {
    const raw = (now - last) / 1000, dt = Math.min(0.1, raw); last = now; time += dt; const paused = $('help').open;
    if (!paused) { acc += dt; input(); let n = 0; const cap = 3; while (acc >= DT && n < cap) { for (const k of models) k.snapshot(); sim.step(); acc -= DT; n++; } if (acc > DT) acc = DT * 0.99; }
    for (const k of models) k.inside = playing && cam.mode === 1 && k === v(); for (const k of models) k.update(clamp(acc / DT), dt, R.dark); props(); if (playing) camera(dt); else { cam.focus.set(13, 1.6, -14.5); const a = time * 0.05 + 2.2; R.camera.up.set(0, 1, 0); R.camera.fov = 44; R.camera.updateProjectionMatrix(); R.camera.position.set(13 + Math.cos(a) * 15, 5.2, -13 + Math.sin(a) * 14); R.camera.lookAt(cam.focus.x, cam.focus.y, cam.focus.z); }
    R.render(cam.focus, time, v());
    if (playing) { hudT -= dt; if (hudT <= 0) { hudT = 0.1; hud(); const f = flowNear(); flow[0] += (f[0] - flow[0]) * 0.4; flow[1] += (f[1] - flow[1]) * 0.4; } if (m().warn && time > warnT) { warnT = time + 6; note(WARN[m().warn], 3); } jobT -= dt; if (jobT <= 0) { jobT = 0.75; checkJobs(); } sound.update(m(), sim, { ear: R.camera.position, right: ear.set(1, 0, 0).applyQuaternion(R.camera.quaternion), cab: cam.mode === 1, night: R.dark }, flow, horn, dt); if (noteT > 0 && (noteT -= dt) <= 0) $('note').hidden = true; }
    // Trade resolution for frame rate when the GPU cannot keep up.
    slow = slow * 0.96 + raw * 0.04; if (!api.fixed && time > 5 && now - (frame.t || 0) > 1600 && raw < 0.5) { frame.t = now; if (slow > 0.026 && pr > 0.6) { pr *= 0.85; fit(); } }
    if (!api.manual) requestAnimationFrame(frame);
  };
  const fit = () => R.resize(innerWidth, innerHeight, pr); addEventListener('resize', fit); fit(); select(0); drawJobs(); setCam(0); setTime(0);
  const begin = () => { playing = true; $('start').hidden = true; $('hud').hidden = false; sound.start(); m().on = true; cam.head = heading(); cam.focus.copy(m().body.pos); tip(); };
  $('go').onclick = begin; document.addEventListener('visibilitychange', () => { last = performance.now(); if (sound.ctx) document.hidden ? sound.ctx.suspend() : sound.ctx.resume(); });
  const api = window.quarry = { sim, R, models, props, cam, select, setTime, setCam, begin, rain, keys, frame, jobs, fixed: params.has('fixed'), manual: params.has('manual'), setRes: p => { pr = p; fit(); } }; if (!api.manual) requestAnimationFrame(frame);
}

$('quality').value = quality; $('quality').onchange = e => { store.set('quality', e.target.value); if (+store.get('quality', -1) === +e.target.value) location.reload(); };
boot().then(g => { game(g); $('load').hidden = true; $('startRow').hidden = false; $('go').focus(); }).catch(e => { console.error(e); $('loadText').textContent = /webgl/i.test(e.message) ? 'This browser has no WebGL 2, which the site needs. Try a current Chrome, Edge, Firefox or Safari.' : 'The site failed to load: ' + e.message; });
