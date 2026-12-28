/** npm run map: draws the whole world to dist/map.png and dist/underground.png. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { Content, PackError } from '../engine/content.ts';
import { generateWorld } from '../engine/world/generate.ts';
import { loadPack } from '../server/loader.ts';
import { png } from './png.ts';

try {
  const t = performance.now();
  const content = new Content(await loadPack('data'));
  const { map, spawns, npcs } = generateWorld(content, console.log);
  console.log(`Generated in ${Math.round(performance.now() - t)} ms`);
  mkdirSync('dist', { recursive: true });
  const n = map.size;
  for (const z of [0, 1]) {
    const px = new Uint8Array(n * n * 3), l = map.layers[z];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = y * n + x, o = content.objects.list[l.object[i]], g = content.grounds.list[l.ground[i]], c = l.object[i] && o.map ? o.map : g.map;
      const shade = 1 + (map.height(x, y, z) - (y && x ? map.height(x - 1, y - 1, z) : 0)) * (z || !x || !y ? 0 : 0.35);
      for (let k = 0; k < 3; k++) px[i * 3 + k] = Math.max(0, Math.min(255, ((c >> (16 - k * 8)) & 255) * (g.water ? 1 : shade)));
    }
    for (const s of spawns) if (s.z === z) px.set([230, 60, 50], (s.y * n + s.x) * 3);
    for (const s of npcs) if (s.z === z) px.set([255, 230, 90], (s.y * n + s.x) * 3);
    const f = z ? 'dist/underground.png' : 'dist/map.png';
    writeFileSync(f, png(n, n, px));
    console.log(`Wrote ${f}`);
  }
} catch (e) {
  if (!(e instanceof PackError)) throw e;
  console.error(e.message);
  process.exitCode = 1;
}
