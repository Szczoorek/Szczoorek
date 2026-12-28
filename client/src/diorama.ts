/** The little camp behind the login and character screens, built from the server's own object definitions. */
import * as THREE from 'three';
import { CHUNK } from '../../shared/grid.ts';
import type { Outfit } from '../../shared/protocol.ts';
import type { ClientContent } from './content.ts';
import type { Game } from './game.ts';
import { Actor } from './gfx/creatures.ts';
import { hash } from './gfx/kit.ts';

export class Diorama {
  hero = new Actor('human');
  private g: Game;
  private spin = 0;
  constructor(g: Game) { this.g = g; }

  build() {
    const g = this.g, w = g.world, c = g.content, H = CHUNK + 3, G = CHUNK + 2, mid = 16.5;
    w.clear(); w.z = 0; w.sea = 1; g.ents.clear(); g.me = null;
    const obj = (model: string) => c.objects.find(o => o.model === model)?.id ?? 0, ground = (t: string) => (c.grounds.find(q => q.texture === t) ?? c.grounds[0]).id;
    const grass = c.grounds.find(q => q.texture === 'grass' && q.grass > 0.3)?.id ?? ground('grass'), dirt = ground('dirt'), trees = ['tree_oak', 'tree_oak', 'tree_birch', 'tree_pine'].map(obj), small = ['bush', 'fern', 'flowers', 'rock', 'fern', 'flowers'].map(obj);
    for (let cy = 0; cy < 3; cy++) for (let cx = 0; cx < 3; cx++) {
      const heights = new Uint8Array(H * H), grounds = new Uint8Array(G * G), objects = new Uint16Array(CHUNK * CHUNK);
      const far = (x: number, y: number) => Math.hypot(x - CHUNK - mid, y - CHUNK - mid);
      for (let j = 0; j < H; j++) for (let i = 0; i < H; i++) { const x = cx * CHUNK + i - 1, y = cy * CHUNK + j - 1, d = far(x, y); heights[j * H + i] = Math.round(24 + Math.max(0, d - 5) * 1.1 + Math.sin(x * 0.5) * 1.3 + Math.cos(y * 0.43) * 1.3); }
      for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) { const x = cx * CHUNK + i - 1, y = cy * CHUNK + j - 1; grounds[j * G + i] = far(x + 0.5, y + 0.5) + hash(x, y) < 3.4 || Math.abs(x - y) < 1 + hash(x, y, 3) && x > CHUNK + mid ? dirt : grass; }
      for (let j = 0; j < CHUNK; j++) for (let i = 0; i < CHUNK; i++) { const x = cx * CHUNK + i, y = cy * CHUNK + j, d = far(x + 0.5, y + 0.5), r = hash(x, y, 7), front = x + y > 2 * (CHUNK + mid) + 3; if (d > 6 && r < 0.2 && !(front && d < 17)) objects[j * CHUNK + i] = trees[Math.floor(hash(y, x) * 4)]; else if (d > 4 && r > 0.86) objects[j * CHUNK + i] = small[Math.floor(hash(y, x) * 6)]; }
      if (cx === 1 && cy === 1) { const put = (x: number, y: number, m: string) => { objects[(16 + y) * CHUNK + 16 + x] = obj(m); }; put(2, -1, 'campfire'); put(-3, -2, 'tent'); put(3, 1, 'log'); put(-2, 2, 'crate'); put(-3, 2, 'barrel'); put(0, -4, 'banner'); }
      w.add({ cx, cy, z: 0, heights, grounds, flags: new Uint8Array(CHUNK * CHUNK), objects, roofs: [] });
    }
    const at = CHUNK + mid;
    this.hero.pos.set(at, w.heightAt(at, at), at);
  }
  dress(o: Outfit, equip: string[]) {
    const c: ClientContent = this.g.content, of = (slot: string) => equip.map(k => c.items.find(i => i.key === k)).find(i => i?.slot === slot);
    // Without a hat, so the hair being chosen stays visible.
    this.hero.dress(o, { hand: of('hand'), offhand: of('offhand'), body: of('body') });
  }
  update(dt: number) {
    const g = this.g, s = g.stage, p = this.hero.pos;
    this.spin += dt;
    this.hero.targetYaw = Math.PI / 4 + Math.sin(this.spin * 0.35) * 0.5;
    this.hero.update(dt, 0);
    // On tall screens the form covers the lower half, so the hero stands in the upper one.
    const off = innerWidth < innerHeight ? 1.75 : 0, to = new THREE.Vector3(p.x + off, p.y + 0.25, p.z + off);
    if (s.focus.distanceTo(to) > 5) s.focus.copy(to); else s.focus.lerp(to, 0.2);
    s.zoomGoal = innerWidth < innerHeight ? 12 : 9.5;
    g.creatures.render([this.hero]);
    g.props.update(0, 0, dt);
    const day = 18.7 / 24;
    s.update(dt, day, false);
    g.terrain.update(s.focus);
    g.fx.update(dt, new THREE.Vector3(p.x, p.y + 0.8, p.z), g.props.lights.values(), 0.34, 0);
  }
}
