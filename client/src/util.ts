export const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
type Child = Node | string | null | false | undefined;
/** Creates an element: el('div.panel', { onclick }, children...). Text is always set as text, never as HTML. */
type Tag<S extends string> = S extends `${infer T}.${string}` ? T : S;
type Elem<S extends string> = Tag<S> extends keyof HTMLElementTagNameMap ? HTMLElementTagNameMap[Tag<S>] : HTMLElement;
export function el<S extends string>(spec: S, props: Record<string, any> = {}, ...children: (Child | Child[])[]): Elem<S> {
  const [tag, ...cls] = spec.split('.'), e = document.createElement(tag || 'div') as any;
  if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k.startsWith('data-') || k.startsWith('aria-') || k === 'role' || k === 'for') e.setAttribute(k, v);
    else e[k] = v;
  }
  for (const c of children.flat()) if (c != null && c !== false) e.append(c);
  return e;
}
/** localStorage that never throws (private mode, sandboxed frames). */
export const store = {
  get<T>(k: string, def: T): T { try { const v = localStorage.getItem(`isoria.${k}`); return v ? JSON.parse(v) : def; } catch { return def; } },
  set(k: string, v: unknown) { try { localStorage.setItem(`isoria.${k}`, JSON.stringify(v)); } catch { /* not available */ } },
};
export const css = (hex: number) => `#${hex.toString(16).padStart(6, '0')}`;
