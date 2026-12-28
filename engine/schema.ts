/** Small validation helper that gathers every datapack problem instead of stopping at the first. */
import { compileFormula, type Formula } from './formula.ts';

export class Issues {
  list: string[] = [];
  add(path: string, msg: string) { this.list.push(`${path}: ${msg}`); }
}

const distance = (a: string, b: string) => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + +(a[i - 1] !== b[j - 1]));
  return d[a.length][b.length];
};
export const suggest = (word: string, options: Iterable<string>) => {
  let best = '', score = Infinity;
  for (const o of options) { const d = distance(word, o); if (d < score) { score = d; best = o; } }
  return best && score <= Math.max(2, word.length / 3) ? ` (did you mean "${best}"?)` : '';
};

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Reads one mapping. Call done() afterwards to report misspelt keys. */
export class Node {
  raw: Record<string, unknown>;
  path: string;
  issues: Issues;
  private used = new Set<string>();
  constructor(raw: unknown, path: string, issues: Issues) {
    this.path = path;
    this.issues = issues;
    if (raw != null && !isObject(raw)) issues.add(path, 'expected a mapping (key: value)');
    this.raw = isObject(raw) ? raw : {};
  }
  has(k: string) { return this.raw[k] !== undefined && this.raw[k] !== null; }
  any(k: string) { this.used.add(k); return this.raw[k]; }
  bad(k: string, msg: string) { this.issues.add(`${this.path}.${k}`, msg); }

  num(k: string, def?: number, min = -Infinity, max = Infinity): number {
    const v = this.any(k);
    if (v == null) { if (def === undefined) this.bad(k, 'is required (number)'); return def ?? 0; }
    if (typeof v !== 'number' || !Number.isFinite(v)) { this.bad(k, `expected a number, got ${JSON.stringify(v)}`); return def ?? 0; }
    if (v < min || v > max) { this.bad(k, `${v} is outside ${min}..${max}`); return Math.min(max, Math.max(min, v)); }
    return v;
  }
  str(k: string, def?: string): string {
    const v = this.any(k);
    if (v == null) { if (def === undefined) this.bad(k, 'is required (text)'); return def ?? ''; }
    if (typeof v !== 'string' && typeof v !== 'number') { this.bad(k, 'expected text'); return def ?? ''; }
    return String(v);
  }
  bool(k: string, def = false): boolean {
    const v = this.any(k);
    if (v == null) return def;
    if (typeof v !== 'boolean') { this.bad(k, 'expected true or false'); return def; }
    return v;
  }
  oneOf<T extends string>(k: string, options: readonly T[], def?: T): T {
    const v = this.any(k);
    if (v == null && def !== undefined) return def;
    if (!options.includes(v as T)) { this.bad(k, `${JSON.stringify(v)} is not one of ${options.join(', ')}${suggest(String(v), options)}`); return def ?? options[0]; }
    return v as T;
  }
  color(k: string, def: string): number {
    const v = this.any(k) ?? def;
    const m = /^#([0-9a-f]{6})$/i.exec(String(v));
    if (!m) { this.bad(k, `expected a quoted colour such as "#a1b2c3"`); return parseInt(def.slice(1), 16); }
    return parseInt(m[1], 16);
  }
  /** Two numbers, [min, max]; a single number means both. */
  range(k: string, def: [number, number]): [number, number] {
    const v = this.any(k);
    if (v == null) return def;
    if (typeof v === 'number') return [v, v];
    if (Array.isArray(v) && v.length === 2 && v.every(n => typeof n === 'number')) {
      if (v[0] > v[1]) this.bad(k, 'the first number must not exceed the second');
      return [v[0], v[1]];
    }
    this.bad(k, 'expected [min, max]');
    return def;
  }
  formula(k: string, vars: readonly string[], def?: string | number): Formula {
    const v = this.any(k) ?? def;
    if (typeof v !== 'string' && typeof v !== 'number') { this.bad(k, 'is required (number or formula)'); return () => 0; }
    try { return compileFormula(v, vars); } catch (e) { this.bad(k, (e as Error).message); return () => 0; }
  }
  strings(k: string): string[] {
    const v = this.any(k);
    if (v == null) return [];
    if (typeof v === 'string') return [v];
    if (Array.isArray(v) && v.every(s => typeof s === 'string')) return v;
    this.bad(k, 'expected a list of text');
    return [];
  }
  node(k: string): Node { return new Node(this.any(k), `${this.path}.${k}`, this.issues); }
  nodes(k: string): Node[] {
    const v = this.any(k);
    if (v == null) return [];
    if (!Array.isArray(v)) { this.bad(k, 'expected a list'); return []; }
    return v.map((e, i) => new Node(e, `${this.path}.${k}[${i}]`, this.issues));
  }
  /** Mapping of name -> value, e.g. `rat: 8`. */
  numbers(k: string): Record<string, number> {
    const n = this.node(k), out: Record<string, number> = {};
    for (const key of Object.keys(n.raw)) out[key] = n.num(key);
    return out;
  }
  entries(): [string, Node][] {
    return Object.keys(this.raw).map(k => [k, this.node(k)]);
  }
  done() {
    for (const k of Object.keys(this.raw))
      if (!this.used.has(k)) this.issues.add(`${this.path}.${k}`, `unknown setting${suggest(k, this.used)}`);
  }
}
