import { Sim } from '../js/sim.js';
import { Vector3 } from '../vendor/three.module.min.js';

export function site(opts) {
  const s = new Sim(opts), [ex, truck, loader, dozer, tractor] = s.machines;
  const run = (n, f) => { for (let i = 0; i < n; i++) { f?.(i); s.step(); } };
  const place = (m, x, z, deg = 0) => { m.body.pos.set(x, s.soil.heightAt(x, z) + 2, z); m.body.quat.setFromAxisAngle(new Vector3(0, 1, 0), deg * Math.PI / 180); m.body.vel.set(0, 0, 0); m.body.ang.set(0, 0, 0); m.on = true; };
  return { s, ex, truck, loader, dozer, tractor, run, place };
}
export const upright = m => m.frame.elements[5];
export const finite = m => [...m.body.pos.toArray(), ...m.body.quat.toArray(), ...m.links.map(l => l.q)].every(Number.isFinite);
