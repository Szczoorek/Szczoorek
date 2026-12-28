/** Turns raw YAML into validated, indexed game content. */
import { ELEMENTS, EFFECTS, PROJECTILES, SKILLS, SLOTS, type Effect, type Element, type Outfit, type Projectile, type Skill, type Slot } from '../shared/protocol.ts';
import { Issues, Node, suggest } from './schema.ts';
import type { Formula } from './formula.ts';

/** Parsed but unvalidated datapack. Hosts build this from disk (server) or a bundle (browser demo). */
export interface RawPack {
  config: unknown;
  grounds: unknown; objects: unknown; items: unknown; spells: unknown; vocations: unknown; quests: unknown;
  world: unknown;
  monsters: Record<string, unknown>;
  npcs: Record<string, unknown>;
  prefabs: Record<string, unknown>;
  scripts: { name: string; run: (api: any) => void }[];
  /** File names of the .glb models that come with the pack. */
  models?: string[];
}

export interface GroundDef { id: number; key: string; walkable: boolean; speed: number; texture: string; color: number; map: number; hard: boolean; grass: number; water: boolean; }
export interface ObjectDef { id: number; key: string; name: string; solid: boolean; sight: boolean; model: string; color: number; color2: number; scale: number; /** Wanted height in metres for .glb models, 0 = as made. */ height: number; light: number; use: boolean; map: number; }
export interface ItemDef {
  id: number; key: string; name: string; description: string; kind: string; model: string; color: number; color2: number;
  weight: number; value: number; stack: boolean; pickup: boolean;
  slot: Slot | ''; twoHanded: boolean;
  weapon: '' | 'melee' | 'distance' | 'wand'; range: number; attack: number; defense: number; armor: number; attackSpeed: number;
  element: Element; projectile: Projectile | ''; manaCost: number;
  level: number; vocations: string[]; bonus: Record<string, number>;
  use: { hp: [number, number]; mana: [number, number]; food: number; effect: Effect; cooldown: number; spell: string } | null;
  light: number;
  /** Set on generated corpse items. */
  corpse: string; decay: number;
}
export interface ConditionSpec { type: 'burn' | 'poison' | 'freeze' | 'slow' | 'haste' | 'regen' | 'bless'; seconds: number; every: number; amount: number; }
export interface AreaSpec { shape: 'single' | 'circle' | 'beam' | 'wave'; size: number; }
export interface AttackDef { kind: 'melee' | 'ranged' | 'heal'; every: number; chance: number; range: number; damage: [number, number]; element: Element; projectile: Projectile | ''; effect: Effect; area: AreaSpec; condition: ConditionSpec | null; }
export interface LootDef { item: string; chance: number; count: [number, number]; }
export interface Look { model: string; scale: number; height: number; colors: number[]; outfit: Outfit | null; wear: { hand: string; offhand: string; head: string; body: string }; }
export interface MonsterDef {
  id: number; key: string; name: string; article: string; look: Look; health: number; exp: number; speed: number; armor: number; defense: number;
  hostile: boolean; aggro: number; keepDistance: number; fleeBelow: number; leash: number; boss: boolean;
  resist: Partial<Record<Element, number>>; attacks: AttackDef[]; loot: LootDef[]; voices: string[]; blood: Effect; summons: { monster: string; max: number; every: number } | null;
}
export interface TopicDef { key: string; label: string; words: string[]; text: string; shop: boolean; heal: boolean; }
export interface NpcDef { id: number; key: string; name: string; title: string; look: Look; wander: number; greet: string; bye: string; topics: TopicDef[]; sells: Record<string, number>; buys: Record<string, number>; voices: string[]; }
export interface SpellDef {
  id: number; key: string; name: string; words: string; icon: string; mana: number; level: number; vocations: string[]; cooldown: number;
  target: 'self' | 'enemy' | 'direction'; range: number; area: AreaSpec; element: Element; min: Formula; max: Formula; skill: Skill;
  projectile: Projectile | ''; effect: Effect; condition: ConditionSpec | null; description: string; aggressive: boolean; itemOnly: boolean;
}
export interface VocationDef { id: number; key: string; name: string; description: string; health: [number, number]; mana: [number, number]; capacity: [number, number]; hpRegen: number; manaRegen: number; speed: number; skillRate: Record<Skill, number>; skills: Record<Skill, number>; start: { equip: string[]; bag: Record<string, number> }; outfit: Outfit; }
export interface QuestDef { id: number; key: string; name: string; npc: string; level: number; requires: string; kill: Record<string, number>; collect: Record<string, number>; offer: string; progress: string; done: string; exp: number; gold: number; items: Record<string, number>; repeat: boolean; }

export interface Config {
  server: { name: string; motd: string; port: number; host: string; maxPlayers: number; maxPerIp: number; tickMs: number; saveEverySeconds: number; allowRegistration: boolean; charactersPerAccount: number; admins: string[]; idleKickMinutes: number; trustProxy: boolean };
  view: { creatures: number; chunks: number };
  rates: { experience: number; skill: number; magic: number; loot: number; respawn: number; regeneration: number };
  experienceStages: { from: number; rate: number }[];
  pvp: { enabled: boolean; minLevel: number; damageFactor: number };
  death: { losePercent: number; dropBagChance: number };
  player: { speed: number; speedPerLevel: number; maxSpeed: number; bagSlots: number; depotSlots: number; attackMs: number };
  world: { dayMinutes: number; startHour: number; corpseSeconds: number; itemSeconds: number };
  formulas: { expForLevel: Formula; skillTries: Formula; meleeMax: Formula; distanceMax: Formula; wandMax: Formula; hitChance: Formula };
}

const CONDITIONS = ['burn', 'poison', 'freeze', 'slow', 'haste', 'regen', 'bless'] as const;
const FORMULA_VARS = ['level', 'magic', 'melee', 'distance', 'shielding', 'attack', 'hp', 'mana'] as const;

export class Table<T extends { id: number; key: string }> {
  list: T[] = [];
  map = new Map<string, T>();
  add(def: T) { def.id = this.list.length; this.list.push(def); this.map.set(def.key, def); return def; }
  get(key: string) { return this.map.get(key); }
  /** For keys already checked by validation. */
  must(key: string) { const d = this.map.get(key); if (!d) throw new Error(`Unknown content key "${key}"`); return d; }
}

export class PackError extends Error {
  issues: string[];
  constructor(issues: string[]) {
    super(`The datapack has ${issues.length} problem${issues.length === 1 ? '' : 's'}:\n` + issues.map(i => `  - ${i}`).join('\n'));
    this.issues = issues;
  }
}

export class Content {
  config: Config;
  grounds = new Table<GroundDef>();
  objects = new Table<ObjectDef>();
  items = new Table<ItemDef>();
  monsters = new Table<MonsterDef>();
  npcs = new Table<NpcDef>();
  spells = new Table<SpellDef>();
  vocations = new Table<VocationDef>();
  quests = new Table<QuestDef>();
  raw: RawPack;

  constructor(raw: RawPack) {
    this.raw = raw;
    const issues = new Issues();
    this.config = readConfig(new Node(raw.config, 'config', issues));
    // Id 0 is reserved for "nothing" in objects and items.
    this.objects.add(readObject('', new Node({ model: 'none', solid: false }, 'objects', issues)));
    this.items.add(readItem('', new Node({ name: '-', model: 'none' }, 'items', issues)));
    for (const [k, n] of new Node(raw.grounds, 'grounds', issues).entries()) this.grounds.add(readGround(k, n));
    for (const [k, n] of new Node(raw.objects, 'objects', issues).entries()) this.objects.add(readObject(k, n));
    for (const [k, n] of new Node(raw.items, 'items', issues).entries()) this.items.add(readItem(k, n));
    for (const [k, v] of Object.entries(raw.monsters)) {
      const m = this.monsters.add(readMonster(k, new Node(v, `monsters/${k}`, issues)));
      this.items.add({ ...readItem(`corpse_${k}`, new Node({ name: `dead ${m.name.toLowerCase()}`, model: 'corpse', pickup: false }, 'items', issues)), corpse: k, decay: this.config.world.corpseSeconds });
    }
    this.items.add({ ...readItem('corpse_player', new Node({ name: 'dead adventurer', model: 'corpse', pickup: false }, 'items', issues)), corpse: 'player', decay: this.config.world.corpseSeconds * 3 });
    for (const [k, v] of Object.entries(raw.npcs)) this.npcs.add(readNpc(k, new Node(v, `npcs/${k}`, issues)));
    for (const [k, n] of new Node(raw.spells, 'spells', issues).entries()) this.spells.add(readSpell(k, n));
    for (const [k, n] of new Node(raw.vocations, 'vocations', issues).entries()) this.vocations.add(readVocation(k, n));
    for (const [k, n] of new Node(raw.quests, 'quests', issues).entries()) this.quests.add(readQuest(k, n));
    this.crossCheck(issues);
    if (issues.list.length) throw new PackError(issues.list);
  }

  private crossCheck(issues: Issues) {
    const ref = (table: Table<any>, what: string, key: string, path: string) => {
      if (key && !table.get(key)) issues.add(path, `unknown ${what} "${key}"${suggest(key, table.map.keys())}`);
    };
    const models = this.raw.models ?? [];
    const file = (m: string, path: string) => { if (/\.glb$/i.test(m) && !models.includes(m)) issues.add(path, `no file data/models/${m}${suggest(m, models)}`); };
    for (const o of this.objects.list) file(o.model, `objects.${o.key}.model`);
    for (const i of this.items.list) if (/\.glb$/i.test(i.model)) issues.add(`items.${i.key}.model`, '.glb models work for objects, monsters and NPCs, not for items');
    for (const m of [...this.monsters.list, ...this.npcs.list]) file(m.look.model, `${m.key}.look.model`);
    const look = (l: Look, path: string) => Object.entries(l.wear).forEach(([k, v]) => ref(this.items, 'item', v, `${path}.look.wear.${k}`));
    if (!this.grounds.list.length) issues.add('grounds', 'at least one ground is required');
    if (this.grounds.list.length > 255) issues.add('grounds', 'at most 255 grounds are supported');
    if (!this.vocations.list.length) issues.add('vocations', 'at least one vocation is required');
    ref(this.items, 'item', 'gold', 'items.gold');
    for (const i of this.items.list) {
      i.vocations.forEach(v => ref(this.vocations, 'vocation', v, `items.${i.key}.vocations`));
      if (i.use) ref(this.spells, 'spell', i.use.spell, `items.${i.key}.use.spell`);
    }
    for (const m of this.monsters.list) {
      m.loot.forEach((l, i) => ref(this.items, 'item', l.item, `monsters/${m.key}.loot[${i}].item`));
      if (m.summons) ref(this.monsters, 'monster', m.summons.monster, `monsters/${m.key}.summons.monster`);
      look(m.look, `monsters/${m.key}`);
    }
    for (const n of this.npcs.list) {
      for (const k of Object.keys(n.sells)) ref(this.items, 'item', k, `npcs/${n.key}.sells`);
      for (const k of Object.keys(n.buys)) ref(this.items, 'item', k, `npcs/${n.key}.buys`);
      for (const k of Object.keys(n.buys)) if (n.sells[k] < n.buys[k]) issues.add(`npcs/${n.key}.buys.${k}`, `buys for ${n.buys[k]} but sells for ${n.sells[k]}: players could farm gold`);
      look(n.look, `npcs/${n.key}`);
    }
    const words = new Set<string>();
    for (const s of this.spells.list) {
      s.vocations.forEach(v => ref(this.vocations, 'vocation', v, `spells.${s.key}.vocations`));
      if (s.words && words.has(s.words)) issues.add(`spells.${s.key}.words`, `"${s.words}" is used by another spell`);
      words.add(s.words);
    }
    for (const v of this.vocations.list) {
      v.start.equip.forEach(k => {
        ref(this.items, 'item', k, `vocations.${v.key}.start.equip`);
        if (this.items.get(k) && !this.items.get(k)!.slot) issues.add(`vocations.${v.key}.start.equip`, `"${k}" has no slot, so it cannot be worn`);
      });
      Object.keys(v.start.bag).forEach(k => ref(this.items, 'item', k, `vocations.${v.key}.start.bag`));
    }
    for (const q of this.quests.list) {
      const p = `quests.${q.key}`;
      ref(this.npcs, 'npc', q.npc, `${p}.npc`);
      ref(this.quests, 'quest', q.requires, `${p}.requires`);
      Object.keys(q.kill).forEach(k => ref(this.monsters, 'monster', k, `${p}.kill`));
      Object.keys(q.collect).forEach(k => ref(this.items, 'item', k, `${p}.collect`));
      Object.keys(q.items).forEach(k => ref(this.items, 'item', k, `${p}.reward.items`));
      if (!Object.keys(q.kill).length && !Object.keys(q.collect).length) issues.add(p, 'needs a kill or collect goal');
    }
  }

  /** Definitions the client needs for rendering and tooltips. */
  forClient() {
    const c = this.config;
    return {
      server: { name: c.server.name, motd: c.server.motd, dayMinutes: c.world.dayMinutes },
      view: c.view, bagSlots: c.player.bagSlots,
      grounds: this.grounds.list,
      objects: this.objects.list,
      items: this.items.list,
      monsters: this.monsters.list.map(m => ({ key: m.key, name: m.name, look: m.look, boss: m.boss, hostile: m.hostile })),
      npcs: this.npcs.list.map(n => ({ key: n.key, name: n.name, title: n.title, look: n.look })),
      spells: this.spells.list.map(s => ({ id: s.id, key: s.key, name: s.name, words: s.words, icon: s.icon, mana: s.mana, level: s.level, vocations: s.vocations, cooldown: s.cooldown, target: s.target, range: s.range, element: s.element, description: s.description, itemOnly: s.itemOnly })),
      vocations: this.vocations.list.map(v => ({ key: v.key, name: v.name, description: v.description, outfit: v.outfit, equip: v.start.equip })),
      quests: this.quests.list.map(q => ({ key: q.key, name: q.name, npc: q.npc, kill: q.kill, collect: q.collect })),
    };
  }
}
export type ClientContent = ReturnType<Content['forClient']>;

function readConfig(n: Node): Config {
  const s = n.node('server'), v = n.node('view'), r = n.node('rates'), p = n.node('pvp'), d = n.node('death'), pl = n.node('player'), w = n.node('world'), f = n.node('formulas');
  const c: Config = {
    server: {
      name: s.str('name', 'Isoria'), motd: s.str('motd', ''), port: s.num('port', 7171, 1, 65535), host: s.str('host', '0.0.0.0'),
      maxPlayers: s.num('maxPlayers', 1000, 1), maxPerIp: s.num('maxPerIp', 8, 1), tickMs: s.num('tickMs', 50, 10, 500),
      saveEverySeconds: s.num('saveEverySeconds', 60, 5), allowRegistration: s.bool('allowRegistration', true),
      charactersPerAccount: s.num('charactersPerAccount', 5, 1, 20), admins: s.strings('admins'), idleKickMinutes: s.num('idleKickMinutes', 15, 0),
      trustProxy: s.bool('trustProxy', false),
    },
    view: { creatures: v.num('creatures', 22, 8, 40), chunks: v.num('chunks', 2, 1, 4) },
    rates: { experience: r.num('experience', 1, 0), skill: r.num('skill', 1, 0), magic: r.num('magic', 1, 0), loot: r.num('loot', 1, 0), respawn: r.num('respawn', 1, 0.01), regeneration: r.num('regeneration', 1, 0) },
    experienceStages: n.nodes('experienceStages').map(e => { const o = { from: e.num('from', 1, 1), rate: e.num('rate', 1, 0) }; e.done(); return o; }).sort((a, b) => b.from - a.from),
    pvp: { enabled: p.bool('enabled', false), minLevel: p.num('minLevel', 8, 1), damageFactor: p.num('damageFactor', 0.5, 0) },
    death: { losePercent: d.num('losePercent', 5, 0, 100), dropBagChance: d.num('dropBagChance', 0, 0, 100) },
    player: { speed: pl.num('speed', 4, 0.5, 20), speedPerLevel: pl.num('speedPerLevel', 0.02, 0), maxSpeed: pl.num('maxSpeed', 8, 1, 30), bagSlots: pl.num('bagSlots', 20, 4, 60), depotSlots: pl.num('depotSlots', 40, 4, 200), attackMs: pl.num('attackMs', 2000, 200) },
    world: { dayMinutes: w.num('dayMinutes', 24, 0.1), startHour: w.num('startHour', 9, 0, 24), corpseSeconds: w.num('corpseSeconds', 60, 5), itemSeconds: w.num('itemSeconds', 300, 5) },
    formulas: {
      expForLevel: f.formula('expForLevel', ['level'], '50/3 * (level^3 - 6*level^2 + 17*level - 12)'),
      skillTries: f.formula('skillTries', ['skill'], '40 * 1.12^(skill - 10)'),
      meleeMax: f.formula('meleeMax', FORMULA_VARS, 'level/5 + melee * attack * 0.055'),
      distanceMax: f.formula('distanceMax', FORMULA_VARS, 'level/5 + distance * attack * 0.05'),
      wandMax: f.formula('wandMax', FORMULA_VARS, 'level/5 + attack + magic * 0.8'),
      hitChance: f.formula('hitChance', ['skill', 'range'], 'min(95, 60 + skill * 0.8)'),
    },
  };
  [s, v, r, p, d, pl, w, f, n].forEach(x => x.done());
  return c;
}

function readGround(key: string, n: Node): GroundDef {
  const water = n.bool('water');
  const g: GroundDef = { id: 0, key, water, walkable: n.bool('walkable', !water), speed: n.num('speed', 1, 0.1, 3), texture: n.oneOf('texture', ['grass', 'dirt', 'sand', 'rock', 'snow', 'swamp', 'cobble', 'planks', 'tiles', 'cave'], 'grass'), color: n.color('color', '#ffffff'), map: n.color('map', '#5c8a3a'), hard: n.bool('hard'), grass: n.num('grass', 0, 0, 1) };
  n.done();
  return g;
}

function readObject(key: string, n: Node): ObjectDef {
  const solid = n.bool('solid', true);
  const o: ObjectDef = { id: 0, key, name: n.str('name', key.replaceAll('_', ' ')), solid, sight: n.bool('blocksSight', false), model: n.str('model', key), color: n.color('color', '#8a7a63'), color2: n.color('color2', '#5b4a38'), scale: n.num('scale', 1, 0.1, 10), height: n.num('height', 0, 0, 40), light: n.num('light', 0, 0, 20), use: n.bool('usable'), map: n.color('map', '#000000') };
  n.done();
  return o;
}

function readArea(n: Node): AreaSpec {
  const a: AreaSpec = { shape: n.oneOf('shape', ['single', 'circle', 'beam', 'wave'], 'single'), size: n.num('size', 1, 0, 10) };
  n.done();
  return a;
}
function readCondition(parent: Node): ConditionSpec | null {
  if (!parent.has('condition')) { parent.any('condition'); return null; }
  const n = parent.node('condition');
  const c: ConditionSpec = { type: n.oneOf('type', CONDITIONS), seconds: n.num('seconds', 6, 0.5), every: n.num('every', 2, 0.25), amount: n.num('amount', 0) };
  n.done();
  return c;
}

function readItem(key: string, n: Node): ItemDef {
  let use: ItemDef['use'] = null;
  if (n.has('use')) {
    const u = n.node('use');
    use = { hp: u.range('health', [0, 0]), mana: u.range('mana', [0, 0]), food: u.num('food', 0, 0), effect: u.oneOf('effect', EFFECTS, 'heal'), cooldown: u.num('cooldown', 1, 0), spell: u.str('spell', '') };
    u.done();
  } else n.any('use');
  const weapon = n.oneOf('weapon', ['', 'melee', 'distance', 'wand'], '');
  const i: ItemDef = {
    id: 0, key, name: n.str('name', key.replaceAll('_', ' ')), description: n.str('description', ''), kind: n.str('kind', weapon ? 'weapon' : 'other'),
    model: n.str('model', key), color: n.color('color', '#b8b8c0'), color2: n.color('color2', '#6b4a2e'),
    weight: n.num('weight', 1, 0), value: n.num('value', 0, 0), stack: n.bool('stack'), pickup: n.bool('pickup', true),
    slot: n.oneOf('slot', ['', ...SLOTS], weapon ? 'hand' : ''), twoHanded: n.bool('twoHanded'),
    weapon, range: n.num('range', weapon === 'melee' || !weapon ? 1 : 6, 1, 12), attack: n.num('attack', 0, 0), defense: n.num('defense', 0, 0), armor: n.num('armor', 0, 0), attackSpeed: n.num('attackSpeed', 1, 0.2, 5),
    element: n.oneOf('element', ELEMENTS, 'physical'), projectile: n.oneOf('projectile', ['', ...PROJECTILES], ''), manaCost: n.num('manaCost', 0, 0),
    level: n.num('level', 1, 1), vocations: n.strings('vocations'), bonus: n.numbers('bonus'), use, light: n.num('light', 0, 0, 20), corpse: '', decay: 0,
  };
  for (const b of Object.keys(i.bonus)) if (!['health', 'mana', 'speed', ...SKILLS].includes(b)) n.bad('bonus', `unknown bonus "${b}"`);
  if (weapon === 'distance' && !i.projectile) i.projectile = 'arrow';
  n.done();
  return i;
}

function readOutfit(n: Node): Outfit {
  const o = { skin: n.color('skin', '#e0a882'), hair: n.color('hair', '#5a3a22'), style: n.num('style', 1, 0, 4), shirt: n.color('shirt', '#7a4a3a'), pants: n.color('pants', '#4a4a55'), boots: n.color('boots', '#3a2a20') };
  n.done();
  return o;
}
function readLook(n: Node): Look {
  const model = n.str('model');
  const w = n.node('wear');
  const wear = { hand: w.str('hand', ''), offhand: w.str('offhand', ''), head: w.str('head', ''), body: w.str('body', '') };
  w.done();
  const colors = n.strings('colors').map(c => { if (!/^#[0-9a-f]{6}$/i.test(c)) n.bad('colors', `"${c}" is not a colour`); return parseInt(c.slice(1), 16) || 0; });
  const look: Look = { model, scale: n.num('scale', 1, 0.2, 6), height: n.num('height', 0, 0, 20), colors, outfit: n.has('outfit') || model === 'human' ? readOutfit(n.node('outfit')) : null, wear };
  n.any('outfit');
  n.done();
  return look;
}

function readMonster(key: string, n: Node): MonsterDef {
  const beh = n.node('behaviour');
  const res = n.node('resist');
  const resist: MonsterDef['resist'] = {};
  for (const e of ELEMENTS) if (res.has(e)) resist[e] = res.num(e, 0, -200, 100);
  res.done();
  let summons: MonsterDef['summons'] = null;
  if (n.has('summons')) { const s = n.node('summons'); summons = { monster: s.str('monster'), max: s.num('max', 2, 1, 20), every: s.num('every', 8, 1) }; s.done(); } else n.any('summons');
  const name = n.str('name');
  const m: MonsterDef = {
    id: 0, key, name, article: n.str('article', /^[aeiou]/i.test(name) ? 'an' : 'a'), look: readLook(n.node('look')),
    health: n.num('health', undefined, 1), exp: n.num('experience', 0, 0), speed: n.num('speed', 3, 0, 15), armor: n.num('armor', 0, 0), defense: n.num('defense', 0, 0),
    hostile: beh.bool('hostile', true), aggro: beh.num('aggroRange', 8, 0, 20), keepDistance: beh.num('keepDistance', 1, 1, 8), fleeBelow: beh.num('fleeBelowPercent', 0, 0, 100), leash: beh.num('leash', 24, 4, 60), boss: n.bool('boss'),
    resist, blood: n.oneOf('blood', EFFECTS, 'blood'), voices: n.strings('voices'), summons,
    attacks: n.nodes('attacks').map(a => {
      const kind = a.oneOf('kind', ['melee', 'ranged', 'heal'], 'melee');
      const element = a.oneOf('element', ELEMENTS, kind === 'heal' ? 'heal' : 'physical');
      const o: AttackDef = {
        kind, every: a.num('every', 2, 0.2), chance: a.num('chance', 100, 0, 100), range: a.num('range', kind === 'melee' ? 1 : 6, 1, 12), damage: a.range('damage', [0, 0]), element,
        projectile: a.oneOf('projectile', ['', ...PROJECTILES], ''), effect: a.oneOf('effect', EFFECTS, element === 'physical' ? 'hit' : element), area: readArea(a.node('area')), condition: readCondition(a),
      };
      a.done();
      return o;
    }),
    loot: n.nodes('loot').map(l => { const o = { item: l.str('item'), chance: l.num('chance', 100, 0, 100), count: l.range('count', [1, 1]) }; l.done(); return o; }),
  };
  beh.done();
  n.done();
  return m;
}

function readNpc(key: string, n: Node): NpcDef {
  const topics: TopicDef[] = n.node('topics').entries().map(([k, t]) => {
    const o = { key: k, label: t.str('label', k[0].toUpperCase() + k.slice(1).replaceAll('_', ' ')), words: [k, ...t.strings('words')], text: t.str('text', ''), shop: t.bool('shop'), heal: t.bool('heal') };
    t.done();
    return o;
  });
  const d: NpcDef = { id: 0, key, name: n.str('name'), title: n.str('title', ''), look: readLook(n.node('look')), wander: n.num('wander', 1, 0, 10), greet: n.str('greet', 'Hello, {player}.'), bye: n.str('bye', 'Farewell, {player}.'), topics, sells: n.numbers('sells'), buys: n.numbers('buys'), voices: n.strings('voices') };
  n.done();
  return d;
}

function readSpell(key: string, n: Node): SpellDef {
  const element = n.oneOf('element', ELEMENTS, 'physical');
  const target = n.oneOf('target', ['self', 'enemy', 'direction'], 'enemy');
  const s: SpellDef = {
    id: 0, key, name: n.str('name'), words: n.str('words', '').toLowerCase(), icon: n.str('icon', element), mana: n.num('mana', 0, 0), level: n.num('level', 1, 1), vocations: n.strings('vocations'), cooldown: n.num('cooldown', 2, 0),
    target, range: n.num('range', 6, 1, 12), area: readArea(n.node('area')), element, min: n.formula('min', FORMULA_VARS, 0), max: n.formula('max', FORMULA_VARS, 0), skill: n.oneOf('skill', SKILLS, 'magic'),
    projectile: n.oneOf('projectile', ['', ...PROJECTILES], ''), effect: n.oneOf('effect', EFFECTS, element === 'physical' ? 'hit' : element), condition: readCondition(n), description: n.str('description', ''),
    aggressive: n.bool('aggressive', element !== 'heal' && (target !== 'self' || n.has('min'))), itemOnly: n.bool('itemOnly'),
  };
  n.done();
  return s;
}

function readVocation(key: string, n: Node): VocationDef {
  const rate = n.node('skillRate'), base = n.node('skills'), start = n.node('start');
  const per = (node: Node, def: number) => Object.fromEntries(SKILLS.map(s => [s, node.num(s, def, 0)])) as Record<Skill, number>;
  const pair = (k: string, d: [number, number]): [number, number] => {
    const v = n.any(k);
    if (v == null) return d;
    if (Array.isArray(v) && v.length === 2 && v.every(x => typeof x === 'number')) return v as [number, number];
    n.bad(k, 'expected [at level 1, per level]');
    return d;
  };
  const v: VocationDef = {
    id: 0, key, name: n.str('name'), description: n.str('description', ''), health: pair('health', [150, 5]), mana: pair('mana', [50, 5]), capacity: pair('capacity', [400, 10]),
    hpRegen: n.num('healthRegen', 1, 0), manaRegen: n.num('manaRegen', 1, 0), speed: n.num('speed', 1, 0.1, 5), skillRate: per(rate, 1), skills: per(base, 10),
    start: { equip: start.strings('equip'), bag: start.numbers('bag') }, outfit: readOutfit(n.node('outfit')),
  };
  [rate, base, start, n].forEach(x => x.done());
  return v;
}

function readQuest(key: string, n: Node): QuestDef {
  const r = n.node('reward');
  const q: QuestDef = { id: 0, key, name: n.str('name'), npc: n.str('npc'), level: n.num('level', 1, 1), requires: n.str('requires', ''), kill: n.numbers('kill'), collect: n.numbers('collect'), offer: n.str('offer'), progress: n.str('progress', 'Come back when it is done.'), done: n.str('done', 'Well done.'), exp: r.num('experience', 0, 0), gold: r.num('gold', 0, 0), items: r.numbers('items'), repeat: n.bool('repeat') };
  r.done();
  n.done();
  return q;
}
