/** Monster behaviour. Only monsters near a player are simulated; the rest of the world sleeps for free. */
import { chebyshev, DX, DY, dirTo, dirToward, terrainAllows } from '../shared/grid.ts';
import { CHAT } from '../shared/protocol.ts';
import { ANIM } from './combat.ts';
import { Creature, Monster, Npc } from './creature.ts';
import type { Game } from './game.ts';
import { Player } from './player.ts';

const THINK = 250;

export class Mind {
  game: Game;
  active = new Set<Creature>();
  private nextScan = 0;
  /** Path searches left this tick, so a horde cannot stall the server. */
  private budget = 0;
  constructor(game: Game) { this.game = game; }

  tick() {
    const g = this.game, now = g.now;
    if (now >= this.nextScan) {
      this.nextScan = now + 400;
      this.active.clear();
      const cells = new Set<number>();
      for (const p of g.players.values()) {
        // Players crowded together share the same scan.
        const k = (p.z * 1024 + (p.y >> 2)) * 1024 + (p.x >> 2);
        if (cells.has(k)) continue;
        cells.add(k);
        for (const c of g.near(p.x, p.y, p.z, g.view + 4)) if (!(c instanceof Player)) this.active.add(c);
      }
    }
    this.budget = 60;
    for (const c of this.active) {
      if (c.removed) continue;
      if (c instanceof Monster) g.guard(`monster ${c.def.key}`, () => this.monster(c));
      else if (c instanceof Npc) g.npcs.tick(c);
    }
  }

  provoked(m: Monster, by: Creature) {
    if (by instanceof Monster || m.returning) return;
    if (!m.target || Math.random() < 0.25 || m.distance(by) < m.distance(m.target)) m.target = by;
    m.nextThink = 0;
    // Friends nearby join in.
    for (const c of this.game.near(m.x, m.y, m.z, 5)) if (c instanceof Monster && c.def === m.def && !c.target && !c.returning) { c.target = by; c.nextThink = 0; }
  }

  private valid(m: Monster, t: Creature | null): t is Creature {
    return !!t && !t.removed && !t.dead && t.z === m.z && !this.game.map.safe(t.x, t.y, t.z) && m.distance(t) <= m.def.aggro + 8 && !(t instanceof Player && t.storage.invisible);
  }

  private monster(m: Monster) {
    const g = this.game, now = g.now, d = m.def;
    g.combat.conditions(m);
    if (m.dead) return;
    if (now >= m.nextThink) { m.nextThink = now + THINK * (0.8 + Math.random() * 0.4); this.think(m); }
    if (m.target && this.valid(m, m.target)) this.attack(m, m.target);
    if (now >= m.nextStep && d.speed > 0) this.walk(m);
  }

  private think(m: Monster) {
    const g = this.game, d = m.def, now = g.now;
    if (!this.valid(m, m.target)) {
      m.target = null;
      if (d.hostile && !m.returning) {
        let best = Infinity;
        for (const p of g.playersNear(m.x, m.y, m.z, d.aggro)) if (this.valid(m, p)) { const r = m.distance(p) + Math.random(); if (r < best) { best = r; m.target = p; } }
      }
      m.path.length = 0;
    }
    if (m.target) m.calmSince = 0;
    else {
      m.calmSince ||= now;
      if (now - m.calmSince > 4000 && m.hp < m.maxHp) { m.hp = Math.min(m.maxHp, m.hp + Math.ceil(m.maxHp * 0.04)); m.damageBy.clear(); g.health(m); }
      if (m.master) { if (m.master.removed) { g.effect('poof', m.x, m.y, m.z); g.remove(m); return; } m.target = m.master.target; }
    }
    const s = m.spawn;
    if (s) {
      const far = chebyshev(m.x, m.y, s.x, s.y);
      if (!m.returning && far > d.leash) { m.returning = true; m.target = null; m.path.length = 0; }
      else if (m.returning && far <= s.radius + 1) m.returning = false;
    }
    if (d.voices.length && now >= m.nextVoice) {
      if (m.nextVoice && Math.random() < 0.3) g.say(m, CHAT.MONSTER, d.voices[Math.floor(Math.random() * d.voices.length)], 10);
      m.nextVoice = now + 7000 + Math.random() * 12000;
    }
    if (d.summons && m.target && now >= m.nextSummon) {
      m.nextSummon = now + d.summons.every * 1000;
      if (m.minions < d.summons.max) { const c = g.summon(d.summons.monster, m); if (c) { c.master = m; c.target = m.target; m.minions++; } }
    }
  }

  private attack(m: Monster, t: Creature) {
    const g = this.game, now = g.now, dist = m.distance(t);
    m.def.attacks.forEach((a, i) => {
      if (now < m.attackAt[i] || t.dead || m.dead) return;
      if (a.kind === 'heal') { if (m.hp > m.maxHp * 0.6) return; }
      else if (dist > a.range || (dist > 1 && !g.combat.sight(m, t))) return;
      m.attackAt[i] = now + a.every * 1000 * (0.9 + Math.random() * 0.2);
      if (Math.random() * 100 >= a.chance) return;
      const roll = () => a.damage[0] + Math.random() * (a.damage[1] - a.damage[0]);
      if (a.kind === 'heal') { g.anim(m, ANIM.CAST); g.combat.heal(m, roll()); return; }
      g.anim(m, a.kind === 'melee' ? ANIM.ATTACK : a.area.shape === 'single' ? ANIM.SHOOT : ANIM.CAST, t);
      if (a.projectile) g.projectile(a.projectile, m, t);
      const hit = (c: Creature) => { g.combat.damage(m, c, roll(), a.element, a.area.shape === 'single' ? a.effect : ''); if (a.condition) g.combat.apply(c, a.condition, m); };
      if (a.area.shape === 'single') hit(t);
      else g.combat.strike(m, a.area.shape === 'circle' && a.range > 1 ? t : m, dirToward(t.x - m.x, t.y - m.y), a.area, a.effect, 'foes', hit);
    });
  }

  private walk(m: Monster) {
    const g = this.game, t = m.target;
    if (m.returning && m.spawn) return this.follow(m, m.spawn.x, m.spawn.y, 1);
    if (!t) {
      // Idle wandering around the spawn point.
      m.nextStep = g.now + 600 + Math.random() * 2600;
      const dir = Math.floor(Math.random() * 4) * 2, s = m.spawn;
      if (s && chebyshev(m.x + DX[dir], m.y + DY[dir], s.x, s.y) > s.radius + 2) return;
      const rest = m.nextStep;
      if (g.step(m, dir)) m.nextStep = Math.max(m.nextStep, rest);
      return;
    }
    const dist = m.distance(t), want = m.def.keepDistance;
    const fleeing = m.def.fleeBelow > 0 && (m.hp / m.maxHp) * 100 < m.def.fleeBelow;
    if (fleeing || dist < want) return this.away(m, t);
    if (dist > want || (want > 1 && !g.combat.sight(m, t))) return this.follow(m, t.x, t.y, want > 1 && g.combat.sight(m, t) ? want : 1);
    // In position: shuffle now and then so fights look alive.
    m.nextStep = g.now + 400;
    if (Math.random() < 0.06) { const dir = Math.floor(Math.random() * 4) * 2; if (chebyshev(m.x + DX[dir], m.y + DY[dir], t.x, t.y) === dist) g.step(m, dir); }
  }

  private follow(m: Monster, x: number, y: number, reach: number) {
    const g = this.game;
    if (m.path.length) {
      // Reuse the path while its end is still close to where the target is now.
      let ex = m.x, ey = m.y;
      for (const d of m.path) { ex += DX[d]; ey += DY[d]; }
      if (chebyshev(ex, ey, x, y) <= reach && g.step(m, m.path.shift()!)) return;
      m.path.length = 0;
    }
    if (chebyshev(m.x, m.y, x, y) <= reach) { m.nextStep = g.now + 200; return; }
    const straight = dirTo(x - m.x, y - m.y);
    if (g.canStep(m, straight) && Math.random() < 0.85) { g.step(m, straight); return; }
    if (this.budget-- <= 0) { m.nextStep = g.now + 100; return; }
    const path = g.paths.find(g.map, m.x, m.y, m.z, x, y, { reach, maxNodes: 500, blocked: (a, b) => !g.canStand(m, a, b, m.z) });
    if (path?.length) { m.path = path.slice(0, 12); if (g.step(m, m.path.shift()!)) return; m.path.length = 0; }
    m.nextStep = g.now + 500 + Math.random() * 400;
  }

  private away(m: Monster, t: Creature) {
    const g = this.game;
    let best = -1, score = m.distance(t) + 0.01;
    for (let d = 0; d < 8; d++) {
      const nx = m.x + DX[d], ny = m.y + DY[d], s = Math.hypot(nx - t.x, ny - t.y) * 0.5 + chebyshev(nx, ny, t.x, t.y) * 0.5 - (d & 1) * 0.1;
      if (s > score && terrainAllows(g.map, m.x, m.y, m.z, d) && g.canStep(m, d)) { score = s; best = d; }
    }
    if (best < 0 || !g.step(m, best)) m.nextStep = g.now + 300;
  }
}
