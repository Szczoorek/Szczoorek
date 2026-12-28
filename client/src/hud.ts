/** Everything on screen while playing. */
import type { Stack, Stats } from '../../shared/messages.ts';
import { CHAT, KIND, LOC, SKILLS, SLOTS } from '../../shared/protocol.ts';
import type { ClientContent, ItemDef, SpellDef } from './content.ts';
import type { Entity, Game } from './game.ts';
import { spellIcon, type Icons } from './icons.ts';
import type { MapView } from './minimap.ts';
import type { Overlay } from './overlay.ts';
import type { Quality } from './gfx/stage.ts';
import { clamp, css, el, store } from './util.ts';

type Loc = { t: number; i?: number; x?: number; y?: number };
type Bind = { t: 'spell' | 'item'; k: string } | null;
const SLOT_NAME: Record<string, string> = { head: 'Head', neck: 'Neck', body: 'Body', hand: 'Weapon', offhand: 'Shield', legs: 'Legs', feet: 'Feet', ring: 'Ring' };
const COND: Record<string, [string, string]> = { burn: ['Burning', '#e8622c'], poison: ['Poisoned', '#8fae4a'], freeze: ['Chilled', '#6fc0e4'], slow: ['Slowed', '#a8927a'], haste: ['Hasted', '#e6c155'], regen: ['Regenerating', '#66bf6a'], bless: ['Blessed', '#f0d48a'] };
const ANY = 255;
const n = (v: number) => v.toLocaleString('en-US');
const time = (ms: number) => { const s = Math.ceil(ms / 1000); return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s}s`; };

export class Hud {
  root = el('div.hud');
  g: Game; icons: Icons; map: MapView; over: Overlay;
  c!: ClientContent;
  onLogout: () => void = () => {};
  private bars!: Record<'hp' | 'mp' | 'xp', { fill: HTMLElement; text: HTMLElement }>;
  private level = el('span.lvl'); private name = el('span.who'); private conds = el('div.conds');
  private targetBox = el('div.target.panel'); private zoneBox = el('div.zone'); private big = el('div.big'); private notes = el('div.notes', { role: 'status', 'aria-live': 'polite' });
  private hot = el('div.hotbar'); private binds: Bind[] = [];
  private mini = el('canvas.mini', { 'aria-label': 'Minimap', title: 'Open the map (M)', onclick: () => this.toggle('map') }); private clock = el('div.clock');
  private log = el('div.log'); private input = el('input', { maxLength: 200, placeholder: 'Enter to chat', 'aria-label': 'Chat', autocomplete: 'off' }); private chat = el('div.chat');
  private tracker = el('div.tracker');
  private win: Record<string, { el: HTMLElement; body: HTMLElement; draw: () => void }> = {};
  private tip = el('div.tip.panel');
  private container: { title: string; depot: boolean; items: Stack[] } | null = null;
  private skills: [number, number][] = []; private quests: Record<string, { state: string; kills: Record<string, number> }> = {}; private conditions: [string, number][] = []; private condAt = 0;
  private dialog: { id: number; name: string; title: string; text: string; topics: { key: string; label: string; tone: string }[] } | null = null;
  private shop: { sells: [number, number][]; buys: [number, number][] } | null = null; private shopTab: 'sells' | 'buys' = 'sells'; private amount = 1;
  private pmFrom = '';
  private mapPan = { x: 0, y: 0, s: 3 };

  constructor(g: Game, icons: Icons, map: MapView, over: Overlay) {
    this.g = g; this.icons = icons; this.map = map; this.over = over;
    const bar = (cls: string) => { const fill = el('i'), text = el('span'); return { fill, text, box: el(`div.bar.${cls}`, {}, fill, text) }; };
    const hp = bar('hp'), mp = bar('mp'), xp = bar('xp');
    this.bars = { hp, mp, xp };
    const btn = (id: string, label: string, key: string) => el('button', { type: 'button', title: `${label} (${key})`, onclick: () => this.toggle(id) }, label);
    this.root.append(
      el('div.me.panel', {}, el('div.row', {}, this.name, this.level), hp.box, mp.box, xp.box), this.conds,
      this.targetBox, this.zoneBox, this.big, this.notes,
      el('div.corner', {}, el('div.dial', {}, this.mini, this.clock), el('nav.menu', {}, btn('bag', 'Bag', 'I'), btn('skills', 'Skills', 'C'), btn('spells', 'Spells', 'K'), btn('quests', 'Quests', 'L'), btn('settings', 'Menu', 'Esc')), this.tracker),
      this.hot, this.chat, this.tip,
    );
    this.chat.append(this.log, el('form', { onsubmit: (e: Event) => { e.preventDefault(); this.send(); } }, this.input));
    this.input.addEventListener('focus', () => this.chat.classList.add('open'));
    this.input.addEventListener('blur', () => this.chat.classList.remove('open'));
    this.window('bag', 'Equipment', () => this.drawBag());
    this.window('skills', 'Skills', () => this.drawSkills());
    this.window('spells', 'Spells', () => this.drawSpells());
    this.window('quests', 'Quests', () => this.drawQuests());
    this.window('map', 'Map', () => {});
    this.window('settings', 'Menu', () => this.drawSettings());
    this.window('container', '', () => this.drawContainer(), () => this.g.cmd.closeContainer());
    this.window('dialog', '', () => this.drawDialog(), () => this.g.cmd.endTalk());
    this.setupDrag();
    this.setupMap();
  }

  // --- windows --------------------------------------------------------------------------------------------------------------
  private window(id: string, title: string, draw: () => void, close?: () => void) {
    const body = el('div.body'), box = el(`section.win.panel.w-${id}`, { hidden: true, 'aria-label': title || id }, el('header', {}, el('h2', {}, title), el('button.x', { type: 'button', 'aria-label': 'Close', onclick: () => { this.show(id, false); close?.(); } }, '×')), body);
    this.win[id] = { el: box, body, draw };
    this.root.append(box);
  }
  isOpen(id: string) { return !this.win[id].el.hidden; }
  show(id: string, on = true) {
    const w = this.win[id];
    if (on === !w.el.hidden) { if (on) w.draw(); return; }
    // The windows on the right share one place, except the bag, which others need beside them.
    if (on && ['skills', 'spells', 'quests', 'settings', 'map'].includes(id)) for (const o of ['skills', 'spells', 'quests', 'settings', 'map']) if (o !== id) this.win[o].el.hidden = true;
    w.el.hidden = !on;
    if (on) w.draw(); else this.hideTip();
    if (id === 'bag') store.set('bag', on);
    this.root.classList.toggle('busy', ['skills', 'spells', 'quests', 'settings', 'map', 'container', 'dialog'].some(o => this.isOpen(o)));
  }
  toggle(id: string) { this.g.sounds.play('click'); this.show(id, !this.isOpen(id)); }
  /** Escape: closes the top thing, or opens the menu when nothing is open. */
  escape() {
    if (this.isOpen('dialog')) { this.show('dialog', false); this.g.cmd.endTalk(); return; }
    if (this.isOpen('container')) { this.show('container', false); this.g.cmd.closeContainer(); return; }
    for (const id of ['map', 'spells', 'quests', 'skills', 'settings']) if (this.isOpen(id)) return this.show(id, false);
    if (this.g.target) return this.g.attack(null);
    this.show('settings');
  }
  private redraw(...ids: string[]) { for (const id of ids) if (this.isOpen(id)) this.win[id].draw(); }

  enter(c: ClientContent, name: string, voc: string) {
    this.c = c; this.name.textContent = name; this.vocation = voc; this.char = name;
    this.log.replaceChildren(); this.container = null; this.dialog = null; this.shop = null; this.quests = {}; this.conditions = [];
    for (const id of Object.keys(this.win)) this.win[id].el.hidden = true;
    this.root.classList.remove('busy');
    if (innerWidth > 900 && store.get('bag', true)) this.show('bag');
    this.target(null);
    this.binds = store.get<Bind[]>(`hot.${name}`, []);
    if (!this.binds.length) {
      const spells = c.spells.filter(s => this.learns(s)).sort((a, b) => a.level - b.level).slice(0, 7);
      this.binds = Array.from({ length: 10 }, (_, i): Bind => (spells[i] ? { t: 'spell', k: spells[i].key } : null));
      this.fresh = true;
    }
    this.drawHot();
  }
  private vocation = ''; private char = ''; private fresh = false;

  private learns(s: SpellDef) { return !s.itemOnly && !!s.words && (!s.vocations.length || s.vocations.includes(this.vocation)); }

  // --- status -----------------------------------------------------------------------------------------------------------------
  stats(s: Stats) {
    const set = (b: { fill: HTMLElement; text: HTMLElement }, v: number, m: number, t: string) => { b.fill.style.width = `${clamp((v / Math.max(1, m)) * 100, 0, 100)}%`; b.text.textContent = t; };
    set(this.bars.hp, s.hp, s.maxHp, `${n(s.hp)} / ${n(s.maxHp)}`);
    set(this.bars.mp, s.mana, s.maxMana, `${n(s.mana)} / ${n(s.maxMana)}`);
    set(this.bars.xp, s.exp - s.expFrom, s.expTo - s.expFrom, `${n(s.expTo - s.exp)} exp to level ${s.level + 1}`);
    this.level.textContent = `Level ${s.level}`;
    this.redraw('skills', 'spells');
    if (this.isOpen('bag')) this.drawLoad();
    this.refreshHot();
  }
  target(e: Entity | null) { this.targetBox.hidden = !e; if (e) this.targetBox.replaceChildren(el('div.row', {}, el('b', {}, e.name), el('span', {}, '')), el('div.bar.hp', {}, el('i'), el('span'))); }
  zone(name: string, safe: boolean) { if (!name) return; this.zoneBox.replaceChildren(el('b', {}, name), el('span', { className: safe ? 'safe' : 'wild' }, safe ? 'Safe zone' : 'Dangerous')); this.zoneBox.classList.remove('on'); void this.zoneBox.offsetWidth; this.zoneBox.classList.add('on'); }
  notice(tone: string, text: string) {
    if (tone === 'big') { this.big.textContent = text; this.big.classList.remove('on'); void this.big.offsetWidth; this.big.classList.add('on'); this.say('system', '', text); if (/^Quest/.test(text)) this.g.sounds.play('quest'); return; }
    if (tone === 'bad') this.g.sounds.play('error');
    if (/^(Bought|Sold)/.test(text)) this.g.sounds.play('coin');
    const last = this.notes.lastElementChild as HTMLElement | null;
    if (last?.dataset.t === text) last.remove();
    const e = el(`div.note.${tone}`, { 'data-t': text }, text);
    this.notes.append(e);
    while (this.notes.children.length > 4) this.notes.firstChild!.remove();
    setTimeout(() => e.remove(), 4200);
    if (tone !== 'bad') this.say('system', '', text);
  }
  setConditions(c: [string, number][]) { this.conditions = c; this.condAt = this.g.now(); }
  setSkills(s: [number, number][]) { this.skills = s; this.redraw('skills'); }
  setQuests(q: any) { this.quests = q ?? {}; this.redraw('quests'); this.drawTracker(); }
  /** New characters get what they carry on the last three slots: health, mana, food. */
  private fillItems() {
    this.fresh = false;
    const has = (f: (u: NonNullable<ItemDef['use']>) => boolean) => this.g.bag.map(b => this.def(b)).find(d => d?.use && !d.use.spell && f(d.use))?.key;
    [has(u => u.hp[1] > 0), has(u => u.mana[1] > 0), has(u => u.food > 0)].forEach((k, i) => { if (k && !this.binds[7 + i]) this.binds[7 + i] = { t: 'item', k }; });
    this.drawHot();
  }
  inventory() { if (this.fresh && this.g.bag.some(Boolean)) this.fillItems(); this.redraw('bag', 'dialog', 'quests'); this.refreshHot(); this.drawTracker(); }

  frame() {
    const g = this.g, t = g.target, now = g.now();
    if (t && !this.targetBox.hidden) {
      const [row, bar] = this.targetBox.children as unknown as HTMLElement[];
      (bar.firstChild as HTMLElement).style.width = `${t.hp * 100}%`; bar.lastChild!.textContent = `${Math.ceil(t.hp * 100)}%`;
      row.lastChild!.textContent = t.kind === KIND.PLAYER ? `Level ${t.level}` : t.boss ? 'Boss' : '';
    }
    [...this.hot.children].forEach((e, i) => {
      const b = this.binds[i], s = b?.t === 'spell' ? this.c.spells.find(q => q.key === b.k) : null, cd = s && g.cooldowns.get(s.id), left = cd ? cd.until - now : 0;
      (e as HTMLElement).style.setProperty('--cd', left > 0 ? String(clamp(left / (cd!.until - cd!.from), 0, 1)) : '0');
      (e.querySelector('.cdt') as HTMLElement).textContent = left > 300 ? (left / 1000).toFixed(left < 3000 ? 1 : 0) : '';
    });
    const active = this.conditions.map(([k, ms]): [string, number] => [k, ms - (now - this.condAt)]).filter(c => c[1] > 0);
    const food = g.stats && g.stats.food < 1;
    const key = `${active.map(a => a[0] + Math.ceil(a[1] / 1000))}${food}`;
    if (key !== this.condKey) { this.condKey = key; this.conds.replaceChildren(...active.map(([k, ms]) => el('span', { style: { borderColor: COND[k]?.[1] ?? '#999' } }, `${COND[k]?.[0] ?? k} ${time(ms)}`)), ...(food ? [el('span', { style: { borderColor: '#a8927a' }, title: 'Eat something to regenerate health and mana' }, 'Hungry')] : [])); }
    if (++this.tick % 4 === 0) { this.map.draw(this.mini, 1.6); if (this.isOpen('map')) this.drawMap(); }
    if (this.tick % 30 === 0) { const h = g.hour(); this.clock.textContent = `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`; }
  }
  private condKey = ''; private tick = 0;

  // --- items ------------------------------------------------------------------------------------------------------------------------
  private def(s: Stack): ItemDef | null { return s ? this.c.items[s.id] : null; }
  private slot(s: Stack, loc: Loc, empty = '') {
    const d = this.def(s), e = el('div.slot', { 'data-loc': JSON.stringify(loc), tabIndex: d ? 0 : -1 });
    if (d) { e.append(el('img', { src: this.icons.item(d), alt: d.name, draggable: false })); if (s!.count > 1) e.append(el('span.count', {}, s!.count > 9999 ? `${Math.floor(s!.count / 1000)}k` : String(s!.count))); this.hoverTip(e, () => this.itemTip(d, s!.count)); }
    else if (empty) e.append(el('span.hint', {}, empty));
    return e;
  }
  private drawBag() {
    const g = this.g, paper = el('div.paper');
    SLOTS.forEach((k, i) => { const e = this.slot(g.equip[i] ?? null, { t: LOC.EQUIP, i }, SLOT_NAME[k]); e.classList.add(`s-${k}`); paper.append(e); });
    this.win.bag.body.replaceChildren(paper, el('div.load'), el('div.grid', {}, ...g.bag.map((s, i) => this.slot(s, { t: LOC.BAG, i }))));
    this.drawLoad();
  }
  private drawLoad() {
    const s = this.g.stats, e = this.win.bag.body.querySelector('.load');
    if (!s || !e) return;
    const gold = this.g.bag.reduce((a, b) => a + (b && this.c.items[b.id].key === 'gold' ? b.count : 0), 0);
    e.replaceChildren(el('span', { title: 'Attack and defence from your equipment' }, `Armor ${s.armor}`), el('span', {}, `Defense ${s.defense}`), el('span', { className: s.load > s.capacity * 0.9 ? 'warn' : '' }, `${n(s.load)} / ${n(s.capacity)} oz`), el('span.gold', {}, `${n(gold)} gold`));
  }
  openContainer(title: string, depot: boolean, items: Stack[]) { this.container = { title, depot, items }; (this.win.container.el.querySelector('h2') as HTMLElement).textContent = title[0].toUpperCase() + title.slice(1); this.show('container'); if (innerWidth > 900 || depot) this.show('bag'); }
  closeContainer() { this.container = null; this.show('container', false); }
  private drawContainer() {
    const c = this.container; if (!c) return;
    const has = c.items.some(Boolean);
    this.win.container.body.replaceChildren(
      el('div.grid', {}, ...c.items.map((s, i) => this.slot(s, { t: LOC.CONTAINER, i })), ...(c.items.length ? [] : [el('p.dim', {}, 'Empty.')])),
      ...(c.depot ? [el('p.dim', {}, 'Drag items here to store them. They are safe if you die.')] : [el('button.wide', { type: 'button', disabled: !has, onclick: () => this.takeAll() }, 'Take all')]),
    );
  }
  takeAll() {
    const c = this.container; if (!c || c.depot) return false;
    // From the end, so earlier positions stay valid.
    for (let i = c.items.length - 1; i >= 0; i--) if (c.items[i]) this.g.cmd.move({ t: LOC.CONTAINER, i }, { t: LOC.BAG, i: ANY }, c.items[i]!.count);
    this.g.sounds.play('coin');
    this.g.cmd.closeContainer(); this.closeContainer();
    return true;
  }
  private at(l: Loc): Stack { return (l.t === LOC.EQUIP ? this.g.equip[l.i!] : l.t === LOC.BAG ? this.g.bag[l.i!] : this.container?.items[l.i!]) ?? null; }
  private use(l: Loc) { const s = this.at(l); if (!s) return; this.hideTip(); if (l.t === LOC.CONTAINER) this.g.cmd.move(l as any, { t: LOC.BAG, i: ANY }, s.count); else this.g.cmd.use(l as any); }

  private itemTip(d: ItemDef, count: number) {
    const s = this.g.stats, bad = (ok: boolean) => ({ className: ok ? 'dim' : 'warn' }), l: Node[] = [el('b', {}, d.name)];
    const kind = d.weapon ? `${d.twoHanded ? 'Two-handed' : 'One-handed'} ${{ melee: 'melee weapon', distance: 'ranged weapon', wand: 'wand' }[d.weapon]}` : d.slot ? SLOT_NAME[d.slot] : '';
    if (kind) l.push(el('span.dim', {}, kind));
    const f: string[] = [];
    if (d.attack) f.push(`Attack ${d.attack}${d.element !== 'physical' ? ` (${d.element})` : ''}`);
    if (d.range > 1) f.push(`Range ${d.range}`);
    if (d.defense) f.push(`Defense ${d.defense}`);
    if (d.armor) f.push(`Armor ${d.armor}`);
    if (d.manaCost) f.push(`${d.manaCost} mana per shot`);
    for (const [k, v] of Object.entries(d.bonus)) f.push(`${v > 0 ? '+' : ''}${v}${k === 'speed' ? '%' : ''} ${k}`);
    if (d.use) { if (d.use.hp[1]) f.push(`Heals ${d.use.hp[0]} to ${d.use.hp[1]}`); if (d.use.mana[1]) f.push(`Restores ${d.use.mana[0]} to ${d.use.mana[1]} mana`); if (d.use.food) f.push(`Feeds you for ${Math.round(d.use.food / 60)} min`); }
    for (const t of f) l.push(el('span.stat', {}, t));
    if (d.level > 1) l.push(el('span', bad(!s || s.level >= d.level), `Requires level ${d.level}`));
    if (d.vocations.length) l.push(el('span', bad(d.vocations.includes(this.vocation)), d.vocations.map(v => this.c.vocations.find(q => q.key === v)?.name ?? v).join(', ')));
    if (d.description) l.push(el('em', {}, d.description));
    l.push(el('span.dim', {}, `${+(d.weight * count).toFixed(1)} oz`));
    return l;
  }
  private spellTip(s: SpellDef) {
    return [el('b', {}, s.name), el('span.dim', {}, `“${s.words}”`), el('span.stat', {}, `${s.mana} mana, ${s.cooldown}s cooldown`), ...(s.target === 'enemy' ? [el('span.stat', {}, s.range > 1 ? `Range ${s.range}` : 'Melee range')] : []), ...(this.g.stats && this.g.stats.level < s.level ? [el('span.warn', {}, `Requires level ${s.level}`)] : []), el('em', {}, s.description)];
  }
  private hoverTip(e: HTMLElement, make: () => Node[]) {
    e.addEventListener('pointerenter', ev => { if (this.drag) return; this.tip.replaceChildren(...make()); this.tip.classList.add('on'); this.placeTip(ev); });
    e.addEventListener('pointermove', ev => this.placeTip(ev));
    e.addEventListener('pointerleave', () => this.hideTip());
  }
  private placeTip(e: PointerEvent) { const r = this.tip.getBoundingClientRect(); this.tip.style.left = `${clamp(e.clientX + 16, 8, innerWidth - r.width - 8)}px`; this.tip.style.top = `${clamp(e.clientY - r.height - 12 < 8 ? e.clientY + 20 : e.clientY - r.height - 12, 8, innerHeight - r.height - 8)}px`; }
  private hideTip() { this.tip.classList.remove('on'); }

  // --- drag and drop (mouse and touch) -------------------------------------------------------------------------------------------------
  private drag: { from?: Loc; bind?: Bind; slot?: number; src: string; ghost: HTMLElement | null; x: number; y: number; shift: boolean } | null = null;
  private lastTap = { k: '', t: 0 };
  private setupDrag() {
    this.root.addEventListener('contextmenu', e => { e.preventDefault(); });
    this.root.addEventListener('pointerdown', e => {
      const t = e.target as HTMLElement, s = t.closest<HTMLElement>('[data-loc]'), h = t.closest<HTMLElement>('[data-hot]'), p = t.closest<HTMLElement>('[data-spell]');
      if (e.button === 2) { if (s) this.use(JSON.parse(s.dataset.loc!)); else if (h) this.bind(Number(h.dataset.hot), null); return; }
      const img = (s ?? h ?? p)?.querySelector('img');
      if (!img || e.button) return;
      e.preventDefault();
      this.drag = { from: s ? JSON.parse(s.dataset.loc!) : undefined, bind: h ? this.binds[Number(h.dataset.hot)] : p ? { t: 'spell', k: p.dataset.spell! } : undefined, slot: h ? Number(h.dataset.hot) : undefined, src: img.src, ghost: null, x: e.clientX, y: e.clientY, shift: e.shiftKey };
    });
    addEventListener('pointermove', e => {
      const d = this.drag; if (!d) return;
      if (!d.ghost && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) { d.ghost = el('img.ghost', { src: d.src }); this.root.append(d.ghost); this.hideTip(); }
      if (d.ghost) { d.ghost.style.left = `${e.clientX}px`; d.ghost.style.top = `${e.clientY}px`; }
    });
    addEventListener('pointercancel', () => { this.drag?.ghost?.remove(); this.drag = null; });
    addEventListener('pointerup', e => {
      const d = this.drag; if (!d) return;
      this.drag = null; d.ghost?.remove();
      if (!d.ghost) return this.click(d, e);
      const over = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null, s = over?.closest<HTMLElement>('[data-loc]'), h = over?.closest<HTMLElement>('[data-hot]');
      if (h) {
        const i = Number(h.dataset.hot), item = d.from && this.def(this.at(d.from));
        if (d.slot !== undefined) { const o = this.binds[i]; this.bind(i, d.bind!); this.bind(d.slot, o); } else this.bind(i, item ? { t: 'item', k: item.key } : d.bind ?? null);
      } else if (d.slot !== undefined) this.bind(d.slot, null);
      else if (d.from) {
        const st = this.at(d.from); if (!st) return;
        const count = d.shift ? 1 : st.count;
        if (s) this.g.cmd.move(d.from as any, JSON.parse(s.dataset.loc!), count);
        else if (over?.closest('.w-container')) this.g.cmd.move(d.from as any, { t: LOC.CONTAINER, i: ANY }, count);
        else if (over?.closest('.w-bag')) this.g.cmd.move(d.from as any, { t: LOC.BAG, i: ANY }, count);
        else if (over?.tagName === 'CANVAS' && !over.closest('.hud')) { const p = this.g.pick((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2); if (p) this.g.cmd.move(d.from as any, { t: LOC.GROUND, x: p.x, y: p.y }, count); }
      }
    });
  }
  private click(d: NonNullable<Hud['drag']>, e: PointerEvent) {
    if (d.slot !== undefined) return this.press(d.slot);
    if (!d.from) return;
    const k = JSON.stringify(d.from), now = performance.now(), twice = this.lastTap.k === k && now - this.lastTap.t < 380;
    this.lastTap = { k, t: now };
    if (e.shiftKey && this.container && d.from.t === LOC.BAG) { const s = this.at(d.from); if (s) this.g.cmd.move(d.from as any, { t: LOC.CONTAINER, i: ANY }, s.count); return; }
    if (d.from.t === LOC.CONTAINER || twice) { this.lastTap.k = ''; this.use(d.from); }
  }

  // --- hotbar ------------------------------------------------------------------------------------------------------------------------------
  private bind(i: number, b: Bind) { this.binds[i] = b; store.set(`hot.${this.char}`, this.binds); this.drawHot(); }
  private drawHot() {
    this.hot.replaceChildren(...Array.from({ length: 10 }, (_, i) => {
      const b = this.binds[i], s = b?.t === 'spell' ? this.c.spells.find(q => q.key === b.k) : null, d = b?.t === 'item' ? this.c.items.find(q => q.key === b.k) : null;
      const e = el('div.slot', { 'data-hot': i, 'aria-label': s?.name ?? d?.name ?? 'Empty slot' }, s ? el('img', { src: spellIcon(s), alt: '', draggable: false }) : d ? el('img', { src: this.icons.item(d), alt: '', draggable: false }) : null, el('span.key', {}, String((i + 1) % 10)), el('span.count'), el('span.cdt'));
      if (s) this.hoverTip(e, () => this.spellTip(s)); else if (d) this.hoverTip(e, () => this.itemTip(d, 1)); else this.hoverTip(e, () => [el('span.dim', {}, 'Drag a spell or item here')]);
      return e;
    }));
    this.refreshHot();
  }
  private refreshHot() {
    const st = this.g.stats;
    [...this.hot.children].forEach((e, i) => {
      const b = this.binds[i], s = b?.t === 'spell' ? this.c.spells.find(q => q.key === b.k) : null;
      let off = false, count = '';
      if (s) off = !st || st.level < s.level || st.mana < s.mana;
      else if (b?.t === 'item') { const c = this.g.bag.reduce((a, q) => a + (q && this.c.items[q.id].key === b.k ? q.count : 0), 0); off = !c; count = String(c); }
      e.classList.toggle('off', off); (e.querySelector('.count') as HTMLElement).textContent = count;
    });
  }
  press(i: number) {
    const b = this.binds[i];
    if (!b) return;
    const e = this.hot.children[i]; e.classList.add('hit'); setTimeout(() => e.classList.remove('hit'), 120);
    if (b.t === 'spell') { const s = this.c.spells.find(q => q.key === b.k); if (s) this.g.cast(s); return; }
    const at = this.g.bag.findIndex(q => q && this.c.items[q.id].key === b.k);
    if (at >= 0) this.g.cmd.use({ t: LOC.BAG, i: at }); else this.notice('bad', `You have no ${this.c.items.find(d => d.key === b.k)?.name ?? b.k} left.`);
  }

  // --- skills, spells, quests ------------------------------------------------------------------------------------------------------------------
  private drawSkills() {
    const s = this.g.stats, names = ['Melee', 'Distance', 'Shielding', 'Magic'], rows: Node[] = [];
    SKILLS.forEach((_, i) => { const [v, p] = this.skills[i] ?? [0, 0]; rows.push(el('div.skill', { title: `${p}% to the next point` }, el('span', {}, names[i]), el('b', {}, String(v)), el('div.bar.sk', {}, el('i', { style: { width: `${p}%` } })))); });
    const voc = this.c.vocations.find(v => v.key === this.vocation), row = (a: string, b: string) => el('div.pair', {}, el('span', {}, a), el('b', {}, b));
    this.win.skills.body.replaceChildren(el('p.dim', {}, voc ? `Level ${s?.level ?? 1} ${voc.name.toLowerCase()}` : ''), ...rows, ...(s ? [row('Experience', n(s.exp)), row('Speed', `${s.speed.toFixed(1)} tiles/s`), row('Food', s.food > 0 ? time(s.food * 1000) : 'None')] : []), el('p.dim', {}, 'Skills grow as you use them.'));
  }
  private drawSpells() {
    const st = this.g.stats;
    this.win.spells.body.replaceChildren(el('p.dim', {}, 'Drag a spell to the bar below, or say its words in chat.'), ...this.c.spells.filter(s => this.learns(s)).sort((a, b) => a.level - b.level).map(s => {
      const locked = !!st && st.level < s.level, e = el('div.spell', { 'data-spell': s.key, className: `spell${locked ? ' locked' : ''}` }, el('div.slot', {}, el('img', { src: spellIcon(s), alt: '', draggable: false })), el('div', {}, el('b', {}, s.name), el('span.dim', {}, locked ? `Level ${s.level}` : `${s.words}, ${s.mana} mana`), el('p', {}, s.description)));
      return e;
    }));
  }
  private goals(q: ClientContent['quests'][number]) {
    const st = this.quests[q.key];
    return [
      ...Object.entries(q.kill).map(([k, need]) => ({ text: this.c.monsters.find(m => m.key === k)?.name ?? k, have: Math.min(need, st?.kills?.[k] ?? 0), need })),
      ...Object.entries(q.collect).map(([k, need]) => ({ text: this.c.items.find(m => m.key === k)?.name ?? k, have: Math.min(need, this.g.bag.reduce((a, b) => a + (b && this.c.items[b.id].key === k ? b.count : 0), 0)), need })),
    ];
  }
  private npcName(k: string) { return this.c.npcs.find(q => q.key === k)?.name ?? k; }
  private drawQuests() {
    const act = this.c.quests.filter(q => this.quests[q.key]?.state === 'active'), done = this.c.quests.filter(q => this.quests[q.key]?.state === 'done');
    this.win.quests.body.replaceChildren(
      ...(act.length ? act.map(q => el('div.quest', {}, el('b', {}, q.name), ...this.goals(q).map(g => el('div.pair', { className: g.have >= g.need ? 'pair ok' : 'pair' }, el('span', {}, g.text), el('b', {}, `${g.have} / ${g.need}`))), el('span.dim', {}, `Given by ${this.npcName(q.npc)}`))) : [el('p.dim', {}, 'No active quests. Townspeople with a gold name often need help.')]),
      ...(done.length ? [el('h3', {}, 'Completed'), ...done.map(q => el('p.dim', {}, q.name))] : []),
    );
  }
  private drawTracker() {
    if (!this.c) return;
    this.tracker.replaceChildren(...this.c.quests.filter(q => this.quests[q.key]?.state === 'active').slice(0, 3).map(q => { const g = this.goals(q), ok = g.every(x => x.have >= x.need); return el('div', { className: ok ? 'ok' : '' }, el('b', {}, q.name), ...(ok ? [el('span', {}, `Return to ${this.npcName(q.npc)}`)] : g.map(x => el('span', {}, `${x.text} ${x.have}/${x.need}`)))); }));
  }

  // --- conversations and trade ----------------------------------------------------------------------------------------------------------------------
  setDialog(d: NonNullable<Hud['dialog']>) { this.dialog = d; this.shop = null; (this.win.dialog.el.querySelector('h2') as HTMLElement).textContent = d.name; this.show('dialog'); }
  setShop(s: NonNullable<Hud['shop']>) { this.shop = s; this.shopTab = s.sells.length ? 'sells' : 'buys'; this.show('dialog'); }
  closeDialog() { this.dialog = null; this.shop = null; this.show('dialog', false); }
  private drawDialog() {
    const d = this.dialog, body = this.win.dialog.body, cmd = this.g.cmd;
    if (!d) return;
    if (!this.shop) {
      body.replaceChildren(el('p.dim', {}, d.title), el('p.speech', {}, d.text), el('div.topics', {}, ...d.topics.map(t => el(`button.topic${t.tone ? `.${t.tone}` : ''}`, { type: 'button', onclick: () => cmd.topic(t.key) }, t.label)), el('button.topic', { type: 'button', onclick: () => cmd.endTalk() }, 'Goodbye')));
      return;
    }
    const have = (id: number) => this.g.bag.reduce((a, b) => a + (b && b.id === id ? b.count : 0), 0), gold = have(this.c.items.findIndex(i => i.key === 'gold')), scroll = body.querySelector('.stock')?.scrollTop ?? 0;
    const rows = this.shop[this.shopTab].filter(([id]) => this.shopTab === 'sells' || have(id) > 0);
    const tab = (k: 'sells' | 'buys', label: string) => el('button', { type: 'button', 'aria-pressed': this.shopTab === k, onclick: () => { this.shopTab = k; this.drawDialog(); } }, label);
    const stock = el('div.stock', {}, ...(rows.length ? rows.map(([id, price]) => {
      const i = this.c.items[id], many = i.stack ? this.amount : 1, q = this.shopTab === 'buys' ? Math.min(many, have(id)) : many, cost = price * q;
      const pic = el('div.slot', {}, el('img', { src: this.icons.item(i), alt: '', draggable: false })); this.hoverTip(pic, () => this.itemTip(i, 1));
      return el('div.ware', {}, pic, el('div', {}, el('b', {}, i.name), el('span.dim', {}, `${price} gold each${this.shopTab === 'buys' ? `, you have ${have(id)}` : ''}`)), el('button', { type: 'button', disabled: this.shopTab === 'sells' && gold < cost, onclick: () => (this.shopTab === 'sells' ? cmd.buy(id, q) : cmd.sell(id, q)) }, `${this.shopTab === 'sells' ? 'Buy' : 'Sell'}${q > 1 ? ` ${q}` : ''} for ${n(cost)}`));
    }) : [el('p.dim', {}, 'You have nothing this trader wants.')]));
    body.replaceChildren(el('div.tabs', {}, tab('sells', 'Buy'), tab('buys', 'Sell'), el('span.gap'), ...[1, 10, 100].map(k => el('button', { type: 'button', 'aria-pressed': this.amount === k, title: `Trade ${k} at a time`, onclick: () => { this.amount = k; this.drawDialog(); } }, `×${k}`))), stock, el('div.row', {}, el('span.gold', {}, `You have ${n(gold)} gold`), el('button', { type: 'button', onclick: () => { this.shop = null; this.drawDialog(); } }, 'Back')));
    stock.scrollTop = scroll;
  }

  // --- chat ----------------------------------------------------------------------------------------------------------------------------------------------
  focusChat(text = '') { if (text) this.input.value = text; this.input.focus(); }
  private send() {
    let t = this.input.value.trim();
    this.input.value = ''; this.input.blur();
    if (!t) return;
    const cmd = this.g.cmd, m = /^\/(g|global|y|yell|w|whisper|r|reply)\s+([\s\S]+)$/i.exec(t);
    if (!m) return cmd.say(CHAT.SAY, t);
    const k = m[1][0].toLowerCase();
    if (k === 'g') return cmd.say(CHAT.GLOBAL, m[2]);
    if (k === 'y') return cmd.say(CHAT.YELL, m[2]);
    if (k === 'r') { if (this.pmFrom) cmd.say(CHAT.PRIVATE, m[2], this.pmFrom); return; }
    const w = /^(?:"([^"]+)"|([^\s:]+)):?\s+([\s\S]+)$/.exec(m[2]);
    if (w) cmd.say(CHAT.PRIVATE, w[3], w[1] ?? w[2]); else this.notice('bad', 'Write /w name message');
  }
  message(channel: number, id: number, from: string, text: string) {
    const kind = ['say', 'yell', 'global', 'private', 'monster', 'npc', 'spell', 'system'][channel] ?? 'say', e = this.g.ents.get(id) ?? (channel === CHAT.NPC ? [...this.g.ents.values()].find(q => q.kind === KIND.NPC && q.name === from) : undefined);
    if (channel === CHAT.PRIVATE && from !== this.char) this.pmFrom = from;
    if (e && channel !== CHAT.PRIVATE && channel !== CHAT.GLOBAL) { e.say = text; e.sayUntil = this.g.now() + 2200 + text.length * 55; e.sayTone = channel === CHAT.SPELL ? '#ffc98a' : channel === CHAT.MONSTER ? '#ffb39a' : '#f4ecd6'; }
    if (channel === CHAT.MONSTER || channel === CHAT.SPELL) return;
    this.say(kind, from, text);
  }
  private say(kind: string, from: string, text: string) {
    const near = this.log.scrollHeight - this.log.scrollTop - this.log.clientHeight < 30, tag = kind === 'global' ? '[Global] ' : kind === 'private' ? '[Private] ' : '';
    const line = el(`p.${kind}`, {}, from ? el('b', {}, `${tag}${from}: `) : null, text);
    this.log.append(line);
    while (this.log.children.length > 120) this.log.firstChild!.remove();
    if (near) this.log.scrollTop = this.log.scrollHeight;
  }

  // --- map ---------------------------------------------------------------------------------------------------------------------------------------------------
  private mapCanvas = el('canvas');
  private setupMap() {
    const c = this.mapCanvas, p = this.mapPan;
    this.win.map.body.append(c, el('p.dim', {}, 'Drag to look around, scroll to zoom. Only places you have seen are drawn.'));
    let on = false;
    c.addEventListener('pointerdown', e => { on = true; c.setPointerCapture(e.pointerId); });
    c.addEventListener('pointermove', e => { if (on) { p.x += e.movementX; p.y += e.movementY; } });
    c.addEventListener('pointerup', () => { on = false; });
    c.addEventListener('dblclick', () => { p.x = p.y = 0; });
    c.addEventListener('wheel', e => { e.preventDefault(); const s = clamp(p.s * Math.exp(-e.deltaY * 0.0012), 0.7, 8); p.x *= s / p.s; p.y *= s / p.s; p.s = s; }, { passive: false });
  }
  private drawMap() { this.map.draw(this.mapCanvas, this.mapPan.s, this.mapPan.x, this.mapPan.y, false); }

  // --- settings ------------------------------------------------------------------------------------------------------------------------------------------------
  private drawSettings() {
    const g = this.g, q = g.stage.quality, pick = (id: Quality, label: string) => el('button', { type: 'button', 'aria-pressed': q === id, onclick: () => { store.set('quality', id); this.applyQuality(id); this.drawSettings(); } }, label);
    const check = (label: string, on: boolean, set: (v: boolean) => void) => el('label.check', {}, el('input', { type: 'checkbox', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }), label);
    const keys = [['W A S D', 'Move'], ['Click', 'Walk, attack, talk, open'], ['Tab', 'Next enemy'], ['1 to 0', 'Hotbar'], ['F', 'Use or loot what is closest'], ['Q E', 'Turn the camera'], ['Wheel', 'Zoom'], ['Right-click', 'Use an item, clear a hotbar slot'], ['/g  /y  /w', 'Global chat, yell, whisper']];
    this.win.settings.body.replaceChildren(
      el('h3', {}, 'Graphics'), el('div.tabs', {}, pick('low', 'Low'), pick('medium', 'Medium'), pick('high', 'High')),
      check('Lower the resolution when it gets slow', g.stage.adaptive, v => { g.stage.adaptive = v; store.set('adaptive', v); if (!v) { g.stage.scale = 1; g.stage.resize(innerWidth, innerHeight); } }),
      check('Show names', this.over.names, v => { this.over.names = v; store.set('names', v); }),
      check('Follow the enemy you attack', g.chase, v => { g.chase = v; store.set('chase', v); }),
      el('h3', {}, 'Sound'), el('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(g.sounds.volume), 'aria-label': 'Volume', oninput: (e: Event) => { g.sounds.volume = Number((e.target as HTMLInputElement).value); store.set('volume', g.sounds.volume); }, onchange: () => g.sounds.play('coin') }),
      el('h3', {}, 'Controls'), el('dl', {}, ...keys.flatMap(([a, b]) => [el('dt', {}, a), el('dd', {}, b)])),
      el('button.wide', { type: 'button', onclick: () => this.g.cmd.logout() }, 'Leave the world'),
    );
  }
  applyQuality(q: Quality) {
    this.g.stage.setQuality(q);
    this.g.terrain.grassDensity = q === 'high' ? 1 : q === 'medium' ? 0.55 : 0.2;
    this.g.terrain.replant();
    this.g.fx.quality = q === 'low' ? 0.5 : 1;
    this.g.stage.resize(innerWidth, innerHeight);
  }
}
export { css };
