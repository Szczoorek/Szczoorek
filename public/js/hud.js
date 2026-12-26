// The TV's interface: DOM panels plus a 2D canvas for labels that follow things in the world.
import * as THREE from 'three';
import { HEROES, WEAPONS, BOONS } from './data.js';
import { HALF } from './nav.js';

const $ = (s) => document.querySelector(s), el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; };
const V = new THREE.Vector3();

export class Hud {
  constructor(gfx) { this.gfx = gfx; this.cv = $('#over2d'); this.c = this.cv.getContext('2d'); this.map = $('#map').getContext('2d'); this.cards = new Map(); this.lag = 1; this.fit(); addEventListener('resize', () => this.fit()); }
  fit() { const d = Math.min(1.5, devicePixelRatio || 1); this.cv.width = innerWidth * d; this.cv.height = innerHeight * d; this.px = this.cv.height / 1080; }
  mode(m) { $('#lobby').hidden = m !== 'lobby'; $('#play').hidden = m === 'lobby'; $('#results').hidden = m !== 'over'; $('#keys').hidden = m !== 'lobby'; $('#ban').hidden = m !== 'play'; if (m !== 'play') $('#ban').className = ''; }
  hosted(m) { $('#qr').src = '/qr.svg?d=' + encodeURIComponent(m.url); const u = new URL(m.url); $('#url').textContent = u.host + '/pad'; $('#code').textContent = m.room; const bad = $('#joinBad'); bad.hidden = u.hostname !== 'localhost'; bad.textContent = 'No network found. Connect this computer to Wi-Fi so phones can reach it.'; }
  banner(a, b, t = 3) { const e = $('#ban'); e.querySelector('h2').textContent = a; e.querySelector('p').textContent = b || ''; e.className = 'on'; clearTimeout(this.bt); this.bt = setTimeout(() => { e.className = ''; }, t * 1000); }
  toast(s, color) { const d = el('div', '', s); d.style.color = color; $('#toasts').append(d); setTimeout(() => d.remove(), 3500); while ($('#toasts').children.length > 4) $('#toasts').firstChild.remove(); }

  roster(g) {
    const p = $('#party'); p.replaceChildren(); for (const q of g.players.values()) { if (q.away) continue; const s = el('div', 'seat'); s.style.setProperty('--c', q.color); const i = el('img'); i.src = `/img/hero-${q.hero}.webp`; i.alt = ''; const d = el('div'); d.append(el('b', '', q.name), el('span', '', HEROES[q.hero].name)); s.append(i, d); p.append(s); }
    p.append(el('p', 'hint', g.count ? 'Any hunter can press Start on their phone.' : 'Waiting for the first hunter…'));
    for (const [id, c] of this.cards) if (!g.players.has(id)) { c.root.remove(); this.cards.delete(id); }
  }
  card(p) {
    let c = this.cards.get(p.pid); if (c) return c; const root = el('div', 'card'), img = el('img'), b = el('b'), hp = el('div', 'hp'), v = el('i'), sh = el('i', 'sh'), row = el('div', 'row'), wi = el('img'), ab = el('div', 'ab'), abi = el('i'), gold = el('span', 'gold'); hp.append(v, sh); ab.append(abi); row.append(wi, ab, gold); root.append(img, b, hp, row); $('#cards').append(root); c = { root, img, b, v, sh, wi, ab, abi, gold, k: {} }; this.cards.set(p.pid, c); return c;
  }
  set(c, k, v, f) { if (c.k[k] !== v) { c.k[k] = v; f(v); } }

  results(g) {
    const r = $('#results'); r.replaceChildren(el('h2', '', 'The Woods Win')); const best = Math.max(+(localStorage.getItem('gw-best') || 0), g.wave - 1), m = Math.floor(g.runT / 60), s = String(Math.floor(g.runT % 60)).padStart(2, '0'); r.append(el('p', '', `You fell on wave ${g.wave} after ${m}:${s}. Best: ${best} ${best === 1 ? 'wave' : 'waves'} cleared.`));
    const t = el('table'), h = el('tr'); ['Hunter', 'Kills', 'Damage', 'Revives', 'Times down'].forEach((x) => h.append(el('th', '', x))); t.append(h); for (const p of [...g.players.values()].sort((a, b) => b.stats.dmg - a.stats.dmg)) { const q = el('tr'), n = el('td', '', p.name); n.style.color = p.color; q.append(n, el('td', '', p.stats.kills), el('td', '', Math.round(p.stats.dmg).toLocaleString('en')), el('td', '', p.stats.revives), el('td', '', p.stats.downs)); t.append(q); } r.append(t, el('p', '', 'Press Play again on a phone to return to camp.'));
  }

  /** Panel for someone playing on the TV's own keyboard, since they have no phone screen. */
  keyboard(g, p, m) {
    const k = $('#kb'), lines = []; if (g.state === 'rest' && m.offer) { lines.push(['Choose a boon']); m.offer.forEach((b, i) => lines.push([`${i + 1}`, `${BOONS[b].name}: ${BOONS[b].desc}`])); } if (g.state === 'rest') lines.push(['Enter', p.ready ? 'Ready. Waiting for the others' : `Ready up (${m.rest}s)`]); if (g.state === 'play' && m.wave === 1 && g.waveT < 14) lines.push(['WASD', 'move'], ['Mouse', 'aim and attack'], ['Space', 'dodge'], ['E', 'ability'], ['Q', 'swap weapon'], ['R', 'interact']); if (g.state === 'over' && m.again) lines.push(['Enter', 'Play again']);
    const key = JSON.stringify(lines); if (key === this.kk) return; this.kk = key; k.hidden = !lines.length; k.replaceChildren(...lines.map(([a, b]) => { const d = el('div'); d.append(el('b', '', a)); if (b) d.append('  ' + b); return d; }));
  }

  update(g, dt) {
    const c = this.c, W = this.cv.width, H = this.cv.height, px = this.px; c.clearRect(0, 0, W, H); if (g.state === 'lobby') { this.lobbyTags(g); return; }
    const cam = this.gfx.camera, pr = (x, y, z) => { V.set(x, y, z).project(cam); return V.z < 1 ? [(V.x * 0.5 + 0.5) * W, (0.5 - V.y * 0.5) * H] : null; };
    // --- panels
    const h2 = g.state === 'rest' ? (g.wave ? 'Catch Your Breath' : 'Prepare') : `Wave ${g.wave}`; if (h2 !== this._w) $('#wave').textContent = this._w = h2;
    const goal = g.state === 'rest' ? `Next hunt: <b>${g.zone.name}</b> in ${Math.ceil(g.restT)}s` : g.boss?.awake ? '' : `<b>${g.left ?? 0}</b> left in the woods, nest at <b>${g.zone.name}</b>`; if (goal !== this._g) $('#goal').innerHTML = this._g = goal; // built from fixed strings only
    const b = g.boss?.awake ? g.boss : null, bx = $('#boss'); if (bx.hidden === !!b) { bx.hidden = !b; if (b) { bx.querySelector('h3').textContent = b.def.name; this.lag = 1; } } if (b) { const f = Math.max(0, b.hp / b.maxHp); this.lag += (f - this.lag) * Math.min(1, dt * 2); bx.querySelector('.v').style.transform = `scaleX(${f})`; bx.querySelector('.lag').style.transform = `scaleX(${this.lag})`; }
    for (const p of g.players.values()) { const q = this.card(p); this.set(q, 'n', p.name, (v) => { q.b.textContent = v; }); this.set(q, 'c', p.color, (v) => q.root.style.setProperty('--c', v)); this.set(q, 'h', p.hero, (v) => { q.img.src = `/img/hero-${v}.webp`; }); this.set(q, 'w', p.weapon, (v) => { q.wi.src = `/img/wpn-${v}.webp`; }); const f = Math.max(0, p.hp / p.maxHp); this.set(q, 'hp', f.toFixed(3), (v) => { q.v.style.transform = `scaleX(${v})`; }); this.set(q, 'sh', (p.shield / p.maxHp).toFixed(2), (v) => { q.sh.style.transform = `scaleX(${Math.min(1, v)})`; }); const a = p.abCd > 0 ? 1 - p.abCd / (p.abMax || 1) : 1; this.set(q, 'ab', a.toFixed(2), (v) => { q.abi.style.transform = `scaleX(${v})`; q.ab.className = a >= 1 ? 'ab full' : 'ab'; }); this.set(q, 'g', Math.floor(p.gold), (v) => { q.gold.textContent = v + ' g'; }); this.set(q, 'cl', 'card' + (f < 0.3 ? ' low' : '') + (p.away || p.state === 'out' ? ' gone' : ''), (v) => { q.root.className = v; }); }
    // --- labels in the world
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; const font = (s) => { c.font = `800 ${Math.round(s * px)}px Alegreya, sans-serif`; };
    for (const e of g.enemies) { if (!e.alive || e.boss || (e.lastHit > 4 && !e.elite)) continue; const q = pr(e.x, e.y + e.tall + 0.35, e.z); if (!q) continue; const w = (e.elite ? 74 : 46) * px, h = 6 * px; c.fillStyle = 'rgba(0,0,0,.65)'; c.fillRect(q[0] - w / 2 - 1, q[1] - 1, w + 2, h + 2); c.fillStyle = e.elite ? '#ff9a3c' : '#e2453a'; c.fillRect(q[0] - w / 2, q[1], w * Math.max(0, e.hp / e.maxHp), h); }
    for (const p of g.players.values()) {
      if (p.away || p.state === 'out') continue; const q = pr(p.x, p.y + 2.75, p.z); if (!q) continue; font(19); c.lineWidth = 4 * px; c.strokeStyle = 'rgba(0,0,0,.7)'; c.strokeText(p.name, q[0], q[1]); c.fillStyle = p.color; c.fillText(p.name, q[0], q[1]);
      if (p.state === 'down') { const r = 24 * px, y = q[1] + 58 * px; c.lineWidth = 6 * px; c.strokeStyle = 'rgba(0,0,0,.6)'; c.beginPath(); c.arc(q[0], y, r, 0, 6.29); c.stroke(); c.strokeStyle = p.rev > 0 ? '#6dffb0' : '#ff5a4a'; c.beginPath(); c.arc(q[0], y, r, -1.57, -1.57 + 6.283 * (p.rev > 0 ? p.rev : p.bleed / 28)); c.stroke(); font(20); c.fillStyle = '#fff'; c.fillText(p.rev > 0 ? '+' : Math.ceil(p.bleed), q[0], y + px); }
      if (p.near) { const n = pr(p.near.x, g.world.height(p.near.x, p.near.z) + 1.9, p.near.z); if (n) { font(20); const w = c.measureText(p.near.label).width + 26 * px; c.fillStyle = 'rgba(20,12,12,.82)'; c.fillRect(n[0] - w / 2, n[1] - 17 * px, w, 34 * px); c.fillStyle = '#ffe2a8'; c.fillText(p.near.label, n[0], n[1] + px); } }
    }
    for (const t of g.fx.texts) { const q = pr(t.x, t.y, t.z); if (!q) continue; const k = t.t / 0.85, s = t.size * 25 * (t.t < 0.08 ? 0.6 + t.t * 9 : 1.3 - Math.min(0.3, (t.t - 0.08) * 1.6)); font(s); c.globalAlpha = k < 0.6 ? 1 : (1 - k) / 0.4; c.lineWidth = 5 * px; c.strokeStyle = 'rgba(12,6,6,.85)'; c.strokeText(t.str, q[0], q[1]); c.fillStyle = t.color; c.fillText(t.str, q[0], q[1]); } c.globalAlpha = 1;
    // --- pointers at the screen edge
    const arrow = (x, z, color, size, label) => { const f = g.focus, dx = x - f.x, dz = z - f.z, q = pr(x, g.world.height(x, z) + 1, z); if (q && q[0] > 40 && q[0] < W - 40 && q[1] > 40 && q[1] < H - 90 * px && Math.hypot(dx, dz) < 45) return; const a = Math.atan2(dz * 0.8, dx), rx = W * 0.455, ry = H * 0.36, k = Math.min(rx / Math.abs(Math.cos(a) || 1e-6), ry / Math.abs(Math.sin(a) || 1e-6)), X = W / 2 + Math.cos(a) * k, Y = H * 0.47 + Math.sin(a) * k; c.save(); c.translate(X, Y); c.rotate(a); c.beginPath(); c.moveTo(size * px, 0); c.lineTo(-size * 0.7 * px, size * 0.75 * px); c.lineTo(-size * 0.3 * px, 0); c.lineTo(-size * 0.7 * px, -size * 0.75 * px); c.closePath(); c.lineWidth = 5 * px; c.strokeStyle = 'rgba(0,0,0,.6)'; c.stroke(); c.fillStyle = color; c.fill(); c.restore(); if (label) { font(20); c.lineWidth = 5 * px; const lx = X - Math.cos(a) * 62 * px, ly = Y - Math.sin(a) * 34 * px; c.strokeText(label, lx, ly); c.fillText(label, lx, ly); } };
    if (g.state !== 'over') { const d = Math.hypot(g.zone.x - g.focus.x, g.zone.z - g.focus.z); if (d > 30 && !g.hunting) { c.fillStyle = '#ffb45a'; arrow(g.zone.x, g.zone.z, '#ffb45a', 24, Math.round(d) + ' m'); } if (g.boss?.alive) arrow(g.boss.x, g.boss.z, '#ff5a3c', 24); if (g.state === 'play' && g.left <= 10) for (const e of g.enemies) if (e.alive && !e.boss) arrow(e.x, e.z, '#ff5a4a', 14); }
    this.mt = (this.mt || 0) - dt; if (this.mt <= 0 && g.world.map) { this.mt = 0.1; this.drawMap(g); }
  }
  lobbyTags(g) { const c = this.c; c.textAlign = 'center'; for (const p of g.players.values()) { if (p.away) continue; V.set(p.x, p.y + 2.7, p.z).project(this.gfx.camera); const x = (V.x * 0.5 + 0.5) * this.cv.width, y = (0.5 - V.y * 0.5) * this.cv.height; c.font = `800 ${Math.round(24 * this.px)}px Alegreya, sans-serif`; c.lineWidth = 5 * this.px; c.strokeStyle = 'rgba(0,0,0,.7)'; c.strokeText(p.name, x, y); c.fillStyle = p.color; c.fillText(p.name, x, y); } }
  drawMap(g) {
    const c = this.map, n = 270, z = 1.75, s = (n * z) / (2 * HALF), f = g.focus; c.clearRect(0, 0, n, n); c.save(); const cl = (v) => Math.max(-HALF + HALF / z, Math.min(HALF - HALF / z, v)), ox = cl(f.x), oz = cl(f.z), X = (x) => n / 2 + (x - ox) * s, Y = (q) => n / 2 + (q - oz) * s; c.drawImage(g.world.map, X(-HALF), Y(-HALF), n * z, n * z);
    const dot = (x, y, r, col) => { c.fillStyle = col; c.beginPath(); c.arc(X(x), Y(y), r, 0, 6.29); c.fill(); }; for (const h of g.world.chests) if (!h.open) dot(h.x, h.z, 3, '#ffcf4d'); for (const h of g.world.shrines) if (h.ready) dot(h.x, h.z, 3, '#4dffb8'); if (g.state === 'play' || g.state === 'rest') { c.strokeStyle = '#ffb45a'; c.lineWidth = 2.5; c.setLineDash([6, 4]); c.beginPath(); c.arc(X(g.zone.x), Y(g.zone.z), g.zone.r * s * 0.9, 0, 6.29); c.stroke(); c.setLineDash([]); }
    for (const e of g.enemies) if (e.alive) dot(e.x, e.z, e.boss ? 7 : e.elite ? 4 : 2.8, '#ff4a3c'); for (const p of g.players.values()) if (!p.away && p.state !== 'out') { dot(p.x, p.z, 5.5, '#1a1010'); dot(p.x, p.z, 4.2, p.color); } c.restore();
  }
}
export { WEAPONS };
