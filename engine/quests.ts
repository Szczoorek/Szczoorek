/** Data-driven kill/collect quests from data/quests.yml. */
import type { QuestDef } from './content.ts';
import type { Game } from './game.ts';
import type { Player } from './player.ts';

export class Quests {
  game: Game;
  constructor(game: Game) { this.game = game; }

  private available(p: Player, q: QuestDef) {
    const s = p.quests[q.key];
    return p.level >= q.level && (!q.requires || p.quests[q.requires]?.state === 'done') && (!s || (s.state === 'done' && q.repeat));
  }
  complete(p: Player, q: QuestDef) {
    const s = p.quests[q.key];
    return s?.state === 'active' && Object.entries(q.kill).every(([k, n]) => (s.kills[k] ?? 0) >= n) && Object.entries(q.collect).every(([k, n]) => p.count(k) >= n);
  }
  topics(p: Player, npc: string) {
    const out: { key: string; label: string; tone: string }[] = [];
    for (const q of this.game.content.quests.list) {
      if (q.npc !== npc) continue;
      const active = p.quests[q.key]?.state === 'active';
      if (active) out.push({ key: `quest:${q.key}`, label: q.name, tone: this.complete(p, q) ? 'done' : 'active' });
      else if (this.available(p, q)) out.push({ key: `quest:${q.key}`, label: q.name, tone: 'new' });
    }
    return out;
  }
  /** Offers, reports on or finishes a quest. */
  talk(p: Player, npc: string, key: string): string {
    const q = this.game.content.quests.get(key);
    if (!q || q.npc !== npc) return '';
    if (p.quests[key]?.state === 'active') {
      if (!this.complete(p, q)) return q.progress;
      const items = this.game.content.items, full = Object.entries(q.items).some(([k, n]) => p.room(items.must(k), n) < n);
      if (full) return 'Your bag is too full for the reward. Make some room first.';
      for (const [k, n] of Object.entries(q.collect)) p.take(k, n);
      p.quests[key] = { state: 'done', kills: {} };
      for (const [k, n] of Object.entries(q.items)) p.give(items.must(k), n);
      if (q.gold) { const g = items.must('gold'), left = q.gold - p.give(g, q.gold); if (left) this.game.dropItem({ def: g, count: left }, p.x, p.y, p.z); }
      if (q.exp) this.game.combat.gainExp(p, q.exp);
      p.dirty.quests = true;
      p.notice(`Quest complete: ${q.name}`, 'big');
      this.game.scripts.emit('quest', { player: p, quest: key });
      return q.done;
    }
    if (!this.available(p, q)) return '';
    p.quests[key] = { state: 'active', kills: {} };
    p.dirty.quests = true;
    p.notice(`New quest: ${q.name}`, 'good');
    return q.offer;
  }
  killed(p: Player, monster: string) {
    for (const [key, s] of Object.entries(p.quests)) {
      const q = this.game.content.quests.get(key), need = q?.kill[monster];
      if (!q || s.state !== 'active' || !need || (s.kills[monster] ?? 0) >= need) continue;
      s.kills[monster] = (s.kills[monster] ?? 0) + 1;
      p.dirty.quests = true;
      if (this.complete(p, q)) p.notice(`${q.name}: done. Return to ${this.game.content.npcs.must(q.npc).name}.`, 'good');
    }
  }
  /** Inventory changed: collect goals may have moved. */
  refresh(p: Player) { if (Object.values(p.quests).some(s => s.state === 'active')) p.dirty.quests = true; }
}
