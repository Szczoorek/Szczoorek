// TV entry point.
import { Gfx } from './gfx.js';
import { loadAssets } from './assets.js';
import { World } from './world.js';
import { Fx } from './fx.js';
import { Audio } from './audio.js';
import { Net } from './net.js';
import { Hud } from './hud.js';
import { Game } from './game.js';
import { setWhiteTexel, makeView } from './creatures.js';
import { MONSTERS } from './data.js';
import { ZONES } from './world.js';

const $ = (s) => document.querySelector(s), msg = $('#loadmsg'), bar = $('#bar i'), KB = 100;
const frame = () => new Promise((r) => { let d = false; const f = () => { if (!d) { d = true; r(); } }; requestAnimationFrame(f); setTimeout(f, 60); }); // hidden tabs get no frames

async function boot() {
  let gfx; try { gfx = new Gfx($('#gl')); } catch { msg.textContent = 'This browser cannot draw 3D graphics (WebGL 2). Try Chrome, Edge or Firefox on a computer connected to the TV.'; return; }
  await loadAssets((k) => { bar.style.width = k * 60 + '%'; });
  const world = new World(gfx); let n = 0; await world.build(async (s) => { msg.textContent = s; bar.style.width = 60 + ++n * 7 + '%'; await frame(); }); setWhiteTexel(world.swatch('forest', 255, 255, 255)); world.setMood(0, true);
  const fx = new Fx(gfx, world), audio = new Audio(), hud = new Hud(gfx); let game = null; const early = [];
  const onMsg = (m) => { if (m.t === 'hosted') { $('#lost').hidden = true; hud.hosted(m); } else if (m.t === 'offline') $('#lost').hidden = false; else if (!game) early.push(m); else if (m.t === 'join') game.join(m.p, m.name, m.hero); else if (m.t === 'drop') game.leave(m.p, false); else if (m.t === 'away') game.leave(m.p, true); else game.input(m); };
  const net = new Net(onMsg); game = new Game({ gfx, world, fx, audio, net, hud }); early.forEach(onMsg);
  gfx.onQuality = (q) => { world.applyQuality(q); $('#gq').textContent = q.label; }; $('#gq').textContent = gfx.q.label;
  msg.textContent = 'Waking the monsters'; await frame();
  // Draw every monster once so its shaders compile now instead of mid-fight.
  const warm = Object.keys(MONSTERS).map((k, i) => { const v = makeView(k, false); v.root.position.set(i * 1.5 - 7, 1, 0); gfx.scene.add(v.root); v.update(0.016); return v; }); gfx.camera.position.set(0, 8, 18); gfx.camera.lookAt(0, 1, 0); gfx.camera.updateMatrixWorld(); world.update(0.016, game.focus, gfx.camera, []); gfx.render(0); warm.forEach((v) => v.root.removeFromParent());
  hud.mode('lobby'); hud.roster(game); bar.style.width = '100%'; await frame(); $('#load').className = 'done'; setTimeout(() => $('#load').remove(), 900);

  let last = performance.now(); const loop = (now) => { requestAnimationFrame(loop); const real = (now - last) / 1000; last = now; if (window.__manual) return; tick(real); };
  const tick = (real) => { gfx.adapt(real); let d = Math.min(real, 0.12); while (d > 0) { const s = Math.min(d, 0.034); d -= s; game.update(s); } gfx.render(world.time); };
  requestAnimationFrame(loop); keyboard(game, gfx, audio); window.__gw = { game, gfx, world, fx, tick, ZONES };
}

function keyboard(game, gfx, audio) {
  const held = new Set(), mouse = { x: 0, y: 0, down: false }, full = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {}); };
  const unlock = () => { audio.unlock(); $('#sound')?.remove(); }; addEventListener('pointerdown', unlock); $('#sound').addEventListener('click', unlock); const me = () => game.players.get(KB);
  const send = () => { const p = me(); if (!p) return; const k = (c) => (held.has(c) ? 1 : 0), x = k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft'), z = k('KeyS') + k('ArrowDown') - k('KeyW') - k('ArrowUp'); let ax = 0, az = 0; if (mouse.down) { const v = { x: (mouse.x / innerWidth) * 2 - 1, y: 1 - (mouse.y / innerHeight) * 2 }, c = gfx.camera, q = c.position.clone().set(p.x, p.y + 1, p.z).project(c); ax = (v.x - q.x) * c.aspect; az = -(v.y - q.y) * 1.25; const l = Math.hypot(ax, az) || 1; ax /= l; az /= l; } game.input({ t: 'i', p: KB, m: [x, z], a: [ax, az], f: mouse.down || held.has('KeyJ') }); };
  addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey) return; unlock(); held.add(e.code); const p = me();
    if (e.code === 'KeyF') full(); else if (e.code === 'KeyM') game.hud.toast(audio.mute() ? 'Muted' : 'Sound on', '#fbeed6'); else if (e.code === 'KeyG') { gfx.cycleQuality(); game.hud.toast('Graphics: ' + gfx.q.label, '#fbeed6'); }
    else if (e.code === 'Enter') { if (!p) { if (game.players.size < 8) game.join(KB, 'Keyboard', ['knight', 'barbarian', 'mage', 'rogue', 'ranger'][(Math.random() * 5) | 0]); } else game.input({ t: game.state === 'rest' ? 'ready' : 'start', p: KB }); }
    else if (p) { const b = { Space: 'dodge', KeyE: 'ability', KeyQ: 'swap', KeyR: 'act' }[e.code]; if (b) { e.preventDefault(); game.input({ t: 'b', p: KB, b }); } const d = /^Digit([1-3])$/.exec(e.code); if (d && p.offer) game.input({ t: 'boon', p: KB, k: p.offer[d[1] - 1] }); } send();
  });
  addEventListener('keyup', (e) => { held.delete(e.code); send(); }); addEventListener('blur', () => { held.clear(); mouse.down = false; send(); });
  addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; if (mouse.down) send(); }); addEventListener('mousedown', (e) => { if (e.target.closest?.('button')) return; mouse.x = e.clientX; mouse.y = e.clientY; mouse.down = true; send(); }); addEventListener('mouseup', () => { mouse.down = false; send(); });
}
boot().catch((e) => { console.error(e); msg.textContent = 'Something went wrong while loading: ' + e.message; });
