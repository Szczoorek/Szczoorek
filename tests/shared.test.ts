import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFormula } from '../engine/formula.ts';
import { Reader, Writer } from '../shared/bytes.ts';
import { lineOfSight, PathFinder, stepDuration, type Terrain } from '../shared/grid.ts';

test('binary round trip, including growth and large varints', () => {
  const w = new Writer(4).u8(7).u16(65535).uint(0).uint(300).uint(2 ** 45).str('Zażółć gęślą').f64(1.5).rle(new Uint8Array([1, 1, 1, 2, 0, 0]));
  const r = new Reader(w.take());
  assert.deepEqual([r.u8(), r.u16(), r.uint(), r.uint(), r.uint(), r.str(), r.f64()], [7, 65535, 0, 300, 2 ** 45, 'Zażółć gęślą', 1.5]);
  assert.deepEqual([...r.rle(6)], [1, 1, 1, 2, 0, 0]);
  assert.ok(r.done);
});
test('hostile packets throw instead of reading out of bounds', () => {
  assert.throws(() => new Reader(new Uint8Array([200])).uint(), RangeError);
  assert.throws(() => new Reader(new Uint8Array([255, 1, 65])).str(), RangeError);
  assert.throws(() => new Reader(new Uint8Array([0, 5])).rle(4), RangeError);
  assert.throws(() => new Reader(new Uint8Array([100, 5])).rle(4), RangeError);
});
test('formulas follow precedence and reject unknown names', () => {
  assert.equal(compileFormula('2 + 3 * 4 ^ 2 / 2', [])({}), 26);
  assert.equal(compileFormula('-level * 2 + max(1, level)', ['level'])({ level: 3 }), -3);
  assert.equal(compileFormula('10 - 3 - 2', [])({}), 5);
  assert.throws(() => compileFormula('levl * 2', ['level']), /Unknown variable "levl"/);
  assert.throws(() => compileFormula('constructor(1)', []), /Unknown function/);
  assert.throws(() => compileFormula('1 +', []), /Unexpected end/);
});

const grid = (rows: string[]): Terrain => ({ solid: (x, y) => (rows[y]?.[x] ?? '#') === '#', height: (x, y) => (rows[y]?.[x] === '^' ? 3 : 0) });
test('path finding goes around walls and cliffs and never cuts corners', () => {
  const t = grid(['.....', '.###.', '...#.', '.^.#.', '.....']);
  const p = new PathFinder().find(t, 0, 0, 0, 2, 2)!;
  assert.deepEqual(p, [4, 4, 2, 2]);
  assert.equal(new PathFinder().find(grid(['.#.', '###', '...']), 0, 0, 0, 2, 0), null);
});
test('diagonal steps cost proportionally more', () => {
  assert.equal(stepDuration(4, 1, 2), 250);
  assert.equal(stepDuration(4, 1, 3), 354);
});
test('line of sight', () => {
  const wall = (x: number, y: number) => x === 2 && y < 5;
  assert.equal(lineOfSight(wall, 0, 0, 4, 0), false);
  assert.equal(lineOfSight(wall, 0, 6, 4, 6), true);
  assert.equal(lineOfSight(wall, 1, 1, 1, 1), true);
});
