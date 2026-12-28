/**
 * Tiny arithmetic language for datapack formulas, e.g. "level * 0.2 + magic * 1.6 + 8".
 * Supports + - * / % ^, comparisons, parentheses, variables and a few functions. Never uses eval.
 */
export type Formula = (vars: Record<string, number>) => number;

const FUNCS: Record<string, (...a: number[]) => number> = {
  min: Math.min, max: Math.max, floor: Math.floor, ceil: Math.ceil, round: Math.round,
  sqrt: Math.sqrt, abs: Math.abs, pow: Math.pow, log: Math.log,
  if: (c, a, b) => (c ? a : b),
};
const PREC: Record<string, number> = { '<': 1, '>': 1, '<=': 1, '>=': 1, '+': 2, '-': 2, '*': 3, '/': 3, '%': 3, '^': 5 };

export function compileFormula(src: string | number, allowed: readonly string[]): Formula {
  if (typeof src === 'number') return () => src;
  const tokens = src.match(/\d+\.?\d*|\.\d+|[A-Za-z_]\w*|<=|>=|[-+*/%^(),<>]|\S/g) ?? [];
  let i = 0;
  const fail = (m: string): never => { throw new Error(`${m} in formula "${src}"`); };
  const expr = (min: number): Formula => {
    let left = unary();
    for (;;) {
      const op = tokens[i], p = PREC[op];
      if (!p || p < min) return left;
      i++;
      const a = left, b = expr(p + 1);
      left =
        op === '+' ? v => a(v) + b(v) : op === '-' ? v => a(v) - b(v) :
        op === '*' ? v => a(v) * b(v) : op === '/' ? v => a(v) / b(v) :
        op === '%' ? v => a(v) % b(v) : op === '^' ? v => Math.pow(a(v), b(v)) :
        op === '<' ? v => +(a(v) < b(v)) : op === '>' ? v => +(a(v) > b(v)) :
        op === '<=' ? v => +(a(v) <= b(v)) : v => +(a(v) >= b(v));
    }
  };
  const unary = (): Formula => {
    if (tokens[i] === '-') { i++; const f = expr(4); return v => -f(v); }
    return atom();
  };
  const atom = (): Formula => {
    const t = tokens[i++];
    if (t === undefined) return fail('Unexpected end');
    if (/^[\d.]/.test(t)) { const n = Number(t); return () => n; }
    if (t === '(') { const f = expr(1); if (tokens[i++] !== ')') fail('Missing )'); return f; }
    if (/^[A-Za-z_]/.test(t)) {
      if (tokens[i] === '(') {
        const fn = Object.hasOwn(FUNCS, t) ? FUNCS[t] : fail(`Unknown function ${t}()`);
        i++;
        const args: Formula[] = [];
        while (tokens[i] !== ')') {
          args.push(expr(1));
          if (tokens[i] === ',') i++; else if (tokens[i] !== ')') fail('Expected , or )');
        }
        i++;
        return v => fn(...args.map(a => a(v)));
      }
      if (!allowed.includes(t)) fail(`Unknown variable "${t}" (use ${allowed.join(', ')})`);
      return v => v[t] ?? 0;
    }
    return fail(`Unexpected "${t}"`);
  };
  const f = expr(1);
  if (i < tokens.length) fail(`Unexpected "${tokens[i]}"`);
  return f;
}
