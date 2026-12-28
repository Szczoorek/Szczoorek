/** The visible world: entities, movement prediction, targeting and picking. The server decides, this shows it. */
import * as THREE from 'three';
import { chebyshev, dirToward, DX, DY, lineOfSight, PathFinder, stepDuration, terrainAllows } from '../../shared/grid.ts';
import type { Appearance, Commands, CreatureInfo, EnterInfo, Handlers, Stack, Stats } from '../../shared/messages.ts';
import { EFFECTS, FLOAT, KIND, SKILLS, SLOTS } from '../../shared/protocol.ts';
import type { ClientContent, ItemDef, LookDef, SpellDef } from './content.ts';
import { Actor, CreatureView } from './gfx/creatures.ts';
import { Effects, ItemView, marker } from './gfx/fx.ts';
import { hash } from './gfx/kit.ts';
import { PropView } from './gfx/props.ts';
import { U } from './gfx/shaders.ts';
import type { Stage } from './gfx/stage.ts';
import { TerrainView } from './gfx/terrain.ts';
import type { Sounds } from './sound.ts';
import { smooth } from './util.ts';
import { ClientWorld } from './world.ts';

const YAW = (dir: number) => ((4 - dir) * Math.PI) / 4;

export class Entity {
  id: number; kind: number; name: string; title = ''; level: number; hp: number; boss = false; tame = false;
  x: number; y: number;
  wx: number; wz: number;
  fromX = 0; fromZ = 0; t = 1; ms = 1; speed = 0;
  dir = 4;
  actor: Actor;
  weapon = '';
  say = ''; sayUntil = 0; sayTone = '';
  born = 0;
  constructor(c: CreatureInfo, actor: Actor) {
    this.id = c.id; this.kind = c.kind; this.name = c.name; this.level = c.level; this.hp = c.hp; this.x = c.x; this.y = c.y; this.dir = c.dir;
    this.wx = c.x + 0.5; this.wz = c.y + 0.5; this.actor = actor;
    actor.yaw = actor.targetYaw = YAW(c.dir);
  }
  get height() { return this.actor.body.height * this.actor.scale; }
  moveTo(x: number, y: number, ms: number) {
    this.x = x; this.y = y;
    const d = Math.hypot(x + 0.5 - this.wx, y + 0.5 - this.wz);
    if (d > 3) { this.wx = x + 0.5; this.wz = y + 0.5; this.t = 1; return; }
    this.fromX = this.wx; this.fromZ = this.wz; this.t = 0; this.ms = ms; this.speed = (d / ms) * 1000;
  }
  advance(dt: number) {
    if (this.t >= 1) { this.speed = 0; return 0; }
    this.t += (dt * 1000) / this.ms;
    const k = Math.min(1, this.t), left = this.t > 1 ? ((this.t - 1) * this.ms) / 1000 : 0;
    this.wx = this.fromX + (this.x + 0.5 - this.fromX) * k; this.wz = this.fromZ + (this.y + 0.5 - this.fromZ) * k;
    if (this.t >= 1) this.t = 1;
    return left;
  }
  face(dir: number) { this.dir = dir; this.actor.targetYaw = YAW(dir); }
}

interface FloatText { text: string; tone: string; x: number; y: number; z: number; t: number; drift: number; }
interface Corpse { id: number; x: number; y: number; actor: Actor; dying: boolean; }
type Intent = { kind: 'walk'; x: number; y: number } | { kind: 'use'; x: number; y: number; item: boolean } | { kind: 'talk'; id: number };
export interface Pick { x: number; y: number; entity: Entity | null; usable: string; items: Stack[]; }

export interface GameEvents { stats(s: Stats): void; enter(e: EnterInfo): void; target(e: Entity | null): void; ready(): void; }

export class Game {
  stage: Stage; sounds: Sounds; cmd!: Commands;
  world = new ClientWorld();
  terrain: TerrainView; props: PropView;
  creatures = new CreatureView(); fx: Effects; ground = new ItemView();
  content!: ClientContent;
  ents = new Map<number, Entity>();
  me: Entity | null = null;
  meId = 0;
  info: EnterInfo | null = null;
  stats: Stats | null = null;
  equip: Stack[] = []; bag: Stack[] = [];
  target: Entity | null = null;
  hover: Pick | null = null;
  floats: FloatText[] = [];
  day = 0.4; private dayAt = 0; private dayAuto = true;
  chase = true;
  /** Held movement keys, in screen space. */
  held = { x: 0, y: 0 };
  events: GameEvents;
  loading = true;
  cooldowns = new Map<number, { from: number; until: number }>();

  private epoch = 0;
  private path: number[] = [];
  private intent: Intent | null = null;
  private finder = new PathFinder();
  private corpses = new Map<string, Corpse>();
  private dying: { actor: Actor; x: number; y: number; t: number }[] = [];
  private rings: { target: THREE.Mesh; hover: THREE.Mesh; walk: THREE.Mesh };
  private lastBump = 0; private lastPlan = 0; private slide = 1; private walkMark = 0;
  private focusSet = false;
  private hurt = 0;

  constructor(stage: Stage, sounds: Sounds, events: GameEvents) {
    this.stage = stage; this.sounds = sounds; this.events = events;
    this.terrain = new TerrainView(this.world); this.props = new PropView(this.world); this.fx = new Effects(7);
    this.rings = { target: marker(0xff5a3c, 0.5, 0.62, true), hover: marker(0xffe2a0, 0.5, 0.56), walk: marker(0xbfe8a0, 0.28, 0.36) };
    stage.scene.add(this.terrain.group, this.props.group, this.creatures.group, this.fx.group, this.ground.group, ...Object.values(this.rings));
    this.world.onChunk = c => { this.terrain.addChunk(c); this.props.addChunk(c); };
    this.world.onDrop = c => { this.terrain.dropChunk(c); this.props.dropChunk(c); };
    this.world.onTile = (x, y) => { this.terrain.tileChanged(x, y); this.props.tileChanged(x, y); };
    this.world.onItems = (x, y, l) => this.itemsChanged(x, y, l);
  }
  now() { return performance.now(); }
  setContent(c: ClientContent) {
    this.content = c;
    this.world.clear();
    this.world.grounds = c.grounds; this.world.objects = c.objects;
    this.terrain.setContent();
    this.ground.setContent(c.items);
  }

  // --- actors -------------------------------------------------------------------------------------------------------------
  private itemByKey(k: string) { return k ? this.content.items.find(i => i.key === k) : undefined; }
  actorFromLook(l: LookDef) {
    const a = new Actor(l.model, l.height), w = l.wear;
    a.scale = l.scale;
    a.dress(l.outfit, { hand: this.itemByKey(w.hand), offhand: this.itemByKey(w.offhand), head: this.itemByKey(w.head), body: this.itemByKey(w.body) });
    if (!l.outfit) a.colors(l.colors);
    return a;
  }
  dressPlayer(a: Actor, l: Appearance) {
    const it = (id: number) => (id ? this.content.items[id] : undefined);
    return a.dress(l.outfit, { hand: it(l.worn.hand), offhand: it(l.worn.offhand), head: it(l.worn.head), body: it(l.worn.body) });
  }
  private itemsChanged(x: number, y: number, list: Stack[]) {
    const loose: number[] = [], seen = new Set<string>();
    list.forEach((s, i) => {
      const d = s && this.content.items[s.id];
      if (!d) return;
      if (!d.corpse) { if (loose.length < 6) loose.push(s.id); return; }
      const k = `${x},${y}:${i}`;
      seen.add(k);
      if (this.corpses.get(k)?.id === s.id) return;
      const m = this.content.monsters.find(q => q.key === d.corpse), actor = m ? this.actorFromLook(m.look) : new Actor('human').dress({ skin: 0xd9ab86, hair: 0x4a3426, style: 1, shirt: 0x6a5a4a, pants: 0x4a4238, boots: 0x33291f }, {});
      actor.pos.set(x + 0.5, this.world.heightAt(x + 0.5, y + 0.5), y + 0.5);
      actor.motion.dead = 1;
      let dying = false;
      actor.yaw = actor.targetYaw = hash(x, y, i) * 6.28;
      // If the creature was just standing here, let it fall over instead of swapping it for a corpse.
      const last = this.dying.find(q => q.x === x && q.y === y), live = [...this.ents.values()].find(e => e.x === x && e.y === y && e.hp <= 0.01);
      const old = last?.actor ?? live?.actor;
      if (old) { actor.yaw = actor.targetYaw = old.yaw; actor.motion.dead = last ? old.motion.dead : 0; actor.motion.seed = old.motion.seed; actor.tint = old.tint; actor.mask = old.mask; dying = true; }
      if (last) this.dying = this.dying.filter(q => q !== last);
      this.corpses.set(k, { id: s.id, x, y, actor, dying });
    });
    for (const [k, c] of this.corpses) if (c.x === x && c.y === y && !seen.has(k)) this.corpses.delete(k);
    this.ground.set(x, y, this.world.heightAt(x + 0.5, y + 0.5), loose);
  }

  // --- server messages ----------------------------------------------------------------------------------------------------
  readonly handlers: Partial<Handlers> = {
    time: t => { this.day = t; this.dayAt = this.now(); this.dayAuto = true; },
    enter: e => {
      this.info = e; this.meId = e.id; this.epoch = e.epoch; this.loading = true; this.focusSet = false;
      this.world.clear(); this.ents.clear(); this.corpses.clear(); this.dying = []; this.floats = [];
      this.world.z = e.z; this.world.size = e.size; this.world.sea = e.sea; U.uSea.value = e.sea;
      this.target = null; this.me = null; this.stop(); this.cooldowns.clear();
      this.events.enter(e);
    },
    chunk: c => this.world.add(c),
    chunkDrop: (x, y, z) => this.world.drop(x, y, z),
    tile: (x, y, z, g, o) => { if (z === this.world.z) { const was = this.world.objectAt(x, y)?.model; this.world.tile(x, y, g, o); const is = this.world.objectAt(x, y)?.model; if (was !== is && /door/.test(`${was}${is}`)) this.sounds.at('door', this.distance(x, y)); } },
    tileItems: (x, y, z, l) => { if (z === this.world.z) this.world.setItems(x, y, l); },
    add: c => {
      const old = this.ents.get(c.id);
      let a: Actor, e: Entity;
      if (c.kind === KIND.PLAYER) { a = this.dressPlayer(new Actor('human'), c.look!); e = new Entity(c, a); }
      else if (c.kind === KIND.NPC) { const d = this.content.npcs[c.def]; a = this.actorFromLook(d.look); e = new Entity(c, a); e.name = d.name; e.title = d.title; }
      else { const d = this.content.monsters[c.def]; a = this.actorFromLook(d.look); e = new Entity(c, a); e.name = d.name; e.boss = d.boss; e.tame = !d.hostile; }
      e.born = old || c.id === this.meId ? 0 : this.now();
      if (old) { e.wx = old.wx; e.wz = old.wz; e.moveTo(c.x, c.y, 100); if (this.target === old) this.target = e; }
      this.ents.set(c.id, e);
      if (c.id === this.meId) this.me = e;
    },
    remove: (id, died) => {
      const e = this.ents.get(id);
      if (!e) return;
      this.ents.delete(id);
      if (this.target === e) { this.target = null; this.events.target(null); }
      if (died) {
        this.sounds.at('die', this.distance(e.x, e.y));
        // The corpse item may already have taken over the falling body.
        const corpse = [...this.corpses.values()].some(c => c.dying && c.x === e.x && c.y === e.y && c.actor.motion.dead < 0.9);
        if (!corpse) this.dying.push({ actor: e.actor, x: e.x, y: e.y, t: 0 });
      }
    },
    step: (id, x, y, ms) => { const e = this.ents.get(id); if (!e) return; e.face(dirToward(x - e.x, y - e.y)); e.moveTo(x, y, ms + 40); },
    teleport: (id, x, y) => { const e = this.ents.get(id); if (!e || e === this.me) return; e.x = x; e.y = y; e.wx = x + 0.5; e.wz = y + 0.5; e.t = 1; },
    turn: (id, d) => { const e = this.ents.get(id); if (e && e !== this.me) e.face(d); },
    health: (id, hp) => { const e = this.ents.get(id); if (e) { if (hp < e.hp) e.actor.flash = 1; e.hp = hp; } },
    anim: (id, kind, dir) => {
      const e = this.ents.get(id);
      if (!e) return;
      if (e.t >= 1 || e !== this.me) e.face(dir);
      e.actor.act(kind, kind === 0 ? 0.42 : 0.5);
      this.sounds.at(kind === 0 ? 'swing' : kind === 1 ? 'shoot' : 'cast', this.distance(e.x, e.y));
    },
    appear: (id, level, look) => { const e = this.ents.get(id); if (e) { e.level = level; this.dressPlayer(e.actor, look); } },
    walkCancel: (epoch, x, y, z, dir, moved) => {
      this.epoch = epoch; this.path = [];
      const e = this.me;
      if (z !== this.world.z) { this.world.clear(); this.world.z = z; this.loading = true; }
      if (moved) { this.intent = null; this.focusSet = false; }
      if (!e) return;
      if (moved || chebyshev(e.x, e.y, x, y) > 2) { e.x = x; e.y = y; e.wx = x + 0.5; e.wz = y + 0.5; e.t = 1; e.face(dir); }
      else if (e.x !== x || e.y !== y) e.moveTo(x, y, 130);
    },
    target: id => { this.target = this.ents.get(id) ?? null; this.events.target(this.target); },
    effect: (k, x, y) => {
      if (!this.world.chunkAt(x, y)) return;
      this.fx.burst(k, x + 0.5, this.world.heightAt(x + 0.5, y + 0.5), y + 0.5);
      this.sounds.at(EFFECTS[k], this.distance(x, y));
    },
    projectile: (k, x0, y0, x1, y1) => {
      const h = (x: number, y: number, up: number) => new THREE.Vector3(x + 0.5, this.world.heightAt(x + 0.5, y + 0.5) + up, y + 0.5);
      this.fx.shoot(k, h(x0, y0, 1.15), h(x1, y1, 0.85));
    },
    float: (kind, id, n, element) => {
      const e = this.ents.get(id), mine = id === this.meId;
      if (!e) return;
      const tone = kind === FLOAT.DAMAGE ? (mine ? 'hurt' : ['damage', 'fire', 'ice', 'energy', 'earth', 'holy', 'death', 'heal'][element]) : ['', 'heal', 'mana', 'exp', 'block', 'miss', 'level'][kind];
      const text = kind === FLOAT.BLOCK ? 'Blocked' : kind === FLOAT.MISS ? 'Miss' : kind === FLOAT.LEVEL ? `Level ${n}!` : kind === FLOAT.EXP ? `+${n} exp` : kind === FLOAT.DAMAGE ? String(n) : `+${n}`;
      const stack = kind === FLOAT.DAMAGE ? 0 : this.floats.filter(f => f.t < 0.35 && f.tone === tone && Math.hypot(f.x - e.wx, f.z - e.wz) < 1).length;
      this.floats.push({ text, tone, x: e.wx, y: e.actor.pos.y + e.height + stack * 0.42, z: e.wz, t: 0, drift: (Math.random() - 0.5) * 0.7 });
      if (kind === FLOAT.DAMAGE && mine && this.stats) { const k = Math.min(1, n / this.stats.maxHp * 4); this.hurt = Math.max(this.hurt, 0.35 + k); this.stage.shake = Math.max(this.stage.shake, k); this.sounds.play('hurt'); }
      if (kind === FLOAT.LEVEL) { this.fx.burst('levelup', e.wx, e.actor.pos.y, e.wz); if (mine) this.sounds.play('level'); }
    },
    stats: s => { this.stats = s; this.events.stats(s); },
    inventory: (e, b) => { this.equip = e; this.bag = b; },
    cooldown: (id, ms) => { this.cooldowns.set(id, { from: this.now(), until: this.now() + ms }); },
  };
  distance(x: number, y: number) { return this.me ? Math.hypot(this.me.x - x, this.me.y - y) : 0; }

  // --- commands ---------------------------------------------------------------------------------------------------------
  stop() { this.path = []; this.intent = null; }
  walkTo(x: number, y: number) { this.intent = { kind: 'walk', x, y }; this.plan(true); this.mark(x, y); }
  private mark(x: number, y: number) { const m = this.rings.walk; m.position.set(x + 0.5, this.world.heightAt(x + 0.5, y + 0.5) + 0.06, y + 0.5); this.walkMark = 1; }
  attack(e: Entity | null) { this.cmd.attack(e?.id ?? 0); if (e) { this.path = []; this.intent = null; } }
  hostile(e: Entity) { return e.kind === KIND.MONSTER; }
  nextTarget(sign = 1) {
    if (!this.me) return;
    const l = [...this.ents.values()].filter(e => this.hostile(e) && e.hp > 0 && this.distance(e.x, e.y) < 14).sort((a, b) => +a.tame - +b.tame || this.distance(a.x, a.y) - this.distance(b.x, b.y) || a.id - b.id);
    if (!l.length) return;
    const i = this.target ? l.indexOf(this.target) : -1;
    this.attack(l[(i + sign + l.length) % l.length]);
  }
  interact(p: Pick) {
    if (!this.me) return;
    if (p.entity && p.entity !== this.me) {
      if (p.entity.kind === KIND.NPC) { this.intent = { kind: 'talk', id: p.entity.id }; this.plan(true); }
      else if (this.hostile(p.entity) || this.target === p.entity) this.attack(this.target === p.entity ? null : p.entity);
      else this.walkTo(p.entity.x, p.entity.y);
      return;
    }
    if (p.items.length || p.usable) { this.intent = { kind: 'use', x: p.x, y: p.y, item: !p.usable && p.items.length > 0 }; this.plan(true); return; }
    this.walkTo(p.x, p.y);
  }
  /** The F key: whatever useful thing is closest. */
  interactNearest() {
    const me = this.me;
    if (!me) return;
    let best: Pick | null = null, bd = 6;
    const test = (x: number, y: number, p: Partial<Pick>, bias = 0) => { const d = this.distance(x, y) + bias; if (d < bd) { bd = d; best = { x, y, entity: null, usable: '', items: [], ...p }; } };
    for (const e of this.ents.values()) if (e.kind === KIND.NPC) test(e.x, e.y, { entity: e });
    for (const [k, items] of this.world.items) { const [x, y] = k.split(',').map(Number); if (items.length) test(x, y, { items }, -2); }
    for (let y = me.y - 2; y <= me.y + 2; y++) for (let x = me.x - 2; x <= me.x + 2; x++) { const o = this.world.objectAt(x, y); if (o?.use) test(x, y, { usable: o.name }, 0.3); }
    if (best) this.interact(best);
  }
  weaponRange() { const w = this.equip[SLOTS.indexOf('hand')], d = w && this.content.items[w.id]; return d && d.weapon !== 'melee' && d.weapon ? d.range : 1; }
  cast(s: SpellDef) {
    if (s.target === 'enemy' && !this.target) this.nextTarget();
    this.cmd.cast(s.id);
  }

  // --- movement ---------------------------------------------------------------------------------------------------------------------
  private occupied = (x: number, y: number) => {
    for (const e of this.ents.values()) if (e.x === x && e.y === y && e !== this.me && !(e.kind === KIND.PLAYER && this.world.safeAt(x, y))) return true;
    return false;
  };
  private can(dir: number) { const m = this.me!; return terrainAllows(this.world, m.x, m.y, 0, dir) && !this.occupied(m.x + DX[dir], m.y + DY[dir]); }
  private plan(force = false) {
    const m = this.me, now = this.now(), i = this.intent;
    if (!m || (!force && now - this.lastPlan < 250)) return;
    this.lastPlan = now;
    const go = (x: number, y: number, reach: number) => { this.path = this.finder.find(this.world, m.x, m.y, 0, x, y, { reach, blocked: this.occupied, maxNodes: 2500 }) ?? []; return this.path.length > 0; };
    if (i) {
      if (i.kind === 'walk') { if (m.x === i.x && m.y === i.y) this.intent = null; else if (!go(i.x, i.y, 0) && !go(i.x, i.y, 1) && !go(i.x, i.y, 3)) this.intent = null; }
      else if (i.kind === 'talk') { const e = this.ents.get(i.id); if (!e) this.intent = null; else if (this.distance(e.x, e.y) <= 2.9) { this.intent = null; this.path = []; m.face(dirToward(e.x - m.x, e.y - m.y)); this.cmd.talk(i.id); } else if (!go(e.x, e.y, 2)) this.intent = null; }
      else if (chebyshev(m.x, m.y, i.x, i.y) <= 1) {
        this.intent = null; this.path = [];
        if (i.x !== m.x || i.y !== m.y) { const d = dirToward(i.x - m.x, i.y - m.y); m.face(d); this.cmd.turn(d); }
        if (i.item) this.cmd.use({ t: 3, x: i.x, y: i.y }); else this.cmd.useTile(i.x, i.y);
      } else if (!go(i.x, i.y, 1)) this.intent = null;
      return;
    }
    const t = this.target;
    if (t && this.chase && this.hostile(t)) {
      const r = this.weaponRange(), sees = () => lineOfSight((x, y) => !!this.world.objectAt(x, y)?.sight, m.x, m.y, t.x, t.y);
      if (chebyshev(m.x, m.y, t.x, t.y) <= r && (r === 1 || sees())) { this.path = []; return; }
      go(t.x, t.y, r === 1 ? 1 : Math.max(1, Math.min(r - 1, chebyshev(m.x, m.y, t.x, t.y) - 1)));
    }
  }
  /** Picks the next step and tells the server about it before it confirms. */
  private walk(late: number) {
    const m = this.me!, s = this.stats;
    if (!s || s.hp <= 0 || this.loading) return;
    let dir = -1;
    if (this.held.x || this.held.y) {
      this.intent = null; this.path = [];
      const c = Math.cos(this.stage.yawGoal), n = Math.sin(this.stage.yawGoal), { x, y } = this.held;
      const want = dirToward(x * c + y * n, -x * n + y * c);
      if (this.can(want)) dir = want;
      else {
        const nx = m.x + DX[want], ny = m.y + DY[want], o = this.world.objectAt(nx, ny);
        if (o?.solid && o.use && this.now() - this.lastBump > 700) { this.lastBump = this.now(); m.face(want); this.cmd.useTile(nx, ny); return; }
        for (const q of [this.slide, -this.slide]) { const d = (want + q + 8) & 7; if (this.can(d)) { this.slide = q; dir = d; break; } }
        if (dir < 0) { if (m.dir !== want) { m.face(want); this.cmd.turn(want); } return; }
      }
    } else {
      if (this.path.length && !this.can(this.path[0])) this.path = [];
      if (!this.path.length) this.plan();
      else if (this.target && !this.intent) this.plan();
      if (this.path.length && this.can(this.path[0])) dir = this.path.shift()!;
    }
    if (dir < 0) return;
    const x = m.x + DX[dir], y = m.y + DY[dir], ms = stepDuration(s.speed, this.world.groundAt(x, y)!.speed, dir);
    this.cmd.walk(this.epoch, dir);
    m.face(dir);
    m.moveTo(x, y, ms);
    if (late > 0 && late < 0.1) m.advance(late);
    this.sounds.play('step');
  }

  // --- picking ----------------------------------------------------------------------------------------------------------------------------
  private ray = new THREE.Raycaster();
  pick(nx: number, ny: number): Pick | null {
    this.ray.setFromCamera(new THREE.Vector2(nx, ny), this.stage.camera);
    const { origin: o, direction: d } = this.ray.ray;
    let entity: Entity | null = null, near = 1e9;
    for (const e of this.ents.values()) {
      if (e === this.me) continue;
      const p = e.actor.pos, r = Math.max(0.42, e.actor.body.radius * e.actor.scale * 1.05), h = e.height;
      const s0 = new THREE.Vector3(p.x, p.y + Math.min(r, h / 2), p.z), s1 = new THREE.Vector3(p.x, p.y + Math.max(h - r, h / 2), p.z), on = new THREE.Vector3();
      const dist = Math.sqrt(this.ray.ray.distanceSqToSegment(s0, s1, on));
      if (dist < r) { const along = on.distanceTo(o); if (along < near) { near = along; entity = e; } }
    }
    let x = -1, y = -1;
    for (let t = Math.max(0, this.stage.zoom - 14); t < 140; t += 0.2) {
      const px = o.x + d.x * t, py = o.y + d.y * t, pz = o.z + d.z * t, h = this.world.heightAt(px, pz);
      const tx = Math.floor(px), ty = Math.floor(pz);
      if (py - h < 2 && py > h) { const q = this.world.objectAt(tx, ty); if (q?.use && py - h < (q.solid ? 2 : 1)) { x = tx; y = ty; break; } }
      if (py - h < 0.55 && this.world.itemsAt(tx, ty).length) { x = tx; y = ty; break; }
      if (py <= h) { x = tx; y = ty; break; }
    }
    if (entity) return { x: entity.x, y: entity.y, entity, usable: '', items: [] };
    if (x < 0 || !this.world.chunkAt(x, y)) return null;
    const ob = this.world.objectAt(x, y);
    return { x, y, entity: null, usable: ob?.use ? ob.name : '', items: this.world.itemsAt(x, y) };
  }

  // --- frame --------------------------------------------------------------------------------------------------------------------------------
  update(dt: number) {
    const now = this.now(), m = this.me;
    U.uTime.value += dt;
    if (this.loading && m && this.world.chunkAt(m.x, m.y) && this.world.chunks.size >= 4) { this.loading = false; this.events.ready(); }
    const list: Actor[] = [];
    for (const e of this.ents.values()) {
      const late = e.advance(dt);
      if (e === m && e.t >= 1) this.walk(late);
      const a = e.actor, h = this.world.heightAt(e.wx, e.wz);
      a.pos.set(e.wx, Math.abs(h - a.pos.y) > 2 ? h : a.pos.y + (h - a.pos.y) * Math.min(1, dt * 18), e.wz);
      a.opacity = e.born ? smooth(0, 350, now - e.born) : 1;
      a.glow = this.hover?.entity === e || this.target === e ? 0.5 : 0;
      a.update(dt, e.t < 1 ? e.speed : 0);
      list.push(a);
    }
    for (const c of this.corpses.values()) { if (c.actor.motion.dead < 1) { c.actor.motion.dead = Math.min(1, c.actor.motion.dead + dt * 2.2); } list.push(c.actor); }
    this.dying = this.dying.filter(d => { d.t += dt; d.actor.motion.dead = Math.min(1, d.actor.motion.dead + dt * 2.2); d.actor.opacity = 1 - smooth(0.6, 1.1, d.t); list.push(d.actor); return d.t < 1.1; });
    if (m) {
      const f = this.stage.focus;
      if (!this.focusSet || f.distanceTo(m.actor.pos) > 8) { f.copy(m.actor.pos); this.focusSet = true; }
      f.x = m.actor.pos.x; f.z = m.actor.pos.z; f.y += (m.actor.pos.y - f.y) * Math.min(1, dt * 7);
      this.props.update(m.x, m.y, dt);
    }
    this.creatures.render(list, dt);
    this.ground.update();
    const day = this.dayAuto && this.content ? (this.day + (now - this.dayAt) / 60000 / this.content.server.dayMinutes) % 1 : this.day;
    this.stage.update(dt, day, this.world.z > 0);
    this.terrain.update(this.stage.focus);
    const p = this.stage.focus;
    this.fx.update(dt, new THREE.Vector3(p.x, p.y + 0.8, p.z), this.props.lights.values(), this.stage.night, m ? this.stage.night * (this.world.z ? 1 : 0.55) : 0);
    this.hurt = Math.max(0, this.hurt - dt * 1.8);
    const low = this.stats && this.me ? Math.max(0, 0.3 - this.stats.hp / this.stats.maxHp) * 2 : 0;
    this.stage.hurt = Math.max(this.hurt, low * (0.8 + 0.2 * Math.sin(now * 0.006)));
    this.floats = this.floats.filter(q => (q.t += dt) < 1.15);

    const ring = (r: THREE.Mesh, e: Entity | null | undefined) => { r.visible = !!e; if (e) { r.position.copy(e.actor.pos); r.position.y += 0.07; r.scale.setScalar(Math.max(0.85, e.actor.body.radius * e.actor.scale * 1.7)); } };
    ring(this.rings.target, this.target);
    const h = this.hover;
    ring(this.rings.hover, h?.entity && h.entity !== this.target ? h.entity : null);
    if (h && !h.entity && (h.usable || h.items.length)) { const r = this.rings.hover; r.visible = true; r.position.set(h.x + 0.5, this.world.heightAt(h.x + 0.5, h.y + 0.5) + 0.07, h.y + 0.5); r.scale.setScalar(0.95); }
    this.walkMark = Math.max(0, this.walkMark - dt * 1.6);
    const w = this.rings.walk; w.visible = this.walkMark > 0; w.scale.setScalar(0.6 + this.walkMark * 0.6); (w.material as THREE.ShaderMaterial).uniforms.o.value = this.walkMark;
  }
  hour() { const t = this.content ? (this.day + (this.now() - this.dayAt) / 60000 / this.content.server.dayMinutes) % 1 : 0; return t * 24; }
}
export const skillNames = SKILLS;
export type { ItemDef };
