import { Writer } from '../shared/bytes.ts';
import { KIND, S, SKILLS, SLOTS, type Outfit, type Skill, type Slot } from '../shared/protocol.ts';
import type { ItemDef, VocationDef } from './content.ts';
import { Creature, type Npc } from './creature.ts';
import type { Game } from './game.ts';
import type { Item } from './world/map.ts';
import type { SavedItem, SavedPlayer } from './storage.ts';

export const MAX_STACK = 1000;
export type Bag = (Item | null)[];
/** An opened corpse, chest or depot. */
export interface OpenContainer { title: string; items: Bag; x: number; y: number; z: number; depot: boolean; source: Item | null; }

export class Player extends Creature {
  kind = KIND.PLAYER;
  name: string;
  game: Game;
  account: number;
  voc: VocationDef;
  level: number; exp: number;
  mana: number; maxMana = 0; capacity = 0;
  food: number;
  outfit: Outfit;
  skills: Record<Skill, [number, number]>;
  equip: Partial<Record<Slot, Item>> = {};
  bag: Bag;
  depot: Bag;
  quests: SavedPlayer['quests'];
  /** Free-form values scripts may keep on a player. Must be JSON-serialisable. */
  storage: Record<string, unknown>;
  mutedUntil: number;
  admin: boolean;
  bonus: Record<string, number> = {};
  attackMs: number;

  out = new Writer(1024);
  /** False while the character lingers in the world after a lost connection. */
  online = true;
  known = new Set<number>();
  chunks = new Set<number>();
  chunkQueue: [number, number, number][] = [];
  walks: number[] = [];
  /** Bumped whenever the server overrides the client's position; walks from older epochs are ignored. */
  epoch = 0;
  dirty = { stats: true, skills: true, inventory: true, conditions: true, quests: true };
  cooldowns = new Map<string, number>();
  open: OpenContainer | null = null;
  talking: Npc | null = null;
  zone = '';
  fightUntil = 0;
  lastInput = 0;
  nextRegen = 0;
  chatTokens = 6;
  lastPm = '';

  constructor(game: Game, s: SavedPlayer) {
    super();
    this.game = game;
    this.name = s.name; this.account = s.account;
    this.voc = game.content.vocations.get(s.vocation) ?? game.content.vocations.list[0];
    this.level = s.level; this.exp = s.exp; this.hp = s.hp; this.mana = s.mana; this.food = s.food;
    this.x = s.x; this.y = s.y; this.z = s.z;
    this.outfit = s.outfit; this.skills = s.skills; this.quests = s.quests; this.storage = s.storage; this.mutedUntil = s.muted;
    const c = game.content.config;
    this.attackMs = c.player.attackMs;
    this.admin = c.server.admins.some(a => a.toLowerCase() === s.name.toLowerCase());
    const revive = (v: SavedItem | undefined): Item | null => {
      // Items removed from the datapack since the last save are dropped.
      const def = v && game.content.items.get(v.k);
      return def ? { def, count: v.n } : null;
    };
    for (const slot of SLOTS) { const i = revive(s.equip[slot]); if (i) this.equip[slot] = i; }
    this.bag = Array.from({ length: c.player.bagSlots }, (_, i) => revive(s.bag[i]));
    this.depot = Array.from({ length: c.player.depotSlots }, (_, i) => revive(s.depot[i]));
    this.recompute();
    this.hp = Math.min(this.hp, this.maxHp);
    this.mana = Math.min(this.mana, this.maxMana);
  }

  save(): SavedPlayer {
    const pack = (i: Item | null | undefined): SavedItem => (i ? { k: i.def.key, n: i.count } : null);
    return {
      name: this.name, account: this.account, vocation: this.voc.key, level: this.level, exp: this.exp, hp: Math.max(1, this.hp), mana: this.mana, food: this.food,
      x: this.x, y: this.y, z: this.z, outfit: this.outfit, skills: this.skills,
      equip: Object.fromEntries(SLOTS.map(s => [s, pack(this.equip[s])]).filter(e => e[1])), bag: this.bag.map(pack), depot: this.depot.map(pack),
      quests: this.quests, storage: this.storage, muted: this.mutedUntil,
    };
  }

  /** Recalculates everything derived from level, vocation and equipment. */
  recompute() {
    const v = this.voc, l = this.level - 1, p = this.game.content.config.player;
    const b: Record<string, number> = {};
    for (const s of SLOTS) for (const [k, n] of Object.entries(this.equip[s]?.def.bonus ?? {})) b[k] = (b[k] ?? 0) + n;
    this.bonus = b;
    this.maxHp = Math.round(v.health[0] + v.health[1] * l + (b.health ?? 0));
    this.maxMana = Math.round(v.mana[0] + v.mana[1] * l + (b.mana ?? 0));
    this.capacity = Math.round(v.capacity[0] + v.capacity[1] * l);
    this.speedBase = Math.min(p.maxSpeed, (p.speed + p.speedPerLevel * l) * v.speed * (1 + (b.speed ?? 0) / 100));
    this.hp = Math.min(this.hp, this.maxHp);
    this.mana = Math.min(this.mana, this.maxMana);
    this.dirty.stats = this.dirty.skills = true;
  }

  skill(s: Skill) { return this.skills[s][0] + (this.bonus[s] ?? 0); }
  get weapon(): ItemDef | null { return this.equip.hand?.def ?? null; }
  get armor() { let a = 0; for (const s of SLOTS) a += this.equip[s]?.def.armor ?? 0; return a; }
  get defense() { return Math.max(this.equip.offhand?.def.defense ?? 0, this.equip.hand?.def.defense ?? 0); }
  get load() {
    let w = 0;
    for (const s of SLOTS) { const i = this.equip[s]; if (i) w += i.def.weight; }
    for (const i of this.bag) if (i) w += i.def.weight * i.count;
    return w;
  }
  vars() {
    return { level: this.level, magic: this.skill('magic'), melee: this.skill('melee'), distance: this.skill('distance'), shielding: this.skill('shielding'), attack: this.weapon?.attack ?? 5, hp: this.hp, mana: this.mana };
  }

  // --- items ------------------------------------------------------------------------------------------
  count(key: string) { let n = 0; for (const i of this.bag) if (i?.def.key === key) n += i.count; return n; }
  /** How many of `count` fit, considering slots and capacity. */
  room(def: ItemDef, count: number) {
    if (def.weight > 0) count = Math.min(count, Math.floor((this.capacity - this.load) / def.weight + 1e-6));
    let slots = 0;
    for (const i of this.bag) slots += !i ? (def.stack ? MAX_STACK : 1) : def.stack && i.def === def ? MAX_STACK - i.count : 0;
    return Math.max(0, Math.min(count, slots));
  }
  /** Adds what fits and returns how many were added. */
  give(def: ItemDef, count = 1) {
    const added = this.room(def, count);
    insert(this.bag, def, added);
    if (added) this.changed();
    return added;
  }
  take(key: string, count: number) {
    if (this.count(key) < count) return false;
    for (let i = 0; i < this.bag.length && count > 0; i++) {
      const it = this.bag[i];
      if (it?.def.key !== key) continue;
      const n = Math.min(count, it.count);
      it.count -= n; count -= n;
      if (!it.count) this.bag[i] = null;
    }
    this.changed();
    return true;
  }
  changed() { this.dirty.inventory = this.dirty.stats = true; this.game.quests.refresh(this); }

  notice(text: string, tone: 'info' | 'good' | 'bad' | 'big' = 'info') { this.out.u8(S.NOTICE).str(tone).str(text); }
  tell(channel: number, from: string, text: string) { this.out.u8(S.CHAT).u8(channel).uint(0).str(from).str(text); }

  /** Writes whatever changed since the last tick. */
  flushState(now: number) {
    const d = this.dirty, w = this.out, f = this.game.content.config.formulas;
    if (d.stats) {
      w.u8(S.STATS).uint(this.hp).uint(this.maxHp).uint(this.mana).uint(this.maxMana).uint(this.level).uint(this.exp)
        .uint(f.expForLevel({ level: this.level })).uint(f.expForLevel({ level: this.level + 1 }))
        .uint(this.load).uint(this.capacity).uint(this.food).uint(this.speed * 1000).uint(this.armor).uint(this.defense);
    }
    if (d.skills) {
      w.u8(S.SKILLS);
      for (const s of SKILLS) w.uint(this.skill(s)).u8(Math.min(100, (this.skills[s][1] / f.skillTries({ skill: this.skills[s][0] })) * 100));
    }
    if (d.inventory) {
      w.u8(S.INVENTORY);
      for (const s of SLOTS) writeItem(w, this.equip[s] ?? null);
      w.uint(this.bag.length);
      for (const i of this.bag) writeItem(w, i);
    }
    if (d.conditions) w.u8(S.CONDITIONS).json(this.conditions.map(c => [c.type, Math.max(0, Math.round(c.until - now))]));
    if (d.quests) w.u8(S.QUESTS).json(this.quests);
    d.stats = d.skills = d.inventory = d.conditions = d.quests = false;
  }
}

export function writeItem(w: Writer, i: Item | null) { w.uint(i ? i.def.id : 0); if (i) w.uint(i.count); }

/** Puts items into a bag, filling stacks first. Returns what did not fit. */
export function insert(bag: Bag, def: ItemDef, count: number) {
  if (def.stack) for (const i of bag) if (count > 0 && i?.def === def) { const n = Math.min(count, MAX_STACK - i.count); i.count += n; count -= n; }
  for (let i = 0; i < bag.length && count > 0; i++) if (!bag[i]) { const n = def.stack ? Math.min(count, MAX_STACK) : 1; bag[i] = { def, count: n }; count -= n; }
  return count;
}
