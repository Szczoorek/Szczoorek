// Everything that deals damage: weapon attacks, projectiles, abilities and explosions.
import * as THREE from 'three';
import { A } from './assets.js';
import { WEAPONS } from './data.js';

const angle = (d) => Math.atan2(Math.sin(d), Math.cos(d));
const glow = (color, k = 4, o = {}) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), ...o });
const ADD = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };

function streak(color, len, w, k = 2.4) { // a soft light trail behind a fast projectile
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-w, 0, 0, w, 0, 0, 0, 0, -len, 0, -w, 0, 0, w, 0, 0, 0, -len], 3)); const c = new THREE.Color(color).multiplyScalar(k); g.setAttribute('color', new THREE.Float32BufferAttribute([c.r, c.g, c.b, c.r, c.g, c.b, 0, 0, 0, c.r, c.g, c.b, c.r, c.g, c.b, 0, 0, 0], 3));
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, ...ADD }));
}
function item(model, scale, rot) { const w = A.weapons[model], m = new THREE.Mesh(w.geo, new THREE.MeshStandardMaterial({ map: w.map, roughness: 0.45, emissive: '#ffffff', emissiveMap: w.map, emissiveIntensity: 0.35 })); m.scale.setScalar(scale); m.rotation.set(...rot); m.castShadow = true; const g = new THREE.Group(); g.add(m); return g; }
const SHOTS = {
  arrow: () => { const g = item('arrow', 1.5, [Math.PI / 2, 0, 0]); g.add(streak('#ffcf8a', 2.6, 0.07)); return g; },
  shard: () => { const g = new THREE.Group(), m = new THREE.Mesh(new THREE.OctahedronGeometry(0.17).scale(0.8, 0.8, 2.6), glow('#7fdcff', 2.2)); g.add(m, streak('#6fd0ff', 1.6, 0.12, 1.5)); return g; },
  fire: () => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.27, 2), glow('#ff7a20', 6)), streak('#ff5a10', 1.9, 0.24, 2)); return g; },
  spirit: () => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.19, 1), glow('#b25cff', 5)), streak('#8a3cff', 1.5, 0.15, 2)); return g; },
  axe: () => { const g = new THREE.Group(), s = item('axe_1handed', 1.35, [Math.PI / 2, 0, 0]); s.name = 'spin'; g.add(s); return g; },
  bomb: () => { const g = item('smokebomb', 1.5, [0, 0, 0]); const s = new THREE.Mesh(new THREE.IcosahedronGeometry(0.09, 1), glow('#ffb02a', 8)); s.position.y = 0.35; g.add(s); return g; },
  light: () => { const N = 18, p = [], ix = []; for (let i = 0; i <= N; i++) { const a = (i / N - 0.5) * 2.2; p.push(Math.sin(a) * 1.7, 0, Math.cos(a) * 1.7 - 1.2, Math.sin(a) * 1.35, 0, Math.cos(a) * 0.9 - 1.0); if (i < N) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); return new THREE.Mesh(g, glow('#ffd45a', 3.5, { side: THREE.DoubleSide, ...ADD })); },
  hex: () => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 1), glow('#d04cff', 5)), streak('#9a2cff', 1.3, 0.2, 2)); return g; },
  soul: () => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 1), glow('#3dffc8', 5)), streak('#1cd8a0', 1.6, 0.22, 2)); return g; },
  venom: () => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 1), glow('#9cff2a', 3.2)), streak('#6ac81a', 1.3, 0.24, 1.6)); return g; },
};
const TRAIL = { fire: { color: '#ff6a18', bright: 4, size: 0.38, life: 0.35 }, spirit: { color: '#a04cff', bright: 3, size: 0.26, life: 0.35 }, shard: { color: '#7fdcff', bright: 2, size: 0.16, life: 0.25 }, hex: { color: '#c040ff', bright: 3, size: 0.28, life: 0.35 }, soul: { color: '#2effb8', bright: 3, size: 0.3, life: 0.4 }, venom: { color: '#8cf02a', bright: 2, size: 0.26, life: 0.3 }, bomb: { color: '#ffae3a', bright: 5, size: 0.14, life: 0.3, type: 'spark' }, light: { color: '#ffd45a', bright: 3, size: 0.24, life: 0.3 } };

export class Combat {
  constructor(game) { this.g = game; this.shots = []; this.pool = {}; }
  clear() { for (const s of this.shots) this.free(s); this.shots.length = 0; }
  free(s) { s.view.visible = false; (this.pool[s.kind] ??= []).push(s.view); }
  shoot(o) {
    const v = this.pool[o.kind]?.pop() || SHOTS[o.kind](); if (!v.parent) this.g.gfx.scene.add(v); v.visible = true; v.scale.setScalar(o.scale || 1);
    const s = { r: 0.35, pierce: 0, knock: 3, t: 0, hit: new Set(), dmg: 10, life: 1, vy: 0, ...o, view: v }; v.position.set(s.x, s.y, s.z); v.rotation.set(0, Math.atan2(s.vx, s.vz), 0); this.shots.push(s); return s;
  }

  // ---------- hunters' weapons ----------
  fire(p, w, a, wind) {
    const g = this.g, m = p.m, dmg = w.dmg * m.dmg, y = p.y + 1.15, yaw = Math.atan2(a.x, a.z), n = (w.count || 1) + (w.kind === 'bolt' || w.kind === 'homing' ? m.multi * (w.count > 4 ? 2 : 1) : 0);
    if (w.kind === 'melee') {
      const third = p.combo % 3 === 0, id = p.weapon, range = w.range * m.area, big = third && (id === 'sword' || id === 'greatsword'); g.fx.slash(p.x, y - 0.1, p.z, yaw, range * 1.06, w.arc + 0.3, w.color, id === 'daggers' ? 0.17 : 0.27, p.combo % 2 === 0, (p.combo % 2 ? 1 : -1) * 0.16); g.audio.play(w.cd > 0.6 ? 'swingHeavy' : 'swing', p);
      g.after(wind, () => {
        if (p.state !== 'alive') return; let hits = 0;
        for (const e of g.enemies) { if (!e.alive) continue; const dx = e.x - p.x, dz = e.z - p.z, d = Math.hypot(dx, dz); if (d - e.r > range) continue; if (d > e.r + 0.6 && Math.abs(angle(Math.atan2(dx, dz) - yaw)) > w.arc / 2 + e.r / d) continue; this.hit(p, e, dmg * (big ? 1.7 : 1), { knock: w.knock * (big ? 1.6 : 1), dx: dx / (d || 1), dz: dz / (d || 1), crit: w.crit, leech: w.leech, color: w.color }); hits++; }
        if (hits && w.cd > 0.6) g.fx.shake(0.16);
        if (w.wave && third) { this.shoot({ kind: 'light', from: p, x: p.x + a.x, y: y - 0.2, z: p.z + a.z, vx: a.x * 22, vz: a.z * 22, r: 1.5, dmg: dmg * 0.8, life: 0.55, pierce: 99, knock: 5 }); g.audio.play('light', p); }
      }); return;
    }
    g.after(wind, () => {
      if (p.state !== 'alive') return; const ox = p.x + a.x * 0.8, oz = p.z + a.z * 0.8;
      if (w.kind === 'bolt') {
        const kind = p.weapon === 'froststaff' ? 'shard' : 'arrow', fan = w.fan || (n > 1 ? 0.12 * (n - 1) : 0);
        for (let i = 0; i < n; i++) { const t = yaw + (n > 1 ? (i / (n - 1) - 0.5) * fan : 0) + (Math.random() - 0.5) * (w.spread || 0) * 2, sp = w.speed * (w.fan ? 0.9 + Math.random() * 0.2 : 1); this.shoot({ kind, from: p, x: ox, y, z: oz, vx: Math.sin(t) * sp, vz: Math.cos(t) * sp, dmg, life: w.life, pierce: w.pierce, knock: w.knock, slow: w.slow, r: 0.4, scale: p.weapon === 'repeater' ? 0.7 : 1 }); }
        g.audio.play(kind === 'shard' ? 'frost' : p.weapon === 'repeater' ? 'boltS' : 'bolt', p); if (p.weapon === 'scatter') { p.kx -= a.x * 6; p.kz -= a.z * 6; g.fx.shake(0.14); } g.fx.burst(ox, y, oz, { n: 3, speed: 3, size: 0.25, life: 0.15, color: w.color, bright: 3, dx: a.x, dz: a.z });
      } else if (w.kind === 'orb') { this.shoot({ kind: 'fire', from: p, x: ox, y, z: oz, vx: a.x * w.speed, vz: a.z * w.speed, dmg, life: w.life, blast: w.radius * m.area, burn: w.burn, knock: w.knock, color: w.color, r: 0.5 }); g.audio.play('fire', p); }
      else if (w.kind === 'homing') { for (let i = 0; i < n; i++) { const t = yaw + (i - (n - 1) / 2) * 0.55; this.shoot({ kind: 'spirit', from: p, x: ox, y: y + 0.4, z: oz, vx: Math.sin(t) * w.speed, vz: Math.cos(t) * w.speed, dmg, life: w.life, homing: 7, knock: w.knock, r: 0.45, color: w.color }); } g.audio.play('spirit', p); }
      else if (w.kind === 'boomerang') { for (let i = 0; i <= m.multi; i++) { const t = yaw + (i - m.multi / 2) * 0.35; this.shoot({ kind: 'axe', from: p, x: ox, y, z: oz, vx: Math.sin(t) * w.speed, vz: Math.cos(t) * w.speed, dmg, life: 3, out: w.life, pierce: 99, knock: w.knock, r: 0.85 * m.area }); } g.audio.play('swingHeavy', p); }
      else if (w.kind === 'lob') { for (let i = 0; i <= m.multi; i++) { const d = Math.min(14, Math.max(2.5, a.d)), t = d / w.speed + 0.25, s = i ? (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.3 : 0, dx = Math.sin(yaw + s), dz = Math.cos(yaw + s); this.shoot({ kind: 'bomb', from: p, x: ox, y: y + 0.6, z: oz, vx: dx * d / t, vz: dz * d / t, vy: 11 * t, grav: 22, life: t + 1, lob: true, dmg, blast: w.radius * m.area, knock: w.knock, color: w.color }); } g.audio.play('throw', p); }
      else if (w.kind === 'chain') this.chain(p, a, w, dmg, y);
    });
  }
  chain(p, a, w, dmg, y) {
    const g = this.g; let from = { x: p.x + a.x * 0.9, y, z: p.z + a.z * 0.9 }, cur = a.e && a.e.alive ? a.e : null, k = 1; const seen = new Set(); g.audio.play('zap', p); g.world.flashLight(p.x + a.x * 2, y + 1, p.z + a.z * 2, w.color, 60, 0.15);
    if (!cur) { g.fx.lightning(from.x, y, from.z, p.x + a.x * 7, y - 0.4, p.z + a.z * 7, w.color); return; }
    for (let i = 0; i < w.jumps + p.m.multi && cur; i++) {
      const cy = cur.y + Math.min(2.2, cur.r * 1.6); g.fx.lightning(from.x, from.y, from.z, cur.x, cy, cur.z, w.color, 0.42 * k + 0.12); seen.add(cur); this.hit(p, cur, dmg * k, { knock: 1, dx: a.x, dz: a.z, color: w.color, elec: true }); from = { x: cur.x, y: cy, z: cur.z }; k *= 0.86;
      let best = null, bd = 6.5 * p.m.area; for (const e of g.enemies) { if (!e.alive || seen.has(e)) continue; const d = Math.hypot(e.x - from.x, e.z - from.z) - e.r; if (d < bd) { bd = d; best = e; } } cur = best;
    }
  }
  /** A hunter damages a monster. All bonuses are applied here, once. */
  hit(p, e, dmg, o = {}) {
    if (!e.alive || e.t0 > 0) return; const g = this.g, m = p.m; let crit = Math.random() < m.crit + (o.crit || 0); if (crit) dmg *= 2; dmg *= 0.92 + Math.random() * 0.16;
    if (o.elec) dmg *= 1; const blocked = e.block?.(o.dx || 0, o.dz || 0); if (blocked) dmg *= 0.35;
    const real = Math.min(e.hp, dmg); p.stats.dmg += real; e.damage(dmg, { ...o, crit, blocked, by: p });
    const y = e.y + e.tall; g.fx.text(e.x, y + 0.5, e.z, Math.round(dmg) + (crit ? '!' : ''), blocked ? '#9aa6b8' : crit ? '#ffd23f' : '#ffffff', crit ? 1.5 : Math.min(1.25, 0.8 + dmg / 160));
    g.fx.burst(e.x - (o.dx || 0) * e.r, e.y + Math.min(1.2, e.tall * 0.6), e.z - (o.dz || 0) * e.r, { n: crit ? 12 : 6, speed: crit ? 9 : 6, size: 0.14, life: 0.35, color: o.color || '#ffd9a0', bright: 5, type: 'spark', grav: 9, dx: (o.dx || 0) * 0.5, dz: (o.dz || 0) * 0.5 }); if (crit) g.fx.spawn(e.x, e.y + 1.2, e.z, 0, 0, 0, { size: 2.4, end: 0.2, life: 0.14, color: '#ffe08a', bright: 2.5, type: 'star' });
    g.audio.play(blocked ? 'block' : crit ? 'crit' : 'hit', e); if (o.leech || m.leech) p.heal((o.leech || 0) + m.leech, false); const burn = (o.burn || 0) + m.burn; if (burn) e.ignite(burn, p); if (o.slow) e.slowT = Math.max(e.slowT, o.slow);
    if (m.spark && !o.proc && Math.random() < m.spark) this.sparkFrom(p, e);
  }
  sparkFrom(p, e) { const g = this.g; let n = 0; for (const q of g.enemies) { if (!q.alive || q === e || Math.hypot(q.x - e.x, q.z - e.z) > 6) continue; g.fx.lightning(e.x, e.y + 1.2, e.z, q.x, q.y + 1.2, q.z, '#a9c8ff', 0.3); this.hit(p, q, 16 * p.m.dmg, { proc: true, elec: true, knock: 1, dx: 0, dz: 0, color: '#a9c8ff' }); if (++n >= 3) break; } if (n) g.audio.play('zap', e); }
  blast(x, z, r, dmg, o) { // o.from: hunter (hurts monsters) or monster (hurts hunters)
    const g = this.g, y = g.world.height(x, z); g.fx.explode(x, y + 0.5, z, r, o.color || '#ff8a2e'); g.audio.play('boom', { x, z }, Math.min(1.3, r / 3)); g.fx.shake(Math.min(0.6, r * 0.09));
    if (o.from?.pid !== undefined) for (const e of g.enemies) { const dx = e.x - x, dz = e.z - z, d = Math.hypot(dx, dz); if (e.alive && d - e.r < r) this.hit(o.from, e, dmg * (1 - 0.35 * Math.min(1, Math.max(0, d - e.r) / r)), { knock: o.knock || 6, dx: dx / (d || 1), dz: dz / (d || 1), burn: o.burn, color: o.color }); }
    if (o.hurtsPlayers) for (const p of g.players.values()) if (Math.hypot(p.x - x, p.z - z) < r + 0.3) p.hurt(o.hurtsPlayers, { x, z });
  }

  // ---------- abilities ----------
  cluster(p, range, r) { let best = null, bs = 0; const { ax, az } = p.input, man = Math.hypot(ax, az) > 0.3; for (const e of this.g.enemies) { if (!e.alive) continue; const d = Math.hypot(e.x - p.x, e.z - p.z); if (d > range) continue; if (man && (e.x - p.x) * ax + (e.z - p.z) * az < 0) continue; let s = e.boss ? 3 : 1; for (const q of this.g.enemies) if (q !== e && q.alive && Math.hypot(q.x - e.x, q.z - e.z) < r) s += q.boss ? 3 : 1; if (s > bs) { bs = s; best = e; } } if (best) return { x: best.x, z: best.z }; const a = p.aim(range); return { x: p.x + a.x * Math.min(8, range), z: p.z + a.z * Math.min(8, range) }; }
  ability(p) {
    const g = this.g, m = p.m; g.net.to(p.pid, { t: 'fx', k: 'ability' });
    if (p.hero === 'knight') {
      p.rig.play('Block_Attack', 'U', { once: true, restart: true, fade: 0.05, speed: 1.6 }); p.atkT = 0.5; p.shield = 55 + p.maxHp * 0.25; p.shieldT = 4.5; const r = 6.2 * m.area; g.fx.ring(p.x, p.z, r, '#ffe08a', 0.5); g.fx.ring(p.x, p.z, r * 0.7, '#ffffff', 0.35); g.fx.burst(p.x, p.y + 0.6, p.z, { n: 30, speed: 13, size: 0.3, life: 0.4, color: '#ffdf8a', bright: 4, drag: 3, up: 0.15 }); g.world.flashLight(p.x, p.y + 2, p.z, '#ffd98a', 140, 0.4); g.fx.shake(0.4); g.audio.play('bash', p);
      for (const e of g.enemies) { const dx = e.x - p.x, dz = e.z - p.z, d = Math.hypot(dx, dz); if (e.alive && d - e.r < r) { this.hit(p, e, 34 * m.dmg, { knock: 13, dx: dx / d, dz: dz / d, color: '#ffe08a' }); e.stun = Math.max(e.stun, e.boss ? 0.4 : 1.7); } }
    } else if (p.hero === 'barbarian') { p.whirl = 2.5; p.whirlT = 0; p.spin = 0; g.audio.play('roar', p); }
    else if (p.hero === 'mage') {
      const c = this.cluster(p, 17, 5), r = 5.6 * m.area; p.rig.play('Spellcast_Raise', 'U', { once: true, restart: true, fade: 0.05, speed: 2 }); p.atkT = 0.7; g.fx.telegraph(c.x, c.z, r, 0.95, { color: '#ff9a2a' }); g.audio.play('meteor', p); const y = g.world.height(c.x, c.z);
      let t = 0; const fall = (dt) => { t += dt; const k = t / 0.95; const x = c.x - 9 * (1 - k), h = y + 22 * (1 - k); for (let i = 0; i < 4; i++) g.fx.spawn(x + (Math.random() - 0.5), h + (Math.random() - 0.5), c.z + (Math.random() - 0.5), -2, 3, 0, { size: 1.7, end: 0.2, life: 0.35, color: '#ff6a1a', bright: 6 }); g.fx.spawn(x, h, c.z, -1, 2, 0, { size: 1.6, end: 2.4, life: 0.8, color: '#2a201c', alpha: 0.6, type: 'smoke' }); if (k >= 1) { this.blast(c.x, c.z, r, 150 * m.dmg, { from: p, knock: 15, burn: 14, color: '#ff7a22' }); g.fx.shake(0.8); return true; } return false; }; g.each(fall);
    } else if (p.hero === 'rogue') {
      const { mx, mz } = p.input; let a = Math.hypot(mx, mz) > 0.3 ? { x: mx, z: mz } : p.aim(10); const l = Math.hypot(a.x, a.z) || 1, dx = a.x / l, dz = a.z / l, sx = p.x, sz = p.z; let d = 0; const q = { x: sx, z: sz }; while (d < 9.5) { q.x = p.x + dx * 0.5; q.z = p.z + dz * 0.5; const bx = q.x, bz = q.z; g.world.nav.resolve(q, 0.5); if (Math.hypot(q.x - bx, q.z - bz) > 0.4 || g.world.nav.wet(q.x, q.z)) break; p.x = q.x; p.z = q.z; d += 0.5; g.fx.spawn(p.x, p.y + 1, p.z, 0, 0.4, 0, { size: 1.2, end: 0.3, life: 0.4, color: '#6a3cff', bright: 1.6 }); g.fx.spawn(p.x, p.y + 0.6, p.z, 0, 0.6, 0, { size: 1.1, end: 1.6, life: 0.6, color: '#1a1026', alpha: 0.6, type: 'smoke' }); }
      p.inv = Math.max(p.inv, 0.55); p.yaw = Math.atan2(dx, dz); p.cd = 0; g.audio.play('blink', p); g.tether(p, sx, sz);
      for (const e of g.enemies) { if (!e.alive) continue; const ex = e.x - sx, ez = e.z - sz, t = Math.max(0, Math.min(d, ex * dx + ez * dz)), o = Math.hypot(ex - dx * t, ez - dz * t); if (o - e.r < 1.7 * m.area) { this.hit(p, e, 62 * m.dmg, { crit: 0.25, knock: 3, dx, dz, color: '#b99aff' }); g.fx.slash(e.x, e.y + 1.1, e.z, Math.random() * 6, 2.2, 2.6, '#a98aff', 0.22, false, 0.6); } }
    } else {
      const c = this.cluster(p, 17, 5), r = 5.4 * m.area; p.rig.play('2H_Ranged_Shoot', 'U', { once: true, restart: true, speed: 1.4 }); p.atkT = 0.45; const ring = g.fx.telegraph(c.x, c.z, r, 2.3, { color: '#ffd98a' }); void ring; g.audio.play('volley', p); let t = -0.25, n = 0;
      g.each((dt) => { t += dt; while (n < 22 && t > n * 0.09) { n++; const a = Math.random() * 6.28, q = Math.sqrt(Math.random()) * r * 0.9, x = c.x + Math.cos(a) * q, z = c.z + Math.sin(a) * q, y = g.world.height(x, z); g.fx.lightning(x - 1.6, y + 14, z - 1, x, y + 0.1, z, '#ffd08a', 0.16, 0.12); g.fx.burst(x, y + 0.1, z, { n: 6, speed: 4, size: 0.3, end: 1.2, life: 0.35, color: '#7a6248', alpha: 0.5, type: 'smoke', drag: 3 }); for (const e of g.enemies) if (e.alive && Math.hypot(e.x - x, e.z - z) - e.r < 1.7) this.hit(p, e, 27 * m.dmg, { knock: 1, dx: 0, dz: 0, color: '#ffe0a0' }); if (n % 3 === 0) g.audio.play('boltS', { x, z }); } return n >= 22; });
    }
  }
  whirl(p, dt) {
    p.whirl -= dt; p.spin += dt * 17; p.whirlT -= dt; if (p.whirl <= 0) { p.poseName = null; p.spin = 0; return; } if (p.whirlT > 0) return; p.whirlT = 0.2; const g = this.g, r = 3.9 * p.m.area; g.fx.slash(p.x, p.y + 1.0, p.z, p.yaw + p.spin, r, 5.6, '#ffb27a', 0.24, true, 0.05); g.audio.play('swing', p); g.fx.burst(p.x, p.y + 0.1, p.z, { n: 3, speed: 5, size: 0.5, end: 1.8, life: 0.5, color: '#6a5844', alpha: 0.3, type: 'smoke', drag: 2, radius: 2 });
    for (const e of g.enemies) { const dx = e.x - p.x, dz = e.z - p.z, d = Math.hypot(dx, dz); if (e.alive && d - e.r < r) this.hit(p, e, 25 * p.m.dmg, { knock: 3.5, dx: dx / (d || 1), dz: dz / (d || 1), color: '#ffb27a' }); }
  }

  // ---------- projectiles in flight ----------
  update(dt) {
    const g = this.g, W = g.world;
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i]; s.t += dt; let dead = s.t > s.life; const mine = s.from.pid !== undefined;
      if (s.homing) { let best = null, bd = 15; for (const e of g.enemies) { if (!e.alive || s.hit.has(e)) continue; const d = Math.hypot(e.x - s.x, e.z - s.z); if (d < bd) { bd = d; best = e; } } if (best) { const sp = Math.hypot(s.vx, s.vz), a = Math.atan2(s.vx, s.vz), n = a + Math.max(-s.homing * dt, Math.min(s.homing * dt, angle(Math.atan2(best.x - s.x, best.z - s.z) - a))); s.vx = Math.sin(n) * sp; s.vz = Math.cos(n) * sp; } }
      if (s.out !== undefined && s.t > s.out) { if (!s.back) { s.back = true; s.hit.clear(); } const dx = s.from.x - s.x, dz = s.from.z - s.z, d = Math.hypot(dx, dz) || 1; if (d < 1.1) dead = true; const k = Math.min(1, dt * 9); s.vx += ((dx / d) * 25 - s.vx) * k; s.vz += ((dz / d) * 25 - s.vz) * k; }
      if (s.grav) s.vy -= s.grav * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt; const gy = W.height(s.x, s.z); if (!s.lob) s.y += (gy + 1.15 - s.y) * Math.min(1, dt * 8);
      const v = s.view; v.position.set(s.x, s.y, s.z); v.rotation.y = Math.atan2(s.vx, s.vz); if (s.kind === 'axe') v.children[0].rotation.y += dt * 26; if (s.lob) v.rotation.x += dt * 7;
      const tr = TRAIL[s.kind]; if (tr && Math.random() < dt * 50) g.fx.spawn(s.x, s.y + (s.lob ? 0.3 : 0), s.z, (Math.random() - 0.5) * 1.2, (Math.random() - 0.3) * 1.2, (Math.random() - 0.5) * 1.2, tr);
      if (s.lob) { if (s.y <= gy + 0.2) dead = true; }
      else if (!dead && !s.ghost && s.out === undefined && s.kind !== 'light' && W.nav.hits(s.x, s.z)) { dead = true; s.wall = true; g.fx.burst(s.x, s.y, s.z, { n: 6, speed: 4, size: 0.14, life: 0.35, color: '#c8b090', type: 'chunk', alpha: 1, grav: 14 }); }
      if (!dead && !s.lob) {
        if (mine) { for (const e of g.enemies) { if (!e.alive || s.hit.has(e) || Math.hypot(e.x - s.x, e.z - s.z) > e.r + s.r) continue; s.hit.add(e); if (s.blast) { dead = true; break; } const q = Math.hypot(s.vx, s.vz) || 1; this.hit(s.from, e, s.dmg, { knock: s.knock, dx: s.vx / q, dz: s.vz / q, slow: s.slow, color: s.color }); if (s.pierce-- <= 0) { dead = true; break; } } }
        else for (const p of g.players.values()) { if (!p.active || s.hit.has(p) || Math.hypot(p.x - s.x, p.z - s.z) > 0.55 + s.r) continue; if (p.inv > 0) continue; s.hit.add(p); p.hurt(s.dmg, { x: s.x - s.vx, z: s.z - s.vz }); if (s.slow) p.slowT = s.slow; dead = true; break; }
      }
      if (dead) {
        if (s.blast) this.blast(s.x, s.z, s.blast, s.dmg, { from: s.from, knock: s.knock, burn: s.burn, color: s.color, hurtsPlayers: mine ? 0 : s.dmg }); else if (tr && s.kind !== 'light') g.fx.burst(s.x, s.y, s.z, { n: 8, speed: 4, size: 0.24, life: 0.3, color: tr.color, bright: 3 });
        this.free(s); this.shots.splice(i, 1);
      }
    }
  }
}
export { WEAPONS };
