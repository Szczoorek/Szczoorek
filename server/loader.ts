/** Reads the datapack from disk. */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseDocument } from 'yaml';
import { PackError, type RawPack } from '../engine/content.ts';

function files(dir: string, ext: string): string[] {
  let out: string[] = [];
  for (const f of readdirSync(dir).sort()) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) out = out.concat(files(p, ext));
    else if (f.endsWith(ext)) out.push(p);
  }
  return out;
}

export async function loadScripts(root: string, log: (m: string) => void) {
  const list: RawPack['scripts'] = [];
  for (const f of files(join(root, 'scripts'), '.js')) {
    const name = relative(root, f);
    try {
      // The query string defeats the module cache, so /reload picks up edits.
      const mod = await import(`${pathToFileURL(f).href}?v=${statSync(f).mtimeMs}-${Date.now()}`);
      if (typeof mod.default !== 'function') throw new Error('must "export default function (game) { ... }"');
      list.push({ name, run: mod.default });
    } catch (e) { log(`[error] ${name}: ${(e as Error).message}`); }
  }
  return list;
}

export async function loadPack(root: string, log: (m: string) => void = console.log): Promise<RawPack> {
  const issues: string[] = [];
  const yaml = (path: string): any => {
    const doc = parseDocument(readFileSync(path, 'utf8'), { prettyErrors: true });
    for (const e of doc.errors) issues.push(`${relative(root, path)}: ${e.message.split('\n')[0]}`);
    return doc.errors.length ? {} : doc.toJS();
  };
  const folder = (dir: string) => Object.fromEntries(files(join(root, dir), '.yml').map(f => [basename(f, '.yml'), yaml(f)]));
  const one = (f: string) => yaml(join(root, `${f}.yml`));
  const pack: RawPack = {
    config: one('config'), grounds: one('grounds'), objects: one('objects'), items: one('items'), spells: one('spells'), vocations: one('vocations'), quests: one('quests'),
    world: one('world/world'), monsters: folder('monsters'), npcs: folder('npcs'), prefabs: folder('world/prefabs'), scripts: await loadScripts(root, log),
    models: existsSync(join(root, 'models')) ? readdirSync(join(root, 'models')).filter(f => /\.glb$/i.test(f)) : [],
  };
  if (issues.length) throw new PackError(issues);
  return pack;
}
