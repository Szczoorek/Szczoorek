/** Names, health bars, damage numbers and speech, drawn on a 2D canvas above the 3D view. */
import * as THREE from 'three';
import { KIND } from '../../shared/protocol.ts';
import type { Entity, Game } from './game.ts';

const TONES: Record<string, string> = { damage: '#fff3d6', hurt: '#ff6b52', fire: '#ff9a4a', ice: '#9fe4ff', energy: '#c4b4ff', earth: '#c3dc7a', holy: '#ffe28a', death: '#c79bf0', heal: '#8fe88a', mana: '#86b8ff', exp: '#f2e6b8', block: '#c4ccd4', miss: '#a8aea6', level: '#ffd86a' };
const FONT = '"Alegreya Sans", sans-serif';

export class Overlay {
  canvas: HTMLCanvasElement; c: CanvasRenderingContext2D;
  private w = 0; private h = 0; private k = 1;
  names = true;
  constructor(canvas: HTMLCanvasElement) { this.canvas = canvas; this.c = canvas.getContext('2d')!; }
  resize(w: number, h: number) { this.k = Math.min(2, devicePixelRatio || 1); this.w = w; this.h = h; this.canvas.width = Math.round(w * this.k); this.canvas.height = Math.round(h * this.k); }

  draw(g: Game) {
    const { c, w, h } = this, cam = g.stage.camera, v = new THREE.Vector3(), now = g.now();
    c.setTransform(this.k, 0, 0, this.k, 0, 0);
    c.clearRect(0, 0, w, h);
    if (!g.me || g.loading) return;
    c.textAlign = 'center'; c.lineJoin = 'round';
    const put = (x: number, y: number, z: number) => { v.set(x, y, z).project(cam); return v.z < 1 ? [(v.x + 1) * w / 2, (1 - v.y) * h / 2] : null; };
    const text = (t: string, x: number, y: number, fill: string, font: string, line = 3) => { c.font = font; c.strokeStyle = 'rgba(12,14,11,.8)'; c.lineWidth = line; c.strokeText(t, x, y); c.fillStyle = fill; c.fillText(t, x, y); };
    const list = [...g.ents.values()].sort((a, b) => a.wx + a.wz - b.wx - b.wz);
    for (const e of list) {
      const p = put(e.wx, e.actor.pos.y + e.height + 0.28, e.wz);
      if (!p || p[0] < -80 || p[0] > w + 80 || p[1] < -40 || p[1] > h + 40) continue;
      const [x, y] = p, chosen = g.target === e || g.hover?.entity === e;
      this.plate(g, e, x, y, chosen, text);
      if (e.say && now < e.sayUntil) this.speech(e, x, y - (e.kind === KIND.MONSTER ? 14 : 24));
    }
    for (const f of g.floats) {
      const p = put(f.x + f.drift * f.t, f.y + 0.2 + f.t * 1.25, f.z);
      if (!p) continue;
      const big = f.tone === 'level' ? 26 : f.tone === 'exp' || f.tone === 'block' || f.tone === 'miss' ? 14 : 19, pop = 1 + Math.max(0, 0.16 - f.t) * 3;
      c.globalAlpha = Math.min(1, (1.15 - f.t) * 3);
      text(f.text, p[0], p[1], TONES[f.tone] ?? '#fff', `800 ${big * pop}px ${FONT}`, 3.5);
      c.globalAlpha = 1;
    }
    // What the pointer is over: things worth clicking get a name.
    const o = g.hover;
    if (o && !o.entity) {
      const top = o.items.at(-1), label = o.usable || (top ? `${g.content.items[top.id].name}${top.count > 1 ? ` ×${top.count}` : ''}` : '');
      const p = label && put(o.x + 0.5, g.world.heightAt(o.x + 0.5, o.y + 0.5) + (o.usable ? 1.5 : 0.7), o.y + 0.5);
      if (p) text(label, p[0], p[1], '#f0e6c8', `500 14px ${FONT}`);
    }
  }
  private plate(g: Game, e: Entity, x: number, y: number, chosen: boolean, text: (t: string, x: number, y: number, f: string, font: string, l?: number) => void) {
    const c = this.c, me = e === g.me, hurt = e.hp < 0.999;
    if (e.kind === KIND.NPC) { if (this.names || chosen) { text(e.name, x, y, '#f0d48a', `700 14px ${FONT}`); if (chosen && e.title) text(e.title, x, y - 15, '#c9bf9c', `400 12px ${FONT}`); } return; }
    if (this.names && !me || chosen) text(e.kind === KIND.PLAYER ? `${e.name}` : e.name, x, y - (hurt || chosen ? 8 : 0), e.kind === KIND.PLAYER ? '#bfe0a8' : e.boss ? '#ffb46a' : chosen ? '#ffe7cf' : '#ddd6c4', `${chosen || e.boss ? 700 : 500} ${e.boss ? 15 : 13}px ${FONT}`);
    if (!hurt && !chosen && !me) return;
    const bw = e.boss ? 74 : 42, bh = 5;
    c.fillStyle = 'rgba(12,14,11,.82)'; c.fillRect(x - bw / 2 - 1, y - 4, bw + 2, bh + 2);
    c.fillStyle = e.hp > 0.6 ? '#79b84e' : e.hp > 0.3 ? '#d9a93c' : '#d0452f'; c.fillRect(x - bw / 2, y - 3, Math.max(1, bw * e.hp), bh);
    if (me && g.stats) { c.fillStyle = 'rgba(12,14,11,.82)'; c.fillRect(x - bw / 2 - 1, y + 3, bw + 2, 4); c.fillStyle = '#4f86d6'; c.fillRect(x - bw / 2, y + 3, bw * (g.stats.mana / Math.max(1, g.stats.maxMana)), 3); }
  }
  private speech(e: Entity, x: number, y: number) {
    const c = this.c;
    c.font = `500 14px ${FONT}`;
    const words = e.say.split(' '), lines: string[] = [''];
    for (const w of words) { const t = lines[lines.length - 1]; if (c.measureText(`${t} ${w}`).width > 210 && t) lines.push(w); else lines[lines.length - 1] = t ? `${t} ${w}` : w; }
    if (lines.length > 4) { lines.length = 4; lines[3] += '…'; }
    const w = Math.max(...lines.map(l => c.measureText(l).width)) + 18, h = lines.length * 17 + 9, top = y - h - 6;
    c.fillStyle = 'rgba(20,24,19,.86)'; c.beginPath(); c.roundRect(x - w / 2, top, w, h, 5); c.fill();
    c.beginPath(); c.moveTo(x - 5, top + h); c.lineTo(x + 5, top + h); c.lineTo(x, top + h + 6); c.fill();
    c.fillStyle = e.sayTone; lines.forEach((l, i) => c.fillText(l, x, top + 18 + i * 17));
  }
}
