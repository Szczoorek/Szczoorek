import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { WebSocket } from 'ws';
import { C, LOC } from '../shared/protocol.ts';
import { Bot, sleep, testHost } from './helpers.ts';

let host: Awaited<ReturnType<typeof testHost>>;
const bots: Bot[] = [];
const join = async (name: string, voc?: string) => { const b = new Bot(host.port); bots.push(b); return b.join(name, voc); };
before(async () => { host = await testHost(); });
after(async () => { bots.forEach(b => b.close()); await host.stop(); assert.deepEqual(host.errors, []); });
const player = (n: string) => host.game.players.get(n.toLowerCase())!;

test('login: wrong passwords and foreign characters are refused', async () => {
  const a = await join('Alma');
  const b = new Bot(host.port); bots.push(b);
  await b.until('content', () => b.content);
  b.cmd.login('Alma.acc', 'nope-nope');
  await b.until('error', () => b.errors.some(e => /Wrong/.test(e)));
  b.cmd.enter('Alma');
  await b.until('error', () => b.errors.some(e => /Log in/.test(e)));
  b.cmd.register('Eve', 'long-enough');
  await b.until('auth', () => b.authed);
  b.cmd.enter('Alma');
  await b.until('error', () => b.errors.some(e => /No such/.test(e)));
  assert.equal(b.me, null);
  a.close();
});

test('walking: the server follows valid steps, paces them and rejects walls', async () => {
  const a = await join('Walker'), p = player('Walker');
  const y0 = p.y;
  const t = Date.now();
  for (let i = 0; i < 4; i++) a.cmd.walk(a.me!.epoch, 4);
  await a.until('four steps', () => p.y === y0 + 4);
  const took = Date.now() - t, step = 1000 / (p.speed * 1.15);
  assert.ok(took > step * 2.7, `four queued steps took only ${took} ms`);
  // Walk into the temple's west wall.
  for (let i = 0; i < 12 && !a.cancels; i++) { a.cmd.walk(a.me!.epoch, 6); await sleep(230); }
  assert.ok(a.cancels > 0);
  assert.deepEqual([a.me!.x, a.me!.y], [p.x, p.y]);
  // Steps from before the correction are ignored.
  const [x, y] = [p.x, p.y];
  a.cmd.walk((a.me!.epoch + 255) & 255, 2);
  await sleep(120);
  assert.deepEqual([p.x, p.y], [x, y]);
});

test('players see each other come, move and go', async () => {
  const a = await join('Ada'), b = await join('Bea');
  const id = b.me!.id;
  await a.until('Bea', () => a.creatures.get(id)?.name === 'Bea');
  const start = a.creatures.get(id)!.y;
  b.cmd.walk(b.me!.epoch, 4);
  await a.until('movement', () => a.creatures.get(id)!.y === start + 1);
  b.cmd.say(0, 'Cześć!');
  await a.until('chat', () => a.chat.includes('Bea: Cześć!'));
  host.game.teleport(player('Bea'), { x: 40, y: 128, z: 0 });
  await a.until('Bea out of view', () => !a.creatures.has(id));
  host.game.teleport(player('Bea'), { x: 128, y: 126, z: 0 });
  await a.until('Bea back', () => a.creatures.has(id));
  b.close();
  await a.until('Bea gone', () => !a.creatures.has(id));
});

test('combat: kill, experience, loot, quest progress', async () => {
  const a = await join('Tester'), p = player('Tester'), g = host.game;
  g.teleport(p, { x: 170, y: 120, z: 0 });
  p.quests.cellar_rats = { state: 'active', kills: {} };
  const rat = g.summon('rat', { x: p.x + 1, y: p.y, z: 0 })!;
  a.cmd.attack(rat.id);
  await a.until('the kill', () => rat.removed, 15000);
  assert.ok(p.exp > 0);
  assert.equal(p.quests.cellar_rats.kills.rat, 1);
  const at = await a.until('corpse', () => [...a.items].find(([, l]) => l.some(i => i && a.content.items[i!.id].key === 'corpse_rat')));
  const [cx, cy] = at[0].split(',').map(Number);
  g.map.items.get(g.map.key(cx, cy, 0))!.at(-1)!.contents = [{ def: g.content.items.must('cheese'), count: 2 }];
  g.teleport(p, { x: cx + 1, y: cy, z: 0 });
  a.cmd.useTile(cx, cy);
  await a.until('open corpse', () => a.container?.items.length);
  a.cmd.move({ t: LOC.CONTAINER, i: 0 }, { t: LOC.BAG, i: 255 }, 1);
  a.cmd.move({ t: LOC.CONTAINER, i: 0 }, { t: LOC.BAG, i: 255 }, 50);
  await a.until('cheese', () => a.count('cheese') === 2);
  await sleep(100);
  assert.equal(a.count('cheese'), 2);
});

test('safe zones: monsters cannot enter and players cannot be attacked', async () => {
  const g = host.game, m = g.summon('wolf', { x: 128, y: 150, z: 0 })!;
  assert.equal(g.canStand(m, 128, 126, 0), false);
  await join('Peaceful');
  const why = g.combat.forbidden(player('Tester'), player('Peaceful'));
  assert.match(why!, /disabled/);
  g.remove(m);
});

test('spells: words cast, mana is spent, cooldown holds', async () => {
  const a = await join('Magda', 'mage'), p = player('Magda'), g = host.game;
  g.teleport(p, { x: 175, y: 130, z: 0 });
  p.hp = 50;
  const mana = p.mana;
  a.cmd.say(0, 'Vita Minor');
  await a.until('healing', () => p.hp > 55);
  assert.ok(p.mana <= mana - 14);
  a.cmd.say(0, 'vita minor');
  await a.until('exhausted', () => a.notices.includes('You are exhausted.'));
  a.cmd.say(0, 'ferrum');
  await a.until('wrong vocation', () => a.notices.some(n => /vocation/.test(n)));
});

test('items cannot be duplicated, taken from afar or worn illegally', async () => {
  const a = await join('Crook'), p = player('Crook'), g = host.game, total = () => p.count('gold') + [...g.map.items.values()].flat().filter(i => i.def.key === 'gold').reduce((n, i) => n + i.count, 0);
  const gold = a.bag.findIndex(i => i?.id === a.itemId('gold')), n = total();
  for (let i = 0; i < 10; i++) { a.cmd.move({ t: LOC.BAG, i: gold }, { t: LOC.BAG, i: 15 }, 7); a.cmd.move({ t: LOC.BAG, i: 15 }, { t: LOC.BAG, i: gold }, 1000); a.cmd.move({ t: LOC.BAG, i: gold }, { t: LOC.GROUND, x: p.x + 1, y: p.y }, 3); }
  await sleep(150);
  assert.equal(total(), n);
  g.dropItem({ def: g.content.items.must('ruby'), count: 1 }, p.x, p.y + 4, 0);
  a.cmd.move({ t: LOC.GROUND, x: p.x, y: p.y + 4 }, { t: LOC.BAG, i: 255 }, 1);
  await a.until('refusal', () => a.notices.includes('You are too far away.'));
  p.give(g.content.items.must('plate_armor'));
  const i = p.bag.findIndex(b => b?.def.key === 'plate_armor');
  a.cmd.move({ t: LOC.BAG, i }, { t: LOC.EQUIP, i: 2 }, 1);
  await a.until('level check', () => a.notices.some(m => /level 18/.test(m)));
  assert.equal(p.equip.body!.def.key, 'leather_armor');
});

test('two-handed weapons push the shield back into the bag', async () => {
  const p = player('Crook'), a = bots.at(-1)!, g = host.game;
  p.give(g.content.items.must('hunting_bow'));
  a.cmd.use({ t: LOC.BAG, i: p.bag.findIndex(b => b?.def.key === 'hunting_bow') });
  await a.until('bow', () => p.equip.hand?.def.key === 'hunting_bow');
  assert.equal(p.equip.offhand, undefined);
  assert.equal(p.count('wooden_shield') + p.count('short_sword'), 2);
});

test('trading: exact change, no negative or absurd amounts', async () => {
  const a = await join('Buyer'), p = player('Buyer'), g = host.game;
  const npc = [...g.creatures.values()].find(c => c.name === 'Hamza')!;
  g.teleport(p, { x: npc.x + 1, y: npc.y, z: 0 });
  a.cmd.say(0, 'hi');
  await a.until('dialog', () => a.dialog?.name === 'Hamza');
  p.give(g.content.items.must('gold'), 100);
  const had = p.count('gold'), potions = p.count('health_potion');
  a.cmd.buy(a.itemId('health_potion'), 2);
  await a.until('purchase', () => p.count('health_potion') === potions + 2);
  assert.equal(p.count('gold'), had - 100);
  a.cmd.buy(a.itemId('health_potion'), 0);
  a.cmd.buy(a.itemId('swift_boots'), 1);
  a.cmd.sell(a.itemId('ruby'), 5);
  await sleep(100);
  assert.equal(p.count('gold'), had - 100);
});

test('death costs experience and returns you to the temple', async () => {
  const p = player('Buyer'), g = host.game;
  p.exp = 1000; while (p.exp >= g.content.config.formulas.expForLevel({ level: p.level + 1 })) p.level++;
  g.teleport(p, { x: 190, y: 120, z: 0 });
  g.combat.damage(null, p, 99999, 'fire');
  assert.equal(p.exp, 950);
  assert.equal(p.hp, p.maxHp);
  assert.ok(p.distance(g.world.start) <= 2);
});

test('stairs lead down and back up', async () => {
  const a = await join('Digger'), p = player('Digger'), g = host.game;
  const [key, to] = [...g.map.portals].find(([, t]) => t.z === 1)!, x = key % g.map.size, y = Math.floor(key / g.map.size);
  g.teleport(p, { x, y: y + 1, z: 0 });
  await a.until('arrival', () => a.me!.y === y + 1);
  a.cmd.walk(a.me!.epoch, 0);
  await a.until('underground', () => p.z === 1 && a.me!.z === 1);
  assert.deepEqual([p.x, p.y], [to.x, to.y]);
  await sleep(300);
  a.cmd.walk(a.me!.epoch, 0);
  await a.until('surface', () => p.z === 0);
});

test('characters persist across sessions', async () => {
  const a = await join('Keeper'), p = player('Keeper'), g = host.game;
  p.give(g.content.items.must('ruby'), 3);
  g.combat.gainExp(p, 500);
  const { exp, level } = p;
  a.close();
  await a.until('logout', () => !g.players.has('keeper'));
  const b = new Bot(host.port); bots.push(b);
  await b.until('content', () => b.content);
  b.cmd.login('KEEPER.ACC', 'secret-pass');
  await b.until('characters', () => b.characters.length);
  assert.equal(b.characters[0].level, level);
  b.cmd.enter('Keeper');
  await b.until('bag', () => b.count('ruby') === 3 && b.stats);
  assert.equal(b.stats!.exp, exp);
});

test('admin commands need admin rights; players cannot hide them behind other channels', async () => {
  const a = await join('Mortal'), p = player('Mortal');
  a.cmd.say(0, '/item gold 1000'); a.cmd.say(2, '/item gold 1000');
  await a.until('refusals', () => a.notices.filter(n => /Unknown command/.test(n)).length === 2);
  assert.equal(p.count('gold'), 30);
  bots.find(b => b.me?.name === 'Tester')!.cmd.say(0, '/item gold 5');
  await a.until('admin gold', () => player('Tester').count('gold') >= 35);
});

test('hostile connections are dropped without hurting others', async () => {
  const raw = (send: (ws: WebSocket) => void) => new Promise<void>((ok, no) => { const ws = new WebSocket(`ws://127.0.0.1:${host.port}`); ws.on('open', () => send(ws)); ws.on('close', () => ok()); ws.on('error', () => {}); setTimeout(() => no(new Error('not dropped')), 3000).unref(); });
  await raw(ws => ws.send(Buffer.from([1, 9, 9])));
  await raw(ws => { ws.send(Buffer.from([C.HELLO, 1, 0])); ws.send(Buffer.from([C.LOGIN, 255, 255])); });
  await raw(ws => { ws.send(Buffer.from([C.HELLO, 1, 0])); for (let i = 0; i < 400; i++) ws.send(Buffer.from([C.LOGOUT])); });
  await raw(ws => ws.send(Buffer.alloc(100_000)));
  // Random bytes from a logged-in player must never crash the simulation.
  const f = await join('Fuzzer');
  for (let i = 0; i < 60 && !f.closed; i++) f.ws.send(Buffer.from(Array.from({ length: 12 }, () => Math.floor(Math.random() * 256))));
  await sleep(200);
  const a = await join('Bystander');
  assert.ok(a.stats);
});
