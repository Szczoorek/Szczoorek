// A hunter: movement, dodge, weapon handling, abilities, being downed and revived.
import * as THREE from 'three';
import { Rig } from './assets.js';
import { HEROES, WEAPONS, COLORS } from './data.js';

const GEAR = {
  sword: { hold: [{ model: 'sword_1handed', hand: 'r' }, { model: 'shield_badge_color', hand: 'l' }], idle: 'Idle', swing: ['1H_Melee_Attack_Slice_Diagonal', '1H_Melee_Attack_Slice_Horizontal', '1H_Melee_Attack_Chop'] },
  daggers: { hold: [{ model: 'dagger', hand: 'r' }, { model: 'dagger', hand: 'l' }], idle: 'Unarmed_Idle', swing: ['Dualwield_Melee_Attack_Slice', 'Dualwield_Melee_Attack_Stab'] },
  greataxe: { hold: [{ model: 'axe_2handed', hand: 'r' }], idle: '2H_Melee_Idle', swing: ['2H_Melee_Attack_Slice', '2H_Melee_Attack_Chop'] },
  greatsword: { hold: [{ model: 'sword_2handed_color', hand: 'r' }], idle: '2H_Melee_Idle', swing: ['2H_Melee_Attack_Slice', '2H_Melee_Attack_Slice', '2H_Melee_Attack_Chop'] },
  reaper: { hold: [{ model: 'Skeleton_Blade', hand: 'r', scale: 1.25 }], idle: 'Idle', swing: ['1H_Melee_Attack_Slice_Diagonal', '1H_Melee_Attack_Slice_Horizontal'] },
  crossbow: { hold: [{ model: 'crossbow_2handed', hand: 'r' }], idle: '2H_Ranged_Aiming', swing: ['2H_Ranged_Shoot'] },
  repeater: { hold: [{ model: 'crossbow_1handed', hand: 'r' }], idle: '1H_Ranged_Aiming', swing: ['1H_Ranged_Shoot'] },
  scatter: { hold: [{ model: 'Skeleton_Crossbow', hand: 'r' }], idle: '2H_Ranged_Aiming', swing: ['2H_Ranged_Shoot'] },
  axes: { hold: [{ model: 'axe_1handed', hand: 'r' }], idle: 'Idle', swing: ['Throw'] },
  bombs: { hold: [{ model: 'smokebomb', hand: 'r' }], idle: 'Idle', swing: ['Throw'] },
  firestaff: { hold: [{ model: 'staff', hand: 'r' }], idle: 'Idle', swing: ['Spellcast_Shoot'] },
  froststaff: { hold: [{ model: 'Skeleton_Staff', hand: 'r' }], idle: 'Idle', swing: ['Spellcast_Shoot'] },
  stormwand: { hold: [{ model: 'wand', hand: 'r' }], idle: 'Idle', swing: ['Spellcast_Shoot'] },
  tome: { hold: [{ model: 'spellbook_open', hand: 'l' }], idle: 'Idle', swing: ['Spellcast_Shoot'] },
};
const angle = (d) => Math.atan2(Math.sin(d), Math.cos(d));

export class Player {
  constructor(game, pid, name, hero, slot) {
    this.g = game; this.pid = pid; this.name = name; this.slot = slot; this.color = COLORS[slot % COLORS.length];
    this.input = { mx: 0, mz: 0, ax: 0, az: 0, fire: false, idle: 0 }; this.x = this.z = this.y = 0; this.yaw = Math.PI; this.away = false;
    this.ring = game.fx.decal(3, 0, 0, 1.05, this.color, 1, { hold: true, bright: 1.5 });
    this.setHero(hero); this.reset();
  }
  setHero(h) {
    this.hero = HEROES[h] ? h : 'knight'; this.def = HEROES[this.hero]; this.rig?.root.removeFromParent(); this.rig = new Rig(this.hero, 'hero'); this.rig.root.scale.setScalar(1.02);
    this.rig.u.uRim.value.set(this.color).multiplyScalar(0.5); this.g.gfx.scene.add(this.rig.root); this.weapons = [this.def.weapon, null]; this.equip(0);
  }
  reset() {
    this.state = 'alive'; this.boons = {}; this.gold = 0; this.stats = { kills: 0, dmg: 0, revives: 0, downs: 0 }; this.offer = null; this.offers = 0; this.ready = false;
    this.weapons = [this.def.weapon, null]; this.equip(0); this.calc(); this.hp = this.maxHp; this.atkT = this.cd = this.dodgeCd = this.dodgeT = this.abCd = this.whirl = this.shield = this.shieldT = this.inv = this.slowT = 0; this.combo = 0; this.bleed = 0; this.rev = 0; this.vx = this.vz = this.kx = this.kz = 0; this.last = 1; this.poseName = null;
  }
  calc() {
    const b = (k) => this.boons[k] || 0; const old = this.maxHp || 0;
    this.maxHp = this.def.hp + 30 * b('vigor'); if (old && this.maxHp > old) this.hp = Math.min(this.maxHp, this.hp + this.maxHp - old);
    this.m = { dmg: 1 + 0.18 * b('might'), rate: 1 + 0.14 * b('haste'), speed: this.def.speed * (1 + 0.09 * b('swift')), crit: 0.06 + 0.12 * b('crit'), leech: b('leech'), armor: 1 - (1 - this.def.armor) * 0.9 ** b('armor'), area: 1 + 0.15 * b('reach'), multi: b('multi'), burn: b('ember') * 5, spark: b('spark') * 0.18, abil: 0.82 ** b('focus'), regen: 1.5 * b('regen'), gold: 1 + 0.3 * b('greed') };
  }
  get weapon() { return this.weapons[this.cur]; }
  get active() { return !this.away && this.state === 'alive'; }
  equip(i) { this.cur = i; this.gear = GEAR[this.weapon]; this.rig.hold(this.gear.hold); this.combo = 0; }
  swap() { if (!this.weapons[1 - this.cur] || this.state !== 'alive') return; this.equip(1 - this.cur); this.cd = Math.max(this.cd, 0.15); this.g.audio.play('swap', this); }
  /** Takes a weapon; returns the one it replaced, if any. */
  take(id) { if (!this.weapons[1]) { this.weapons[1] = id; this.equip(1); return null; } const old = this.weapon; this.weapons[this.cur] = id; this.equip(this.cur); return old; }
  place(x, z) { this.x = x; this.z = z; this.y = this.g.world.height(x, z); }

  /** Where to attack: the stick if it is pushed, otherwise the best nearby monster. */
  aim(range) {
    const { ax, az } = this.input, len = Math.hypot(ax, az), manual = len > 0.3; let best = null, bs = 1e9;
    const dir = manual ? Math.atan2(ax, az) : this.yaw;
    for (const e of this.g.enemies) {
      if (!e.alive || e.hidden) continue; const dx = e.x - this.x, dz = e.z - this.z, d = Math.hypot(dx, dz) - e.r; if (d > range) continue; const off = Math.abs(angle(Math.atan2(dx, dz) - dir));
      if (manual && off > 0.3) continue; const s = manual ? off * 10 + d * 0.05 : d * (1 + off * 0.35) - (e.boss ? 1 : 0); if (s < bs) { bs = s; best = e; }
    }
    if (best) { const dx = best.x - this.x, dz = best.z - this.z, d = Math.hypot(dx, dz) || 1; return { x: dx / d, z: dz / d, d, e: best }; }
    if (manual) return { x: ax / len, z: az / len, d: Math.min(range, 9 * Math.min(1, len)), e: null };
    return { x: Math.sin(this.yaw), z: Math.cos(this.yaw), d: Math.min(range, 7), e: null };
  }

  attack() {
    const w = WEAPONS[this.weapon], rate = this.m.rate, cd = w.cd / rate, reach = w.kind === 'melee' ? w.range + 4 : w.kind === 'chain' ? w.range + 2 : w.kind === 'lob' ? 15 : (w.speed || 20) * (w.life || 0.8) * 0.95;
    const a = this.aim(reach); this.cd = cd; this.yaw = Math.atan2(a.x, a.z); this.combo++;
    const clip = this.gear.swing[this.combo % this.gear.swing.length], wind = w.kind === 'melee' ? Math.min(0.15, cd * 0.32) : Math.min(0.1, cd * 0.25), sp = Math.min(5, Math.max((this.rig.duration(clip) * 0.42) / wind, this.rig.duration(clip) / (cd * 1.7)) * 0.75);
    this.rig.play(clip, 'U', { once: true, restart: true, fade: 0.05, speed: sp }); this.atkT = Math.min(0.55, Math.max(cd * 0.95, 0.2)); this.poseName = null;
    this.g.combat.fire(this, w, a, wind);
    if (w.kind === 'melee') { const near = a.e && a.d < w.range + 1; if (!near) { this.kx += a.x * 5; this.kz += a.z * 5; } }
  }
  dodge() {
    if (this.state !== 'alive' || this.dodgeCd > 0 || this.whirl > 0) return; let { mx, mz } = this.input; const l = Math.hypot(mx, mz); if (l < 0.2) { mx = Math.sin(this.yaw); mz = Math.cos(this.yaw); } else { mx /= l; mz /= l; }
    this.dx = mx; this.dz = mz; this.dodgeT = 0.34; this.inv = Math.max(this.inv, 0.36); this.dodgeCd = 1.25; this.yaw = Math.atan2(mx, mz); this.rig.play('Dodge_Forward', 'F', { once: true, restart: true, fade: 0.04, speed: 1.15 }); this.poseName = null; this.atkT = 0;
    this.g.fx.burst(this.x, this.y + 0.2, this.z, { n: 7, speed: 2, size: 0.55, end: 1.6, life: 0.5, color: '#6a5a4a', alpha: 0.35, type: 'smoke', drag: 3, up: 0.2 }); this.g.audio.play('dodge', this);
  }
  ability() { if (this.state !== 'alive' || this.abCd > 0 || this.whirl > 0) return; this.abMax = this.def.ability.cd * this.m.abil; this.abCd = this.abMax; this.g.combat.ability(this); }

  hurt(dmg, from) {
    if (this.state !== 'alive' || this.inv > 0 || this.away || this.g.state === 'lobby') return false;
    dmg *= (1 - this.m.armor) * (this.whirl > 0 ? 0.55 : 1);
    if (this.shield > 0) { const s = Math.min(this.shield, dmg); this.shield -= s; dmg -= s; this.g.audio.play('block', this); }
    if (dmg < 0.5) return true;
    this.hp -= dmg; this.inv = 0.22; this.rig.u.uFlash.value.set(1.6, 0.15, 0.1, 1); this.g.fx.text(this.x, this.y + 2.4, this.z, '-' + Math.round(dmg), '#ff6a5a', 0.95); this.g.fx.burst(this.x, this.y + 1.2, this.z, { n: 6, speed: 4, size: 0.16, life: 0.4, color: '#c01a1a', alpha: 1, type: 'chunk', grav: 12 });
    this.g.fx.shake(Math.min(0.5, dmg / 70)); this.g.audio.play('hurt', this); this.g.net.to(this.pid, { t: 'fx', k: 'hurt', v: Math.min(1, dmg / 30) });
    if (from && dmg > 8) { const dx = this.x - from.x, dz = this.z - from.z, d = Math.hypot(dx, dz) || 1; this.kx += (dx / d) * 7; this.kz += (dz / d) * 7; }
    if (this.hp <= 0) this.down(); return true;
  }
  heal(n, show = true) { if (this.state !== 'alive') return; const b = this.hp; this.hp = Math.min(this.maxHp, this.hp + n); if (show && this.hp - b >= 1) this.g.fx.text(this.x, this.y + 2.5, this.z, '+' + Math.round(this.hp - b), '#7dffa0', 0.9); }
  down() {
    this.hp = 0; this.state = 'down'; this.bleed = 28; this.rev = 0; this.stats.downs++; this.whirl = 0; this.shield = 0; this.rig.play('Death_A', 'F', { once: true, restart: true, fade: 0.08 }); this.poseName = null; this.g.audio.play('down', this); this.g.net.to(this.pid, { t: 'fx', k: 'down' }); this.g.onDown(this);
  }
  revive(frac = 0.45) {
    this.state = 'alive'; this.hp = Math.max(1, this.maxHp * frac); this.inv = 2; this.poseName = null; this.rig.root.visible = true; this.rig.play('Lie_StandUp', 'F', { once: true, restart: true, speed: 3.4, fade: 0.1 }); this.atkT = 0.4; this.hold = 0.55;
    this.g.fx.ring(this.x, this.z, 3, '#7dffb0', 0.6); this.g.fx.burst(this.x, this.y + 0.4, this.z, { n: 24, speed: 2.5, size: 0.3, life: 0.9, color: '#6dffb0', bright: 3, up: 1.4, grav: -2, radius: 1 }); this.g.audio.play('revive', this); this.g.net.to(this.pid, { t: 'fx', k: 'up' });
  }

  update(dt) {
    const g = this.g, i = this.input, f = this.rig.u.uFlash.value; f.w = Math.max(0, f.w - dt * 6); this.rig.root.visible = !this.away && this.state !== 'out';
    this.ring.q.visible = this.rig.root.visible && this.state === 'alive' && g.state !== 'lobby';
    if (this.away) return;
    this.cd -= dt; this.dodgeCd -= dt; this.abCd = Math.max(0, this.abCd - dt); this.inv -= dt; this.atkT -= dt; this.slowT -= dt; this.hold = Math.max(0, (this.hold || 0) - dt);
    if (this.shieldT > 0) { this.shieldT -= dt; if (this.shieldT <= 0) this.shield = 0; }
    const ml = Math.hypot(i.mx, i.mz); i.idle = ml > 0.15 || i.fire ? 0 : i.idle + dt; let sx = 0, sz = 0;
    if (this.state === 'alive') {
      if (this.m.regen && this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + this.m.regen * dt);
      if (this.dodgeT > 0) { this.dodgeT -= dt; const k = 16.5; sx = this.dx * k; sz = this.dz * k; }
      else if (!this.hold) { const sp = this.m.speed * (this.slowT > 0 ? 0.55 : 1) * (this.whirl > 0 ? 1.12 : this.atkT > 0 ? 0.74 : 1); const k = ml > 1 ? 1 / ml : 1; sx = i.mx * k * sp; sz = i.mz * k * sp; }
      if (this.whirl > 0) g.combat.whirl(this, dt);
      else if (i.fire && this.cd <= 0 && this.dodgeT <= 0 && !this.hold && g.state !== 'lobby') this.attack();
      if (this.atkT <= 0 && this.dodgeT <= 0 && ml > 0.15) { const t = Math.atan2(i.mx, i.mz); this.yaw += angle(t - this.yaw) * Math.min(1, dt * 14); }
    }
    const ac = this.dodgeT > 0 ? 1 : Math.min(1, dt * 13); this.vx += (sx - this.vx) * ac; this.vz += (sz - this.vz) * ac; const kd = Math.exp(-dt * 8); this.kx *= kd; this.kz *= kd;
    const ox = this.x, oz = this.z; this.x += (this.vx + this.kx) * dt; this.z += (this.vz + this.kz) * dt; g.world.nav.resolve(this, 0.5);
    if (g.world.nav.wet(this.x, this.z) && !g.world.nav.wet(ox, oz)) { if (!g.world.nav.wet(this.x, oz)) this.z = oz; else if (!g.world.nav.wet(ox, this.z)) this.x = ox; else { this.x = ox; this.z = oz; } }
    g.tether(this, ox, oz); this.y = g.world.height(this.x, this.z);
    this.animate(dt, Math.hypot(this.vx, this.vz)); const r = this.rig.root; r.position.set(this.x, this.y, this.z); r.rotation.y = this.yaw + (this.whirl > 0 ? this.spin : 0); this.ring.u.uP.value.set(this.x, this.z, 1.05, this.yaw);
    if (sx * sx + sz * sz > 9) { this.step = (this.step || 0) + dt; if (this.step > 0.27) { this.step = 0; g.fx.spawn(this.x, this.y + 0.1, this.z, 0, 0.5, 0, { size: 0.35, end: 2, life: 0.45, color: '#5a4a38', alpha: 0.22, type: 'smoke' }); } }
  }
  animate(dt, v) {
    const R = this.rig; R.update(dt);
    if (this.state !== 'alive' || this.dodgeT > 0 || this.hold > 0) return;
    if (this.whirl > 0) { if (this.poseName !== 'whirl') { this.poseName = 'whirl'; R.play('2H_Melee_Attack_Spinning', 'U', { speed: 1.2 }); R.play('Running_A', 'L', { speed: 1.2 }); } return; }
    let leg = this.gear.idle, sp = 1;
    if (v > 0.6) { const a = angle(Math.atan2(this.vx, this.vz) - this.yaw); sp = v / 5.6; leg = Math.abs(a) < 0.9 ? 'Running_A' : Math.abs(a) > 2.2 ? 'Walking_Backwards' : a > 0 ? 'Running_Strafe_Left' : 'Running_Strafe_Right'; if (leg === 'Walking_Backwards') sp *= 1.5; }
    R.play(leg, 'L', { fade: 0.12, speed: sp });
    if (this.atkT <= 0) { const ranged = /Aiming/.test(this.gear.idle); R.play(v > 0.6 && !ranged ? 'Running_A' : this.gear.idle, 'U', { fade: 0.16, speed: v > 0.6 && !ranged ? sp : 1 }); }
    if (this.atkT > 0) this.poseName = 'atk';
  }
  dispose() { this.rig.root.removeFromParent(); this.ring.hold = false; this.ring.t = 9; }
}
