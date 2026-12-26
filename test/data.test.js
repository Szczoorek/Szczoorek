import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { HEROES, WEAPONS, MONSTERS, planWave, isBossWave, hpScale, dmgScale } from '../public/js/data.js';
import { rng } from '../public/js/nav.js';

test('every hero starts with a real weapon, and every hero and weapon has a picture', async () => {
  for (const [k, h] of Object.entries(HEROES)) { assert.ok(WEAPONS[h.weapon], k); await access(new URL(`../public/img/hero-${k}.webp`, import.meta.url)); }
  for (const k of Object.keys(WEAPONS)) await access(new URL(`../public/img/wpn-${k}.webp`, import.meta.url));
});

test('waves only use known monsters that are unlocked, and get harder', () => {
  for (const players of [1, 4, 8]) for (let w = 1; w <= 40; w++) {
    const plan = planWave(w, players, rng(w)), list = plan.list;
    assert.ok(list.length > 0, `wave ${w}`); assert.equal(!!plan.boss, isBossWave(w)); if (plan.boss) assert.ok(MONSTERS[plan.boss].boss);
    for (const m of list) { const k = m.kind ?? m; assert.ok(MONSTERS[k], k); assert.ok(MONSTERS[k].from <= w, `${k} on wave ${w}`); }
    if (w > 1) { assert.ok(hpScale(w, players) > hpScale(w - 1, players)); assert.ok(dmgScale(w, players) > dmgScale(w - 1, players)); }
  }
});
