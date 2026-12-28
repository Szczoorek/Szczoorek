/** Builds the world from data/world/*.yml: terrain, biomes, places, roads, dungeons and spawns. */
import { HEIGHT_UNIT } from '../../shared/grid.ts';
import { TILE } from '../../shared/protocol.ts';
import { PackError, type Content } from '../content.ts';
import { Issues, Node, suggest } from '../schema.ts';
import { WorldMap, type Pos } from './map.ts';
import { hash2, Noise, rng, smoothstep } from './noise.ts';

export interface SpawnPoint extends Pos { monster: string; radius: number; respawn: number; }
export interface NpcSpawn extends Pos { npc: string; }
export interface World { map: WorldMap; spawns: SpawnPoint[]; npcs: NpcSpawn[]; start: Pos; }

interface Glyph { ground: number; object: number; npc: string; monster: string; respawn: number; stairs: boolean; start: boolean; }
interface Prefab { key: string; rows: string[]; w: number; h: number; legend: Map<string, Glyph>; roofs: { x: number; y: number; w: number; h: number; style: string; color: number }[]; safe: boolean; }
interface MonsterPick { monster: string; weight: number; distance: [number, number]; }

export function generateWorld(content: Content, log: (m: string) => void = () => {}): World {
  const issues = new Issues();
  const root = new Node(content.raw.world, 'world', issues);
  const size = root.num('size', 1024, 128, 4096), seed = root.num('seed', 1), sea = root.num('seaLevel', 4, 1, 20);
  if (size % 32) issues.add('world.size', 'must be a multiple of 32');
  const map = new WorldMap(content, size, 2);
  map.seaLevel = sea;
  const [surface, under] = map.layers;
  const spawns: SpawnPoint[] = [], npcs: NpcSpawn[] = [];

  const groundId = (key: string, path: string) => {
    const g = content.grounds.get(key);
    if (!g) issues.add(path, `unknown ground "${key}"${suggest(key, content.grounds.map.keys())}`);
    return g?.id ?? 0;
  };
  const objectId = (key: string, path: string) => {
    if (!key) return 0;
    const o = content.objects.get(key);
    if (!o) issues.add(path, `unknown object "${key}"${suggest(key, content.objects.map.keys())}`);
    return o?.id ?? 0;
  };
  const monsterKey = (key: string, path: string) => {
    if (key && !content.monsters.get(key)) issues.add(path, `unknown monster "${key}"${suggest(key, content.monsters.map.keys())}`);
    return key;
  };
  const picks = (n: Node): MonsterPick[] => n.nodes('monsters').map(m => {
    const p = { monster: monsterKey(m.str('monster'), m.path), weight: m.num('weight', 1, 0), distance: m.range('distance', [0, 1e9]) };
    m.done();
    return p;
  });
  const point = (n: Node, k: string): [number, number] => {
    const v = n.any(k);
    if (Array.isArray(v) && v.length === 2 && v.every(c => typeof c === 'number' && c >= 0 && c < size)) return v as [number, number];
    n.bad(k, `expected [x, y] inside 0..${size - 1}`);
    return [size >> 1, size >> 1];
  };

  // --- read configuration -------------------------------------------------------------------------
  const t = root.node('terrain');
  const terrain = { hills: t.num('hills', 1.6, 0, 8), mountains: t.num('mountains', 17, 0, 26), lakes: t.num('lakes', 1, 0, 3), scale: t.num('featureSize', 190, 20) };
  const water = groundId(t.str('water', 'water'), 'world.terrain.water'), beach = groundId(t.str('beach', 'sand'), 'world.terrain.beach'), cliff = groundId(t.str('cliff', 'rock'), 'world.terrain.cliff'), peak = groundId(t.str('peak', 'snow'), 'world.terrain.peak');
  t.done();
  const biomes = root.node('biomes').entries().map(([key, b]) => {
    const o = {
      key, temperature: b.range('temperature', [-1, 2]), moisture: b.range('moisture', [-1, 2]),
      ground: groundId(b.str('ground'), `${b.path}.ground`), patch: b.has('patch') ? groundId(b.str('patch'), `${b.path}.patch`) : (b.any('patch'), -1),
      patchAmount: b.num('patchAmount', 0.3, 0, 1), monsters: picks(b),
      scatter: Object.entries(b.numbers('scatter')).map(([k, chance]) => ({ id: objectId(k, `${b.path}.scatter`), chance })),
      forest: Object.entries(b.numbers('forest')).map(([k, chance]) => ({ id: objectId(k, `${b.path}.forest`), chance })),
    };
    b.done();
    return o;
  });
  if (!biomes.length) issues.add('world.biomes', 'at least one biome is required');
  const wild = root.node('wildSpawns');
  const wildCell = wild.num('cellSize', 14, 4), wildRespawn = wild.num('respawnSeconds', 60, 1), wildClear = wild.num('clearAroundStart', 50, 0);
  wild.done();

  const legendRaw = root.node('legend');
  const readGlyph = (n: Node): Glyph => {
    const g = {
      ground: n.has('ground') ? groundId(n.str('ground'), n.path) : (n.any('ground'), -1), object: objectId(n.str('object', ''), n.path),
      npc: n.str('npc', ''), monster: monsterKey(n.str('monster', ''), n.path), respawn: n.num('respawn', 60, 1), stairs: n.bool('stairs'), start: n.bool('start'),
    };
    if (g.npc && !content.npcs.get(g.npc)) issues.add(n.path, `unknown npc "${g.npc}"${suggest(g.npc, content.npcs.map.keys())}`);
    n.done();
    return g;
  };
  const common = legendRaw.entries().map(([k, n]) => [k, readGlyph(n)] as const);
  const prefabs = new Map<string, Prefab>();
  for (const [key, raw] of Object.entries(content.raw.prefabs)) {
    const n = new Node(raw, `prefabs/${key}`, issues);
    const legend = new Map<string, Glyph>(common);
    for (const [k, g] of n.node('legend').entries()) legend.set(k, readGlyph(g));
    const rows = n.str('rows').replace(/\n+$/, '').split('\n');
    const roofs = n.nodes('roofs').map(r => { const o = { x: r.num('x', 0), y: r.num('y', 0), w: r.num('w', undefined, 1, 40), h: r.num('h', undefined, 1, 40), style: r.oneOf('style', ['gable', 'flat', 'pyramid'], 'gable'), color: r.color('color', '#8a4a32') }; r.done(); return o; });
    const p: Prefab = { key, rows, w: Math.max(...rows.map(r => r.length)), h: rows.length, legend, roofs, safe: n.bool('safe') };
    rows.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== ' ' && !legend.has(ch)) issues.add(`prefabs/${key}.rows`, `line ${y + 1}, column ${x + 1}: "${ch}" is not in the legend`); }));
    n.done();
    prefabs.set(key, p);
  }
  const areas = root.nodes('areas').map(a => { const o = { name: a.str('name'), at: point(a, 'at'), radius: a.num('radius', 20, 1, 200), safe: a.bool('safe'), flatten: a.bool('flatten') }; a.done(); return o; });
  const places = root.nodes('places').map(p => {
    const o = { name: p.str('name', ''), prefab: p.str('prefab'), at: point(p, 'at') };
    if (!prefabs.has(o.prefab)) issues.add(p.path, `unknown prefab "${o.prefab}"${suggest(o.prefab, prefabs.keys())}`);
    p.done();
    return o;
  });
  const roads = root.nodes('roads').map(r => { const o = { from: point(r, 'from'), to: point(r, 'to'), width: r.num('width', 2, 1, 8), ground: groundId(r.str('ground'), r.path), straight: r.bool('straight') }; r.done(); return o; });
  const bridge = groundId(root.str('bridge', 'planks'), 'world.bridge');
  const dungeons = root.nodes('dungeons').map(d => {
    const o = {
      name: d.str('name'), place: d.str('place'), radius: d.num('radius', 24, 8, 100), openness: d.num('openness', 0.5, 0.2, 0.8), ground: groundId(d.str('ground', 'cave_floor'), d.path), wall: groundId(d.str('wall', 'cave_wall'), d.path),
      monsters: picks(d), density: d.num('density', 0.02, 0, 0.3), respawn: d.num('respawnSeconds', 60, 1), boss: monsterKey(d.str('boss', ''), d.path), bossRespawn: d.num('bossRespawnSeconds', 600, 1),
      scatter: Object.entries(d.numbers('scatter')).map(([k, chance]) => ({ id: objectId(k, d.path), chance })),
    };
    if (!places.some(p => p.name === o.place)) issues.add(d.path, `no place is named "${o.place}"`);
    d.done();
    return o;
  });
  const extra = root.nodes('spawns').map(s => { const o = { monster: monsterKey(s.str('monster'), s.path), at: point(s, 'at'), z: s.num('z', 0, 0, 1), radius: s.num('radius', 4, 0, 60), count: s.num('count', 1, 1, 200), respawn: s.num('respawnSeconds', 60, 1) }; s.done(); return o; });
  const stairsUp = objectId('stairs_up', 'objects');
  root.done();
  if (issues.list.length) throw new PackError(issues.list);

  // --- terrain ------------------------------------------------------------------------------------
  const W = size + 1, H = new Float32Array(W * W), half = size / 2, S1 = 1 / terrain.scale;
  const n1 = new Noise(seed), n2 = new Noise(seed + 1), n3 = new Noise(seed + 2), n4 = new Noise(seed + 3);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const dx = (x - half) / half, dy = (y - half) / half, d = Math.sqrt(dx * dx + dy * dy);
    const cont = n1.fbm(x * S1, y * S1, 4);
    const mask = 1 - smoothstep(0.62, 0.95, d + cont * 0.3 + n4.fbm(x * 0.0045 + 3, y * 0.0045, 5) * 0.42 * smoothstep(0.3, 0.6, d));
    const land = (0.42 + cont * 0.42 + (1 - smoothstep(0, 0.25, d)) * 0.2) * mask - 0.2;
    let h: number;
    if (land < 0) h = sea + Math.max(-3.4, land * 22);
    else {
      const hills = n2.fbm(x * 0.028, y * 0.028, 3) * 0.5 + 0.5;
      h = sea + 0.25 + Math.min(1, land * 5) * (0.7 + hills * terrain.hills);
      const m = smoothstep(0.06, 0.42, n3.fbm(x * S1 * 1.25 + 40, y * S1 * 1.25, 3)) * smoothstep(0.02, 0.2, land) * smoothstep(0.12, 0.3, d);
      if (m > 0) h += m * terrain.mountains * n4.ridged(x * 0.014, y * 0.014, 4);
      const lake = smoothstep(0.3, 0.5, -n4.fbm(x * 0.011 + 90, y * 0.011, 2) * terrain.lakes + n1.fbm(x * 0.045, y * 0.045, 3) * 0.16) * (1 - m) * smoothstep(0.1, 0.16, d);
      h += (sea - 1.8 - h) * lake;
    }
    H[y * W + x] = h;
  }

  // --- flattening for areas and prefabs, then roads --------------------------------------------------
  const reserved = new Uint8Array(size * size);
  const avg = (cx: number, cy: number, r: number) => {
    let s = 0, n = 0;
    for (let y = cy - r; y <= cy + r; y += 2) for (let x = cx - r; x <= cx + r; x += 2) if (map.inside(x, y, 0)) { s += H[y * W + x]; n++; }
    return Math.max(sea + 1, n ? s / n : sea + 1);
  };
  const flatten = (inside: (x: number, y: number) => number, x0: number, y0: number, x1: number, y1: number, blend: number, h: number) => {
    for (let y = Math.max(0, y0 - blend); y <= Math.min(size, y1 + blend); y++)
      for (let x = Math.max(0, x0 - blend); x <= Math.min(size, x1 + blend); x++) {
        const d = inside(x, y), k = 1 - smoothstep(0, blend, d);
        H[y * W + x] += (h - H[y * W + x]) * k;
      }
  };
  for (const a of areas) if (a.flatten) {
    const [cx, cy] = a.at, r = a.radius;
    const h = Math.round(Math.min(avg(cx, cy, r), sea + 5) / HEIGHT_UNIT) * HEIGHT_UNIT;
    flatten((x, y) => Math.max(0, Math.hypot(x - cx, y - cy) - r), cx - r, cy - r, cx + r, cy + r, 18, h);
  }
  for (const p of places) {
    const f = prefabs.get(p.prefab)!, [x0, y0] = p.at;
    const h = Math.round(avg(x0 + (f.w >> 1), y0 + (f.h >> 1), Math.max(f.w, f.h) >> 1) / HEIGHT_UNIT) * HEIGHT_UNIT;
    flatten((x, y) => Math.hypot(Math.max(0, x0 - x, x - x0 - f.w), Math.max(0, y0 - y, y - y0 - f.h)), x0 - 1, y0 - 1, x0 + f.w + 1, y0 + f.h + 1, 7, h);
    for (let y = -1; y <= f.h; y++) for (let x = -1; x <= f.w; x++) if (map.inside(x0 + x, y0 + y, 0)) reserved[(y0 + y) * size + x0 + x] = 1;
  }
  const roadGround = new Uint8Array(size * size);
  for (const r of roads) {
    const line = r.straight ? straight(r.from, r.to) : route(H, W, size, sea, r.from, r.to, (x, y) => n2.at(x * 0.05, y * 0.05));
    let hs = line.map(([x, y]) => Math.max(sea + 0.6, H[y * W + x]));
    for (let pass = 0; pass < 3; pass++) hs = hs.map((_, i) => { let s = 0, n = 0; for (let j = Math.max(0, i - 5); j <= Math.min(hs.length - 1, i + 5); j++) { s += hs[j]; n++; } return s / n; });
    const rad = r.width / 2, reach = Math.ceil(rad + 4), best = new Map<number, [number, number]>();
    line.forEach(([px, py], i) => {
      for (let y = py - reach; y <= py + reach; y++) for (let x = px - reach; x <= px + reach; x++) {
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const d = Math.hypot(x - px, y - py), k = y * W + x, b = best.get(k);
        if (!b || d < b[0]) best.set(k, [d, hs[i]]);
      }
    });
    for (const [k, [d, h]] of best) {
      const x = k % W, y = (k / W) | 0, tile = y * size + x;
      if (!reserved[tile]) {
        const wet = H[k] < sea + 0.3;
        H[k] += (h - H[k]) * (wet ? +(d <= rad + 0.6) : 1 - smoothstep(rad, rad + 4, d));
        if (d <= rad) roadGround[tile] = (wet ? bridge : r.ground) + 1;
      } else if (d <= rad) roadGround[tile] = r.ground + 1;
    }
  }
  for (let i = 0; i < H.length; i++) surface.corner[i] = Math.max(0, Math.min(255, Math.round(H[i] / HEIGHT_UNIT)));

  // --- grounds, scatter and wild spawns ---------------------------------------------------------------
  const biomeAt = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, c = y * W + x;
    const a = H[c], b = H[c + 1], e = H[c + W], f = H[c + W + 1], h = (a + b + e + f) / 4;
    const slope = Math.max(a, b, e, f) - Math.min(a, b, e, f);
    const temp = 0.5 + ((y - half) / half) * 0.45 + n2.fbm(x * 0.006 + 7, y * 0.006, 2) * 0.35 - Math.max(0, h - sea - 7) * 0.05;
    const moist = 0.5 + n3.fbm(x * 0.008 - 31, y * 0.008, 3) * 0.75;
    let bi = biomes.findIndex(q => temp >= q.temperature[0] && temp < q.temperature[1] && moist >= q.moisture[0] && moist < q.moisture[1]);
    if (bi < 0) bi = 0;
    biomeAt[i] = bi;
    const q = biomes[bi];
    let g = q.ground;
    if (q.patch >= 0 && n4.fbm(x * 0.07, y * 0.07, 2) * 0.5 + 0.5 < q.patchAmount) g = q.patch;
    if (slope > 1.25) g = cliff;
    else if (h > sea + 13) g = peak;
    if (h < sea + 0.02) g = water;
    else if (h < sea + 0.4 && slope < 1.25) g = beach;
    if (roadGround[i]) g = roadGround[i] - 1;
    surface.ground[i] = g;
    if (g === water || roadGround[i] || reserved[i] || slope > 1.1 || h > sea + 14 || g === beach && h < sea + 0.3) continue;
    const roll = hash2(x, y, seed + 9), wood = smoothstep(0.02, 0.3, n1.fbm(x * 0.03 + 50, y * 0.03, 2));
    let acc = 0;
    for (const s of q.forest) if (roll < (acc += s.chance * wood)) { surface.object[i] = s.id; break; }
    if (!surface.object[i]) { let acc2 = 0; const r2 = hash2(x, y, seed + 10); for (const s of q.scatter) if (r2 < (acc2 += s.chance)) { surface.object[i] = s.id; break; } }
  }

  // --- named areas ---------------------------------------------------------------------------------
  const paint = (layer: typeof surface, name: string, cx: number, cy: number, r: number, safe: boolean) => {
    map.zones.push(name);
    if (map.zones.length > 255) throw new PackError(['world: at most 254 named areas are supported']);
    for (let y = Math.max(0, cy - r); y <= Math.min(size - 1, cy + r); y++) for (let x = Math.max(0, cx - r); x <= Math.min(size - 1, cx + r); x++)
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) { layer.zone[y * size + x] = map.zones.length - 1; if (safe) layer.flags[y * size + x] |= TILE.SAFE; }
  };
  for (const a of areas) {
    paint(surface, a.name, a.at[0], a.at[1], a.radius, a.safe);
    // Keep towns free of wild growth.
    if (a.flatten) for (let y = a.at[1] - a.radius; y <= a.at[1] + a.radius; y++) for (let x = a.at[0] - a.radius; x <= a.at[0] + a.radius; x++)
      if (map.inside(x, y, 0) && Math.hypot(x - a.at[0], y - a.at[1]) < a.radius && hash2(x, y, seed + 77) > 0.12) surface.object[y * size + x] = 0;
  }

  // --- prefabs ---------------------------------------------------------------------------------------
  let start: Pos | null = null;
  const stairs = new Map<string, Pos>();
  for (const p of places) {
    const f = prefabs.get(p.prefab)!, [x0, y0] = p.at;
    if (p.name && !areas.some(a => a.name === p.name)) {
      map.zones.push(p.name);
      for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) if (map.inside(x0 + x, y0 + y, 0)) surface.zone[(y0 + y) * size + x0 + x] = map.zones.length - 1;
    }
    f.rows.forEach((row, y) => [...row].forEach((ch, x) => {
      const X = x0 + x, Y = y0 + y;
      if (ch === ' ' || !map.inside(X, Y, 0)) return;
      const g = f.legend.get(ch)!, i = Y * size + X;
      if (g.ground >= 0) surface.ground[i] = g.ground;
      surface.object[i] = g.object;
      if (f.safe) surface.flags[i] |= TILE.SAFE;
      if (g.npc) npcs.push({ npc: g.npc, x: X, y: Y, z: 0 });
      if (g.monster) spawns.push({ monster: g.monster, x: X, y: Y, z: 0, radius: 2, respawn: g.respawn });
      if (g.stairs) stairs.set(p.name, { x: X, y: Y, z: 0 });
      if (g.start) start = { x: X, y: Y, z: 0 };
    }));
    for (const r of f.roofs) map.roofs.push({ x: x0 + r.x, y: y0 + r.y, w: r.w, h: r.h, z: 0, base: map.height(x0 + r.x, y0 + r.y, 0), style: r.style, color: r.color });
  }
  if (!start) throw new PackError(['world: no prefab has a glyph with "start: true", so new players have nowhere to appear']);
  const st: Pos = start;

  // --- wild monsters: difficulty follows distance from the start ------------------------------------------
  const rand = rng(seed + 555);
  const pick = (list: MonsterPick[], dist: number) => {
    const ok = list.filter(m => dist >= m.distance[0] && dist <= m.distance[1]);
    let r = rand() * ok.reduce((s, m) => s + m.weight, 0);
    for (const m of ok) if ((r -= m.weight) <= 0) return m.monster;
    return '';
  };
  for (let cy = 0; cy < size; cy += wildCell) for (let cx = 0; cx < size; cx += wildCell) {
    const x = cx + Math.floor(rand() * wildCell), y = cy + Math.floor(rand() * wildCell);
    if (!map.inside(x, y, 0) || map.solid(x, y, 0) || map.safe(x, y, 0)) continue;
    const dist = Math.hypot(x - st.x, y - st.y);
    if (dist < wildClear) continue;
    const m = pick(biomes[biomeAt[y * size + x]].monsters, dist);
    if (m) spawns.push({ monster: m, x, y, z: 0, radius: 6, respawn: wildRespawn });
  }

  // --- dungeons ----------------------------------------------------------------------------------------
  const low = Math.round(1 / HEIGHT_UNIT), high = Math.round(3.6 / HEIGHT_UNIT);
  under.ground.fill(dungeons[0]?.wall ?? 0);
  under.corner.fill(high);
  for (const d of dungeons) {
    const s = stairs.get(d.place);
    if (!s) throw new PackError([`world.dungeons "${d.name}": place "${d.place}" has no glyph with "stairs: true"`]);
    const R = d.radius, D = R * 2 + 1, ns = new Noise(seed + s.x * 31 + s.y);
    let open = new Uint8Array(D * D);
    for (let y = 1; y < D - 1; y++) for (let x = 1; x < D - 1; x++) {
      const e = Math.hypot(x - R, y - R) / R;
      open[y * D + x] = +(e < 0.96 && map.inside(s.x + x - R, s.y + y - R, 1) && (e < 3 / R || rand() < d.openness - e * 0.08 + ns.at(x * 0.12, y * 0.12) * 0.35));
    }
    for (let pass = 0; pass < 4; pass++) {
      const next = open.slice();
      for (let y = 1; y < D - 1; y++) for (let x = 1; x < D - 1; x++) {
        let n = 0;
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (i || j) n += open[(y + j) * D + x + i];
        next[y * D + x] = +(n > 4 || (n === 4 && !!open[y * D + x]));
      }
      open = next;
    }
    // Tunnels from the entrance outwards guarantee a dungeon worth exploring.
    for (let arm = 0; arm < 5; arm++) {
      let x = R, y = R, a = (arm / 5) * Math.PI * 2 + rand();
      for (let i = 0; i < R * 1.3; i++) {
        a += (rand() - 0.5) * 0.7; x += Math.cos(a); y += Math.sin(a);
        if (Math.hypot(x - R, y - R) > R * 0.9) break;
        for (let j = 0; j <= 1; j++) for (let k = 0; k <= 1; k++) open[(Math.round(y) + j) * D + Math.round(x) + k] = 1;
      }
    }
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) open[(R + j) * D + R + i] = 1;
    // Keep only what can be reached, remembering the farthest tile for the boss.
    const dist = new Int32Array(D * D).fill(-1), queue = [R * D + R];
    dist[queue[0]] = 0;
    for (let q = 0; q < queue.length; q++) for (const o of [1, -1, D, -D]) { const n = queue[q] + o; if (open[n] && dist[n] < 0) { dist[n] = dist[queue[q]] + 1; queue.push(n); } }
    paint(under, d.name, s.x, s.y, R, false);
    const free: number[] = [];
    for (const q of queue) {
      const X = s.x + (q % D) - R, Y = s.y + ((q / D) | 0) - R, i = Y * size + X;
      if (!map.inside(X, Y, 1)) continue;
      under.ground[i] = d.ground;
      for (const c of [0, 1, W, W + 1]) under.corner[Y * W + X + c] = low + Math.floor(hash2(X + (c % W), Y + (c >= W ? 1 : 0), seed) * 2);
      if (dist[q] > 3) {
        let acc = 0; const r = hash2(X, Y, seed + 12);
        for (const o of d.scatter) if (r < (acc += o.chance)) { if (!(content.objects.list[o.id].solid && narrow(open, D, q))) under.object[i] = o.id; break; }
        if (!under.object[i]) free.push(q);
      }
    }
    const at = (q: number) => ({ x: s.x + (q % D) - R, y: s.y + ((q / D) | 0) - R, z: 1 });
    for (const q of free) if (dist[q] > 6 && rand() < d.density) {
      const m = pick(d.monsters, dist[q]);
      if (m) spawns.push({ monster: m, ...at(q), radius: 4, respawn: d.respawn });
    }
    if (d.boss && free.length) spawns.push({ monster: d.boss, ...at(free.reduce((a, b) => (dist[b] > dist[a] ? b : a))), radius: 3, respawn: d.bossRespawn });
    under.object[s.y * size + s.x] = stairsUp;
    map.portals.set(map.key(s.x, s.y, 0), { x: s.x, y: s.y + 1, z: 1 });
    map.portals.set(map.key(s.x, s.y, 1), { x: s.x, y: s.y + 1, z: 0 });
  }
  for (const e of extra) for (let i = 0; i < e.count; i++) spawns.push({ monster: e.monster, x: e.at[0], y: e.at[1], z: e.z, radius: e.radius, respawn: e.respawn });

  log(`World "${size}x${size}" ready: ${spawns.length} spawns, ${npcs.length} NPCs, ${places.length} places, ${dungeons.length} dungeons`);
  return { map, spawns, npcs, start: st };
}

/** A solid object here could plug a corridor. */
const narrow = (open: Uint8Array, D: number, q: number) => [1, -1, D, -D, D + 1, D - 1, -D + 1, -D - 1].some(o => !open[q + o]);

function straight(a: [number, number], b: [number, number]) {
  const n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]), 1), out: [number, number][] = [];
  for (let i = 0; i <= n; i++) out.push([Math.round(a[0] + ((b[0] - a[0]) * i) / n), Math.round(a[1] + ((b[1] - a[1]) * i) / n)]);
  return out;
}

/** Dijkstra on a coarse grid that avoids water and steep ground, then a smoothed line through it. */
function route(H: Float32Array, W: number, size: number, sea: number, a: [number, number], b: [number, number], wobble: (x: number, y: number) => number) {
  const st = 4, G = Math.floor(size / st), at = (x: number, y: number) => H[Math.min(size, y * st) * W + Math.min(size, x * st)];
  const cost = new Float64Array(G * G).fill(Infinity), from = new Int32Array(G * G).fill(-1), heap: [number, number][] = [];
  const push = (e: [number, number]) => { let i = heap.push(e) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], l = heap.pop()!; if (heap.length) { heap[0] = l; let i = 0; for (;;) { let c = i * 2 + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c; } } return top; };
  const cell = (p: [number, number]) => Math.min(G - 1, Math.round(p[1] / st)) * G + Math.min(G - 1, Math.round(p[0] / st));
  const s = cell(a), g = cell(b);
  cost[s] = 0; push([0, s]);
  while (heap.length) {
    const [c, n] = pop();
    if (n === g) break;
    if (c > cost[n]) continue;
    const x = n % G, y = (n / G) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const X = x + dx, Y = y + dy;
      if ((!dx && !dy) || X < 0 || Y < 0 || X >= G || Y >= G) continue;
      const h = at(X, Y), rise = Math.abs(h - at(x, y)), m = Y * G + X;
      const nc = c + Math.hypot(dx, dy) * (1 + rise * rise * 3 + (h < sea + 0.3 ? 7 : 0) + wobble(X * st, Y * st) * 0.6 + 0.6);
      if (nc < cost[m]) { cost[m] = nc; from[m] = n; push([nc, m]); }
    }
  }
  const pts: [number, number][] = [];
  for (let n = g; n >= 0; n = from[n]) pts.push([(n % G) * st, ((n / G) | 0) * st]);
  pts.reverse();
  pts[0] = a; pts[pts.length - 1] = b;
  let line: [number, number][] = [];
  for (let i = 1; i < pts.length; i++) line.push(...straight(pts[i - 1], pts[i]).slice(i > 1 ? 1 : 0));
  line = line.map((_, i) => { let sx = 0, sy = 0, n = 0; const r = Math.min(6, i, line.length - 1 - i); for (let j = i - r; j <= i + r; j++) { sx += line[j][0]; sy += line[j][1]; n++; } return [Math.round(sx / n), Math.round(sy / n)]; });
  return line;
}
