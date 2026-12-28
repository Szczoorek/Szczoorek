/** The whole game in one page: the server engine runs in the browser and the client connects to it directly. */
import { Game } from '../../engine/game.ts';
import { MemoryStorage } from '../../engine/storage.ts';
import { Sessions } from '../../engine/session.ts';
import type { Outfit } from '../../shared/protocol.ts';
import { startClient } from './app.ts';
// Provided by tools/build-demo.ts.
// @ts-expect-error virtual module
import pack from 'virtual:pack';

let boot: { game: Game; sessions: Sessions } | null = null;
function engine() {
  if (boot) return boot;
  const game = new Game(pack, { storage: new MemoryStorage(), log: m => console.info(m) });
  // Nothing leaves this page, so there is nothing for a password to protect.
  const sessions = new Sessions(game, { hash: async () => '', verify: async () => true });
  setInterval(() => { game.update(Date.now()); sessions.flush(); }, game.content.config.server.tickMs);
  return (boot = { game, sessions });
}
startClient({
  connect: e => {
    let session: ReturnType<Sessions['connect']> = null, open = true;
    // Let the page paint before the world is generated.
    setTimeout(() => {
      const { sessions } = engine();
      session = sessions.connect({ ip: 'local', send: d => { const copy = d.slice(); queueMicrotask(() => { if (open) e.data(copy); }); }, close: r => { open = false; e.close(r); }, backlog: () => 0 });
      e.open();
    }, 60);
    return { send: d => { const copy = d.slice(); queueMicrotask(() => session?.receive(copy)); }, close: () => { open = false; session?.disconnected(); } };
  },
  onHello: (lobby, cmd) => {
    let waiting: { name: string; voc: string; o: Outfit } | null = null;
    const show = lobby.characters.bind(lobby);
    // Accounts make no sense offline: sign in silently, then create a character and walk straight in.
    lobby.characters = list => {
      if (waiting && list.some(c => c.name === waiting!.name)) { const n = waiting.name; waiting = null; cmd.enter(n); }
      else if (list.length) show(list);
      else lobby.create((name, voc, o) => { waiting = { name, voc, o }; cmd.create(name, voc, o); });
    };
    cmd.register('guest', 'offline');
  },
});
