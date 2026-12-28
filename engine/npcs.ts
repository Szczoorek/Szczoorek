/** NPC wandering, keyword conversations and trading. */
import { chebyshev, DX, DY, dirToward } from '../shared/grid.ts';
import { CHAT, S } from '../shared/protocol.ts';
import { Npc } from './creature.ts';
import type { Game } from './game.ts';
import type { Player } from './player.ts';
import type { NpcSpawn } from './world/generate.ts';

export class Npcs {
  game: Game;
  constructor(game: Game) { this.game = game; }

  spawn(s: NpcSpawn) {
    const n = new Npc(this.game.content.npcs.must(s.npc), s);
    Object.assign(n, { x: s.x, y: s.y, z: s.z });
    this.game.add(n);
    return n;
  }
  tick(n: Npc) {
    const g = this.game;
    if (g.now < n.nextThink) return;
    n.nextThink = g.now + 1500 + Math.random() * 3500;
    const listener = g.playersNear(n.x, n.y, n.z, 5).find(p => p.talking === n);
    if (listener) return this.face(n, listener);
    if (n.def.voices.length && Math.random() < 0.05) g.say(n, CHAT.NPC, n.def.voices[Math.floor(Math.random() * n.def.voices.length)], 10);
    const dir = Math.floor(Math.random() * 4) * 2;
    if (n.def.wander && chebyshev(n.x + DX[dir], n.y + DY[dir], n.home.x, n.home.y) <= n.def.wander) g.step(n, dir);
  }
  private face(n: Npc, p: Player) {
    const d = dirToward(p.x - n.x, p.y - n.y);
    if (d !== n.dir) { n.dir = d; this.game.viewers(n, w => w.u8(S.TURN).uint(n.id).u8(d)); }
  }

  heard(p: Player, text: string) {
    const t = text.toLowerCase();
    if (/^(hi|hello|hey|cześć|hej)\b/.test(t)) {
      const near = this.game.near(p.x, p.y, p.z, 4).filter((c): c is Npc => c instanceof Npc).sort((a, b) => p.distance(a) - p.distance(b))[0];
      if (near) this.talk(p, near.id);
      return;
    }
    const n = p.talking;
    if (!n) return;
    if (/^(bye|farewell)\b/.test(t)) return this.end(p, true);
    const topic = n.def.topics.find(o => o.words.some(w => t.includes(w)));
    if (topic) this.topic(p, topic.key);
  }

  talk(p: Player, id: number) {
    const n = this.game.creatures.get(id);
    if (!(n instanceof Npc)) return;
    if (p.distance(n) > 4) return p.notice('You are too far away.', 'bad');
    p.talking = n;
    this.face(n, p);
    if (this.game.scripts.emit('talk', { player: p, npc: n }) === false) return;
    this.dialog(p, this.fill(n.def.greet, p));
  }
  fill(text: string, p: Player) { return text.replaceAll('{player}', p.name).replaceAll('{level}', String(p.level)).replaceAll('{vocation}', p.voc.name.toLowerCase()); }

  dialog(p: Player, text: string) {
    const n = p.talking;
    if (!n) return;
    const topics = [
      ...this.game.quests.topics(p, n.def.key),
      ...n.def.topics.map(t => ({ key: t.key, label: t.label, tone: t.shop ? 'shop' : '' })),
    ];
    p.out.u8(S.DIALOG).json({ id: n.id, name: n.def.name, title: n.def.title, text, topics });
    p.tell(CHAT.NPC, n.def.name, text);
  }
  topic(p: Player, key: string) {
    const n = p.talking;
    if (!n || p.distance(n) > 5) return this.end(p);
    if (key.startsWith('quest:')) { const text = this.game.quests.talk(p, n.def.key, key.slice(6)); if (text) this.dialog(p, this.fill(text, p)); return; }
    const t = n.def.topics.find(o => o.key === key);
    if (!t) return;
    if (this.game.scripts.emit('topic', { player: p, npc: n, topic: key }) === false) return;
    if (t.heal) { this.game.combat.cure(p); this.game.combat.heal(p, p.maxHp); }
    if (t.text) this.dialog(p, this.fill(t.text, p));
    if (t.shop) this.shop(p, n);
  }
  private shop(p: Player, n: Npc) {
    const items = this.game.content.items, row = ([k, price]: [string, number]) => [items.must(k).id, price];
    p.out.u8(S.SHOP).json({ id: n.id, sells: Object.entries(n.def.sells).map(row), buys: Object.entries(n.def.buys).map(row) });
  }
  end(p: Player, farewell = false) {
    if (!p.talking) return;
    if (farewell) p.tell(CHAT.NPC, p.talking.def.name, this.fill(p.talking.def.bye, p));
    p.talking = null;
    p.out.u8(S.DIALOG_CLOSE);
  }

  buy(p: Player, itemId: number, count: number) {
    const n = p.talking, def = this.game.content.items.list[itemId];
    if (!n || !def || p.distance(n) > 5) return;
    const price = n.def.sells[def.key];
    if (price === undefined || count < 1 || count > 1000) return;
    if (p.count('gold') < price * count) return p.notice('You do not have enough gold.', 'bad');
    if (p.room(def, count) < count) return p.notice('You cannot carry that much.', 'bad');
    p.take('gold', price * count);
    p.give(def, count);
    p.notice(`Bought ${count > 1 ? `${count} ` : ''}${def.name} for ${price * count} gold.`);
  }
  sell(p: Player, itemId: number, count: number) {
    const n = p.talking, def = this.game.content.items.list[itemId], gold = this.game.content.items.must('gold');
    if (!n || !def || p.distance(n) > 5) return;
    const price = n.def.buys[def.key];
    if (price === undefined || count < 1 || p.count(def.key) < count) return;
    p.take(def.key, count);
    const total = price * count, left = total - p.give(gold, total);
    if (left) this.game.dropItem({ def: gold, count: left }, p.x, p.y, p.z);
    p.notice(`Sold ${count > 1 ? `${count} ` : ''}${def.name} for ${total} gold.`);
  }
}
