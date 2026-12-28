/** npm start. Options: --check validates the datapack and exits; --data, --save and --port override defaults. */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { Content, PackError } from '../engine/content.ts';
import { generateWorld } from '../engine/world/generate.ts';
import { loadPack, loadScripts } from './loader.ts';

process.removeAllListeners('warning');
process.on('warning', w => { if (w.name !== 'ExperimentalWarning') console.warn(w); });
const { values: args } = parseArgs({ options: { check: { type: 'boolean' }, data: { type: 'string', default: 'data' }, save: { type: 'string', default: 'save/world.db' }, port: { type: 'string' } } });
const log = (m: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${m}`);

try {
  const pack = await loadPack(args.data, log);
  if (args.check) {
    const c = new Content(pack);
    generateWorld(c, log);
    log(`Datapack OK: ${c.items.list.length - 1} items, ${c.monsters.list.length} monsters, ${c.npcs.list.length} NPCs, ${c.spells.list.length} spells, ${c.quests.list.length} quests, ${pack.scripts.length} scripts`);
  } else {
    const { SqliteStorage } = await import('./sqlite.ts');
    const { startHost } = await import('./host.ts');
    const host = await startHost({ pack, storage: new SqliteStorage(args.save), webRoot: 'dist/web', modelRoot: join(args.data, 'models'), log, port: args.port ? Number(args.port) : undefined });
    host.game.scripts.reloader = async () => {
      const list = await loadScripts(args.data, log);
      return `Reloaded ${host.game.scripts.load(list)} scripts.`;
    };
    log(`${host.game.content.config.server.name} is open at http://localhost:${host.port}${existsSync('dist/web/index.html') ? '' : '  (client not built yet: npm run build)'}`);
    let closing = false;
    const stop = async (sig: string) => {
      if (closing) return;
      closing = true;
      log(`${sig}: saving and shutting down`);
      await host.stop();
      process.exit(0);
    };
    process.on('SIGINT', () => void stop('SIGINT'));
    process.on('SIGTERM', () => void stop('SIGTERM'));
  }
} catch (e) {
  if (e instanceof PackError) console.error(e.message);
  else if ((e as NodeJS.ErrnoException).code === 'EADDRINUSE') console.error('That port is already in use. Set another one in data/config.yml or pass --port.');
  else throw e;
  process.exit(1);
}
