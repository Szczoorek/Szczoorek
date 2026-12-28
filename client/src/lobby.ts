/** Login, character list and character creation. */
import type { Commands } from '../../shared/messages.ts';
import type { Outfit } from '../../shared/protocol.ts';
import type { ClientContent } from './content.ts';
import type { Diorama } from './diorama.ts';
import { css, el, store } from './util.ts';

type Character = { name: string; level: number; vocation: string; outfit: Outfit };
const SWATCH = {
  skin: [0xf2cfae, 0xe0ac84, 0xc68c62, 0x9a6442, 0x6e452e, 0x4a2e20],
  hair: [0x2a211d, 0x5a3a24, 0x9a5a2c, 0xd0a050, 0xd8d2c4, 0x8c3020, 0x3f5a6a],
  shirt: [0x8c3a34, 0x3f4a8a, 0x4f6b3f, 0x7a5a34, 0x5c4070, 0xb08a3a, 0x3a3f44, 0xb8b0a0],
  pants: [0x4b4a52, 0x33354f, 0x5d4a35, 0x3a4a3a, 0x2a2624, 0x7a6a52],
  boots: [0x3b2a20, 0x2b2430, 0x5a3f28, 0x1f1c1a],
};
export class Lobby {
  root = el('main.lobby');
  private box = el('div.card.panel');
  private error = el('p.error', { role: 'alert' });
  private title = el('h1'); private motd = el('p.motd');
  private cmd: Commands; private scene: Diorama;
  private c: ClientContent | null = null;
  private chars: Character[] = [];
  /** Shown on the login form by hosts that need no account. */
  guest: (() => void) | null = null;
  constructor(cmd: Commands, scene: Diorama) { this.cmd = cmd; this.scene = scene; this.root.append(el('div.brand', {}, this.title, this.motd), this.box); this.status('Connecting…'); }

  private show(...n: Node[]) { this.error.textContent = ''; this.box.replaceChildren(...n, this.error); }
  fail(t: string) { this.error.textContent = t; this.box.querySelectorAll('button').forEach(b => { b.disabled = false; }); }
  status(t: string, retry?: () => void) { this.show(el('p', {}, t), ...(retry ? [el('button.wide', { type: 'button', onclick: retry }, 'Try again')] : [])); }
  setContent(c: ClientContent) { this.c = c; this.title.textContent = c.server.name; this.motd.textContent = c.server.motd; document.title = c.server.name; }
  private preview(o: Outfit, voc: string) { this.scene.dress(o, this.c!.vocations.find(v => v.key === voc)?.equip ?? []); }

  login() {
    const c = this.c!, v = c.vocations[0];
    this.preview({ ...v.outfit }, v.key);
    const name = el('input', { name: 'account', autocomplete: 'username', maxLength: 24, value: store.get('account', ''), required: true }), pass = el('input', { name: 'password', type: 'password', autocomplete: 'current-password', maxLength: 100, required: true });
    const go = (reg: boolean) => { this.error.textContent = ''; store.set('account', name.value.trim()); if (reg) this.cmd.register(name.value.trim(), pass.value); else this.cmd.login(name.value.trim(), pass.value); };
    this.show(el('form', { onsubmit: (e: Event) => { e.preventDefault(); go(false); } }, el('label', {}, 'Account', name), el('label', {}, 'Password', pass), el('button.wide.primary', { type: 'submit' }, 'Log in'), el('button.wide', { type: 'button', onclick: (e: Event) => { if ((e.target as HTMLButtonElement).form!.reportValidity()) go(true); } }, 'Create account')));
    if (this.guest) this.guest();
    (name.value ? pass : name).focus();
  }
  characters(list: Character[]) {
    this.chars = list;
    if (!list.length) return this.create();
    const last = store.get('character', ''), first = list.find(q => q.name === last) ?? list[0];
    this.preview(first.outfit, first.vocation);
    this.show(el('h2', {}, 'Characters'), el('div.chars', {}, ...list.map(q => el('button.char', { type: 'button', onpointerenter: () => this.preview(q.outfit, q.vocation), onfocus: () => this.preview(q.outfit, q.vocation), onclick: () => { store.set('character', q.name); this.cmd.enter(q.name); } }, el('b', {}, q.name), el('span', {}, `Level ${q.level} ${this.c!.vocations.find(v => v.key === q.vocation)?.name.toLowerCase() ?? q.vocation}`)))), el('button.wide', { type: 'button', onclick: () => this.create() }, 'New character'));
    (this.box.querySelector('.char') as HTMLElement).focus();
  }
  create(done?: (name: string, voc: string, o: Outfit) => void) {
    const c = this.c!; let voc = c.vocations[0], o: Outfit = { ...voc.outfit };
    const name = el('input', { maxLength: 20, required: true, autocomplete: 'off', placeholder: '3 to 20 letters' }), about = el('p.dim'), vocs = el('div.vocs', { role: 'group', 'aria-label': 'Vocation' }), looks = el('div.looks');
    const draw = () => {
      vocs.replaceChildren(...c.vocations.map(v => el('button', { type: 'button', 'aria-pressed': v === voc, onclick: () => { voc = v; o = { ...v.outfit, skin: o.skin }; draw(); } }, v.name)));
      about.textContent = voc.description;
      const row = (label: string, key: keyof typeof SWATCH) => el('div.swatches', { role: 'group', 'aria-label': label }, el('span', {}, label), ...SWATCH[key].map(k => el('button', { type: 'button', 'aria-label': `${label} ${css(k)}`, 'aria-pressed': o[key] === k, style: { background: css(k) }, onclick: () => { o[key] = k; draw(); } })));
      looks.replaceChildren(el('div.swatches.styles', { role: 'group', 'aria-label': 'Hair style' }, el('span', {}, 'Hair'), ...['None', 'Short', 'Long', 'Bob', 'Braid'].map((t, i) => el('button', { type: 'button', 'aria-pressed': o.style === i, onclick: () => { o.style = i; draw(); } }, t))), row('Hair color', 'hair'), row('Skin', 'skin'), row('Shirt', 'shirt'), row('Trousers', 'pants'), row('Boots', 'boots'));
      this.preview(o, voc.key);
    };
    draw();
    const submit = () => { const t = name.value.trim(); store.set('character', t); if (done) done(t, voc.key, o); else this.cmd.create(t, voc.key, o); };
    this.show(el('h2', {}, 'New character'), el('form', { onsubmit: (e: Event) => { e.preventDefault(); submit(); } }, el('label', {}, 'Name', name), vocs, about, looks, el('button.wide.primary', { type: 'submit' }, done ? 'Start playing' : 'Create character')), ...(this.chars.length ? [el('button.wide', { type: 'button', onclick: () => this.characters(this.chars) }, 'Back')] : []));
    name.focus();
  }
}
