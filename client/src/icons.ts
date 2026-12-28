/** Item icons rendered from the same 3D models used in the world, and spell icons drawn as vectors. */
import * as THREE from 'three';
import type { ItemDef, SpellDef } from './content.ts';
import { GEAR_VIEW, gearMesher } from './gfx/gear.ts';
import { propMaterial } from './gfx/shaders.ts';

export class Icons {
  private r: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0.1, 10);
  private cache = new Map<string, string>();
  private mat = propMaterial({ reveal: false });
  constructor() {
    const k = new THREE.DirectionalLight(0xfff0d8, 3.4), f = new THREE.DirectionalLight(0x9fc0ff, 1.2);
    k.position.set(-1.4, 2.2, 2.4); f.position.set(2, -0.4, 1);
    this.scene.add(k, f, new THREE.HemisphereLight(0xdfe8f4, 0x6a5a48, 1.5));
    this.cam.position.set(0, 1.1, 3.2); this.cam.lookAt(0, 0, 0);
  }
  item(d: ItemDef): string {
    const model = d.model === 'corpse' ? 'bone' : d.model, key = `${model}:${d.color}:${d.color2}`;
    const old = this.cache.get(key);
    if (old !== undefined) return old;
    let url = '';
    try {
      if (!this.r) { this.r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }); this.r.setSize(96, 96, false); this.r.toneMapping = THREE.ACESFilmicToneMapping; }
      const g = gearMesher(model, { c: d.model === 'corpse' ? 0xd8ceb4 : d.color }, { c: d.color2 }).build(), m = new THREE.Mesh(g, this.mat), v = GEAR_VIEW[model] ?? { s: 1, y: 0, r: 0 }, box = new THREE.Group();
      m.position.y = v.y; box.add(m); box.scale.setScalar(v.s * 1.12); box.rotation.set(0, -0.35, v.r, 'ZYX');
      this.scene.add(box); this.r.render(this.scene, this.cam); this.scene.remove(box); g.dispose();
      url = this.r.domElement.toDataURL();
    } catch { /* icon stays empty */ }
    this.cache.set(key, url);
    return url;
  }
}

const TONE: Record<string, [string, string]> = { physical: ['#8c8578', '#3a352d'], fire: ['#e8622c', '#5a1a10'], ice: ['#6fc0e4', '#16405c'], energy: ['#9a86ec', '#2c1f66'], earth: ['#8fae4a', '#2f3f18'], holy: ['#e6c155', '#5f4512'], death: ['#8a5ab8', '#241238'], heal: ['#66bf6a', '#17432a'] };
const FLAME = 'M24 6c3 8 11 11 11 21a11 11 0 0 1-22 0c0-6 4-8 5-13 3 2 4 5 4 8 3-4 4-9 2-16z';
const FLAKE = 'M24 7v34M9.3 15.5l29.4 17M9.3 32.5l29.4-17M24 13l-4-4M24 13l4-4M24 35l-4 4M24 35l4 4';
/** `f` filled, `s` stroked. */
const GLYPH: Record<string, { f?: string; s?: string }> = {
  physical: { f: 'M33 7l7 1 1 7-20 20-8-8z', s: 'M11 25l12 12M15 33l-7 7' }, sword: { f: 'M33 7l7 1 1 7-20 20-8-8z', s: 'M11 25l12 12M15 33l-7 7' },
  spin: { s: 'M24 10a14 14 0 1 1-13 9M11 9v10h10M24 18a6 6 0 1 1-5 3' }, shout: { f: 'M9 20h7l11-9v26l-11-9H9z', s: 'M32 18c3 3 3 9 0 12M36 13c7 6 7 16 0 22' },
  earth: { f: 'M8 39l8-19 5 8 6-17 13 28z' }, arrow: { f: 'M39 9l-3 13-10-10z', s: 'M31 17L12 36M12 28v8h8' }, beam: { s: 'M7 24h30M29 15l9 9-9 9M8 16h12M8 32h12' }, rain: { s: 'M13 8v13M9 17l4 4 4-4M25 13v19M21 28l4 4 4-4M37 8v13M33 17l4 4 4-4M13 29v9M37 29v9' },
  wind: { s: 'M7 18h22a5 5 0 1 0-5-5M7 25h30a5 5 0 1 1-5 5M7 32h16a4 4 0 1 1-4 4' }, fire: { f: FLAME }, inferno: { f: `${FLAME}M9 20c1 5 4 6 4 11a6 6 0 0 1-9-4c0-3 4-3 5-7zM39 20c1 5 5 5 5 9a6 6 0 0 1-9 3c1-4 4-7 4-12z` },
  ice: { s: FLAKE }, blizzard: { s: `${FLAKE}M7 7l4 4M41 7l-4 4M7 41l4-4M41 41l-4-4` }, energy: { f: 'M27 5L11 27h10l-3 16 18-24H26z' }, holy: { f: 'M20 7h8v11h10v8H28v16h-8V26H10v-8h10z' },
  death: { f: 'M24 8c-9 0-14 6-14 14 0 5 2 8 5 10v7h18v-7c3-2 5-5 5-10 0-8-5-14-14-14zm-6 12a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zm12 0a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z' },
  heal: { f: 'M24 40C10 30 8 24 8 19a8 8 0 0 1 16-3 8 8 0 0 1 16 3c0 5-2 11-16 21z' }, circle_heal: { f: 'M24 33c-8-6-9-9-9-12a4.6 4.6 0 0 1 9-2 4.6 4.6 0 0 1 9 2c0 3-1 6-9 12z', s: 'M24 6a18 18 0 1 0 .1 0z' },
};
export function spellIcon(s: SpellDef) {
  const [a, b] = TONE[s.element] ?? TONE.physical, g = GLYPH[s.icon] ?? GLYPH[s.element] ?? GLYPH.physical;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><defs><radialGradient id="g" cx=".35" cy=".25" r="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></radialGradient></defs><path fill="url(#g)" d="M0 0h48v48H0z"/><g fill="#fff4dc" fill-rule="evenodd">${g.f ? `<path d="${g.f}"/>` : ''}</g>${g.s ? `<path fill="none" stroke="#fff4dc" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" d="${g.s}"/>` : ''}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
export const ELEMENT_COLOR = Object.fromEntries(Object.entries(TONE).map(([k, v]) => [k, v[0]]));
