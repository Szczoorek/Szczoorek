/** One network connection: decodes packets, enforces limits, handles accounts and hands input to the game. */
import { Reader, Writer } from '../shared/bytes.ts';
import { C, PROTOCOL, S, SKILLS, type Outfit } from '../shared/protocol.ts';
import type { Game } from './game.ts';
import type { Loc } from './inventory.ts';
import { Player } from './player.ts';
import type { SavedPlayer } from './storage.ts';

export interface Socket { ip: string; send(data: Uint8Array): void; close(reason: string): void; /** Bytes waiting to be sent. */ backlog(): number; }
export interface Passwords { hash(password: string): Promise<string>; verify(password: string, hash: string): Promise<boolean>; }

const MAX_BACKLOG = 4 << 20;
const RESERVED = /^(admin|gm|gamemaster|god|system|server)\b/i;

export class Sessions {
  game: Game;
  passwords: Passwords;
  all = new Set<Session>();
  private hello: Uint8Array | null = null;
  private failures = new Map<string, { n: number; until: number }>();
  constructor(game: Game, passwords: Passwords) { this.game = game; this.passwords = passwords; }

  connect(socket: Socket): Session | null {
    const c = this.game.content.config.server;
    let same = 0;
    for (const s of this.all) if (s.socket.ip === socket.ip) same++;
    if (same >= c.maxPerIp) { socket.close('Too many connections from your address.'); return null; }
    const s = new Session(this, socket);
    this.all.add(s);
    return s;
  }
  /** Content is encoded once and shared by every connection. */
  helloPacket() {
    return (this.hello ??= new Writer(1 << 16).u8(S.HELLO).u16(PROTOCOL).u8(S.CONTENT).json(this.game.content.forClient()).take());
  }
  contentChanged() { this.hello = null; }
  /** Called after every game tick. */
  flush() { for (const s of this.all) s.flush(); }

  allowed(ip: string) { const f = this.failures.get(ip); return !f || f.n < 6 || Date.now() > f.until; }
  failed(ip: string) {
    const now = Date.now(), f = this.failures.get(ip);
    this.failures.set(ip, { n: f && now < f.until ? f.n + 1 : 1, until: now + 60_000 });
    if (this.failures.size > 5000) for (const [k, v] of this.failures) if (now > v.until) this.failures.delete(k);
  }
}

export class Session {
  hub: Sessions;
  socket: Socket;
  account: { id: number; name: string } | null = null;
  player: Player | null = null;
  out = new Writer(512);
  private tokens = 80;
  private lastRefill = Date.now();
  private busy = false;
  private greeted = false;
  private connectedAt = Date.now();
  closed = false;
  constructor(hub: Sessions, socket: Socket) { this.hub = hub; this.socket = socket; }
  get game() { return this.hub.game; }

  error(text: string) { this.out.u8(S.ERROR).str(text); this.flush(); }
  flush() {
    if (this.closed) return;
    const p = this.player;
    if (this.out.pos) this.socket.send(this.out.take());
    if (p?.out.pos) this.socket.send(p.out.take());
    if (this.socket.backlog() > MAX_BACKLOG) this.kick('Your connection is too slow.');
    const idle = this.game.content.config.server.idleKickMinutes * 60_000;
    if (p && idle && !p.admin && this.game.now - p.lastInput > idle && this.game.now > p.fightUntil) this.kick('You were idle for too long.');
    if (!this.account && Date.now() - this.connectedAt > 300_000) this.kick('Login timed out.');
  }
  kick(reason: string) { if (!this.closed) { this.out.pos = 0; this.socket.send(new Writer().u8(S.ERROR).str(reason).take()); this.socket.close(reason); this.disconnected(); } }

  disconnected() {
    if (this.closed) return;
    this.closed = true;
    this.hub.all.delete(this);
    this.release();
  }
  /** Detaches the character. In a fight it stays in the world until things calm down. */
  private release() {
    const p = this.player;
    this.player = null;
    if (!p) return;
    p.online = false;
    p.out.pos = 0;
    p.walks.length = 0;
    if (this.game.now > p.fightUntil) this.game.removePlayer(p);
  }

  receive(data: Uint8Array) {
    if (this.closed) return;
    const now = Date.now();
    this.tokens = Math.min(80, this.tokens + (now - this.lastRefill) * 0.05);
    this.lastRefill = now;
    if (data.length > 4096 || --this.tokens < 0) return this.kick('Too many messages.');
    try {
      const r = new Reader(data);
      while (!r.done) this.packet(r);
    } catch (e) {
      if (e instanceof RangeError) this.kick('Malformed message.');
      else { this.game.log(`[error] packet: ${(e as Error).stack}`); this.kick('Internal error.'); }
    }
  }

  private loc(r: Reader): Loc { const t = r.u8(); return t === 3 ? { t, i: 0, x: r.u16(), y: r.u16() } : { t, i: r.u8(), x: 0, y: 0 }; }

  private packet(r: Reader) {
    const op = r.u8();
    if (!this.greeted) {
      if (op !== C.HELLO || r.u16() !== PROTOCOL) return this.kick('Your client is out of date. Reload the page.');
      this.greeted = true;
      this.socket.send(this.hub.helloPacket());
      return;
    }
    if (op === C.PING) { this.socket.send(new Writer(16).u8(S.PONG).f64(r.f64()).take()); return; }
    const p = this.player;
    if (!p) return this.lobby(op, r);
    const g = this.game;
    p.lastInput = g.now;
    switch (op) {
      case C.WALK: { const epoch = r.u8(); return g.queueWalk(p, epoch, r.u8() & 7); }
      case C.TURN: { const d = r.u8() & 7; if (d !== p.dir) { p.dir = d; g.viewers(p, (w, o) => { if (o !== p) w.u8(S.TURN).uint(p.id).u8(d); }); } return; }
      case C.ATTACK: return g.combat.setTarget(p, r.uint());
      case C.CAST: { const s = g.content.spells.list[r.uint()]; if (s) g.combat.cast(p, s); return; }
      case C.SAY: { const ch = r.u8(), to = r.str(64), text = r.str(1000); return g.playerSays(p, ch, to, text); }
      case C.USE_ITEM: return g.inventory.use(p, this.loc(r));
      case C.USE_TILE: { const x = r.u16(); return g.inventory.useTile(p, x, r.u16()); }
      case C.MOVE_ITEM: { const from = this.loc(r), to = this.loc(r); return g.inventory.move(p, from, to, r.uint()); }
      case C.CLOSE_CONTAINER: return g.inventory.close(p);
      case C.TALK: return g.npcs.talk(p, r.uint());
      case C.TOPIC: return g.npcs.topic(p, r.str(64));
      case C.BUY: { const i = r.uint(); return g.npcs.buy(p, i, r.uint()); }
      case C.SELL: { const i = r.uint(); return g.npcs.sell(p, i, r.uint()); }
      case C.END_TALK: return g.npcs.end(p, true);
      case C.LOGOUT:
        if (g.now < p.fightUntil) return p.notice('You cannot leave during a fight.', 'bad');
        this.release();
        this.out.u8(S.LEFT);
        return this.sendCharacters();
      default: throw new RangeError('Unknown message');
    }
  }

  private lobby(op: number, r: Reader) {
    switch (op) {
      case C.LOGIN: { const name = r.str(64), pw = r.str(200); void this.run(() => this.login(name, pw)); return; }
      case C.REGISTER: { const name = r.str(64), pw = r.str(200); void this.run(() => this.register(name, pw)); return; }
      case C.CREATE_CHAR: { const name = r.str(64), voc = r.str(64), look = r.json(); return this.createCharacter(name, voc, look); }
      case C.ENTER: return this.enter(r.str(64));
      case C.LOGOUT: this.account = null; return;
      default: return; // Input that was in flight while the character left.
    }
  }
  private async run(fn: () => Promise<void>) {
    if (this.busy) return;
    this.busy = true;
    try { await fn(); } catch (e) { this.game.log(`[error] login: ${(e as Error).stack}`); this.error('Something went wrong. Please try again.'); } finally { this.busy = false; }
  }
  private async login(name: string, password: string) {
    if (!this.hub.allowed(this.socket.ip)) return this.error('Too many attempts. Wait a minute and try again.');
    const a = this.game.storage.account(name);
    if (!a || !(await this.hub.passwords.verify(password, a.hash))) { this.hub.failed(this.socket.ip); return this.error('Wrong account name or password.'); }
    this.account = { id: a.id, name };
    this.sendCharacters();
  }
  private async register(name: string, password: string) {
    if (!this.game.content.config.server.allowRegistration) return this.error('Registration is closed.');
    if (!/^[\p{L}\d_.-]{3,24}$/u.test(name)) return this.error('Account names need 3 to 24 letters or digits.');
    if (password.length < 6) return this.error('Use a password of at least 6 characters.');
    if (!this.hub.allowed(this.socket.ip)) return this.error('Too many attempts. Wait a minute and try again.');
    if (this.game.storage.account(name)) return this.error('That account name is taken.');
    const hash = await this.hub.passwords.hash(password);
    if (this.game.storage.account(name)) return this.error('That account name is taken.');
    this.account = { id: this.game.storage.createAccount(name, hash), name };
    this.sendCharacters();
  }
  private sendCharacters() {
    if (!this.account) return;
    this.out.u8(S.AUTH).json({ characters: this.game.storage.characters(this.account.id).map(({ name, level, vocation, outfit }) => ({ name, level, vocation, outfit })) });
    this.flush();
  }

  private createCharacter(raw: string, voc: string, look: any) {
    const g = this.game, st = g.storage;
    if (!this.account) return this.error('Log in first.');
    const name = raw.trim().replace(/\s+/g, ' ');
    if (!/^\p{L}[\p{L}' -]{1,18}\p{L}$/u.test(name)) return this.error('Character names need 3 to 20 letters.');
    if (RESERVED.test(name) || g.content.npcs.list.some(n => n.name.toLowerCase() === name.toLowerCase())) return this.error('That name is reserved.');
    const v = g.content.vocations.get(voc);
    if (!v) return this.error('Choose a vocation.');
    if (st.characters(this.account.id).length >= g.content.config.server.charactersPerAccount) return this.error('You cannot create more characters.');
    if (st.load(name)) return this.error('That name is taken.');
    const color = (c: unknown, def: number) => (Number.isInteger(c) && (c as number) >= 0 && (c as number) <= 0xffffff ? c as number : def);
    const d = v.outfit, outfit: Outfit = {
      skin: color(look?.skin, d.skin), hair: color(look?.hair, d.hair), style: Number.isInteger(look?.style) ? Math.max(0, Math.min(4, look.style)) : d.style,
      shirt: color(look?.shirt, d.shirt), pants: color(look?.pants, d.pants), boots: color(look?.boots, d.boots),
    };
    const s = g.world.start, saved: SavedPlayer = {
      name, account: this.account.id, vocation: v.key, level: 1, exp: 0, hp: v.health[0], mana: v.mana[0], food: 600, ...s, outfit,
      skills: Object.fromEntries(SKILLS.map(k => [k, [v.skills[k], 0]])) as SavedPlayer['skills'],
      equip: Object.fromEntries(v.start.equip.map(k => [g.content.items.must(k).slot, { k, n: 1 }])),
      bag: Object.entries(v.start.bag).flatMap(([k, n]) => (g.content.items.must(k).stack ? [{ k, n }] : Array.from({ length: n }, () => ({ k, n: 1 })))),
      depot: [], quests: {}, storage: {}, muted: 0,
    };
    st.save([saved]);
    this.sendCharacters();
  }

  private enter(name: string) {
    const g = this.game;
    if (!this.account) return this.error('Log in first.');
    const online = g.players.get(name.toLowerCase());
    if (online) {
      if (online.account !== this.account.id) return this.error('No such character.');
      for (const s of this.hub.all) if (s !== this && s.player === online) { s.player = null; s.kick('Your character was opened elsewhere.'); }
      online.out.pos = 0;
      this.player = online;
      g.resume(online);
      return;
    }
    const saved = g.storage.load(name);
    if (!saved || saved.account !== this.account.id) return this.error('No such character.');
    if (g.players.size >= g.content.config.server.maxPlayers) return this.error('The server is full.');
    this.player = new Player(g, saved);
    g.addPlayer(this.player);
  }
}
