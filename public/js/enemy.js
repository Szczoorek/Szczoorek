// Monsters: shared movement and hit reactions, a small brain per kind, and scripted bosses.
import * as THREE from 'three';
import { MONSTERS, hpScale, dmgScale } from './data.js';
import { makeView } from './creatures.js';

const angle = (d) => Math.atan2(Math.sin(d), Math.cos(d));
const pools = {};
const _s = { x: 0, z: 0 };
const TALL = { minion: 2.2, stalker: 2.3, warrior: 2.9, mage: 2.6, spider: 1.3, pumpkin: 1.7, wraith: 2.6, king: 5.6, brood: 4.6, lich: 5 };

export class Enemy {
  constructor(g, kind, x, z, { elite = false, awake = false, zone = null } = {}) {
    const d = MONSTERS[kind], n = Math.max(1, g.count); this.g = g; this.kind = kind; this.def = d; this.elite = elite; this.boss = !!d.boss; this.x = x; this.z = z; this.y = g.world.height(x, z);
    this.maxHp = this.hp = d.hp * hpScale(g.wave, n, d.boss) * (elite ? 3.2 : 1); this.dmg = d.dmg * dmgScale(g.wave, n) * (elite ? 1.35 : 1); this.r = d.r * (elite ? 1.35 : 1); this.reach = d.reach + (elite ? 0.6 : 0); this.sp = d.speed * (0.92 + Math.random() * 0.16) * (1 + Math.min(0.25, g.wave * 0.012)); this.tall = TALL[kind] * (elite ? 1.38 : 1);
    this.alive = true; this.awake = awake; this.zone = zone; this.yaw = Math.random() * 6.28; this.t0 = this.boss ? 0 : 0.45; this.rise = this.boss ? 0 : 1.3; this.cd = 0.5 + Math.random(); this.state = 'move'; this.t = 0; this.slowT = this.burnT = this.stun = 0; this.kx = this.kz = 0; this.think = Math.random() * 0.4; this.side = Math.random() < 0.5 ? 1 : -1; this.dir = { x: 0, z: 0 }; this.v = 0; this.hidden = false; this.lastHit = 9;
    const key = kind + (elite ? '+' : ''); this.view = (pools[key] ??= []).pop() || makeView(kind, elite); this.key = key; const u = this.view.u; u.uDis.value = 0; u.uFrost.value = 0; u.uFlash.value.w = 0; u.uRim.value.set(elite ? '#ff7a1a' : kind === 'wraith' ? '#3f8dff' : '#6d86d6').multiplyScalar(elite ? 2.2 : kind === 'wraith' ? 1.5 : 0.4); this.view.mesh && (this.view.dead = 0, this.view.drop = 0);
    this.view.root.visible = true; g.gfx.scene.add(this.view.root); this.view.root.traverse((o) => { if (o.isMesh) o.castShadow = true; }); this.view.spawn(); this.sync(0);
    if (this.boss) { this.script = SCRIPTS[kind](this, g); this.wait = 0.5; this.mode = 'hold'; this.phase = 1; }
    if (!this.boss) { g.fx.burst(x, this.y + 0.1, z, { n: 14, speed: 3.4, size: 0.2, life: 0.8, color: '#3a2c20', alpha: 1, type: 'chunk', grav: 13, up: 1.3, radius: 0.7 }); g.fx.burst(x, this.y, z, { n: 5, speed: 1.6, size: 0.9, end: 2, life: 0.9, color: '#4a4038', alpha: 0.45, type: 'smoke', radius: 0.6 }); }
  }
  block(dx, dz) { return this.kind === 'warrior' && this.state === 'move' && this.stun <= 0 && dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw) < -0.35; }
  damage(n, o = {}) {
    if (!this.alive) return; this.hp -= n; this.lastHit = 0; if (!this.awake) this.wake(); const f = this.view.u.uFlash.value; if (!o.dot) f.set(1.5, 1.35, 1.1, 1);
    if (o.knock) { const k = o.knock * (this.boss ? 0 : this.def.heavy ? 0.35 : 1) * (this.elite ? 0.5 : 1); this.kx += o.dx * k; this.kz += o.dz * k; if (k > 2.5 && !o.blocked && this.state === 'move') { this.view.hit(); this.stun = Math.max(this.stun, 0.12); } }
    if (this.hp <= 0) this.die(o.by);
  }
  ignite(d, by) { this.burnT = 3; this.burnD = Math.max(this.burnD || 0, d); this.burnBy = by; }
  wake() { this.awake = true; for (const e of this.g.enemies) if (!e.awake && !e.boss && Math.hypot(e.x - this.x, e.z - this.z) < 11) e.awake = true; }
  die(by) {
    this.alive = false; this.t = 0; this.tele && (this.tele.t = this.tele.d); this.view.die(); this.view.root.traverse((o) => { if (o.isMesh) o.castShadow = false; }); const g = this.g; g.audio.play(this.boss ? 'bossDie' : this.kind === 'spider' ? 'squish' : this.kind === 'wraith' ? 'wail' : 'bones', this); g.onKill(this, by);
    g.fx.burst(this.x, this.y + this.tall * 0.4, this.z, { n: this.boss ? 60 : 10, speed: this.boss ? 12 : 5, size: this.boss ? 0.3 : 0.2, life: 0.8, color: this.kind === 'spider' || this.kind === 'brood' ? '#6a9a1a' : this.kind === 'pumpkin' ? '#d8641a' : this.kind === 'wraith' ? '#4aa8ff' : '#d8cdb4', alpha: this.kind === 'wraith' ? 0 : 1, bright: this.kind === 'wraith' ? 3 : 1, type: 'chunk', grav: 14, up: 1 });
  }
  release() { this.view.root.removeFromParent(); if (!this.boss) pools[this.key].push(this.view); }

  nearest() { let b = null, bd = 1e9; for (const p of this.g.players.values()) { if (!p.active) continue; const d = Math.hypot(p.x - this.x, p.z - this.z); if (d < bd) { bd = d; b = p; } } this.target = b; this.dist = bd; return b; }
  face(p, dt, k = 9) { this.yaw += angle(Math.atan2(p.x - this.x, p.z - this.z) - this.yaw) * Math.min(1, dt * k); }
  strike(range, arc, dmg, knock) { for (const p of this.g.players.values()) { if (!p.active) continue; const dx = p.x - this.x, dz = p.z - this.z, d = Math.hypot(dx, dz); if (d < range + 0.5 && (d < 1 || Math.abs(angle(Math.atan2(dx, dz) - this.yaw)) < arc / 2)) p.hurt(dmg, this); } void knock; }

  update(dt) {
    const g = this.g, u = this.view.u; this.lastHit += dt; u.uFlash.value.w = Math.max(0, u.uFlash.value.w - dt * 7);
    if (!this.alive) { this.t += dt; const h = this.boss ? 1.6 : 0.45, L = this.boss ? 2.2 : 0.9; u.uDis.value = Math.max(0, Math.min(1, (this.t - h) / L)); this.x += this.kx * dt; this.z += this.kz * dt; this.kx *= 0.9; this.kz *= 0.9; if (this.t > h + L) this.gone = true; this.sync(dt); return; }
    this.t0 -= dt; this.rise -= dt; if (this.rise > 0) { this.sync(dt); return; }
    if (this.burnT > 0) { this.burnT -= dt; this.burnTick = (this.burnTick || 0) - dt; if (this.burnTick <= 0) { this.burnTick = 0.5; const d = this.burnD * 0.5 * (this.burnBy?.m.dmg || 1); if (this.burnBy) this.burnBy.stats.dmg += Math.min(d, this.hp); this.damage(d, { dot: true, by: this.burnBy }); g.fx.text(this.x, this.y + this.tall, this.z, Math.max(1, Math.round(d)), '#ff9a4a', 0.7); if (!this.alive) return; } if (Math.random() < dt * 16) g.fx.spawn(this.x + (Math.random() - 0.5) * this.r * 1.6, this.y + 0.3 + Math.random() * this.tall * 0.6, this.z + (Math.random() - 0.5) * this.r * 1.6, 0, 2.2, 0, { size: 0.42, end: 0.1, life: 0.4, color: '#ff6a18', bright: 4 }); } else this.burnD = 0;
    this.slowT -= dt; u.uFrost.value += ((this.slowT > 0 ? 1 : 0) - u.uFrost.value) * Math.min(1, dt * 8); const slow = this.slowT > 0 ? (this.boss ? 0.8 : 0.5) : 1; this.stun -= dt; this.cd -= dt * slow;
    let mx = 0, mz = 0; this.think -= dt; if (this.think <= 0 || !this.target?.active) { this.think = 0.3; this.nearest(); }
    const p = this.target; if (p) this.dist = Math.hypot(p.x - this.x, p.z - this.z);
    if (this.stun <= 0 && p) {
      if (this.boss) { const m = this.bossMove(dt, p); mx = m.x; mz = m.z; }
      else if (!this.awake) { if (this.dist < 19 || g.hunting) this.wake(); else { this.wt = (this.wt || 0) - dt; if (this.wt <= 0) { this.wt = 2 + Math.random() * 3; this.wa = Math.random() < 0.5 ? null : Math.random() * 6.28; } if (this.wa != null) { mx = Math.sin(this.wa) * 1.1; mz = Math.cos(this.wa) * 1.1; if (this.zone && Math.hypot(this.x + mx - this.zone.x, this.z + mz - this.zone.z) > this.zone.r * 0.8) this.wa = Math.atan2(this.zone.x - this.x, this.zone.z - this.z); this.yaw += angle(this.wa - this.yaw) * Math.min(1, dt * 4); } } }
      else { const m = this.brain(dt, p, slow); mx = m.x; mz = m.z; }
    }
    // Keep monsters from stacking on one another.
    if (!this.boss) for (const e of g.enemies) { if (e === this || !e.alive) continue; const dx = this.x - e.x, dz = this.z - e.z, R = this.r + e.r + 0.15, d2 = dx * dx + dz * dz; if (d2 < R * R && d2 > 1e-5) { const d = Math.sqrt(d2), k = ((R - d) / R) * 9; mx += (dx / d) * k; mz += (dz / d) * k; } }
    const kd = Math.exp(-dt * 7); this.kx *= kd; this.kz *= kd; const ox = this.x, oz = this.z; this.x += (mx * slow + this.kx) * dt; this.z += (mz * slow + this.kz) * dt; this.v = Math.hypot(mx, mz) * slow; const nv = g.world.nav;
    if (this.def.ghost || (this.boss && this.mode === 'leap')) { this.x = Math.max(-122, Math.min(122, this.x)); this.z = Math.max(-122, Math.min(122, this.z)); } else { nv.resolve(this, Math.min(this.r, 0.9)); if (nv.wet(this.x, this.z) && !nv.wet(ox, oz)) { this.x = ox; this.z = oz; } }
    this.sync(dt);
  }
  sync(dt) {
    const r = this.view.root; this.y = this.g.world.height(this.x, this.z); r.position.set(this.x, this.y + (this.lift || 0), this.z); r.rotation.y = this.yaw; const c = this.g.focus, off = Math.abs(this.x - c.x) > 34 || Math.abs(this.z - c.z) > 30;
    if (off && this.alive && this.rise <= 0) { this.skip = (this.skip || 0) + dt; if (this.skip < 0.2) return; dt = this.skip; this.skip = 0; } // offscreen: animate rarely
    if (this.alive && this.rise <= 0 && dt) this.view.move(this.state === 'move' && this.stun <= 0 ? this.v : 0); this.view.update(this.stun > 0 && !this.boss ? dt * 0.15 : dt);
  }
  /** Walks to a point around obstacles. */
  toward(x, z, sp) {
    this.nv = (this.nv || 0) - 1; if (this.nv <= 0) { this.nv = 8 + ((Math.random() * 5) | 0); const d = Math.hypot(x - this.x, z - this.z); this.los = this.def.ghost || d < 1.5 || (d < 26 && this.g.world.nav.sight(this.x, this.z, x, z)); if (!this.los) this.flow = this.g.world.nav.steer(this.x, this.z, this.flow || { x: 0, z: 0 }) || null; }
    let dx, dz; if (this.los || !this.flow) { dx = x - this.x; dz = z - this.z; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d; } else { dx = this.flow.x; dz = this.flow.z; }
    this.dir.x += (dx - this.dir.x) * 0.16; this.dir.z += (dz - this.dir.z) * 0.16; const l = Math.hypot(this.dir.x, this.dir.z) || 1; _s.x = (this.dir.x / l) * sp; _s.z = (this.dir.z / l) * sp; return _s;
  }
  brain(dt, p) {
    const g = this.g, k = this.kind, still = STILL; this.t += dt; const clear = this.def.ghost || g.world.nav.sight(this.x, this.z, p.x, p.z);
    if (this.state === 'wind') {
      this.face(p, dt, k === 'warrior' ? 2.5 : 5); if (k === 'pumpkin') { this.view.u.uFlash.value.set(1.8, 0.7, 0.1, 0.5 + 0.5 * Math.sin(this.t * 40)); if (this.t < this.def.wind * 0.6) return this.toward(p.x, p.z, this.sp * 0.7); }
      if (this.t < this.def.wind) return still; this.state = 'after'; this.t = 0; this.cd = this.def.cd * (0.8 + Math.random() * 0.5);
      if (k === 'mage') { const n = this.elite ? 5 : 1; for (let i = 0; i < n; i++) { const a = this.yaw + (i - (n - 1) / 2) * 0.22; g.combat.shoot({ kind: 'hex', from: this, x: this.x + Math.sin(a), y: this.y + 1.3, z: this.z + Math.cos(a), vx: Math.sin(a) * 10.5, vz: Math.cos(a) * 10.5, dmg: this.dmg, life: 2.4, r: 0.35 }); } g.audio.play('hex', this); return still; }
      if (k === 'pumpkin') { this.hp = 0; g.combat.blast(this.x, this.z, 3.4 * (this.elite ? 1.4 : 1), this.dmg, { from: this, hurtsPlayers: this.dmg, color: '#ff8a1e' }); for (const e of g.enemies) if (e !== this && e.alive && !e.boss && Math.hypot(e.x - this.x, e.z - this.z) < 3.6) e.damage(30, { knock: 10, dx: (e.x - this.x) / 3, dz: (e.z - this.z) / 3 }); if (this.alive) this.die(null); this.t = 0.45; return still; }
      if (k === 'spider' || k === 'stalker') { this.kx += Math.sin(this.yaw) * (k === 'spider' ? 13 : 15); this.kz += Math.cos(this.yaw) * (k === 'spider' ? 13 : 15); this.lash = 0.24; } else this.strike(this.reach, k === 'warrior' ? 1.7 : 1.9, this.dmg);
      g.audio.play(k === 'spider' ? 'bite' : 'swing', this); if (k !== 'spider') g.fx.slash(this.x, this.y + 1.1, this.z, this.yaw, this.reach + 0.3, 1.9, k === 'wraith' ? '#5ab8ff' : '#d8c8b0', 0.2, Math.random() < 0.5); if (k === 'warrior') { g.fx.burst(this.x + Math.sin(this.yaw) * 1.8, this.y + 0.1, this.z + Math.cos(this.yaw) * 1.8, { n: 8, speed: 4, size: 0.5, end: 1.6, life: 0.5, color: '#5a4c3e', alpha: 0.5, type: 'smoke', drag: 3 }); g.fx.shake(0.12); }
      return still;
    }
    if (this.state === 'after') { if (this.lash > 0) { this.lash -= dt; for (const q of g.players.values()) if (q.active && Math.hypot(q.x - this.x, q.z - this.z) < this.r + 1.15) { if (q.hurt(this.dmg, this)) this.lash = 0; } } if (this.t > (k === 'mage' ? 0.5 : 0.38)) { this.state = 'move'; } return still; }
    const lunge = k === 'spider' ? 4.6 : k === 'stalker' ? 4.8 : 0, range = lunge || (k === 'mage' ? 14 : k === 'pumpkin' ? 2.6 : this.reach);
    if (this.cd <= 0 && this.dist < range + 0.3 && clear) { this.state = 'wind'; this.t = 0; this.v = 0; this.view.attack(this.def.wind); this.face(p, 1, 9); if (k === 'pumpkin') { this.tele = g.fx.telegraph(this.x, this.z, 3.4 * (this.elite ? 1.4 : 1), this.def.wind); g.audio.play('fuse', this); } else if (k === 'warrior') g.fx.telegraph(this.x, this.z, this.reach + 0.4, this.def.wind, { arc: 1.7, yaw: this.yaw }); else if (k === 'mage') g.fx.spawn(this.x, this.y + 2, this.z, 0, 0, 0, { size: 1.6, end: 0.1, life: 0.6, color: '#c040ff', bright: 2.5 }); return still; }
    this.face(this.los || this.dist < 5 ? p : { x: this.x + this.dir.x, z: this.z + this.dir.z }, dt);
    if (k === 'mage') { if (this.dist < 7 && clear) { const a = Math.atan2(this.x - p.x, this.z - p.z) + this.side * 0.6; return { x: Math.sin(a) * this.sp, z: Math.cos(a) * this.sp }; } if (this.dist < 12 && clear) { const a = Math.atan2(this.x - p.x, this.z - p.z) + this.side * 1.57; return { x: Math.sin(a) * this.sp * 0.5, z: Math.cos(a) * this.sp * 0.5 }; } return this.toward(p.x, p.z, this.sp); }
    if (this.dist < this.reach * 0.75) return still;
    if ((k === 'stalker' || k === 'spider') && this.dist > 3 && this.dist < 13 && this.los) { const a = Math.atan2(p.x - this.x, p.z - this.z) + this.side * (this.cd > 0 ? 0.95 : 0.35) * Math.min(1, (this.dist - 2) / 6); _s.x = Math.sin(a) * this.sp; _s.z = Math.cos(a) * this.sp; if (Math.random() < dt * 0.35) this.side *= -1; this.dir.x = _s.x / this.sp; this.dir.z = _s.z / this.sp; return _s; }
    return this.toward(p.x, p.z, this.sp * (this.dist > 30 ? 1.7 : 1)); // catch up when far behind
  }

  // ---------- bosses: scripts are generators that yield how long to wait ----------
  bossMove(dt, p) {
    if (!this.awake) { if (this.dist < 24 || this.g.hunting) { this.awake = true; this.g.bossIntro(this); this.wait = 2.4; this.view.loop?.(this.kind === 'king' ? 'Taunt_Longer' : 'Spellcasting', 2.4); this.g.audio.play('bossRoar', this); } return STILL; }
    if (this.phase === 1 && this.hp < this.maxHp * 0.5) { this.phase = 2; this.view.u.uGlow.value.set('#ff2a1a').multiplyScalar(7); this.view.u.uRim.value.set('#ff3a1a').multiplyScalar(1.4); this.g.audio.play('bossRoar', this); this.g.fx.ring(this.x, this.z, 12, '#ff4a2a', 0.8); this.g.fx.shake(0.7); this.g.banner(this.def.name + ' is enraged', '', 1.8); }
    this.wait -= dt * (this.phase === 2 ? 1.22 : 1); let guard = 0; while (this.wait <= 0 && guard++ < 20) { const s = this.script.next(); this.wait += s.value ?? 0.5; }
    this.state = this.mode === 'chase' ? 'move' : this.mode; if (this.mode === 'leap' && this.jump) { const j = this.jump; j.t += dt; const k = Math.min(1, j.t / j.d); this.lift = Math.sin(k * Math.PI) * j.h; const o = STILL2; o.x = (j.x - j.x0) / j.d; o.z = (j.z - j.z0) / j.d; if (k >= 1) { this.lift = 0; this.jump = null; this.mode = 'hold'; return STILL; } return o; }
    if (this.mode === 'chase') { this.face(p, dt, 5); return this.dist > this.reach * 0.55 ? this.toward(p.x, p.z, this.sp * (this.phase === 2 ? 1.3 : 1)) : STILL; } if (this.mode === 'aim') this.face(p, dt, 3); if (this.mode === 'spin') return this.toward(p.x, p.z, this.sp * 1.5); return STILL;
  }
  summon(kind, n, r = 5) { for (let i = 0; i < n; i++) { if (this.g.enemies.length > this.g.gfx.q.crowd + 8) return; const a = Math.random() * 6.28, q = this.g.world.nav.nearestFree(this.x + Math.cos(a) * r, this.z + Math.sin(a) * r); if (q) this.g.spawn(kind, q.x, q.z, { awake: true, minion: true }); } }
  leap(x, z, d, h) { this.mode = 'leap'; this.jump = { x0: this.x, z0: this.z, x, z, t: 0, d, h }; }
}
const STILL = Object.freeze({ x: 0, z: 0 }), STILL2 = { x: 0, z: 0 };
const pick = (a) => a[(Math.random() * a.length) | 0];

const SCRIPTS = {
  *king(e, g) {
    let last = '';
    for (;;) {
      e.mode = 'chase'; for (let i = 0; i < 24 && e.dist > e.reach; i++) yield 0.12; yield 0.25; if (!e.target) { yield 0.5; continue; }
      let a = pick(e.dist > 8 ? ['slam', 'slam', 'summon'] : ['cleave', 'cleave', 'slam', 'spin', 'summon']); if (a === last && a !== 'cleave') a = 'cleave'; last = a;
      if (a === 'cleave') for (let i = 0; i < (e.phase === 2 ? 3 : 2); i++) { e.face(e.target, 1, 9); e.mode = 'hold'; const w = i ? 0.62 : 0.85, yaw = e.yaw; g.fx.telegraph(e.x, e.z, 6.4, w, { arc: 2.2, yaw }); e.view.attack(w, i % 2 ? '2H_Melee_Attack_Slice' : '2H_Melee_Attack_Chop'); yield w; e.yaw = yaw; e.strike(6.2, 2.2, e.dmg); g.fx.slash(e.x, e.y + 1.4, e.z, yaw, 6.8, 2.5, '#ffb84a', 0.3, i % 2 === 0); g.audio.play('swingHeavy', e); g.fx.shake(0.35); g.fx.burst(e.x + Math.sin(yaw) * 4, e.y + 0.2, e.z + Math.cos(yaw) * 4, { n: 14, speed: 6, size: 0.7, end: 1.7, life: 0.6, color: '#5a4c3e', alpha: 0.55, type: 'smoke', drag: 3 }); yield 0.45; }
      else if (a === 'slam') { const t = e.target, x = t.x, z = t.z, d = 0.95; g.fx.telegraph(x, z, 5.6, d); e.view.attack(d, '1H_Melee_Attack_Jump_Chop'); e.leap(x, z, d, 7); yield d + 0.02; g.combat.blast(e.x, e.z, 5.4, e.dmg * 1.15, { from: e, hurtsPlayers: e.dmg * 1.15, color: '#ffb84a' }); g.fx.shake(0.9); if (e.phase === 2) for (let i = 0; i < 12; i++) { const q = (i / 12) * 6.283; g.combat.shoot({ kind: 'hex', from: e, x: e.x + Math.sin(q) * 2, y: e.y + 1.1, z: e.z + Math.cos(q) * 2, vx: Math.sin(q) * 9, vz: Math.cos(q) * 9, dmg: e.dmg * 0.5, life: 1.8, r: 0.35 }); } yield 1.0; }
      else if (a === 'spin') { e.mode = 'aim'; g.fx.telegraph(e.x, e.z, 5.2, 0.8); e.view.attack(0.8, '2H_Melee_Attack_Slice'); yield 0.8; e.mode = 'spin'; e.view.loop('2H_Melee_Attack_Spinning', 2.6, 1.2); for (let i = 0; i < 12; i++) { g.fx.slash(e.x, e.y + 1.4, e.z, Math.random() * 6, 5, 5.4, '#ffb84a', 0.25); e.strike(4.8, 7, e.dmg * 0.55); g.audio.play('swingHeavy', e); yield 0.21; } e.mode = 'hold'; yield 1.1; }
      else { e.mode = 'hold'; e.view.loop('Taunt', 1.0); g.audio.play('bossRoar', e); g.fx.ring(e.x, e.z, 7, '#ffd070', 0.7); yield 0.7; e.summon('minion', 3 + e.phase, 5); if (e.phase === 2) e.summon('warrior', 1, 5); yield 0.7; }
      e.mode = 'chase'; yield e.phase === 2 ? 0.5 : 1.0;
    }
  },
  *brood(e, g) {
    for (;;) {
      e.mode = 'chase'; for (let i = 0; i < 16 && e.dist > e.reach; i++) yield 0.12; yield 0.3; if (!e.target) { yield 0.5; continue; }
      const a = pick(e.dist > 7 ? ['pounce', 'spit', 'spit', 'brood'] : ['bite', 'bite', 'pounce', 'spit', 'brood']);
      if (a === 'bite') { e.face(e.target, 1, 9); e.mode = 'hold'; const yaw = e.yaw; g.fx.telegraph(e.x, e.z, 6.2, 0.7, { arc: 1.5, yaw }); e.view.attack(0.7); yield 0.7; e.strike(6, 1.5, e.dmg); g.audio.play('bite', e); g.fx.shake(0.3); yield 0.5; }
      else if (a === 'pounce') for (let i = 0; i < e.phase; i++) { const t = e.target || e, d = 0.85, x = t.x, z = t.z; g.fx.telegraph(x, z, 5, d); e.view.attack(d); e.leap(x, z, d, 6); yield d + 0.02; g.combat.blast(e.x, e.z, 4.8, e.dmg, { from: e, hurtsPlayers: e.dmg, color: '#9ad83a' }); yield 0.55; }
      else if (a === 'spit') for (let r = 0; r < 2 + e.phase; r++) { e.mode = 'aim'; e.view.attack(0.4); yield 0.4; if (e.target) e.face(e.target, 1, 9); for (let i = -3; i <= 3; i++) { const q = e.yaw + i * 0.2 + (r % 2 ? 0.1 : 0); g.combat.shoot({ kind: 'venom', from: e, x: e.x + Math.sin(q) * 2.4, y: e.y + 1.8, z: e.z + Math.cos(q) * 2.4, vx: Math.sin(q) * 13, vz: Math.cos(q) * 13, dmg: e.dmg * 0.5, life: 1.9, r: 0.4, slow: 1.3 }); } g.audio.play('spit', e); yield 0.35; }
      else { e.mode = 'hold'; e.view.loop('', 1.1); g.audio.play('bossRoar', e); yield 1.0; e.summon('spider', 4 + e.phase * 2, 4.5); yield 0.5; }
      e.mode = 'chase'; yield e.phase === 2 ? 0.5 : 0.9;
    }
  },
  *lich(e, g) {
    e.lift = 0.6;
    for (;;) {
      e.mode = 'aim'; yield 0.6; if (!e.target) { yield 0.5; continue; } const a = pick(['ring', 'meteors', 'meteors', 'blink', 'summon', 'beam']);
      if (a === 'ring') for (let r = 0; r < 2 + e.phase; r++) { e.view.attack(0.45, 'Spellcast_Raise'); yield 0.45; const n = 18; for (let i = 0; i < n; i++) { const q = ((i + (r % 2) * 0.5) / n) * 6.283; g.combat.shoot({ kind: 'soul', from: e, x: e.x + Math.sin(q) * 1.6, y: e.y + 1.4, z: e.z + Math.cos(q) * 1.6, vx: Math.sin(q) * 8.5, vz: Math.cos(q) * 8.5, dmg: e.dmg * 0.6, life: 3, r: 0.35 }); } g.audio.play('hex', e); yield 0.3; }
      else if (a === 'meteors') { e.view.loop('Spellcasting', 2.4); for (let w = 0; w < 3 + e.phase; w++) { for (const p of g.players.values()) { if (!p.active) continue; for (let i = 0; i < 2; i++) { const x = p.x + p.vx * 0.5 + (i ? (Math.random() - 0.5) * 9 : 0), z = p.z + p.vz * 0.5 + (i ? (Math.random() - 0.5) * 9 : 0); g.fx.telegraph(x, z, 2.9, 0.95, { color: '#1effa0' }); g.after(0.95, () => { g.fx.lightning(x, g.world.height(x, z) + 16, z, x, g.world.height(x, z), z, '#5affc8', 0.9, 0.3); g.combat.blast(x, z, 2.8, e.dmg, { from: e, hurtsPlayers: e.dmg, color: '#3dffc0' }); }); } } yield 0.62; } yield 0.6; }
      else if (a === 'beam') { e.face(e.target, 1, 9); e.mode = 'hold'; const yaw = e.yaw, L = 22, cx = e.x + Math.sin(yaw) * L / 2, cz = e.z + Math.cos(yaw) * L / 2; g.fx.telegraph(cx, cz, L / 2, 0.9, { line: true, yaw, asp: 0.16, color: '#1effa0' }); e.view.attack(0.9, 'Spellcast_Shoot'); yield 0.9; const x1 = e.x + Math.sin(yaw) * L, z1 = e.z + Math.cos(yaw) * L; for (let i = 0; i < 4; i++) g.fx.lightning(e.x, e.y + 2, e.z, x1, e.y + 1, z1, '#5affc8', 1.6, 0.4); g.audio.play('zap', e); g.fx.shake(0.4); for (const p of g.players.values()) { const dx = p.x - e.x, dz = p.z - e.z, t = dx * Math.sin(yaw) + dz * Math.cos(yaw); if (t > 0 && t < L && Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw)) < 1.9) p.hurt(e.dmg * 1.3, e); } yield 0.7; }
      else if (a === 'blink') { g.fx.burst(e.x, e.y + 2, e.z, { n: 30, speed: 6, size: 0.5, life: 0.6, color: '#3dffc0', bright: 3 }); const t = e.target, q = Math.random() * 6.28, n = g.world.nav.nearestFree(t.x + Math.cos(q) * 9, t.z + Math.sin(q) * 9); if (n) { e.x = n.x; e.z = n.z; } g.audio.play('blink', e); g.fx.burst(e.x, e.y + 2, e.z, { n: 30, speed: 6, size: 0.5, life: 0.6, color: '#3dffc0', bright: 3 }); yield 0.35; }
      else { e.mode = 'hold'; e.view.loop('Spellcast_Summon', 1.8, 1.8); g.audio.play('bossRoar', e); yield 1.2; e.summon(pick(['minion', 'stalker']), 4, 5); e.summon(e.phase === 2 ? 'wraith' : 'mage', 2, 6); yield 0.5; }
      e.lift = 0.6; e.mode = 'chase'; yield e.dist > 13 ? 1.4 : 0.3;
    }
  },
};
