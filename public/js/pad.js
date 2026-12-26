// The phone controller: join, move, aim, and make choices between waves.
import { HEROES, WEAPONS, BOONS, TIER_COLOR, TIER } from './data.js';

const $ = (s) => document.querySelector(s), el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; };
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode: play without saving */ } } };
const seat = { get: () => { try { return sessionStorage.getItem('gw-seat'); } catch { return null; } }, set: (v) => { try { sessionStorage.setItem('gw-seat', v); } catch { /* private mode */ } } }; // the room this tab is playing in
const buzz = (p) => { try { navigator.vibrate?.(p); } catch { /* unsupported */ } };
const token = store.get('gw-token') || Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join(''); store.set('gw-token', token);

let room = (new URLSearchParams(location.search).get('r') || '').toUpperCase().slice(0, 4), hero = HEROES[store.get('gw-hero')] ? store.get('gw-hero') : 'knight', ws = null, joined = false, wanted = false, S = null, hiddenRest = false, tab = 'boons', retry = 0;
$('#code').value = room; $('#codeL').hidden = room.length === 4; $('#name').value = store.get('gw-name') || '';

function heroCards(root, on) {
  for (const [k, h] of Object.entries(HEROES)) { const b = el('button', 'hero'), i = el('img'); i.src = `/img/hero-${k}.webp`; i.alt = ''; b.append(i, el('b', '', h.name), el('span', '', `${h.ability.name}: ${h.ability.desc}`)); b.setAttribute('role', 'radio'); b.dataset.h = k; b.onclick = () => { hero = k; store.set('gw-hero', k); mark(); on?.(k); buzz(12); }; root.append(b); }
}
const mark = () => document.querySelectorAll('.hero').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.h === hero)));
heroCards($('#heroes')); heroCards($('#heroes2'), (k) => send({ t: 'hero', hero: k })); mark();

// ---------- connection ----------
const send = (m) => { if (ws?.readyState === 1 && joined) ws.send(JSON.stringify(m)); };
function connect() {
  clearTimeout(retry); if (ws && ws.readyState < 2) return; const w = ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  w.onopen = () => w.send(JSON.stringify({ t: 'join', room, token, name: $('#name').value, hero }));
  w.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } on(m); };
  w.onclose = (e) => { if (ws !== w) return; joined = false; $('#go').disabled = false; if (e.code === 4001) { wanted = false; note('Playing on another tab', 'This hunter was opened somewhere else. Reload to take over here.'); return; } if (e.code === 4002) { wanted = false; note('The hunt is over', 'Scan the code on the TV to join a new one.'); return; } if (wanted) { note('Reconnecting…', 'Stay on the same Wi-Fi as the TV.'); retry = setTimeout(connect, 900); } else if (!$('#err').textContent) $('#err').textContent = 'Could not reach the game. Is the phone on the same Wi-Fi?'; };
}
function note(a, b) { const n = $('#net'); n.hidden = !a; if (a) { n.querySelector('h2').textContent = a; n.querySelector('p').textContent = b; } }
function on(m) {
  if (m.t === 'joined') { joined = wanted = true; seat.set(room); last = ''; note(m.tv ? '' : 'Waiting for the TV…', 'The game screen is not connected.'); if (!S) show('lobby'); }
  else if (m.t === 'err') { wanted = false; seat.set(''); $('#err').textContent = m.why; if (m.code === 'room') $('#codeL').hidden = false; note(''); show('join'); S = null; ws.close(); }
  else if (m.t === 'tv') note(m.on ? '' : 'Waiting for the TV…', 'The game screen closed or is reloading.');
  else if (m.t === 'fx') effect(m); else if (m.t === 's') { note(''); state(m); }
}
$('#go').onclick = () => { room = ($('#code').value || room).toUpperCase().trim(); $('#err').textContent = ''; if (room.length !== 4) { $('#codeL').hidden = false; $('#err').textContent = 'Type the four letters shown on the TV.'; return; } const n = $('#name').value.trim(); if (!n) { $('#err').textContent = 'Type a name first.'; $('#name').focus(); return; } store.set('gw-name', n); document.activeElement?.blur(); $('#go').disabled = true; fullscreen(); connect(); };
if (room.length === 4 && seat.get() === room && $('#name').value) { note('Reconnecting…', 'Taking your place at the fire again.'); wanted = true; connect(); } // page was reloaded mid-hunt
$('#start').onclick = () => send({ t: 'start' }); $('#again').onclick = () => send({ t: 'start' });
function fullscreen() { const d = document.documentElement; try { const r = d.requestFullscreen?.({ navigationUI: 'hide' }); r?.then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {}); } catch { /* iPhone Safari has no fullscreen for pages */ } try { navigator.wakeLock?.request('screen').catch(() => {}); } catch { /* needs https */ } }
document.addEventListener('visibilitychange', () => { if (document.hidden) release(); else if (wanted && (!ws || ws.readyState > 1)) connect(); });

// ---------- screens ----------
function show(id) { for (const s of ['join', 'lobby', 'play', 'over']) $('#' + s).hidden = s !== id; if (id !== 'play') { $('#rest').hidden = true; release(); } }
const put = (e, v) => { if (e.textContent !== v) e.textContent = v; };
function state(m) {
  const old = S; S = m; document.body.style.setProperty('--c', m.c);
  if (m.st === 'lobby') { if (old?.st !== 'lobby') show('lobby'); put($('#lname'), m.name); put($('#lcount'), m.n === 1 ? 'You are alone so far. Others can scan the TV code.' : `${m.n} hunters at the fire`); if (m.hero !== hero) { hero = m.hero; mark(); } return; }
  if (m.st === 'over') { if (old?.st !== 'over') show('over'); put($('#ostat'), `Wave ${m.wave}. You: ${m.stats.kills} kills, ${Math.round(m.stats.dmg)} damage, ${m.stats.revives} revives.`); $('#again').disabled = !m.again; return; }
  if ($('#play').hidden) show('play');
  put($('#pname'), m.name); put($('#gold'), m.g + ' g'); put($('#rgold'), m.g + ' g'); const f = m.hp / m.mh; $('#hp .v').style.transform = `scaleX(${f})`; $('#hp .s').style.transform = `scaleX(${Math.min(1, m.sh / m.mh)})`; $('#hp').className = f < 0.3 ? 'low' : ''; put($('#hp span'), m.sh ? `${m.hp} + ${m.sh}` : `${m.hp} / ${m.mh}`);
  put($('#info'), m.st === 'rest' ? `Next hunt: ${m.zone}, ${m.rest}s` : `Wave ${m.wave}: ${m.left} left`); const wi = `/img/wpn-${m.w[m.cur]}.webp`; if (!$('#wicon').src.endsWith(wi)) $('#wicon').src = wi;
  const o = m.w[1 - m.cur], sw = $('#b-swap'); sw.hidden = !o; if (o && !sw.firstChild.src.endsWith(`wpn-${o}.webp`)) sw.firstChild.src = `/img/wpn-${o}.webp`;
  const ab = $('#b-ability'); put(ab.querySelector('span'), HEROES[m.hero].ability.name); ab.classList.toggle('off', m.ab > 0); ab.querySelector('circle').style.strokeDashoffset = 113.1 * m.ab; if (old?.ab > 0 && m.ab === 0) buzz(18); $('#b-dodge').classList.toggle('off', !!m.dg);
  const act = $('#b-act'); if (act.hidden !== !m.act) { act.hidden = !m.act; if (m.act) buzz(10); } put(act, m.act);
  const dn = $('#downed'); dn.hidden = m.ps === 'alive'; if (m.ps !== 'alive') { put(dn.querySelector('h2'), m.ps === 'down' ? 'You are down' : 'You are out'); put(dn.querySelector('p'), m.ps === 'down' ? (m.rev ? 'Hold on, someone is helping you up' : m.n > 1 ? 'A hunter can revive you by standing next to you' : 'Get ready to stand up') : 'You return when this wave ends'); }
  const rest = m.st === 'rest' && m.wave > 0; if (rest && !(old?.st === 'rest' && old.wave === m.wave)) { hiddenRest = false; tab = m.offer ? 'boons' : 'shop'; openRest(); } if (!rest && !$('#rest').hidden && !m.offer) $('#rest').hidden = true; if (!rest && old?.st === 'rest') { $('#rest').hidden = true; hiddenRest = true; }
  $('#camp').hidden = !((rest && $('#rest').hidden) || (m.offer && $('#rest').hidden)); put($('#camp'), m.offer ? 'Choose boon' : 'Armory'); if (!$('#rest').hidden) drawRest();
}
function openRest() { const r = $('#rest'); r.hidden = false; release(); r.classList.add('fresh'); setTimeout(() => r.classList.remove('fresh'), 650); drawn = ''; drawRest(); } // ignore thumbs still on the sticks
let drawn = '';
function drawRest() {
  const m = S, rest = m.st === 'rest'; put($('#rest h2'), rest ? `${m.rest}s` : `Wave ${m.wave}`); const rd = $('#ready'); rd.hidden = !rest; put(rd, m.rdy ? 'Ready' : 'Ready up'); rd.classList.toggle('set', !!m.rdy); $('#rest [data-t=shop]').hidden = !rest; if (!rest) tab = 'boons'; document.querySelectorAll('#rest nav button').forEach((b) => b.classList.toggle('on', b.dataset.t === tab)); $('#boons').hidden = tab !== 'boons'; $('#shop').hidden = tab !== 'shop';
  const key = JSON.stringify([m.offer, m.offers, m.g, m.w, m.wave, m.hp >= m.mh, m.ps]); if (key === drawn) return; drawn = key; const bs = $('#boons'); bs.replaceChildren();
  if (m.offer) for (const k of m.offer) { const b = BOONS[k], c = el('button', 'boon'), n = m.boons[k]; c.append(el('i', '', b.icon + '\ufe0e'), el('b', '', b.name + (n ? ` ${n + 1}` : '')), el('span', '', b.desc)); c.onclick = () => { send({ t: 'boon', k }); buzz(25); if (S.offers <= 1) { if (S.st === 'rest') tab = 'shop'; else $('#rest').hidden = true; } }; bs.append(c); } else { const have = Object.entries(m.boons).map(([k, n]) => BOONS[k].name + (n > 1 ? ` ×${n}` : '')); bs.append(el('p', '', have.length ? `Your boons: ${have.join(', ')}` : 'You earn a boon after every wave.')); }
  const sh = $('#shop'), top = sh.scrollTop; sh.replaceChildren(); const item = (id, icon, name, desc, price, off, tier, label) => { const b = el('button', 'buy'); b.style.setProperty('--t', TIER_COLOR[tier]); b.append(icon, el('b', '', name), el('span', '', desc), el('em', '', label || price + ' g')); b.disabled = off; b.onclick = () => { send({ t: 'buy', w: id }); buzz(20); }; sh.append(b); };
  item('potion', el('i', 'pot', '♥\ufe0e'), 'Healing Draught', 'Restores 60% health', 30, m.g < 30 || m.hp >= m.mh, 1, m.hp >= m.mh ? 'Full' : ''); for (const [id, w] of Object.entries(WEAPONS)) { const i = el('img'); i.src = `/img/wpn-${id}.webp`; i.alt = ''; const p = Math.round((w.cost * (1 + m.wave * 0.03)) / 5) * 5, own = m.w.includes(id); item(id, i, w.name, `${TIER[w.tier]}. ${w.desc}`, p, own || m.g < p, w.tier, own ? 'Yours' : ''); } sh.scrollTop = top;
}
document.querySelectorAll('#rest nav button').forEach((b) => { b.onclick = () => { tab = b.dataset.t; drawRest(); }; }); $('#hide').onclick = () => { $('#rest').hidden = true; if (S) state({ ...S }); }; $('#ready').onclick = () => { send({ t: 'ready' }); buzz(20); }; $('#camp').onclick = () => { tab = S?.offer ? 'boons' : 'shop'; openRest(); $('#camp').hidden = true; };

function effect(m) { if (m.k === 'hurt') { buzz(20 + m.v * 70); document.body.classList.remove('hurt'); void document.body.offsetWidth; document.body.classList.add('hurt'); } else if (m.k === 'down') buzz([120, 60, 260]); else if (m.k === 'up') buzz([30, 40, 30]); else if (m.k === 'wave') buzz([60, 50, 60, 50, 140]); else if (m.k === 'ability') buzz(45); else if (m.k === 'clear') buzz([25, 40, 60]); else if (m.k === 'over') buzz(500); }

// ---------- sticks and buttons ----------
const I = { m: [0, 0], a: [0, 0], f: 0 }, hold = { l: null, r: null }; let last = '', lastAt = 0;
const vm = () => Math.min(innerWidth, innerHeight) / 100;
function stick(zone, side, base, knob, R, float) {
  const move = (e) => { const h = hold[side]; if (!h || h.id !== e.pointerId) return; let x = e.clientX - h.x, y = e.clientY - h.y; const d = Math.hypot(x, y), r = R * vm(); if (d > r) { x *= r / d; y *= r / d; if (float) { h.x = e.clientX - x; h.y = e.clientY - y; base.style.translate = `${h.x - h.bx}px ${h.y - h.by}px`; } } knob.style.translate = `${x}px ${y}px`; const nx = x / r, ny = y / r, n = Math.hypot(nx, ny), dead = side === 'l' ? 0.14 : 0.3, k = n < dead ? 0 : Math.min(1, (n - dead) / (0.85 - dead)) / n; if (side === 'l') I.m = [nx * k, ny * k]; else I.a = n < dead ? [0, 0] : [nx / n, ny / n]; flush(); };
  zone.addEventListener('pointerdown', (e) => { if (hold[side] || e.target.closest('button')) return; e.preventDefault(); try { zone.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } base.style.translate = ''; const b = base.getBoundingClientRect(), bx = b.left, by = b.top; hold[side] = { id: e.pointerId, x: float ? e.clientX : bx, y: float ? e.clientY : by, bx, by }; if (float) base.style.translate = `${e.clientX - bx}px ${e.clientY - by}px`; zone.classList.add('on'); base.classList.add('on'); if (side === 'r') I.f = 1; move(e); flush(true); });
  zone.addEventListener('pointermove', move); const up = (e) => { if (hold[side]?.id === e.pointerId) drop(side); }; zone.addEventListener('pointerup', up); zone.addEventListener('pointercancel', up); zone.addEventListener('lostpointercapture', up);
  stick[side] = () => { hold[side] = null; base.style.translate = ''; knob.style.translate = ''; zone.classList.remove('on'); base.classList.remove('on'); if (side === 'l') I.m = [0, 0]; else { I.a = [0, 0]; I.f = 0; } };
}
const drop = (s) => { stick[s](); flush(true); };
function release() { stick.l?.(); stick.r?.(); flush(true); }
function flush(now) { const t = performance.now(); if (!now && t - lastAt < 30) return; const m = { t: 'i', m: I.m.map((v) => +v.toFixed(2)), a: I.a.map((v) => +v.toFixed(2)), f: I.f }, s = JSON.stringify(m); if (s === last) return; last = s; lastAt = t; send(m); }
setInterval(() => flush(), 33); setInterval(() => { last = ''; }, 500); // resend now and then in case a message was lost on reconnect
stick($('#left'), 'l', $('#base'), $('#base i'), 17, true); stick($('#right'), 'r', $('#atk'), $('#knob'), 17, false);
for (const [id, b] of [['b-dodge', 'dodge'], ['b-ability', 'ability'], ['b-swap', 'swap'], ['b-act', 'act']]) { const e = $('#' + id); e.addEventListener('pointerdown', (ev) => { ev.preventDefault(); ev.stopPropagation(); send({ t: 'b', b }); e.classList.add('hit'); buzz(12); setTimeout(() => e.classList.remove('hit'), 120); }); }
addEventListener('contextmenu', (e) => e.preventDefault()); document.addEventListener('gesturestart', (e) => e.preventDefault()); document.addEventListener('touchmove', (e) => { if (!e.target.closest('#shop')) e.preventDefault(); }, { passive: false });
