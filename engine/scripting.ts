/**
 * The scripting API given to data/scripts/*.js. Each script default-exports a function that receives
 * an Api and registers handlers. Handlers are cleared and re-registered on /reload.
 */
import type { Content } from './content.ts';
import type { Creature, Monster, Npc } from './creature.ts';
import type { Game } from './game.ts';
import type { Player } from './player.ts';
import type { Item, Pos } from './world/map.ts';

export interface Events {
  login: { player: Player }; logout: { player: Player };
  kill: { player: Player | null; monster: Monster; killer: Creature | null };
  loot: { player: Player | null; monster: Monster; items: Item[] };
  death: { player: Player; killer: Creature | null };
  level: { player: Player; from: number; to: number };
  cast: { player: Player; spell: Content['spells']['list'][number]; target: Creature | null };
  say: { player: Player; channel: number; text: string };
  talk: { player: Player; npc: Npc }; topic: { player: Player; npc: Npc; topic: string };
  quest: { player: Player; quest: string };
}
type Handler<K extends keyof Events> = (e: Events[K]) => boolean | void;
type CommandFn = (player: Player, args: string[], rest: string) => string | void;
type ObjectFn = (e: { player: Player; object: string; x: number; y: number; z: number }) => boolean | void;

export class Api {
  readonly game: Game;
  private s: Scripts;
  constructor(game: Game, s: Scripts) { this.game = game; this.s = s; }
  get content() { return this.game.content; }
  get now() { return this.game.now; }
  get players() { return [...this.game.players.values()]; }
  log(m: string) { this.game.log(`[script] ${m}`); }

  /** Listen to an event. Returning false cancels cast, say, talk and topic. */
  on<K extends keyof Events>(event: K, fn: Handler<K>) { ((this.s.handlers as Record<string, Handler<any>[]>)[event] ??= []).push(fn); }
  /** Chat command, e.g. command('pos', ...) for "/pos". */
  command(name: string, opts: { admin?: boolean; help?: string }, fn: CommandFn) { this.s.commands.set(name, { ...opts, fn }); }
  /** Use of an item from the bag, the ground or a slot. Return true when handled. */
  onUseItem(key: string, fn: (e: { player: Player; item: Item }) => boolean | void) { this.need('items', key); this.s.items.set(key, fn); }
  /** Use of a fixed object such as a door. Return false to fall through to the default. */
  onUseObject(key: string | string[], fn: ObjectFn) { for (const k of [key].flat()) { this.need('objects', k); this.s.objects.set(k, fn); } }
  /** A player steps on a tile with this object. */
  onStep(key: string | string[], fn: ObjectFn) { for (const k of [key].flat()) { this.need('objects', k); this.s.steps.set(this.content.objects.must(k).id, fn); } }
  /** Repeats every `seconds` until scripts are reloaded. */
  every(seconds: number, fn: () => void) {
    const gen = this.s.generation;
    const run = () => { if (gen !== this.s.generation) return; this.game.guard('script timer', fn); this.game.later(seconds * 1000, run); };
    this.game.later(seconds * 1000, run);
  }
  after(seconds: number, fn: () => void) { const gen = this.s.generation; this.game.later(seconds * 1000, () => { if (gen === this.s.generation) fn(); }); }

  announce(text: string) { this.game.announce(text); }
  give(p: Player, item: string, count = 1) { return p.give(this.content.items.must(item), count); }
  take(p: Player, item: string, count = 1) { return p.take(item, count); }
  exp(p: Player, amount: number) { this.game.combat.gainExp(p, amount); }
  heal(c: Creature, amount: number) { return this.game.combat.heal(c, amount); }
  damage(c: Creature, amount: number, element: any = 'physical', source: Creature | null = null) { return this.game.combat.damage(source, c, amount, element, element === 'physical' ? 'hit' : element); }
  effect(name: any, at: Pos) { this.game.effect(name, at.x, at.y, at.z); }
  teleport(c: Creature, at: Pos) { this.game.teleport(c, at, true); }
  summon(monster: string, at: Pos) { return this.game.summon(monster, at); }
  object(at: Pos) { return this.game.map.object(at.x, at.y, at.z).key; }
  setObject(at: Pos, key: string) { this.game.setObject(at.x, at.y, at.z, key); }
  setGround(at: Pos, key: string) { this.game.setGround(at.x, at.y, at.z, key); }
  openDepot(p: Player, x: number, y: number) { this.game.inventory.openDepot(p, x, y); }
  random(a: number, b: number) { return Math.floor(a + Math.random() * (b - a + 1)); }

  private need(table: 'items' | 'objects', key: string) { if (!this.content[table].get(key)) throw new Error(`unknown ${table.slice(0, -1)} "${key}"`); }
}

export class Scripts {
  game: Game;
  generation = 0;
  handlers: { [K in keyof Events]?: Handler<any>[] } = {};
  commands = new Map<string, { admin?: boolean; help?: string; fn: CommandFn }>();
  items = new Map<string, (e: { player: Player; item: Item }) => boolean | void>();
  objects = new Map<string, ObjectFn>();
  steps = new Map<number, ObjectFn>();
  /** Set by the host: re-reads scripts from disk. */
  reloader: (() => Promise<string>) | null = null;
  constructor(game: Game) { this.game = game; }

  load(list: { name: string; run: (api: any) => void }[]) {
    this.generation++;
    this.handlers = {};
    this.commands.clear(); this.items.clear(); this.objects.clear(); this.steps.clear();
    const api = new Api(this.game, this);
    let ok = 0;
    for (const s of list) {
      try { s.run(api); ok++; } catch (e) { this.game.log(`[error] script ${s.name}: ${(e as Error).message}`); }
    }
    return ok;
  }
  emit<K extends keyof Events>(event: K, e: Events[K]): boolean {
    let result = true;
    for (const h of this.handlers[event] ?? []) if (this.game.guard(`script ${event}`, () => h(e)) === false) result = false;
    return result;
  }
  useItem(player: Player, item: Item) { const h = this.items.get(item.def.key); return !!h && this.game.guard(`use ${item.def.key}`, () => h({ player, item })) !== false; }
  useObject(player: Player, object: string, x: number, y: number) { const h = this.objects.get(object); return !!h && this.game.guard(`use ${object}`, () => h({ player, object, x, y, z: player.z })) !== false; }
  stepped(p: Player) {
    if (!this.steps.size) return;
    const h = this.steps.get(this.game.map.layers[p.z].object[p.y * this.game.map.size + p.x]);
    if (h) this.game.guard('step', () => h({ player: p, object: this.game.map.object(p.x, p.y, p.z).key, x: p.x, y: p.y, z: p.z }));
  }
  command(p: Player, line: string) {
    const [name, ...args] = line.trim().split(/\s+/), c = this.commands.get(name.toLowerCase());
    if (!c || (c.admin && !p.admin)) return p.notice(`Unknown command /${name}. Try /help.`, 'bad');
    const reply = this.game.guard(`/${name}`, () => c.fn(p, args, line.trim().slice(name.length).trim()));
    if (reply) p.tell(7, '', reply);
  }
}
