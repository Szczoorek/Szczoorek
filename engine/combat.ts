/** Damage, attacks, spells, conditions, death, experience and skill advancement. */
import { chebyshev, DX, DY, dirToward, lineOfSight } from '../shared/grid.ts';
import { CHAT, ELEMENTS, FLOAT, S, type Effect, type Element, type Skill } from '../shared/protocol.ts';
import type { AreaSpec, ConditionSpec, SpellDef } from './content.ts';
import { Creature, Monster, Npc } from './creature.ts';
import type { Game } from './game.ts';
import { Player } from './player.ts';
import type { Item, Pos } from './world/map.ts';

export const ANIM = { ATTACK: 0, SHOOT: 1, CAST: 2 } as const;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const HARMFUL = new Set(['burn', 'poison', 'freeze', 'slow']);

export class Combat {
  game: Game;
  constructor(game: Game) { this.game = game; }

  sight(a: Pos, b: Pos) { return a.z === b.z && lineOfSight((x, y) => this.game.map.blocksSight(x, y, a.z), a.x, a.y, b.x, b.y); }

  /** Whether the rules let `a` hurt `b`. Returns a reason when they do not. */
  forbidden(a: Creature, b: Creature): string | null {
    if (b.dead || b.removed) return 'That target is gone.';
    if (b instanceof Npc) return 'You cannot attack this person.';
    if (a === b) return 'You cannot attack yourself.';
    if (a instanceof Monster && b instanceof Monster) return 'no';
    if (a instanceof Player && b instanceof Player) {
      const pvp = this.game.content.config.pvp, m = this.game.map;
      if (!pvp.enabled) return 'Fighting other players is disabled on this server.';
      if (a.level < pvp.minLevel || b.level < pvp.minLevel) return `Players below level ${pvp.minLevel} cannot fight each other.`;
      if (m.safe(a.x, a.y, a.z) || m.safe(b.x, b.y, b.z)) return 'This is a safe place.';
    }
    return null;
  }
  setTarget(p: Player, id: number) {
    const t = id ? this.game.creatures.get(id) ?? null : null;
    const why = t ? this.forbidden(p, t) : null;
    if (why) p.notice(why, 'bad');
    p.target = why ? null : t;
    p.out.u8(S.TARGET).uint(p.target?.id ?? 0);
  }

  // --- per tick -------------------------------------------------------------------------------------------
  playerTick(p: Player) {
    this.conditions(p);
    const t = p.target;
    if (!t) return;
    if (t.removed || t.dead || t.z !== p.z || chebyshev(p.x, p.y, t.x, t.y) > this.game.view) { this.setTarget(p, 0); return; }
    if (this.game.now < p.nextAttack || p.dead) return;
    const w = p.weapon, range = w?.range ?? 1;
    if (p.distance(t) > range || (range > 1 && !this.sight(p, t))) return;
    const why = this.forbidden(p, t);
    if (why) { p.notice(why, 'bad'); this.setTarget(p, 0); return; }
    if (w?.manaCost && p.mana < w.manaCost) return;
    p.nextAttack = this.game.now + p.attackMs / (w?.attackSpeed ?? 1);
    this.weaponAttack(p, t);
  }

  private weaponAttack(p: Player, t: Creature) {
    const g = this.game, f = g.content.config.formulas, w = p.weapon, vars = p.vars();
    const kind = w?.weapon || 'melee';
    let max: number, skill: Skill;
    if (kind === 'wand') { max = f.wandMax(vars); skill = 'magic'; p.mana -= w!.manaCost; p.dirty.stats = true; }
    else if (kind === 'distance') { max = f.distanceMax(vars); skill = 'distance'; }
    else { max = f.meleeMax(vars); skill = 'melee'; }
    g.anim(p, kind === 'melee' ? ANIM.ATTACK : ANIM.SHOOT, t);
    if (w?.projectile) g.projectile(w.projectile, p, t);
    if (skill !== 'magic') this.train(p, skill, 1);
    if (kind === 'distance' && Math.random() * 100 > f.hitChance({ skill: p.skill('distance'), range: p.distance(t) })) { g.float(FLOAT.MISS, t, 0); return; }
    this.damage(p, t, rand(kind === 'wand' ? max * 0.5 : 0, max), w?.element ?? 'physical', w?.element && w.element !== 'physical' ? w.element as Effect : 'hit');
  }

  // --- damage and healing -------------------------------------------------------------------------------------
  damage(source: Creature | null, t: Creature, amount: number, element: Element, effect: Effect | '' = '', opts: { dot?: boolean } = {}): number {
    const g = this.game;
    if (t.dead || t.removed || t instanceof Npc) return 0;
    if (source) for (const c of source.conditions) if (c.type === 'bless') amount *= 1 + c.amount / 100;
    if (source instanceof Player && t instanceof Player) amount *= g.content.config.pvp.damageFactor;
    if (t instanceof Monster) {
      amount *= 1 - (t.def.resist[element] ?? 0) / 100;
      if (element === 'physical' && !opts.dot) amount -= rand(t.def.armor * 0.5, t.def.armor) + rand(0, t.def.defense * 0.5);
    } else if (t instanceof Player && !opts.dot) {
      this.train(t, 'shielding', 1);
      if (element === 'physical') amount -= rand(t.armor * 0.4, t.armor) + rand(0, (t.defense * t.skill('shielding')) / 100);
      else amount -= rand(0, t.armor * 0.25);
    }
    const dmg = Math.min(t.hp, Math.round(amount));
    if (source instanceof Player || t instanceof Player) for (const c of [source, t]) if (c instanceof Player) c.fightUntil = g.now + 10_000;
    if (dmg <= 0) { g.float(FLOAT.BLOCK, t, 0); g.effect('block', t.x, t.y, t.z); return 0; }
    t.hp -= dmg;
    if (source) t.damageBy.set(source.id, (t.damageBy.get(source.id) ?? 0) + dmg);
    if (t instanceof Player) { t.dirty.stats = true; }
    if (t instanceof Monster && source) g.mind.provoked(t, source);
    if (effect) g.effect(effect === 'hit' && t instanceof Monster ? t.def.blood : effect === 'hit' ? 'blood' : effect, t.x, t.y, t.z);
    g.float(FLOAT.DAMAGE, t, dmg, ELEMENTS.indexOf(element));
    if (t.hp <= 0) this.die(t, source);
    else g.health(t);
    return dmg;
  }
  heal(t: Creature, amount: number, effect: Effect | '' = 'heal') {
    const n = Math.min(t.maxHp - t.hp, Math.round(amount));
    if (effect) this.game.effect(effect, t.x, t.y, t.z);
    if (n <= 0 || t.dead) return 0;
    t.hp += n;
    if (t instanceof Player) t.dirty.stats = true;
    this.game.health(t);
    this.game.float(FLOAT.HEAL, t, n);
    return n;
  }
  restoreMana(p: Player, amount: number) {
    const n = Math.min(p.maxMana - p.mana, Math.round(amount));
    if (n > 0) { p.mana += n; p.dirty.stats = true; this.game.float(FLOAT.MANA, p, n); }
  }

  // --- conditions -------------------------------------------------------------------------------------------------
  apply(t: Creature, spec: ConditionSpec, source: Creature | null) {
    if (t instanceof Npc || t.dead) return;
    const now = this.game.now, old = t.conditions.find(c => c.type === spec.type);
    const c = { ...spec, until: now + spec.seconds * 1000, next: now + spec.every * 1000, source };
    if (old) { if (old.until < c.until || old.amount < c.amount) Object.assign(old, c, { next: old.next }); } else t.conditions.push(c);
    this.conditionsChanged(t);
  }
  private conditionsChanged(t: Creature) { if (t instanceof Player) t.dirty.conditions = t.dirty.stats = true; }
  cure(t: Creature, types?: string[]) { t.conditions = t.conditions.filter(c => types ? !types.includes(c.type) : !HARMFUL.has(c.type)); this.conditionsChanged(t); }
  conditions(t: Creature) {
    if (!t.conditions.length) return;
    const now = this.game.now;
    for (const c of [...t.conditions]) {
      if (now >= c.next && c.next <= c.until) {
        c.next += c.every * 1000;
        if (c.type === 'burn') this.damage(c.source, t, c.amount, 'fire', 'fire', { dot: true });
        else if (c.type === 'poison') this.damage(c.source, t, c.amount, 'earth', 'earth', { dot: true });
        else if (c.type === 'regen') this.heal(t, c.amount, '');
        if (t.dead || !t.conditions.length) return;
      }
      if (now >= c.until) { t.conditions.splice(t.conditions.indexOf(c), 1); this.conditionsChanged(t); }
    }
  }
  regenerate(p: Player) {
    if (this.game.now < p.nextRegen || p.dead) return;
    const r = this.game.content.config.rates.regeneration, fed = p.food > 0 ? 1 : 0.25;
    p.nextRegen = this.game.now + 2000;
    if (p.food > 0) { p.food = Math.max(0, p.food - 2); p.dirty.stats = true; }
    const hp = Math.min(p.maxHp - p.hp, Math.max(1, Math.round(p.voc.hpRegen * 2 * r * fed))), mana = Math.min(p.maxMana - p.mana, Math.max(1, Math.round(p.voc.manaRegen * 2 * r * fed)));
    if (hp > 0) { p.hp += hp; p.dirty.stats = true; this.game.health(p); }
    if (mana > 0) { p.mana += mana; p.dirty.stats = true; }
  }

  // --- spells ----------------------------------------------------------------------------------------------------------
  /** Saying a spell's words casts it. Returns true when the text was a spell. */
  castWords(p: Player, text: string) {
    const said = text.toLowerCase().replace(/\s+/g, ' ');
    const spell = this.game.content.spells.list.find(s => s.words && s.words === said && !s.itemOnly);
    if (!spell) return false;
    this.cast(p, spell);
    return true;
  }
  knows(p: Player, s: SpellDef) { return p.level >= s.level && (!s.vocations.length || s.vocations.includes(p.voc.key)); }

  cast(p: Player, s: SpellDef, fromItem = false): boolean {
    const g = this.game, now = g.now, no = (m: string) => { p.notice(m, 'bad'); g.effect('poof', p.x, p.y, p.z); return false; };
    if (p.dead) return false;
    if (!fromItem) {
      if (s.itemOnly || (s.vocations.length && !s.vocations.includes(p.voc.key))) return no('Your vocation cannot use this spell.');
      if (p.level < s.level) return no(`You need level ${s.level} for ${s.name}.`);
      if (p.mana < s.mana) return no('You do not have enough mana.');
    }
    if (now < (p.cooldowns.get(s.key) ?? 0) || now < (p.cooldowns.get('') ?? 0)) { p.notice('You are exhausted.', 'bad'); return false; }
    if (s.aggressive && g.map.safe(p.x, p.y, p.z)) return no('You cannot do that in a safe place.');
    let t: Creature | null = null;
    if (s.target === 'enemy') {
      t = p.target;
      if (!t || t.removed) return no('Select a target first.');
      if (p.distance(t) > s.range || !this.sight(p, t)) return no('Your target is out of reach.');
      const why = this.forbidden(p, t);
      if (why) return no(why);
    }
    if (g.scripts.emit('cast', { player: p, spell: s, target: t }) === false) return false;
    if (!fromItem) { p.mana -= s.mana; this.train(p, 'magic', s.mana / 8); if (s.words) g.say(p, CHAT.SPELL, s.words, 12); }
    p.cooldowns.set(s.key, now + s.cooldown * 1000);
    p.cooldowns.set('', now + 600);
    p.out.u8(S.COOLDOWN).uint(s.id).uint(s.cooldown * 1000);
    p.dirty.stats = true;
    if (t && s.target !== 'self') p.dir = dirToward(t.x - p.x, t.y - p.y);
    else if (s.target === 'direction' && p.target && p.distance(p.target) < 12) p.dir = dirToward(p.target.x - p.x, p.target.y - p.y);
    g.anim(p, s.skill === 'melee' ? ANIM.ATTACK : s.skill === 'distance' ? ANIM.SHOOT : ANIM.CAST);
    if (t && s.projectile) g.projectile(s.projectile, p, t);
    const vars = p.vars(), roll = () => rand(s.min(vars), s.max(vars));
    const center: Pos = t ?? p;
    this.strike(p, center, p.dir, s.area, s.effect, s.target === 'self' && !s.aggressive ? 'friends' : 'foes', c => {
      if (s.element === 'heal') { if (s.max(vars) > 0) this.heal(c, roll(), ''); }
      else if (s.max(vars) > 0) this.damage(p, c, roll(), s.element);
      if (s.condition) this.apply(c, s.condition, p);
    }, s.target === 'enemy' && s.area.shape === 'single' ? t : undefined);
    return true;
  }

  /** Calls `hit` for every valid creature in an area and shows the effect on its tiles. */
  strike(by: Creature, center: Pos, dir: number, area: AreaSpec, effect: Effect, who: 'foes' | 'friends', hit: (c: Creature) => void, only?: Creature | null) {
    const g = this.game;
    if (only) { g.effect(effect, only.x, only.y, only.z); hit(only); return; }
    for (const [x, y] of this.tiles(center, dir, area)) {
      if (g.map.solid(x, y, center.z) && g.map.blocksSight(x, y, center.z)) continue;
      if (!lineOfSight((a, b) => g.map.blocksSight(a, b, center.z), center.x, center.y, x, y)) continue;
      g.effect(effect, x, y, center.z);
      if (!g.map.crowd(x, y, center.z)) continue;
      for (const c of g.near(x, y, center.z, 0)) {
        if (who === 'friends' ? c === by || (c instanceof Player && by instanceof Player && area.shape !== 'single') : !this.forbidden(by, c)) hit(c);
      }
    }
  }
  tiles(c: Pos, dir: number, a: AreaSpec): [number, number][] {
    const out: [number, number][] = [], n = a.size;
    if (a.shape === 'single') return [[c.x, c.y]];
    if (a.shape === 'beam') { for (let i = 1; i <= n; i++) out.push([c.x + DX[dir] * i, c.y + DY[dir] * i]); return out; }
    const len = Math.hypot(DX[dir], DY[dir]);
    for (let y = -n; y <= n; y++) for (let x = -n; x <= n; x++) {
      const d = Math.hypot(x, y);
      if (d > n + 0.4) continue;
      if (a.shape === 'wave' && (d === 0 || (x * DX[dir] + y * DY[dir]) / (d * len) < 0.86)) continue;
      out.push([c.x + x, c.y + y]);
    }
    return out;
  }

  // --- progress ------------------------------------------------------------------------------------------------------------
  train(p: Player, skill: Skill, tries: number) {
    const c = this.game.content.config, s = p.skills[skill];
    s[1] += tries * p.voc.skillRate[skill] * (skill === 'magic' ? c.rates.magic : c.rates.skill);
    p.dirty.skills = true;
    for (let need; s[1] >= (need = Math.max(1, c.formulas.skillTries({ skill: s[0] }))) && s[0] < 200;) {
      s[1] -= need; s[0]++;
      p.notice(skill === 'magic' ? `You advanced to magic level ${s[0]}.` : `You advanced to ${skill} ${s[0]}.`, 'good');
    }
  }
  gainExp(p: Player, base: number) {
    const c = this.game.content.config, stage = c.experienceStages.find(s => p.level >= s.from)?.rate ?? 1;
    const n = Math.round(base * c.rates.experience * stage);
    if (n <= 0) return;
    p.exp += n;
    p.dirty.stats = true;
    this.game.float(FLOAT.EXP, p, n);
    const before = p.level;
    while (p.exp >= c.formulas.expForLevel({ level: p.level + 1 })) p.level++;
    if (p.level > before) {
      p.recompute();
      p.hp = p.maxHp; p.mana = p.maxMana;
      this.game.health(p);
      this.game.effect('levelup', p.x, p.y, p.z);
      this.game.float(FLOAT.LEVEL, p, p.level);
      this.game.sendAppearance(p);
      p.notice(`You advanced to level ${p.level}.`, 'big');
      this.game.scripts.emit('level', { player: p, from: before, to: p.level });
    }
  }

  // --- death ------------------------------------------------------------------------------------------------------------------
  private die(t: Creature, killer: Creature | null) {
    this.game.health(t);
    if (t instanceof Monster) this.monsterDies(t, killer);
    else if (t instanceof Player) this.playerDies(t, killer);
  }
  private monsterDies(m: Monster, killer: Creature | null) {
    const g = this.game, { x, y, z } = m;
    const total = [...m.damageBy.values()].reduce((a, b) => a + b, 0) || 1;
    let top: Player | null = null, most = 0;
    for (const [id, dmg] of m.damageBy) {
      const p = g.creatures.get(id);
      if (!(p instanceof Player) || p.dead) continue;
      if (dmg > most) { most = dmg; top = p; }
      if (m.def.exp) this.gainExp(p, (m.def.exp * dmg) / total);
      g.quests.killed(p, m.def.key);
    }
    g.remove(m, true);
    if (!m.master) {
      const items: Item[] = [];
      for (const l of m.def.loot) if (Math.random() * 100 < l.chance * g.content.config.rates.loot) {
        let n = Math.round(rand(l.count[0], l.count[1]));
        const def = g.content.items.must(l.item);
        while (n > 0) { const c = def.stack ? n : 1; items.push({ def, count: c }); n -= c; }
      }
      const corpse: Item = { def: g.content.items.must(`corpse_${m.def.key}`), count: 1, contents: items, owner: top?.id, ownerUntil: g.now + 10_000 };
      g.scripts.emit('loot', { player: top, monster: m, items });
      g.dropItem(corpse, x, y, z);
      if (top) top.tell(CHAT.SYSTEM, '', `Loot of ${m.def.article} ${m.name.toLowerCase()}: ${items.length ? items.map(i => (i.count > 1 ? `${i.count} ` : '') + i.def.name).join(', ') : 'nothing'}.`);
    } else g.effect('poof', x, y, z);
    g.scripts.emit('kill', { player: top, monster: m, killer });
    if (m.spawn) g.scheduleRespawn(m.spawn);
  }
  private playerDies(p: Player, killer: Creature | null) {
    const g = this.game, c = g.content.config;
    g.scripts.emit('death', { player: p, killer });
    const corpse: Item = { def: g.content.items.must('corpse_player'), count: 1, contents: [], label: `dead ${p.name}`, owner: p.id, ownerUntil: g.now + 180_000 };
    if (c.death.dropBagChance) p.bag.forEach((i, n) => { if (i && Math.random() * 100 < c.death.dropBagChance) { corpse.contents!.push(i); p.bag[n] = null; } });
    g.dropItem(corpse, p.x, p.y, p.z);
    p.tell(CHAT.SYSTEM, '', `You were killed by ${killer instanceof Monster ? `${killer.def.article} ${killer.name.toLowerCase()}` : killer?.name ?? 'misfortune'}.`);
    const lost = Math.round((p.exp * c.death.losePercent) / 100);
    p.exp -= lost;
    while (p.level > 1 && p.exp < c.formulas.expForLevel({ level: p.level })) p.level--;
    p.conditions = [];
    p.damageBy.clear();
    p.target = null;
    p.out.u8(S.TARGET).uint(0);
    p.recompute();
    p.hp = p.maxHp; p.mana = p.maxMana;
    p.fightUntil = 0;
    g.teleport(p, g.world.start);
    g.health(p);
    g.sendAppearance(p);
    p.changed();
    p.dirty.conditions = true;
    p.notice(`You are dead. You lost ${lost} experience and woke up in the temple.`, 'big');
  }
}
