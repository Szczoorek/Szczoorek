/** Moving, using and looking at items. Every request is validated here; the client is never trusted. */
import { chebyshev, lineOfSight } from '../shared/grid.ts';
import { LOC, S, SLOTS, type Slot } from '../shared/protocol.ts';
import type { ItemDef } from './content.ts';
import type { Game } from './game.ts';
import { insert, MAX_STACK, writeItem, type Bag, type OpenContainer, type Player } from './player.ts';
import type { Item } from './world/map.ts';

/** A place an item can be. `i` is a slot index; ground locations use x, y (always on the player's floor). */
export interface Loc { t: number; i: number; x: number; y: number; }
export const ANY = 255;

export class Inventory {
  game: Game;
  constructor(game: Game) { this.game = game; }

  // --- lookup -------------------------------------------------------------------------------------------
  private ground(p: Player, l: Loc) { return this.game.map.items.get(this.game.map.key(l.x, l.y, p.z)) ?? []; }
  peek(p: Player, l: Loc): Item | null {
    if (l.t === LOC.EQUIP) return p.equip[SLOTS[l.i]] ?? null;
    if (l.t === LOC.BAG) return p.bag[l.i] ?? null;
    if (l.t === LOC.CONTAINER) return p.open?.items[l.i] ?? null;
    // Corpses usually lie under dropped loot; the topmost item wins.
    return this.game.map.inside(l.x, l.y, p.z) ? this.ground(p, l).at(-1) ?? null : null;
  }

  // --- moving ----------------------------------------------------------------------------------------------
  move(p: Player, from: Loc, to: Loc, count: number) {
    const g = this.game, item = this.peek(p, from), fail = (m: string) => p.notice(m, 'bad');
    if (!item || p.dead) return;
    const def = item.def;
    count = Math.min(Math.max(1, count), item.count);
    if (from.t === LOC.GROUND) {
      if (!def.pickup) return fail('You cannot take this.');
      if (chebyshev(p.x, p.y, from.x, from.y) > 1) return fail('You are too far away.');
    }
    if (from.t === LOC.CONTAINER && !this.mayOpen(p)) return;

    if (to.t === LOC.GROUND) {
      if (!g.map.inside(to.x, to.y, p.z) || g.map.solid(to.x, to.y, p.z)) return fail('There is no room.');
      if (chebyshev(p.x, p.y, to.x, to.y) > 5 || !lineOfSight((x, y) => g.map.blocksSight(x, y, p.z), p.x, p.y, to.x, to.y)) return fail('You cannot throw there.');
      this.remove(p, from, item, count);
      g.dropItem({ def, count }, to.x, to.y, p.z);
      return;
    }
    if (to.t === LOC.EQUIP) return this.equip(p, from, item, SLOTS[to.i]);
    const target = to.t === LOC.BAG ? p.bag : to.t === LOC.CONTAINER && p.open?.depot ? p.open.items : null;
    if (!target) return fail('You cannot put items there.');
    const inside = from.t === LOC.EQUIP || from.t === LOC.BAG;
    if (target === p.bag && !inside && def.weight * count > p.capacity - p.load + 1e-6) {
      count = def.stack && def.weight ? Math.floor((p.capacity - p.load) / def.weight) : 0;
      if (count < 1) return fail('This is too heavy for you.');
    }
    const source = this.bagOf(p, from);
    if (to.i === ANY || to.i >= target.length) {
      if (source === target) return;
      const left = insert(target, def, count);
      if (left === count) return fail('There is no room.');
      this.remove(p, from, item, count - left);
    } else {
      const there = target[to.i];
      if (there === item) return;
      if (!there) { this.remove(p, from, item, count); target[to.i] = { def, count }; }
      else if (there.def === def && def.stack) { const n = Math.min(count, MAX_STACK - there.count); if (n) { this.remove(p, from, item, n); there.count += n; } }
      else if (source === target && from.i !== to.i) { target[from.i] = there; target[to.i] = item; }
      else { if (insert(target, def, count) === count) return fail('There is no room.'); this.remove(p, from, item, count); }
    }
    this.after(p, target);
  }

  private bagOf(p: Player, l: Loc): Bag | null { return l.t === LOC.BAG ? p.bag : l.t === LOC.CONTAINER ? p.open?.items ?? null : null; }
  private remove(p: Player, from: Loc, item: Item, count: number) {
    const gone = count >= item.count;
    if (!gone) item.count -= count;
    if (from.t === LOC.EQUIP) { if (gone) delete p.equip[SLOTS[from.i]]; this.worn(p); }
    else if (from.t === LOC.GROUND) { const list = this.ground(p, from); if (gone) list.splice(list.indexOf(item), 1); this.game.itemsChanged(from.x, from.y, p.z); }
    else { const bag = this.bagOf(p, from)!; if (gone) bag[from.i] = null; this.after(p, bag); }
    p.changed();
  }
  private after(p: Player, bag: Bag) {
    p.changed();
    if (p.open && p.open.items === bag) for (const o of this.game.playersNear(p.x, p.y, p.z, 4)) if (o.open?.items === bag) this.sendContainer(o);
  }
  private worn(p: Player) { p.recompute(); this.game.health(p); this.game.sendAppearance(p); }

  // --- equipment --------------------------------------------------------------------------------------------------
  private cannotWear(p: Player, def: ItemDef, slot: Slot): string | null {
    if (def.slot !== slot) return 'You cannot wear that there.';
    if (p.level < def.level) return `You need level ${def.level} to use this.`;
    if (def.vocations.length && !def.vocations.includes(p.voc.key)) return 'Your vocation cannot use this.';
    return null;
  }
  private equip(p: Player, from: Loc, item: Item, slot: Slot) {
    const def = item.def, why = this.cannotWear(p, def, slot);
    if (why) return p.notice(why, 'bad');
    if (from.t === LOC.EQUIP) return;
    if (from.t !== LOC.BAG && def.weight > p.capacity - p.load + 1e-6) return p.notice('This is too heavy for you.', 'bad');
    const displaced: Item[] = [];
    const old = p.equip[slot];
    if (old) displaced.push(old);
    if (slot === 'hand' && def.twoHanded && p.equip.offhand) displaced.push(p.equip.offhand);
    if (slot === 'offhand' && p.equip.hand?.def.twoHanded) displaced.push(p.equip.hand);
    const free = p.bag.filter(b => !b).length + (from.t === LOC.BAG && item.count === 1 ? 1 : 0);
    if (displaced.length > free) return p.notice('Your bag is full.', 'bad');
    this.remove(p, from, item, 1);
    for (const d of displaced) { delete p.equip[d.def.slot as Slot]; insert(p.bag, d.def, d.count); }
    p.equip[slot] = { def, count: 1 };
    this.worn(p);
    p.changed();
  }

  // --- using -----------------------------------------------------------------------------------------------------------
  use(p: Player, l: Loc) {
    const g = this.game, item = this.peek(p, l);
    if (!item || p.dead) return;
    const def = item.def;
    if (l.t === LOC.GROUND) {
      if (chebyshev(p.x, p.y, l.x, l.y) > 1) return p.notice('You are too far away.', 'bad');
      if (item.contents) return this.openItem(p, item, l.x, l.y);
    }
    if (g.scripts.useItem(p, item)) return;
    if (def.use) return this.consume(p, l, item);
    if (def.slot && l.t !== LOC.EQUIP) return this.equip(p, l, item, def.slot);
    if (def.slot && l.t === LOC.EQUIP) return this.move(p, l, { t: LOC.BAG, i: ANY, x: 0, y: 0 }, 1);
    if (l.t !== LOC.BAG) return this.move(p, l, { t: LOC.BAG, i: ANY, x: 0, y: 0 }, item.count);
    p.notice('You cannot use this.', 'bad');
  }
  private consume(p: Player, l: Loc, item: Item) {
    const g = this.game, u = item.def.use!, key = `item:${item.def.kind}`;
    if (p.level < item.def.level) return p.notice(`You need level ${item.def.level} to use this.`, 'bad');
    if (item.def.vocations.length && !item.def.vocations.includes(p.voc.key)) return p.notice('Your vocation cannot use this.', 'bad');
    if (g.now < (p.cooldowns.get(key) ?? 0)) return;
    if (u.food && p.food > 1200) return p.notice('You are full.', 'bad');
    if (u.spell && !g.combat.cast(p, g.content.spells.must(u.spell), true)) return;
    p.cooldowns.set(key, g.now + u.cooldown * 1000);
    const roll = (r: [number, number]) => r[0] + Math.random() * (r[1] - r[0]);
    if (u.hp[1]) g.combat.heal(p, roll(u.hp), u.effect);
    if (u.mana[1]) { g.combat.restoreMana(p, roll(u.mana)); g.effect('energy', p.x, p.y, p.z); }
    if (u.food) { p.food = Math.min(1800, p.food + u.food); g.effect('heal', p.x, p.y, p.z); }
    this.remove(p, l, item, 1);
  }

  // --- containers -----------------------------------------------------------------------------------------------------------
  private mayOpen(p: Player) {
    const o = p.open;
    if (!o) return false;
    if (p.z !== o.z || chebyshev(p.x, p.y, o.x, o.y) > 1) { this.close(p); return false; }
    return true;
  }
  private openItem(p: Player, item: Item, x: number, y: number) {
    if (item.owner && item.owner !== p.id && this.game.now < (item.ownerUntil ?? 0)) return p.notice('This belongs to someone else for now.', 'bad');
    const items = item.contents as Bag;
    this.openContainer(p, { title: item.label ?? item.def.name, items, x, y, z: p.z, depot: false, source: item });
  }
  openContainer(p: Player, c: OpenContainer) { p.open = c; this.sendContainer(p); }
  openDepot(p: Player, x: number, y: number) { this.openContainer(p, { title: 'Your storage', items: p.depot, x, y, z: p.z, depot: true, source: null }); }
  private sendContainer(p: Player) {
    const o = p.open!;
    p.out.u8(S.CONTAINER).str(o.title).u8(+o.depot).u16(o.x).u16(o.y).uint(o.items.length);
    for (const i of o.items) writeItem(p.out, i);
  }
  close(p: Player) { if (p.open) { p.open = null; p.out.u8(S.CONTAINER_CLOSE); } }
  closeSource(item: Item) { for (const p of this.game.players.values()) if (p.open?.source === item) this.close(p); }

  /** Using something fixed in the world: doors, chests, bushes. */
  useTile(p: Player, x: number, y: number) {
    const g = this.game;
    if (!g.map.inside(x, y, p.z)) return;
    if (chebyshev(p.x, p.y, x, y) > 1) return p.notice('You are too far away.', 'bad');
    const o = g.map.object(x, y, p.z);
    if (o.id && g.scripts.useObject(p, o.key, x, y)) return;
    if (this.ground(p, { t: LOC.GROUND, i: 0, x, y }).length) return this.use(p, { t: LOC.GROUND, i: 0, x, y });
    if (o.id) p.notice(`You see nothing special about the ${o.name}.`);
  }
}
