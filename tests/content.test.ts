import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Content, PackError } from '../engine/content.ts';
import { generateWorld } from '../engine/world/generate.ts';
import { loadPack } from '../server/loader.ts';
import { testHost, testPack } from './helpers.ts';

test('the shipped datapack is valid and every place can be reached on foot', async () => {
  const c = new Content(await loadPack('data'));
  const { map, start, spawns, npcs } = generateWorld(c);
  assert.ok(spawns.length > 1000 && npcs.length === c.npcs.list.length);
  // Flood fill from the temple using the real movement rules, following stairs.
  const seen = new Set<number>([map.key(start.x, start.y, 0)]), queue = [start];
  const { terrainAllows, DX, DY } = await import('../shared/grid.ts');
  const doors = c.objects.must('door_closed').id;
  for (const z of [0]) for (let i = 0; i < map.size ** 2; i++) if (map.layers[z].object[i] === doors) map.layers[z].object[i] = 0;
  for (let q = 0; q < queue.length; q++) {
    const p = queue[q];
    const visit = (n: typeof p) => { const k = map.key(n.x, n.y, n.z); if (!seen.has(k)) { seen.add(k); queue.push(n); } };
    for (let d = 0; d < 8; d += 2) if (terrainAllows(map, p.x, p.y, p.z, d)) visit({ x: p.x + DX[d], y: p.y + DY[d], z: p.z });
    const portal = map.portals.get(map.key(p.x, p.y, p.z));
    if (portal) visit(portal);
  }
  for (const n of npcs) assert.ok(seen.has(map.key(n.x, n.y, 0)), `${n.npc} is unreachable`);
  for (const [k, to] of map.portals) { assert.ok(seen.has(k), `stairs at ${k % map.size} are unreachable`); assert.ok(seen.has(map.key(to.x, to.y, to.z))); }
  const bosses = spawns.filter(s => c.monsters.must(s.monster).boss);
  assert.ok(bosses.length >= 3);
  for (const b of bosses) assert.ok(seen.has(map.key(b.x, b.y, b.z)), `${b.monster} is unreachable`);
});

test('generation is deterministic', async () => {
  const c = new Content(await testPack()), a = generateWorld(c), b = generateWorld(c);
  assert.deepEqual(a.map.layers[0].ground, b.map.layers[0].ground);
  assert.deepEqual(a.map.layers[1].object, b.map.layers[1].object);
  assert.deepEqual(a.spawns, b.spawns);
});

test('mistakes in the datapack are reported together, with locations and suggestions', async () => {
  const p = await testPack(p => {
    p.monsters.rat = { ...p.monsters.rat, helth: 5, loot: [{ item: 'chese' }] };
    p.items.long_sword = { ...p.items.long_sword, weapon: 'mele' };
    p.spells.fire_bolt = { ...p.spells.fire_bolt, min: 'levle * 2' };
  });
  assert.throws(() => new Content(p), (e: unknown) => {
    assert.ok(e instanceof PackError);
    assert.match(e.message, /monsters\/rat\.helth: unknown setting \(did you mean "health"\?\)/);
    assert.match(e.message, /monsters\/rat\.loot\[0\]\.item: unknown item "chese" \(did you mean "cheese"\?\)/);
    assert.match(e.message, /long_sword\.weapon: "mele" is not one of .*did you mean "melee"/);
    assert.match(e.message, /fire_bolt\.min: Unknown variable "levle"/);
    return true;
  });
});

test('.glb models: missing files are reported, listed files are served, nothing else is', async () => {
  const pack = await testPack(p => { p.objects = { ...p.objects, well: { ...p.objects.well, model: 'wel.glb' } }; p.models = ['well.glb']; });
  assert.throws(() => new Content(pack), (e: PackError) => e.issues.some(i => i.includes('objects.well.model') && i.includes('did you mean "well.glb"')));
  const { mkdtempSync, rmSync, writeFileSync } = await import('node:fs'), { tmpdir } = await import('node:os'), { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'isoria-models-'));
  writeFileSync(join(dir, 'well.glb'), 'glTF-bytes'); writeFileSync(join(dir, 'secret.glb'), 'unlisted');
  const h = await testHost(p => { p.models = ['well.glb']; }, undefined, { modelRoot: dir });
  try {
    const get = (f: string) => fetch(`http://127.0.0.1:${h.port}/models/${f}`);
    const ok = await get('well.glb');
    assert.equal(ok.headers.get('content-type'), 'model/gltf-binary');
    assert.equal(await ok.text(), 'glTF-bytes');
    for (const f of ['secret.glb', '..%2Fconfig.yml', '%2e%2e/config.yml']) assert.equal((await get(f)).status, 404, f);
  } finally { await h.stop(); rmSync(dir, { recursive: true }); }
});
