// The hunt: lobby, waves, loot, camera and everything that ties the pieces together.
import * as THREE from 'three';
import { A, weaponMesh } from './assets.js';
import { Player } from './player.js';
import { Enemy } from './enemy.js';
import { Combat } from './combat.js';
import { ZONES } from './world.js';
import { WEAPONS, BOONS, MONSTERS, HEROES, TIER_COLOR, planWave, isBossWave } from './data.js';

const REST = 30, pick = (a) => a[(Math.random() * a.length) | 0], rr = (a, b) => a + (b - a) * Math.random();
const BOSS_ZONE = { king: 'graveyard', brood: 'glow', lich: 'altar' };

export class Game {
  constructor({ gfx, world, fx, audio, net, hud }) {
    Object.assign(this, { gfx, world, fx, audio, net, hud }); this.players = new Map(); this.enemies = []; this.pickups = []; this.timers = []; this.loops = []; this.combat = new Combat(this);
    this.state = 'lobby'; this.wave = 0; this.time = 0; this.focus = new THREE.Vector3(0, 0, 0); this.camD = 26; this.slow = 0; this.zone = ZONES[0]; this.heroList = []; this.sendT = 0; this.flowT = 0; this.cine = 0;
  }
  // ---------- helpers ----------
  get count() { let n = 0; for (const p of this.players.values()) if (!p.away) n++; return n; }
  after(t, f) { this.timers.push({ t, f }); }
  each(f) { this.loops.push(f); } // runs every frame until it returns true
  banner(a, b, t) { this.hud.banner(a, b, t); }

  // ---------- players ----------
  join(pid, name, hero) {
    let p = this.players.get(pid);
    if (p) { p.away = false; p.name = name; if (this.state === 'lobby' && p.hero !== hero) { p.setHero(hero); p.reset(); } this.net.last.delete(pid); if (p.state === 'alive') this.regroup(p); this.hud.roster(this); return; }
    const used = new Set([...this.players.values()].map((q) => q.slot)); let slot = 0; while (used.has(slot)) slot++; p = new Player(this, pid, name, hero, slot); this.players.set(pid, p); this.seat(p);
    if (this.state === 'play' || this.state === 'rest') { p.gold = 40 + this.wave * 25; p.offers = Math.min(6, Math.floor(this.wave * 0.7)); this.offer(p); this.regroup(p); p.inv = 2; }
    this.fx.burst(p.x, p.y + 1, p.z, { n: 26, speed: 4, size: 0.4, life: 0.7, color: p.color, bright: 3, up: 1 }); this.audio.play('join'); this.hud.roster(this); if (this.state !== 'lobby') this.hud.toast(`${p.name} joined the hunt`, p.color);
  }
  seat(p) { if (this.state !== 'lobby') { p.place(rr(-3, 3), 6); return; } const a = Math.PI * 0.5 + (p.slot % 2 ? 1 : -1) * Math.ceil(p.slot / 2) * 0.55; p.place(Math.cos(a) * 3.6, Math.sin(a) * 3.6); p.yaw = Math.atan2(p.x, p.z) + 0.25; }
  leave(pid, away) { const p = this.players.get(pid); if (!p) return; if (away) { p.away = true; p.input = { mx: 0, mz: 0, ax: 0, az: 0, fire: false, idle: 0 }; } else { p.dispose(); this.players.delete(pid); } this.hud.roster(this); if (this.state === 'play') this.checkOver(); if (this.state === 'rest') this.checkReady(); }
  regroup(p) { const o = [...this.players.values()].find((q) => q !== p && q.active); if (o && this.state !== 'lobby') { const n = this.world.nav.nearestFree(o.x + rr(-2, 2), o.z + rr(-2, 2)); p.place(n?.x ?? o.x, n?.z ?? o.z); p.inv = Math.max(p.inv, 1); this.fx.burst(p.x, p.y + 1, p.z, { n: 16, speed: 3, size: 0.35, life: 0.5, color: p.color, bright: 3 }); } }
  input(m) {
    const p = this.players.get(m.p); if (!p) return; const n = (v) => (Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);
    switch (m.t) {
      case 'i': { const i = p.input; i.mx = n(m.m?.[0]); i.mz = n(m.m?.[1]); i.ax = n(m.a?.[0]); i.az = n(m.a?.[1]); i.fire = !!m.f; break; }
      case 'b': if (this.state === 'lobby') break; if (m.b === 'dodge') p.dodge(); else if (m.b === 'ability') p.ability(); else if (m.b === 'swap') p.swap(); else if (m.b === 'act') this.act(p); break;
      case 'hero': if (this.state === 'lobby' && HEROES[m.hero]) { p.setHero(m.hero); p.reset(); this.seat(p); this.fx.burst(p.x, p.y + 1, p.z, { n: 18, speed: 3, size: 0.35, life: 0.6, color: p.color, bright: 3 }); this.hud.roster(this); } break;
      case 'start': if (this.state === 'lobby') this.start(); else if (this.state === 'over' && this.overT > 2) this.toLobby(); break;
      case 'boon': if (p.offer?.includes(m.k)) { p.boons[m.k] = (p.boons[m.k] || 0) + 1; p.calc(); if (m.k === 'vigor') p.heal(30, false); p.offer = null; p.offers--; this.offer(p); this.audio.play('take', p); this.fx.burst(p.x, p.y + 0.3, p.z, { n: 20, speed: 2, size: 0.3, life: 0.8, color: '#ffd76a', bright: 3, up: 1.6, grav: -2, radius: 0.8 }); } break;
      case 'buy': this.buy(p, m.w); break;
      case 'ready': if (this.state === 'rest') { p.ready = !p.ready; this.checkReady(); } break;
      default:
    }
  }
  offer(p) { if (p.offers > 0 && !p.offer) { const keys = Object.keys(BOONS).filter((k) => !(k === 'multi' && p.weapons.every((w) => !w || ['melee'].includes(WEAPONS[w].kind)))); p.offer = keys.sort(() => Math.random() - 0.5).slice(0, 3); } }
  price(id) { return Math.round((WEAPONS[id].cost * (1 + this.wave * 0.03)) / 5) * 5; }
  buy(p, id) {
    if (this.state !== 'rest' || p.state !== 'alive') return;
    if (id === 'potion') { if (p.gold < 30 || p.hp >= p.maxHp) return; p.gold -= 30; p.heal(p.maxHp * 0.6); this.audio.play('heal', p); return; }
    if (!WEAPONS[id] || p.weapons.includes(id) || p.gold < this.price(id)) return; p.gold -= this.price(id); const old = p.take(id); if (old) this.drop('weapon', p.x + rr(-1.5, 1.5), p.z + rr(-1.5, 1.5), { id: old }); this.audio.play('take', p); this.fx.ring(p.x, p.z, 2, TIER_COLOR[WEAPONS[id].tier], 0.5);
  }
  checkReady() { const l = [...this.players.values()].filter((p) => !p.away); if (l.length && l.every((p) => p.ready)) this.restT = Math.min(this.restT, 2.5); }

  // ---------- flow ----------
  start() {
    if (!this.count) return; this.clear(); this.wave = 0; this.state = 'rest'; this.restT = 7; for (const p of this.players.values()) { p.reset(); const a = p.slot * 0.785; p.place(Math.sin(a) * 4, Math.cos(a) * 4 + 3); p.poseName = null; } this.world.restock(); this.world.setMood(0); this.nextZone(); this.hud.mode('play'); this.banner('The Hunt Begins', 'Stay together. Watch your phone.', 4); this.audio.play('horn'); this.cine = 0; this.runT = 0; this.solo = this.count === 1 ? 1 : 0;
  }
  clear() { for (const e of this.enemies) e.release(); this.enemies.length = 0; for (const p of this.pickups) this.unpick(p); this.pickups.length = 0; this.combat.clear(); this.timers.length = 0; this.loops.length = 0; this.queue = []; this.boss = null; this.lastStand = false; }
  toLobby() { this.clear(); this.state = 'lobby'; for (const p of [...this.players.values()]) { if (p.away) { p.dispose(); this.players.delete(p.pid); continue; } p.reset(); this.seat(p); } this.world.setMood(0); this.hud.mode('lobby'); this.hud.roster(this); }
  nextZone() {
    const w = this.wave + 1; let z; if (isBossWave(w)) { const b = planWave(w, 1, () => 0.5).boss; z = ZONES.find((q) => q.id === BOSS_ZONE[b]); } else { const f = this.focus, l = ZONES.filter((q) => q.id !== 'camp' && q !== this.zone).sort((a, b) => Math.hypot(a.x - f.x, a.z - f.z) - Math.hypot(b.x - f.x, b.z - f.z)); z = pick(l.slice(0, 3)); } this.zone = z;
  }
  startWave() {
    this.wave++; this.state = 'play'; const n = Math.max(1, this.count), plan = planWave(this.wave, n), z = this.zone; this.hunting = false; this.waveT = 0; this.spawnT = 0; for (const p of this.players.values()) p.ready = false;
    plan.list.sort(() => Math.random() - 0.5); const el = new Set(); while (el.size < Math.min(plan.elites, plan.list.length)) el.add((Math.random() * plan.list.length) | 0);
    this.queue = plan.list.map((kind, i) => ({ kind, elite: el.has(i) && kind !== 'pumpkin', hunter: i % 3 === 0 })); this.total = this.queue.length + (plan.boss ? 1 : 0);
    if (plan.boss) { const q = this.world.nav.nearestFree(z.x, z.z + 2) || z; this.boss = this.spawn(plan.boss, q.x, q.z, {}); this.boss.yaw = 0; } else this.boss = null;
    this.world.setMood(plan.boss ? 2 : (this.wave - 1) % 5 < 2 ? 0 : 1); this.banner(plan.boss ? 'Boss Hunt' : 'Wave ' + this.wave, plan.boss ? `Something waits in ${z.name}` : `Monsters stir in ${z.name}`, 4); this.audio.play('horn'); this.net.raw({ t: 'all', m: { t: 'fx', k: 'wave' } });
  }
  spawn(kind, x, z, o = {}) { const e = new Enemy(this, kind, x, z, o); if (o.minion) this.total++; this.enemies.push(e); return e; }
  spawnNext() {
    const q = this.queue, nav = this.world.nav, live = [...this.players.values()].filter((p) => p.active); if (!live.length) return; const s = q.shift(); let at = null;
    for (let i = 0; i < 24 && !at; i++) {
      let x, z; if (s.hunter || this.hunting) { const p = pick(live), a = Math.random() * 6.28, d = rr(19, 27); x = p.x + Math.cos(a) * d; z = p.z + Math.sin(a) * d; } else { const a = Math.random() * 6.28, d = Math.sqrt(Math.random()) * this.zone.r * 0.85; x = this.zone.x + Math.cos(a) * d; z = this.zone.z + Math.sin(a) * d; }
      if (nav.free(x, z) && live.every((p) => Math.hypot(p.x - x, p.z - z) > 8)) at = { x, z };
    }
    if (!at) { s.hunter = true; q.push(s); return; } this.spawn(s.kind, at.x, at.z, { elite: s.elite, awake: s.hunter || this.hunting, zone: s.hunter ? null : this.zone });
  }
  /** A monster that is awake but gets nowhere is moved near the hunters, so a wave can always end. */
  unstick(dt) {
    this.stuckT = (this.stuckT || 0) - dt; if (this.stuckT > 0) return; this.stuckT = 1; const nav = this.world.nav, live = [...this.players.values()].filter((p) => p.active); if (!live.length) return;
    for (const e of this.enemies) {
      if (!e.alive || !e.awake || e.boss || e.rise > 0) { e.lost = 0; continue; }
      const moved = Math.hypot(e.x - (e.sx ?? 1e4), e.z - (e.sz ?? 1e4)); if (moved > 2.5 || e.dist < 7) { e.sx = e.x; e.sz = e.z; e.lost = 0; continue; } if ((e.lost = (e.lost || 0) + 1) < 7) continue;
      for (let i = 0; i < 20; i++) { const p = pick(live), a = Math.random() * 6.28, d = rr(15, 24), x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d; if (!nav.free(x, z)) continue; e.x = x; e.z = z; e.lost = 0; break; }
    }
  }
  endWave() {
    this.state = 'rest'; this.restT = REST; this.hunting = false; this.boss = null; this.audio.play('clear'); const boss = isBossWave(this.wave);
    for (const p of this.players.values()) { if (p.away) continue; if (p.state !== 'alive') { if (p.state === 'out') this.regroup(p); p.revive(0.6); } p.heal(p.maxHp * 0.3); p.offers += boss ? 2 : 1; this.offer(p); p.gold += 15 + this.wave * 3; p.ready = false; }
    this.world.restock(); this.nextZone(); this.banner(boss ? 'The Beast Is Slain' : 'Wave Cleared', 'Choose a boon on your phone, then ready up', 4.5); this.net.raw({ t: 'all', m: { t: 'fx', k: 'clear' } }); if (this.players.size) this.best = Math.max(+(localStorage.getItem('gw-best') || 0), this.wave), localStorage.setItem('gw-best', this.best);
  }
  onKill(e, by) {
    if (by) by.stats.kills++; const g = e.def.gold * (e.elite ? 4 : 1), n = Math.min(e.boss ? 16 : 5, Math.ceil(g / 2)); for (let i = 0; i < n; i++) this.drop('gold', e.x, e.z, { v: g / n, pop: e.boss ? 7 : 3.4 }); if (Math.random() < (e.boss ? 1 : e.elite ? 0.6 : 0.075)) this.drop('heart', e.x, e.z, { pop: 3 });
    if (e.boss) { for (let i = 0; i < Math.max(2, this.count); i++) this.drop('weapon', e.x, e.z, { id: this.rollWeapon(3), pop: 6 }); this.slow = 1.1; this.fx.shake(1); for (const q of this.enemies) if (q.alive && q !== e) q.damage(9999, { dot: true }); this.queue = []; } else if (e.elite && Math.random() < 0.65) this.drop('weapon', e.x, e.z, { id: this.rollWeapon(2), pop: 3 });
  }
  rollWeapon(luck) { const l = Object.keys(WEAPONS).filter((k) => WEAPONS[k].tier <= luck && WEAPONS[k].tier >= (luck > 1 ? luck - 1 : 1)); return pick(l); }
  onDown(p) {
    this.hud.toast(`${p.name} is down!`, '#ff6a5a'); if (this.count === 1 && this.solo > 0) { this.solo--; this.lastStand = true; this.banner('Last Stand', 'You will not get another', 2.4); this.after(2.2, () => { this.lastStand = false; if (p.state !== 'down') return; p.revive(0.6); this.fx.ring(p.x, p.z, 9, '#8affc0', 0.6); for (const e of this.enemies) { const dx = e.x - p.x, dz = e.z - p.z, d = Math.hypot(dx, dz); if (e.alive && d < 9) e.damage(40, { knock: 16, dx: dx / d, dz: dz / d, by: p }); } }); return; } this.checkOver();
  }
  checkOver() { if (this.lastStand) return; const l = [...this.players.values()].filter((p) => !p.away); if (!l.length || l.some((p) => p.state === 'alive')) return; this.gameOver(); }
  gameOver() { if (this.state === 'over') return; this.state = 'over'; this.overT = 0; this.slow = 1.6; this.audio.play('over'); this.world.setMood(2); this.hud.results(this); this.hud.mode('over'); this.net.raw({ t: 'all', m: { t: 'fx', k: 'over' } }); }

  // ---------- loot ----------
  drop(type, x, z, o = {}) {
    let obj; const y = this.world.height(x, z), W = o.id && WEAPONS[o.id];
    if (type === 'gold') { obj = new THREE.Mesh(A.props.coin.geo, this.coinM ??= new THREE.MeshStandardMaterial({ color: '#ffc83d', metalness: 0.85, roughness: 0.25, emissive: '#b86a00', emissiveIntensity: 0.55 })); obj.scale.setScalar(1.5); obj.rotation.x = 1.2; }
    else if (type === 'heart') { obj = new THREE.Mesh(this.heartG ??= heartGeo(), this.heartM ??= new THREE.MeshStandardMaterial({ color: '#ff3048', emissive: '#ff1030', emissiveIntensity: 1.3, roughness: 0.3 })); }
    else { obj = new THREE.Group(); const m = weaponMesh(MODEL[o.id]); m.scale.setScalar(1.25); m.rotation.z = 0.5; m.position.y = 0.2; const c = new THREE.Color(TIER_COLOR[W.tier]).multiplyScalar(W.tier); const b = new THREE.Mesh(this.beamG ??= new THREE.CylinderGeometry(0.32, 0.45, 7, 14, 1, true).translate(0, 3, 0), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { c: { value: c } }, vertexShader: 'varying vec2 v; varying vec3 n,e; void main(){ v=uv; vec4 p=modelViewMatrix*vec4(position,1.); n=normalize(normalMatrix*normal); e=normalize(-p.xyz); gl_Position=projectionMatrix*p; }', fragmentShader: 'varying vec2 v; varying vec3 n,e; uniform vec3 c; void main(){ float f=pow(abs(dot(n,e)),1.6); gl_FragColor=vec4(c*f*pow(1.-v.y,1.7)*.8,1.); }' })); obj.add(m, b); obj.userData.spin = m; }
    obj.position.set(x, y + 0.6, z); this.gfx.scene.add(obj); const a = Math.random() * 6.28, k = (o.pop || 0) * rr(0.5, 1); this.pickups.push({ type, x, z, y: y + 0.6, vx: Math.cos(a) * k, vz: Math.sin(a) * k, vy: o.pop ? rr(4, 7) : 0, obj, t: 0, v: o.v, id: o.id }); if (this.pickups.length > 130) { const i = this.pickups.findIndex((p) => p.type === 'gold'); if (i >= 0) { this.unpick(this.pickups[i]); this.pickups.splice(i, 1); } }
  }
  unpick(p) { p.obj.removeFromParent(); if (p.type === 'weapon') p.obj.children[1].material.dispose(); }
  updatePickups(dt) {
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i]; p.t += dt; const g = this.world.height(p.x, p.z) + (p.type === 'gold' ? 0.35 : 0.85); p.vy -= 20 * dt; p.y += p.vy * dt; if (p.y < g) { p.y = g; p.vy = Math.abs(p.vy) > 3 ? -p.vy * 0.35 : 0; p.vx *= 0.5; p.vz *= 0.5; } p.x += p.vx * dt; p.z += p.vz * dt; if (p.type !== 'gold') this.world.nav.resolve(p, 0.4);
      let best = null, bd = p.type === 'gold' ? (this.state === 'rest' ? 60 : 5.5) : 2.6; if (p.t > 0.5 && p.type !== 'weapon') { for (const q of this.players.values()) { if (!q.active || (p.type === 'heart' && q.hp >= q.maxHp)) continue; const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; best = q; } } }
      if (best) { const k = Math.min(1, dt * (7 + 26 / (bd + 0.5))); p.x += (best.x - p.x) * k; p.z += (best.z - p.z) * k; if (bd < 1) { if (p.type === 'gold') { for (const q of this.players.values()) if (!q.away) q.gold += p.v * q.m.gold; this.audio.play('coin', p); } else { best.heal(best.maxHp * 0.25); this.audio.play('heal', p); this.fx.burst(p.x, p.y, p.z, { n: 12, speed: 3, size: 0.25, life: 0.5, color: '#ff4a6a', bright: 3 }); } this.unpick(p); this.pickups.splice(i, 1); continue; } }
      if (p.type === 'weapon' && p.t > 90) { this.unpick(p); this.pickups.splice(i, 1); continue; }
      p.obj.position.set(p.x, p.y + (p.type === 'gold' ? 0 : Math.sin(p.t * 3) * 0.1), p.z); if (p.type === 'weapon') p.obj.userData.spin.rotation.y += dt * 1.6; else p.obj.rotation.y += dt * 3.4;
    }
  }
  /** What the action button would do for this hunter right now. */
  nearby(p) {
    if (p.state !== 'alive') return null; let b = null, bd = 2.5; for (const q of this.pickups) if (q.type === 'weapon' && q.t > 0.6) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; b = { k: 'weapon', q, label: `Take ${WEAPONS[q.id].name}`, x: q.x, z: q.z }; } }
    for (const c of this.world.chests) if (!c.open) { const d = Math.hypot(c.x - p.x, c.z - p.z); if (d < bd) { bd = d; b = { k: 'chest', q: c, label: 'Open chest', x: c.x, z: c.z }; } }
    for (const s of this.world.shrines) if (s.ready) { const d = Math.hypot(s.x - p.x, s.z - p.z) - 0.4; if (d < bd) { bd = d; b = { k: 'shrine', q: s, label: 'Heal everyone', x: s.x, z: s.z }; } } return b;
  }
  act(p) {
    const n = this.nearby(p); if (!n) return;
    if (n.k === 'weapon') { if (p.weapons.includes(n.q.id)) { p.gold += 40; this.audio.play('coin', p); this.fx.text(p.x, p.y + 2.5, p.z, '+40 gold', '#ffd23f', 1); } else { const old = p.take(n.q.id); if (old) this.drop('weapon', n.q.x, n.q.z, { id: old, pop: 1 }); this.audio.play('take', p); this.fx.ring(p.x, p.z, 2, TIER_COLOR[WEAPONS[n.q.id].tier], 0.5); } this.unpick(n.q); this.pickups.splice(this.pickups.indexOf(n.q), 1); }
    else if (n.k === 'chest') { n.q.open = true; this.audio.play('chest', p); this.fx.burst(n.x, this.world.height(n.x, n.z) + 0.8, n.z, { n: 30, speed: 5, size: 0.3, life: 0.8, color: '#ffd23f', bright: 4, up: 1.6, grav: 6 }); const luck = 1 + (Math.random() < 0.35 + this.wave * 0.05 ? 1 : 0) + (Math.random() < this.wave * 0.035 ? 1 : 0); this.after(0.25, () => { this.drop('weapon', n.x, n.z, { id: this.rollWeapon(luck), pop: 3 }); for (let i = 0; i < 6; i++) this.drop('gold', n.x, n.z, { v: 3 + this.wave * 0.5, pop: 4 }); if (Math.random() < 0.5) this.drop('heart', n.x, n.z, { pop: 3 }); }); }
    else { n.q.ready = false; this.audio.play('heal'); this.fx.ring(n.x, n.z, 11, '#4dffb8', 0.8); for (const q of this.players.values()) if (q.active) { q.heal(q.maxHp * 0.6); this.fx.burst(q.x, q.y + 0.3, q.z, { n: 18, speed: 2, size: 0.3, life: 0.9, color: '#5dffb8', bright: 3, up: 1.6, grav: -2, radius: 0.8 }); } }
  }

  /** Everyone has to fit on one screen, so the group can only stretch so far. */
  tether(p, ox, oz) {
    const X = 27, Z = 17; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, n = 0; for (const q of this.players.values()) if (q !== p && !q.away && (q.state === 'alive' || q.state === 'down')) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); z0 = Math.min(z0, q.z); z1 = Math.max(z1, q.z); n++; } if (!n) return; let held = false;
    if ((p.x > ox && p.x - x0 > X) || (p.x < ox && x1 - p.x > X)) { p.x = ox; held = true; } if ((p.z > oz && p.z - z0 > Z) || (p.z < oz && z1 - p.z > Z)) { p.z = oz; held = true; } if (!held) { p.pull = Math.max(0, (p.pull || 0) - 0.02); return; }
    p.pull = (p.pull || 0) + 0.016; if (p.pull > 0.8) { p.pull = 0; for (const q of this.players.values()) if (q !== p && q.active && q.input.idle > 2.5 && Math.hypot(q.x - p.x, q.z - p.z) > 14) { const f = this.world.nav.nearestFree(p.x + rr(-2, 2), p.z + rr(-2, 2)); if (f) { q.place(f.x, f.z); this.fx.burst(q.x, q.y + 1, q.z, { n: 20, speed: 3, size: 0.4, life: 0.6, color: q.color, bright: 3 }); } } }
  }
  bossIntro(e) { this.cine = 2.4; this.cineOn = e; this.banner(e.def.name, e.def.title, 3.2); this.fx.shake(0.5); this.hunting = true; for (const q of this.enemies) q.awake = true; }

  // ---------- frame ----------
  update(real) {
    let dt = real; if (this.slow > 0) { this.slow -= real; dt *= 0.3; } if (this.cine > 0) { this.cine -= real; for (const p of this.players.values()) p.inv = Math.max(p.inv, 0.3); } this.time += dt; this.overT = (this.overT || 0) + real;
    for (let i = this.timers.length - 1; i >= 0; i--) { const t = this.timers[i]; t.t -= dt; if (t.t <= 0) { this.timers.splice(i, 1); t.f(); } } for (let i = this.loops.length - 1; i >= 0; i--) { const l = this.loops[i]; if (l(dt)) this.loops.splice(this.loops.indexOf(l), 1); }
    const live = [...this.players.values()].filter((p) => p.active);
    if (this.state === 'rest') { this.restT -= dt; if (this.restT <= 0) this.startWave(); }
    if (this.state === 'play') {
      this.waveT += dt; this.runT += dt; let alive = 0; for (const e of this.enemies) if (e.alive) alive++; this.left = alive + this.queue.length; const near = live.some((p) => Math.hypot(p.x - this.zone.x, p.z - this.zone.z) < this.zone.r + 22);
      if (!this.hunting && ((this.waveT > 55 && !near) || this.waveT > 100 || (!this.queue.length && alive <= 4 && !this.boss && this.waveT > 14))) { this.hunting = true; if (this.left > 4) this.hud.toast('They have your scent!', '#ff9a5a'); }
      this.spawnT -= dt; const cap = this.gfx.q.crowd - (this.boss ? 14 : 0); if (this.queue.length && this.spawnT <= 0 && alive < cap) { this.spawnT = this.waveT < 3 ? 0.12 : 0.4; if (this.boss && !this.boss.awake && alive > 12) this.spawnT = 1; else this.spawnNext(); }
      if (!this.left && !this.enemies.some((e) => e.boss && !e.gone && e.t < 1.5)) this.endWave();
      this.flowT -= dt; if (this.flowT <= 0 && live.length) { this.flowT = 0.35; this.world.nav.flood(live); } this.unstick(dt);
    }
    for (const p of this.players.values()) {
      p.update(dt);
      if (p.state === 'down' && !p.away) { let h = null; for (const q of live) if (Math.hypot(q.x - p.x, q.z - p.z) < 2.7) h = q; if (h) { p.rev += dt / 2.6; if (Math.random() < dt * 20) this.fx.spawn(p.x + rr(-0.8, 0.8), p.y, p.z + rr(-0.8, 0.8), 0, 2, 0, { size: 0.3, life: 0.6, color: '#6dffb0', bright: 3 }); if (p.rev >= 1) { h.stats.revives++; p.revive(); } } else { p.rev = Math.max(0, p.rev - dt * 0.5); if (this.state === 'play') p.bleed -= dt; if (p.bleed <= 0) { p.state = 'out'; this.hud.toast(`${p.name} is out until the wave ends`, '#ff6a5a'); this.checkOver(); } } }
    }
    for (let i = this.enemies.length - 1; i >= 0; i--) { const e = this.enemies[i]; e.update(dt); if (e.gone) { e.release(); this.enemies.splice(i, 1); } }
    this.combat.update(dt); this.updatePickups(dt); this.camera(real); this.audio.focus = this.focus; this.audio.intensity += ((this.state === 'play' ? (this.boss?.awake ? 1 : Math.min(0.85, 0.35 + this.enemies.filter((e) => e.awake).length * 0.04)) : 0) - this.audio.intensity) * Math.min(1, real * 0.8);
    if (Math.random() < real * 26) this.fx.spawn(rr(-0.5, 0.5), 0.5, rr(-0.5, 0.5), rr(-0.3, 0.3), rr(2, 4), rr(-0.3, 0.3), { size: 0.9, end: 0.15, life: 0.8, color: '#ff7a22', bright: 3.2 }); if (Math.random() < real * 7) this.fx.spawn(rr(-0.6, 0.6), 1.2, rr(-0.6, 0.6), rr(-0.8, 0.8), rr(2, 4), rr(-0.8, 0.8), { size: 0.1, life: 2, color: '#ffa03a', bright: 7, type: 'spark', grav: -0.5 });
    const cam = this.gfx.camera, hurt = live.length ? Math.max(0, 1 - live.reduce((a, p) => a + p.hp / p.maxHp, 0) / live.length / 0.35) : 0; this.gfx.hurt += (Math.min(0.55, hurt * 0.55) - this.gfx.hurt) * Math.min(1, real * 4);
    this.heroList = [...this.players.values()].filter((p) => !p.away && p.state !== 'out').slice(0, 8); this.fx.update(dt, this.focus); this.world.update(dt, this.focus, cam, this.state === 'lobby' ? [] : this.heroList); this.sendT -= real; if (this.sendT <= 0) { this.sendT = 0.12; this.sendStates(); } this.hud.update(this, real);
  }
  camera(dt) {
    const c = this.gfx.camera, W = this.world, k = 1 - Math.exp(-dt * 4.2);
    if (this.state === 'lobby') { const t = this.time * 0.045 + 0.35, a = Math.sin(t) * 0.85, d = 15.5; this.focus.lerp(_v.set(0, 1.2, 0), k); c.position.set(Math.sin(a) * d, 4.6 + Math.sin(t * 1.7) * 0.7, Math.cos(a) * d); c.lookAt(0, 2.7, 0); this.setFov(42); this.camP = c.position.clone(); this.lobbyCam = true; return; }
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of this.players.values()) { if (p.away || p.state === 'out') continue; x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
    if (x0 < 1e8) { _v.set((x0 + x1) / 2, 0, (z0 + z1) / 2); let sp = Math.max((x1 - x0) / 1.7, z1 - z0); if (this.boss?.awake && this.boss.alive) { const d = Math.hypot(this.boss.x - _v.x, this.boss.z - _v.z); if (d < 26) { _v.x += (this.boss.x - _v.x) * 0.22; _v.z += (this.boss.z - _v.z) * 0.22; sp = Math.max(sp, 8); } } if (this.cine > 0 && this.cineOn) { _v.x = this.cineOn.x; _v.z = this.cineOn.z; sp = 0; } _v.y = W.height(_v.x, _v.z); this.want = (this.want || new THREE.Vector3()).copy(_v); this.wantD = 24.5 + sp * 1.02; }
    if (this.lobbyCam) { this.lobbyCam = false; this.focus.copy(this.want || _v); } if (this.want) this.focus.lerp(this.want, k); this.camD += ((this.wantD || 26) - this.camD) * k * 0.6; const P = 0.9, d = this.camD, s = this.fx.shakeV ** 2, t = this.time * 38; c.position.set(this.focus.x + Math.sin(t) * s * 0.7, this.focus.y + d * Math.sin(P) + Math.sin(t * 1.3) * s * 0.5, this.focus.z + d * Math.cos(P) + Math.cos(t * 1.1) * s * 0.5); c.lookAt(this.focus.x + Math.sin(t * 0.9) * s * 0.4, this.focus.y + 0.9, this.focus.z + 0.4); this.setFov(36);
    this.gfx.look.fogStart = d + 12;
  }
  setFov(f) { const c = this.gfx.camera; if (c.fov !== f) { c.fov = f; c.updateProjectionMatrix(); } c.updateMatrixWorld(); }
  sendStates() {
    for (const p of this.players.values()) {
      if (p.away) continue; const n = this.state === 'lobby' || this.state === 'over' ? null : this.nearby(p); p.near = n;
      const m = { t: 's', st: this.state, ps: p.state, name: p.name, c: p.color, hero: p.hero, hp: Math.ceil(p.hp), mh: Math.round(p.maxHp), sh: Math.round(p.shield), g: Math.floor(p.gold), w: p.weapons, cur: p.cur, ab: p.abCd > 0 ? +(p.abCd / (p.abMax || 1)).toFixed(2) : 0, dg: p.dodgeCd > 0 ? 1 : 0, act: n?.label || '', wave: this.wave, left: this.left || 0, rest: this.state === 'rest' ? Math.ceil(this.restT) : 0, zone: this.zone.name, offer: p.offer, offers: p.offers, boons: p.boons, rdy: p.ready ? 1 : 0, rev: p.state === 'down' ? +p.rev.toFixed(2) : 0, n: this.count };
      if (this.state === 'over') { m.stats = p.stats; m.again = this.overT > 2 ? 1 : 0; } if (p.pid >= 100) this.hud.keyboard(this, p, m); else this.net.state(p.pid, m);
    }
  }
}
const _v = new THREE.Vector3();
function heartGeo() { const s = new THREE.Shape(); s.moveTo(0, -0.42); s.bezierCurveTo(-0.62, 0.05, -0.42, 0.5, -0.17, 0.42); s.quadraticCurveTo(-0.03, 0.38, 0, 0.24); s.quadraticCurveTo(0.03, 0.38, 0.17, 0.42); s.bezierCurveTo(0.42, 0.5, 0.62, 0.05, 0, -0.42); const g = new THREE.ExtrudeGeometry(s, { depth: 0.14, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.07, bevelSegments: 2, curveSegments: 8 }); g.translate(0, 0, -0.07); return g; }
export const MODEL = { sword: 'sword_1handed', daggers: 'dagger', greataxe: 'axe_2handed', greatsword: 'sword_2handed_color', reaper: 'Skeleton_Blade', crossbow: 'crossbow_2handed', repeater: 'crossbow_1handed', scatter: 'Skeleton_Crossbow', axes: 'axe_1handed', bombs: 'smokebomb', firestaff: 'staff', froststaff: 'Skeleton_Staff', stormwand: 'wand', tome: 'spellbook_open' };
export { MONSTERS };
