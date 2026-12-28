/** Explored map, painted from streamed chunks. */
import { CHUNK } from '../../shared/grid.ts';
import type { ChunkData } from '../../shared/messages.ts';
import { KIND } from '../../shared/protocol.ts';
import type { Game } from './game.ts';
import { el } from './util.ts';

export class MapView {
  private g: Game;
  private layers = new Map<number, HTMLCanvasElement>();
  constructor(g: Game) {
    this.g = g;
    const { onChunk, onTile } = g.world;
    g.world.onChunk = c => { onChunk(c); this.paint(c); };
    g.world.onTile = (x, y) => { onTile(x, y); const c = g.world.chunkAt(x, y); if (c) this.paint(c); };
  }
  reset() { this.layers.clear(); }
  private layer(z: number) { let l = this.layers.get(z); if (!l) { l = el('canvas', { width: this.g.world.size, height: this.g.world.size }); this.layers.set(z, l); } return l; }
  private paint(c: ChunkData) {
    const w = this.g.world, x = this.layer(c.z).getContext('2d')!, img = x.createImageData(CHUNK, CHUNK), H = CHUNK + 3, G = CHUNK + 2;
    for (let j = 0; j < CHUNK; j++) for (let i = 0; i < CHUNK; i++) {
      const o = w.objects[c.objects[j * CHUNK + i]], gr = w.grounds[c.grounds[(j + 1) * G + i + 1]];
      let k = o?.map || gr.map;
      const at = (j + 1) * H + i + 1, slope = gr.water ? 0 : c.heights[at] - c.heights[at + H + 1];
      const s = 1 - Math.max(-0.35, Math.min(0.35, slope * 0.09)), p = (j * CHUNK + i) * 4;
      img.data[p] = ((k >> 16) & 255) * s; img.data[p + 1] = ((k >> 8) & 255) * s; img.data[p + 2] = (k & 255) * s; img.data[p + 3] = 255;
    }
    x.putImageData(img, c.cx * CHUNK, c.cy * CHUNK);
  }
  /** Draws the map rotated like the camera, so up on the map is up on the screen. */
  draw(cv: HTMLCanvasElement, scale: number, ox = 0, oy = 0, round = true) {
    const m = this.g.me; if (!m) return;
    const k = Math.min(2, devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * k)) { cv.width = Math.round(w * k); cv.height = Math.round(h * k); }
    const c = cv.getContext('2d')!;
    c.setTransform(k, 0, 0, k, 0, 0); c.clearRect(0, 0, w, h); c.save();
    if (round) { c.beginPath(); c.arc(w / 2, h / 2, w / 2, 0, 7); c.clip(); }
    c.fillStyle = '#10140f'; c.fillRect(0, 0, w, h);
    c.translate(w / 2 + ox, h / 2 + oy); c.rotate(this.g.stage.yaw); c.scale(scale, scale); c.translate(-m.wx, -m.wz);
    c.imageSmoothingEnabled = scale < 2;
    c.drawImage(this.layer(this.g.world.z), 0, 0);
    const dot = (x: number, y: number, r: number, f: string) => { c.fillStyle = f; c.beginPath(); c.arc(x, y, r / scale, 0, 7); c.fill(); };
    for (const e of this.g.ents.values()) if (e !== m) dot(e.wx, e.wz, e.boss ? 4 : 2.6, e.kind === KIND.NPC ? '#ffd866' : e.kind === KIND.PLAYER ? '#a8f08a' : '#ff5b43');
    c.translate(m.wx, m.wz); c.rotate((m.dir * Math.PI) / 4); c.scale(1 / scale, 1 / scale);
    c.fillStyle = '#fff'; c.strokeStyle = '#10140f'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(0, -7); c.lineTo(5, 6); c.lineTo(0, 3); c.lineTo(-5, 6); c.closePath(); c.stroke(); c.fill();
    c.restore();
  }
}
