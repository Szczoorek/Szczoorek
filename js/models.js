// The five machines, built part by part in the same frames the physics uses.
import { THREE, Kit, mat, merge, prism, plan, box, cyl, cylX, cylY, lathe, tube, rail, between, bolts, louvres, gear, shoe, tyre, rim, Ram, materials, decal } from './parts.js';
import { EXC, LDR, ADT, GATE, TRC } from './machines.js';

const { Vector3, Matrix4, Group } = THREE;
const FLIP = mat(0, 0, 0, Math.PI);           // container frame -> excavator bucket frame
const arc = (cx, cy, r, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0]; });

// Sheet of thickness t that follows a polyline (bucket shells, blades, fenders).
function sheet(pts, t, w, o = {}) {
  const a = [], b = [], n = pts.length;
  for (let i = 0; i < n; i++) { const p = pts[Math.max(0, i - 1)], q = pts[Math.min(n - 1, i + 1)], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, nx = -(q[1] - p[1]) / l, ny = (q[0] - p[0]) / l; a.push([pts[i][0], pts[i][1], 0]); b.push([pts[i][0] - nx * t, pts[i][1] - ny * t, 0]); }
  return prism(a.concat(b.reverse()), w, { r: 0, seg: 1, bevel: o.bevel ?? 0.006, bs: 1 });
}
function smoothPath(pts, n = 5) { const c = new THREE.CatmullRomCurve3(pts.map(p => new Vector3(p[0], p[1], 0)), false, 'centripetal'); return c.getPoints((pts.length - 1) * n).map(p => [p.x, p.y]); }
const lampBox = (k, M, x, y, z, ry = 0, s = 1) => { const m = mat(x, y, z, 0, ry, 0, s); k.add(M.black, box(0.09, 0.12, 0.17, 0.015), m); k.add(M.lamp, box(0.02, 0.095, 0.145, 0.006).translate(0.047, 0, 0), m); };

function operator(k, M, x, y, z) {            // seated driver: boots at floor, hands on the levers
  const at = (g, dx, dy, dz, rx = 0, ry = 0, rz = 0) => g.applyMatrix4(mat(x + dx, y + dy, z + dz, rx, ry, rz));
  k.add(M.vest, at(new THREE.CapsuleGeometry(0.17, 0.3, 6, 14), 0, 0.42, 0, 0, 0, 0.08)); for (const s of [-0.1, 0.1]) k.add(M.reflect, at(box(0.36, 0.035, 0.05, 0.01), 0.0, 0.42 + s, 0, 0, 0, 0.08));
  k.add(M.skin, at(new THREE.SphereGeometry(0.105, 16, 12), 0.03, 0.8, 0)); k.add(M.skin, at(cylY(0.05, 0.12, 10), 0.01, 0.69, 0));
  k.add(M.helmet, at(new THREE.SphereGeometry(0.135, 20, 10, 0, 6.3, 0, 1.62), 0.02, 0.835, 0)); k.add(M.helmet, at(cylY(0.165, 0.014, 24), 0.05, 0.832, 0));
  for (const s of [-1, 1]) {
    k.add(M.cloth, between([x + 0.02, y + 0.1, z + s * 0.1], [x + 0.42, y + 0.13, z + s * 0.13], 0.075)); k.add(M.cloth, between([x + 0.42, y + 0.13, z + s * 0.13], [x + 0.5, y - 0.28, z + s * 0.13], 0.058)); k.add(M.black, at(box(0.26, 0.09, 0.1, 0.03), 0.55, -0.33, s * 0.13));
    k.add(M.vest, between([x - 0.02, y + 0.56, z + s * 0.2], [x + 0.08, y + 0.3, z + s * 0.27], 0.05)); k.add(M.cloth, between([x + 0.08, y + 0.3, z + s * 0.27], [x + 0.34, y + 0.32, z + s * 0.24], 0.042)); k.add(M.skin, at(new THREE.SphereGeometry(0.05, 10, 8), 0.37, 0.33, s * 0.24));
  }
}
function cockpit(k, M, x, y, z, wheel) {      // seat, consoles, monitor; y = seat cushion height
  k.add(M.seat, box(0.5, 0.13, 0.5, 0.04, 0.05), mat(x, y - 0.02, z)).add(M.seat, box(0.13, 0.72, 0.48, 0.04, 0.05), mat(x - 0.25, y + 0.36, z, 0, 0, 0.12)).add(M.seat, box(0.1, 0.2, 0.28, 0.03, 0.04), mat(x - 0.31, y + 0.83, z)).add(M.interior, box(0.4, 0.3, 0.4), mat(x, y - 0.23, z));
  for (const s of [-1, 1]) { k.add(M.interior, box(0.5, 0.2, 0.13, 0.03), mat(x + 0.12, y + 0.17, z + s * 0.34)); if (!wheel) { k.add(M.black, cylY(0.013, 0.2, 8), mat(x + 0.33, y + 0.34, z + s * 0.32, 0, 0, -0.12)); k.add(M.black, new THREE.CapsuleGeometry(0.026, 0.07, 4, 10), mat(x + 0.345, y + 0.46, z + s * 0.32, 0, 0, -0.12)); } }
  if (wheel) { k.add(M.black, new THREE.TorusGeometry(0.2, 0.017, 8, 28), mat(x + 0.5, y + 0.36, z, 0, Math.PI / 2, 0).multiply(mat(0, 0, 0, 0.6))); k.add(M.black, between([x + 0.5, y + 0.36, z], [x + 0.72, y - 0.05, z], 0.035)); k.add(M.interior, box(0.22, 0.4, 0.6, 0.04), mat(x + 0.82, y + 0.02, z)); }
  k.add(M.black, box(0.04, 0.2, 0.28, 0.012), mat(x + 0.72, y + 0.42, z + 0.3, 0, -0.35, 0)).add(M.screen, box(0.006, 0.16, 0.24, 0.002), mat(x + 0.698, y + 0.42, z + 0.293, 0, -0.35, 0));
  operator(k, M, x - 0.02, y + 0.04, z);
}
// Glazed cab. pts: side outline, counter-clockwise from rear bottom; w: width.
function cab(k, M, pts, w, cx, cy, cz, o = {}) {
  const n = pts.length, at = mat(cx, cy, cz), post = 0.035;
  for (const s of [-1, 1]) {
    const z = s * (w / 2 - 0.03), P = pts.map(p => [p[0], p[1], z]);
    for (let i = 0; i < n; i++) k.add(M.black, between(P[i], P[(i + 1) % n], post), at);
    for (const p of P) k.add(M.black, new THREE.SphereGeometry(post, 10, 8).translate(...p), at);
    const c = pts.map(p => [p[0], p[1], 0.03]); k.add(M.glass, prism(c, 0.008, { bevel: 0, r: 0.03 }).translate(0, 0, s * (w / 2 - 0.028)), at);
    const y0 = pts[0][1], y1 = y0 + (o.sill ?? 0.42); // painted lower door
    const xr = pts[0][0], xf = pts[1][0]; k.add(M.paint, prism([[xr - 0.01, y0 - 0.03], [xf + 0.01, y0 - 0.03], [xf + 0.02, y1], [xr - 0.01, y1]], 0.05, { r: 0.03 }).translate(0, 0, s * (w / 2 - 0.02)), at);
    if (o.door) { k.add(M.black, between([o.door, y0, z * 1.03], [o.door, pts[3][1], z * 1.03], 0.018), at).add(M.steel, box(0.16, 0.03, 0.03, 0.01), at.clone().multiply(mat(o.door + 0.16, y1 + 0.03, z * 1.06))); }
    k.add(M.steel, rail([[xf + 0.05, y0 + 0.25, z * 1.12], [xf + 0.07, y0 + 1.15, z * 1.12]], 0.014), at);
  }
  for (let i = 1; i < n; i++) {                // front, roof and rear faces
    const a = pts[i], b = pts[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]), ang = Math.atan2(b[1] - a[1], b[0] - a[0]), mid = mat((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0, 0, 0, ang);
    const roof = Math.abs(Math.sin(ang)) < 0.35 && a[1] > pts[0][1] + 0.8;
    if (roof) k.add(M.paint, prism([[-L / 2 - 0.1, -0.05], [L / 2 + 0.1, -0.05], [L / 2 + 0.08, 0.04], [-L / 2 - 0.08, 0.04]], w + 0.06, { r: 0.04, bevel: 0.03, bs: 3 }).applyMatrix4(mid), at);
    else k.add(M.glass, box(L - 0.04, 0.008, w - 0.08, 0).applyMatrix4(mid), at);
    for (const e of [a, b]) k.add(M.black, between([e[0], e[1], -w / 2 + 0.03], [e[0], e[1], w / 2 - 0.03], post * 0.9), at);
  }
  k.add(M.interior, box(pts[1][0] - pts[0][0], 0.05, w - 0.06), mat(cx + (pts[0][0] + pts[1][0]) / 2, cy + pts[0][1], cz));
  const f = pts[2]; k.add(M.black, between([f[0] + 0.04, f[1] - 0.05, 0.05], [f[0] + 0.05, f[1] + 0.55, -0.22], 0.01), at); // wiper
}
function mirror(k, M, a, b) { k.add(M.black, rail([a, [(a[0] + b[0]) / 2 + 0.05, (a[1] + b[1]) / 2 + 0.08, (a[2] + b[2]) / 2], b], 0.013)).add(M.black, box(0.05, 0.34, 0.2, 0.02), mat(...b)).add(M.chrome, box(0.006, 0.3, 0.165, 0.002), mat(b[0] - 0.027, b[1], b[2])); }
function beacon(k, M, x, y, z) { k.add(M.black, cylY(0.06, 0.03, 16), mat(x, y, z)).add(M.beacon, cylY(0.05, 0.1, 16, 0.042), mat(x, y + 0.065, z)); }
function stack(k, M, x, y, z, h, r = 0.055) { k.add(M.black, cylY(r * 1.7, h * 0.5, 20), mat(x, y + h * 0.25, z)).add(M.steel, tube([[0, 0, 0], [0, h * 0.8, 0], [-0.02, h * 0.95, 0], [-0.13, h * 1.08, 0]], r, 18, 14), mat(x, y, z)).add(M.black, cylY(r * 1.76, 0.03, 20), mat(x, y + h * 0.12, z)).add(M.black, cylY(r * 1.76, 0.03, 20), mat(x, y + h * 0.4, z)); }

// Endless track: rollers, sprocket, idler, frame and animated shoes.
function crawler(k, M, scene, link, o) {
  const { x0, x1, r, w, z, pitch, grousers } = o, L = x1 - x0, rr = r - 0.12, per = 2 * L + 2 * Math.PI * rr, n = Math.round(per / pitch), p = per / n, out = [];
  k.mirror(s => {
    const Z = s * z;
    k.add(M.frame, prism([[x0 + 0.25, r - 0.2], [x1 - 0.3, r - 0.2], [x1 - 0.22, r + 0.02], [x1 - 0.45, r + 0.15], [x0 + 0.4, r + 0.15], [x0 + 0.2, r]], 0.26, { r: 0.05, bevel: 0.02 }), mat(0, 0, Z));
    k.add(M.steel, prism([[x0 + 0.45, r - 0.09], [x1 - 0.55, r - 0.09], [x1 - 0.55, r + 0.02], [x0 + 0.45, r + 0.02]], 0.3, { r: 0.01 }), mat(0, 0, Z));
    for (let i = 0; i < 7; i++) { const x = x0 + 0.34 + i * (L - 0.68) / 6; k.add(M.steel, merge([cyl(0.105, 0.34, 20), cyl(0.13, 0.05, 20).translate(0, 0, 0.13), cyl(0.13, 0.05, 20).translate(0, 0, -0.13), cyl(0.05, 0.38, 12)]), mat(x, 0.205, Z)); }
    for (const f of [0.33, 0.68]) k.add(M.steel, cyl(0.075, 0.3, 16), mat(x0 + L * f, 2 * r - 0.23, Z)).add(M.frame, box(0.1, 0.16, 0.1), mat(x0 + L * f, 2 * r - 0.34, Z));
    k.add(M.steel, merge([lathe([[0, -0.08], [rr - 0.1, -0.06], [rr - 0.06, -0.09], [rr, -0.09], [rr, -0.05], [rr - 0.04, -0.04], [rr - 0.04, 0.04], [rr, 0.05], [rr, 0.09], [rr - 0.06, 0.09], [rr - 0.1, 0.06], [0, 0.08]], 36), bolts(0.11, 8, 0.085, 0.012)]), mat(x1, r, Z, s > 0 ? 0 : Math.PI));
    k.add(M.frame, merge([cyl(rr - 0.1, 0.3, 28), cyl(rr - 0.18, 0.4, 28), bolts(rr - 0.14, 16, 0.155, 0.014), bolts(0.09, 6, 0.205, 0.012)]), mat(x0, r, Z, s > 0 ? 0 : Math.PI));
    const sp = new THREE.Mesh(gear(rr + 0.03, 21, 0.055, 0.05), M.steel); sp.castShadow = true; sp.position.set(x0, r, Z); link.add(sp);
    const g = shoe(w, p, 0.03, grousers), im = new THREE.InstancedMesh(g, M.track, n); im.castShadow = im.receiveShadow = true; im.frustumCulled = false; link.add(im); out.push({ im, sp, s, z: Z });
  });
  const m = new Matrix4(), R = new Matrix4();
  return ph => out.forEach((t, k2) => {
    const s0 = ph[k2]; t.sp.rotation.z = -s0 / rr;
    for (let i = 0; i < n; i++) {
      let u = ((i * p + s0) % per + per) % per, x, y, a;
      if (u < L) { const f = u / L; x = x0 + u; y = r + rr - 0.045 * Math.sin(Math.PI * f * 3) ** 2; a = Math.PI; }     // top run, moving forward, sagging between rollers
      else if ((u -= L) < Math.PI * rr) { const q = u / rr; x = x1 + Math.sin(q) * rr; y = r + Math.cos(q) * rr; a = Math.PI - q; }
      else if ((u -= Math.PI * rr) < L) { x = x1 - u; y = r - rr; a = 0; }
      else { u -= L; const q = u / rr; x = x0 - Math.sin(q) * rr; y = r - Math.cos(q) * rr; a = -q; }
      m.makeTranslation(x, y, t.z).multiply(R.makeRotationZ(a)).multiply(R.makeTranslation(0, -0.045, 0)); t.im.setMatrixAt(i, m);
    }
    t.im.instanceMatrix.needsUpdate = true;
  });
}
function wheelSet(M, links, units, o) {
  const cache = {}; return units.map(u => {
    const s = Math.sign(u.p[2]), key = u.r + '/' + u.width; const r = u.r * o.rim;
    const g = cache[key] || (cache[key] = { t: tyre(u.r, u.width, r, o.kind), r: rim(r, u.width * 0.9, u.r * (o.dish ?? -0.06)) });
    const G = new Group(), W = new Group(); G.position.set(...u.p); G.add(W); const inner = new Group(); if (s < 0) inner.rotation.y = Math.PI; W.add(inner);
    for (const [m, q] of [[M.rubber, g.t], [M.wheel, g.r.disc], [M.wheelHub || M.frame, g.r.hub]]) { const e = new THREE.Mesh(q, m); e.castShadow = e.receiveShadow = true; inner.add(e); }
    links[u.link || 'chassis'].add(G); return { G, W };
  });
}
const spin = (ws, m) => ws.forEach((w, i) => { const u = m.units[i]; w.W.rotation.z = -u.rot; w.G.rotation.y = -u.steer; w.G.position.y = u.p[1] + (u.off || 0); });

// ------------------------------------------------------------------ excavator
function excavator(scene, L, M) {
  const uc = new Kit().add(M.frame, plan([[-0.75, -0.6], [0.75, -0.6], [0.75, 0.6], [-0.75, 0.6]], 0.36, { r: 0.2 }), mat(0, 0.66, 0)).add(M.frame, merge([prism([[-0.95, 0.42], [-0.45, 0.42], [-0.35, 0.82], [-0.75, 0.82]], 2.1), prism([[0.95, 0.42], [0.45, 0.42], [0.35, 0.82], [0.75, 0.82]], 2.1)]))
    .add(M.steel, lathe([[0, 0], [0.66, 0], [0.66, 0.12], [0.6, 0.12], [0.6, 0.2], [0, 0.2]], 48), mat(0, 0.82, 0, -Math.PI / 2)).add(M.steel, bolts(0.63, 30, 0.12, 0.013), mat(0, 0.82, 0, -Math.PI / 2));
  const run = crawler(uc, M, scene, L.chassis, { x0: -1.62, x1: 1.62, r: 0.45, w: 0.6, z: 1.17, pitch: 0.19, grousers: 3 }); uc.build(L.chassis);
  const u = new Kit();
  u.add(M.frame, plan([[-2.35, -1.28], [1.0, -1.28], [1.35, -0.4], [1.35, 0.4], [1.0, 1.28], [-2.35, 1.28]], 0.2, { r: 0.12 }), mat(0, 0.13, 0));
  // Counterweight with a curved tail.
  const tail = [[-1.95, 1.3, 0.02], ...arc(0, 0, 2.78, Math.PI * 0.845, Math.PI * 1.155, 14), [-1.95, -1.3, 0.02]];
  u.add(M.paintDark, plan(tail, 0.98, { r: 0.0, seg: 1, bevel: 0.05, bs: 3 }), mat(0, 0.66, 0)).add(M.steel, merge([-0.55, 0.55].map(z => new THREE.TorusGeometry(0.07, 0.02, 8, 16, Math.PI).translate(-2.3, 1.15, z))));
  // Engine housing.
  u.add(M.paint, prism([[-1.95, 0.23], [-0.72, 0.23], [-0.72, 1.18], [-0.85, 1.3], [-1.85, 1.3], [-1.95, 1.2]], 2.56, { r: 0.07, bevel: 0.035, bs: 3 }));
  u.add(M.paintDark, box(0.98, 0.05, 1.5, 0.02), mat(-1.35, 1.32, 0.1)).add(M.black, louvres(0.8, 1.1, 14), mat(-1.35, 1.35, 0.15, -Math.PI / 2));
  u.mirror(s => { u.add(M.black, louvres(0.86, 0.6, 13), mat(-1.38, 0.78, s * 1.285, 0, s < 0 ? Math.PI : 0)).add(M.paintDark, box(0.012, 0.9, 0.02, 0.004), mat(-0.88, 0.75, s * 1.29)).add(M.steel, box(0.09, 0.03, 0.025, 0.006), mat(-0.8, 0.82, s * 1.295)); });
  stack(u, M, -1.65, 1.28, 0.78, 0.62); u.add(M.black, cylY(0.09, 0.2, 18), mat(-1.0, 1.42, -0.55)).add(M.black, cylY(0.12, 0.05, 18, 0.1), mat(-1.0, 1.54, -0.55));
  // Right side: tanks, steps, toolbox.
  u.add(M.paint, prism([[-0.7, 0.23], [0.42, 0.23], [0.42, 0.98], [0.3, 1.08], [-0.7, 1.08]], 0.86, { r: 0.05, bevel: 0.03, bs: 3 }), mat(0, 0, 0.86)).add(M.paint, prism([[0.45, 0.23], [1.02, 0.23], [0.95, 0.62], [0.45, 0.7]], 0.8, { r: 0.05, bevel: 0.025 }), mat(0, 0, 0.84));
  u.add(M.black, cylY(0.07, 0.05, 16), mat(-0.45, 1.1, 0.95)).add(M.black, cylY(0.055, 0.05, 16), mat(0.05, 1.1, 0.7)); for (const [x, y] of [[0.72, 0.68], [0.2, 1.09]]) u.add(M.steel, merge(Array.from({ length: 6 }, (_, i) => box(0.36, 0.018, 0.016, 0.003).translate(0, 0, (i - 2.5) * 0.09))), mat(x, y + 0.015, 0.86));
  u.add(M.paint, rail([[0.98, 0.65, 1.24], [0.98, 1.35, 1.24], [0.4, 1.75, 1.24], [-0.65, 1.75, 1.24], [-0.65, 1.08, 1.24]])).add(M.paint, rail([[0.4, 1.75, 1.24], [0.4, 1.08, 1.24]])).add(M.paint, rail([[-0.75, 1.3, -1.22], [-0.75, 1.62, -1.22], [-1.85, 1.62, -1.22], [-1.85, 1.3, -1.22]]));
  // Cab.
  cab(u, M, [[-0.42, 0.28], [1.12, 0.28], [1.27, 0.85], [0.98, 1.98], [-0.38, 1.98]], 0.98, 0.0, 0, -0.84, { sill: 0.5, door: -0.05 }); cockpit(u, M, 0.12, 0.78, -0.84);
  u.add(M.black, box(0.5, 0.05, 0.5, 0.02), mat(0.25, 2.05, -0.84)); for (const z of [-1.15, -0.55]) lampBox(u, M, 1.02, 2.09, z); beacon(u, M, -0.25, 2.03, -1.05);
  mirror(u, M, [1.05, 1.5, -1.32], [1.22, 1.45, -1.55]); mirror(u, M, [0.95, 1.2, 1.26], [1.12, 1.35, 1.4]);
  // Boom foot.
  for (const z of [-0.3, 0.3]) u.add(M.paint, prism([[0.05, 0.2], [1.2, 0.2], [1.28, 0.5], [0.78, 0.92, 0.12], [0.36, 0.92, 0.12]], 0.07, { r: 0.05, holes: [[0.55, 0.75, 0.05]] }), mat(0, 0, z));
  u.add(M.steel, cyl(0.075, 0.78, 20), mat(0.55, 0.75, 0)).add(M.steel, cyl(0.06, 0.95, 20), mat(1.16, 0.42, 0)); lampBox(u, M, 1.05, 0.5, 0.9);
  for (let i = 0; i < 4; i++) u.add(M.hose, tube([[0.0, 0.45, -0.12 + i * 0.08], [0.2, 0.95, -0.12 + i * 0.08], [0.5, 1.12, -0.12 + i * 0.08], [0.85, 1.05, -0.12 + i * 0.08]], 0.022));
  u.build(L.slew);
  const d1 = decal('TYTAN', 0.95, 0.24, { color: '#e9e6df' }), d2 = decal('', 1.6, 0.16, { hazard: true }); d1.position.set(-2.835, 0.78, 0); d1.rotation.y = -Math.PI / 2; d2.position.set(-2.835, 0.32, 0); d2.rotation.y = -Math.PI / 2; L.slew.add(d1, d2);
  // Boom.
  const b = new Kit(), bp = [[-0.14, -0.1, 0.1], [0.2, -0.13], [1.35, 0.2], [2.3, 0.42, 0.5], [3.4, 0.24], [5.0, -0.13], [5.22, -0.05, 0.1], [5.22, 0.09, 0.1], [4.6, 0.24], [3.3, 0.72], [2.35, 1.0, 0.5], [1.6, 0.83, 0.3], [0.1, 0.17, 0.1], [-0.14, 0.12, 0.1]];
  b.add(M.paint, prism(bp, 0.4, { r: 0.05, bevel: 0.018 })).add(M.paint, prism([[0.4, -0.02], [2.3, 0.4, 0.4], [3.4, 0.22], [4.75, -0.09], [4.75, 0.17], [3.3, 0.66], [2.35, 0.94, 0.4], [1.65, 0.78], [0.4, 0.24]], 0.45, { bevel: 0.02 }));
  b.add(M.steel, cyl(0.11, 0.5, 24)).add(M.steel, cyl(0.1, 0.52, 24), mat(5.1, 0, 0)).add(M.steel, cyl(0.085, 0.95, 20), mat(2.05, 0.6, 0)); for (const s of [-1, 1]) b.add(M.steel, bolts(0.07, 6, 0, 0.011), mat(5.1, 0, s * 0.262)).add(M.paint, cyl(0.14, 0.05, 22), mat(2.05, 0.6, s * 0.24));
  for (const z of [-0.12, 0.12]) b.add(M.paint, prism([[1.75, 0.86], [2.3, 0.98], [2.18, 1.22, 0.1], [1.98, 1.2, 0.1]], 0.05, { r: 0.04, holes: [[2.08, 1.1, 0.045]] }), mat(0, 0, z)); b.add(M.steel, cyl(0.05, 0.34, 16), mat(2.08, 1.1, 0));
  for (let i = 0; i < 3; i++) { const z = 0.1 + i * 0.045, h = 0.03; b.add(M.steel, tube([[0.35, 0.36 + h, -z], [1.55, 0.89 + h, -z], [1.75, 0.95 + h, -z]], 0.014, 20, 7)).add(M.steel, tube([[2.55, 0.98 + h, z * 0.9], [3.3, 0.76 + h, z * 0.9], [4.5, 0.32 + h, z * 0.9]], 0.014, 24, 7)).add(M.hose, tube([[4.45, 0.35, z * 0.9], [4.9, 0.42 + i * 0.03, z * 0.9], [5.35, 0.42 + i * 0.04, z * 0.9], [5.55, 0.24, z * 0.9]], 0.019)); }
  for (const x of [1.0, 2.9, 3.9]) b.add(M.steel, box(0.05, 0.04, 0.42, 0.006), mat(x, x < 2 ? 0.63 : x < 3.5 ? 0.92 : 0.55, 0, 0, 0, x < 2 ? 0.42 : -0.33)); lampBox(b, M, 2.75, 0.4, -0.29, 0); lampBox(b, M, 2.75, 0.4, 0.29, 0); b.build(L.boom);
  for (const s of [-1, 1]) { const t = decal('TYTAN 210', 1.15, 0.24); t.position.set(3.25, 0.5, s * 0.229); t.rotation.set(0, s < 0 ? Math.PI : 0, s * -0.33); L.boom.add(t); }
  // Stick.
  const k = new Kit();
  k.add(M.paint, prism([[-0.82, 0.3, 0.08], [-0.62, 0.12], [-0.2, -0.2, 0.1], [0.12, -0.23, 0.1], [2.7, -0.1, 0.07], [2.78, 0.03, 0.07], [2.68, 0.11, 0.07], [0.75, 0.27], [0.2, 0.42], [-0.66, 0.46, 0.08]], 0.3, { r: 0.05, bevel: 0.016 })).add(M.paint, prism([[-0.5, 0.16], [0.1, -0.17], [2.4, -0.07], [2.4, 0.09], [0.6, 0.24], [-0.5, 0.4]], 0.34, { bevel: 0.016 }));
  k.add(M.steel, cyl(0.12, 0.38, 24)).add(M.steel, cyl(0.085, 0.42, 20), mat(2.65, 0, 0)).add(M.steel, cyl(0.055, 0.4, 16), mat(-0.72, 0.37, 0)).add(M.steel, cyl(0.06, 0.4, 18), mat(2.2, 0.02, 0));
  for (const z of [-0.11, 0.11]) k.add(M.paint, prism([[0.2, 0.36], [0.72, 0.26], [0.6, 0.52, 0.08], [0.4, 0.55, 0.08]], 0.045, { r: 0.04 }), mat(0, 0, z)); k.add(M.steel, cyl(0.045, 0.32, 14), mat(0.5, 0.45, 0));
  for (const z of [-0.185, 0.185]) k.add(M.steel, tube([[0.4, 0.12, z], [1.4, 0.06, z], [2.1, 0.02, z]], 0.013, 14, 7)); k.build(L.stick);
  bucketExc(L.bucket, M);
  // Bucket linkage: two rocker plates and the H-link, solved each frame.
  const rock = new Group(), hl = new Group(); L.stick.add(rock); L.stick.add(hl); const RL = 0.5, HL = 0.52, A = [2.2, 0.02];
  new Kit().add(M.paintDark, merge([-0.2, 0.2].map(z => prism([[-0.07, -0.06], [RL + 0.07, -0.05], [RL + 0.07, 0.05], [-0.07, 0.06]], 0.045, { r: 0.05, holes: [[RL, 0, 0.03]] }).translate(0, 0, z)))).add(M.steel, cyl(0.045, 0.48, 14), mat(RL, 0, 0)).build(rock);
  new Kit().add(M.paintDark, prism([[-0.07, -0.07], [HL + 0.07, -0.07], [HL + 0.07, 0.07], [-0.07, 0.07]], 0.2, { r: 0.06, holes: [[[0.12, -0.03], [HL - 0.12, -0.03], [HL - 0.12, 0.03], [0.12, 0.03]]] })).build(hl);
  const E = new Group(); L.stick.add(E); E.matrixAutoUpdate = false;
  const rams = [new Ram(scene, M, L.slew, [1.16, 0.42], L.boom, [2.05, 0.6], 0.075, 1.45, 0.38), new Ram(scene, M, L.slew, [1.16, 0.42], L.boom, [2.05, 0.6], 0.075, 1.45, -0.38), new Ram(scene, M, L.boom, [2.08, 1.1], L.stick, [-0.72, 0.37], 0.08, 1.5), new Ram(scene, M, L.stick, [0.5, 0.45], E, [0, 0], 0.065, 1.0)];
  return { update(m) {
    run([m.track[0].s, m.track[1].s]);
    const q = m.by.bucket.q, bx = 2.65 - Math.sin(q) * 0.4 + 0.02 * Math.cos(q), by = Math.cos(q) * 0.4, dx = bx - A[0], dy = by - A[1], D = Math.min(RL + HL - 0.001, Math.hypot(dx, dy)), h = Math.acos(Math.min(1, (RL * RL + D * D - HL * HL) / (2 * RL * D))), t = Math.atan2(dy, dx) + h, ex = A[0] + Math.cos(t) * RL, ey = A[1] + Math.sin(t) * RL;
    rock.position.set(A[0], A[1], 0); rock.rotation.z = t; hl.position.set(ex, ey, 0); hl.rotation.z = Math.atan2(by - ey, bx - ex);
    E.matrix.copy(L.stick.matrix).multiply(new Matrix4().makeTranslation(ex, ey, 0)); for (const r of rams) r.update();
  }, eye: { link: 'slew', p: [0.2, 1.62, -0.84] }, exhaust: { link: 'slew', p: [-1.78, 1.97, 0.78] }, lamps: { link: 'slew', p: [1.05, 2.05, -0.84] } };
}

function bucketExc(g, M) {
  const k = new Kit(), pr = smoothPath(EXC.prof.map(p => [p[0], p[1]]), 4), f = mat(EXC.at[0], EXC.at[1], 0).multiply(FLIP);
  k.add(M.bucket, sheet(pr, -0.035, 1.2), f);
  const side = [...pr.map(p => [p[0], p[1], 0]), [0.62, 0.03, 0.02], [-0.62, 0.06, 0.02]]; for (const z of [-0.6, 0.6]) k.add(M.bucket, prism(side, 0.035, { r: 0, seg: 1, bevel: 0.006, bs: 1 }), f.clone().multiply(mat(0, 0, z))).add(M.tool, prism([[0.28, -0.5], [0.68, 0.0], [0.6, 0.06], [0.42, -0.08], [0.18, -0.4]], 0.055, { r: 0.02 }), f.clone().multiply(mat(0, 0, z * 1.02)));
  for (const z of [-0.4, 0, 0.4]) k.add(M.tool, sheet(pr.slice(6), 0.03, 0.09).translate(0, 0, z), f.clone().multiply(mat(0.004, -0.045, 0)));
  const a = Math.atan2(0.52, 0.38); k.add(M.tool, box(0.24, 0.045, 1.24, 0.008), f.clone().multiply(mat(0.6, -0.07, 0, 0, 0, a)));
  for (let i = 0; i < 5; i++) { const z = (i - 2) * 0.27; k.add(M.tool, prism([[-0.12, -0.055], [0.06, -0.06], [0.24, -0.008], [0.24, 0.008], [0.06, 0.06], [-0.12, 0.055]], 0.09, { r: 0.012, bevel: 0.012 }), f.clone().multiply(mat(0.7, 0.06, z, 0, 0, a))).add(M.bucket, box(0.12, 0.13, 0.12, 0.012), f.clone().multiply(mat(0.63, -0.03, z, 0, 0, a))); }
  for (const z of [-0.2, 0.2]) k.add(M.bucket, prism([[-0.12, -0.1, 0.09], [0.12, -0.1, 0.09], [0.36, 0.16], [0.3, 0.55], [0.06, 0.52, 0.1], [-0.1, 0.42, 0.09]], 0.05, { r: 0.05, holes: [[0, 0, 0.05], [0.02, 0.4, 0.045]] }), mat(0, 0, z));
  k.add(M.steel, cyl(0.055, 0.5, 18)).add(M.steel, cyl(0.05, 0.5, 18), mat(0.02, 0.4, 0)).add(M.bucket, box(0.5, 0.05, 1.18, 0.01), mat(0.16, 0.05, 0, 0, 0, 0.1)); k.build(g);
}

// Front-loading bucket shared by the loader and the tractor.
function bucketLdr(g, M, S, teeth) {
  const k = new Kit(), W = S.bucketW, pr = smoothPath(S.prof.slice(0, 4), 5).concat([S.prof[4]]), f = mat(S.at[0], S.at[1], 0), e = S.prof[4], t = S.prof[0];
  k.add(M.bucket, sheet(pr, 0.035, W), f); const side = [...pr.map(p => [p[0], p[1], 0]), [e[0] + 0.02, e[1] + 0.1, 0.02], [t[0] + 0.5 * (e[0] - t[0]) + 0.16, t[1] * 0.5 + e[1] * 0.45, 0.2], [t[0] + 0.16, t[1] + 0.05, 0.05]];
  for (const z of [-W / 2, W / 2]) k.add(M.bucket, prism(side, 0.035, { r: 0.0, seg: 3, bevel: 0.006, bs: 1 }), f.clone().multiply(mat(0, 0, z))).add(M.tool, box(0.34, 0.12, 0.05, 0.01), f.clone().multiply(mat(e[0] - 0.12, e[1] + 0.05, z)));
  k.add(M.tool, prism([[-0.28, -0.03], [0.02, -0.025], [0.02, -0.01], [-0.02, 0.015], [-0.28, 0.015]], W + 0.06, { r: 0.004 }), f.clone().multiply(mat(e[0] + 0.03, e[1], 0)));
  if (teeth) for (let i = 0; i < teeth; i++) k.add(M.tool, prism([[-0.2, -0.045], [0.05, -0.045], [0.2, -0.03], [0.2, -0.018], [0.04, 0.05], [-0.2, 0.05]], 0.085, { r: 0.012 }), f.clone().multiply(mat(e[0] + 0.06, e[1], (i / (teeth - 1) - 0.5) * (W - 0.1))));
  k.add(M.bucket, box(0.09, 0.13, W, 0.015), f.clone().multiply(mat(t[0] - 0.02, t[1] - 0.03, 0))).add(M.bucket, box(0.05, 0.05, W, 0.01), f.clone().multiply(mat(t[0] + 0.03, t[1] + 0.05, 0)));
  for (const z of S.ears) k.add(M.bucket, prism([[-0.11, -0.1, 0.08], [0.1, -0.12, 0.05], [0.12, 0.62, 0.05], [-0.08, 0.6, 0.08]], 0.05, { r: 0.05, holes: [[0, 0, 0.04]] }), mat(-0.02, 0, z)); k.add(M.steel, cyl(0.045, W * 0.6, 14)); k.build(g);
}

// ------------------------------------------------------------------ wheel loader
function loader(scene, L, M) {
  const c = new Kit(); M.wheel = M.paint;
  c.add(M.frame, prism([[-2.75, 0.62], [-0.1, 0.62], [0.05, 0.75], [0.05, 1.05], [-0.3, 1.2], [-2.75, 1.2]], 0.86, { r: 0.05 })).add(M.frame, cylX(0.12, 0.5, 16), mat(-1.5, 0.78, 0)).add(M.frame, cyl(0.17, 1.5, 20), mat(-1.5, 0.78, 0)).add(M.frame, cyl(0.3, 0.55, 24), mat(-1.5, 0.78, 0));
  c.add(M.paint, prism([[-2.92, 0.98], [-1.05, 0.98], [-1.05, 2.12], [-1.3, 2.18], [-2.5, 1.98], [-2.86, 1.82, 0.12]], 1.56, { r: 0.06, bevel: 0.05, bs: 3 })).add(M.paintDark, prism([[-3.02, 0.6], [-2.3, 0.6], [-2.3, 1.2], [-2.96, 1.2]], 2.3, { r: 0.09, bevel: 0.05, bs: 3 }));
  c.add(M.black, louvres(1.2, 0.72, 13), mat(-2.93, 1.5, 0, 0, -Math.PI / 2)).add(M.black, louvres(1.0, 0.7, 9), mat(-1.95, 2.13, 0, -Math.PI / 2));
  c.mirror(s => {
    c.add(M.black, louvres(1.05, 0.55, 11), mat(-1.95, 1.5, s * 0.79, 0, s < 0 ? Math.PI : 0)).add(M.paint, sheet(arc(-1.5, 0.78, 0.98, 2.95, 0.35, 12).map(p => [p[0], p[1]]), 0.04, 0.62), mat(0, 0, s * 1.02)).add(M.black, box(0.05, 0.4, 0.6, 0.01), mat(-2.5, 0.85, s * 1.02));
    c.add(M.red, box(0.03, 0.12, 0.22, 0.01), mat(-3.05, 1.05, s * 0.9)); lampBox(c, M, -2.75, 1.98, s * 0.65, Math.PI, 0.9);
    c.add(M.frame, rail([[-0.35, 0.45, s * 1.12], [-0.35, 1.2, s * 1.12]], 0.02)).add(M.frame, rail([[0.05, 0.45, s * 1.12], [0.05, 1.2, s * 1.12]], 0.02)); for (const y of [0.47, 0.75, 1.02]) c.add(M.steel, box(0.42, 0.025, 0.16, 0.005), mat(-0.15, y, s * 1.12));
    c.add(M.paint, rail([[-0.6, 1.25, s * 1.15], [-0.6, 2.1, s * 1.15], [-1.3, 2.35, s * 1.0], [-2.4, 2.25, s * 0.75]], 0.016)); mirror(c, M, [0.15, 2.6, s * 0.72], [0.4, 2.55, s * 1.18]);
  });
  c.add(M.frame, box(1.35, 0.12, 1.9, 0.02), mat(-0.42, 1.24, 0)); cab(c, M, [[-0.95, 1.32], [0.12, 1.32], [0.3, 1.9], [0.12, 2.98], [-0.95, 2.98]], 1.42, 0, 0, 0, { sill: 0.42, door: -0.75 }); cockpit(c, M, -0.5, 1.82, 0, true);
  for (const z of [-0.5, 0.5]) { lampBox(c, M, 0.16, 3.1, z); lampBox(c, M, -0.98, 3.1, z, Math.PI); } beacon(c, M, -0.6, 3.05, -0.4); stack(c, M, -1.35, 2.1, 0.45, 0.62); c.add(M.black, cylY(0.085, 0.28, 18), mat(-1.4, 2.26, -0.42)).add(M.black, cylY(0.12, 0.05, 18), mat(-1.4, 2.42, -0.42)); c.build(L.chassis);
  const hz = decal('', 2.1, 0.14, { hazard: true }); hz.position.set(-3.075, 0.75, 0); hz.rotation.y = -Math.PI / 2; const nm = decal('TYTAN', 0.9, 0.2); nm.position.set(-1.75, 1.13, 0.83); L.chassis.add(hz, nm); const nm2 = nm.clone(); nm2.position.z = -0.83; nm2.rotation.y = Math.PI; L.chassis.add(nm2);
  const a = new Kit();
  for (const y of [-0.13, 0.3]) a.add(M.frame, plan([[-0.16, -0.14], [0.4, -0.4], [0.4, 0.4], [-0.16, 0.14]], 0.07, { r: 0.08 }), mat(0, y, 0)); a.add(M.steel, cylY(0.07, 0.62, 18), mat(0, 0.08, 0));
  a.add(M.frame, prism([[0.35, -0.25], [1.95, -0.25], [2.05, 0.05], [1.5, 0.35], [0.9, 0.55], [0.35, 0.5]], 0.84, { r: 0.06 })).add(M.frame, cyl(0.17, 1.5, 20), mat(1.45, -0.07, 0)).add(M.frame, cyl(0.3, 0.55, 24), mat(1.45, -0.07, 0));
  a.mirror(s => { a.add(M.paint, prism([[0.05, 0.3], [0.95, 0.3], [0.72, 0.9], [0.45, 1.26, 0.12], [0.16, 1.26, 0.12], [0.08, 0.9]], 0.09, { r: 0.07, holes: [[0.3, 1.1, 0.05]] }), mat(0, 0, s * 0.5)).add(M.paint, sheet(arc(1.45, -0.07, 0.95, 2.7, 0.75, 10).map(p => [p[0], p[1]]), 0.035, 0.6), mat(0, 0, s * 1.02)); a.add(M.frame, rail([[0.6, 0.75, s * 0.55], [0.75, 1.15, s * 1.0], [0.8, 1.25, s * 1.0]], 0.022)); lampBox(a, M, 0.85, 1.3, s * 1.0); a.add(M.beacon, box(0.05, 0.09, 0.09, 0.01), mat(0.86, 1.3, s * 1.14)); });
  a.add(M.steel, cyl(0.07, 1.3, 20), mat(0.3, 1.1, 0)).add(M.steel, cyl(0.06, 1.25, 16), mat(0.62, 0.42, 0)).add(M.paint, box(0.16, 0.3, 0.9, 0.03), mat(0.2, 0.85, 0)).add(M.steel, cyl(0.055, 0.34, 16), mat(0.28, 0.72, 0)); for (let i = 0; i < 4; i++) a.add(M.hose, tube([[-0.25, 0.2, -0.12 + i * 0.08], [0.0, 0.42 + i * 0.02, -0.12 + i * 0.08], [0.35, 0.4, -0.12 + i * 0.08]], 0.02)); a.build(L.artic);
  const m = new Kit(); m.mirror(s => m.add(M.paint, prism([[-0.12, -0.1, 0.1], [0.15, -0.17], [1.35, -0.26, 0.3], [2.1, -0.2, 0.3], [2.72, -0.14, 0.1], [2.88, 0.0, 0.1], [2.75, 0.12, 0.1], [2.2, 0.1, 0.3], [1.3, 0.22, 0.4], [0.2, 0.14], [-0.12, 0.12, 0.1]], 0.085, { r: 0.05, bevel: 0.014, holes: [[2.75, 0, 0.04]] }), mat(0, 0, s * 0.62)).add(M.steel, cyl(0.08, 0.13, 18), mat(1.2, -0.06, s * 0.62)));
  m.add(M.paint, box(0.3, 0.3, 1.2, 0.04), mat(1.55, 0.0, 0)).add(M.paint, merge([-0.13, 0.13].map(z => prism([[1.4, 0.1], [1.75, 0.1], [1.66, 0.46, 0.08], [1.5, 0.46, 0.08]], 0.05, { r: 0.04 }).translate(0, 0, z)))).add(M.steel, cyl(0.05, 0.38, 14), mat(1.58, 0.36, 0)).add(M.steel, cyl(0.06, 1.42, 16), mat(2.75, 0, 0)); m.build(L.arm);
  bucketLdr(L.bucket, M, { ...LDR, ears: [-0.72, -0.52, 0.52, 0.72] }, 8);
  // Bell-crank between tilt cylinder and bucket.
  const bc = new Group(); L.arm.add(bc); bc.position.set(1.58, 0.36, 0); new Kit().add(M.paintDark, prism([[-0.1, 0.52, 0.08], [0.08, 0.55, 0.08], [0.1, 0.0], [0.06, -0.62, 0.08], [-0.1, -0.62, 0.08], [-0.12, 0.0]], 0.14, { r: 0.06 })).add(M.steel, cyl(0.045, 0.3, 14), mat(0, 0.47, 0)).add(M.steel, cyl(0.045, 0.3, 14), mat(-0.02, -0.55, 0)).build(bc);
  const top = new Group(), bot = new Group(); top.matrixAutoUpdate = bot.matrixAutoUpdate = false;
  const rams = [new Ram(scene, M, L.artic, [0.62, 0.42], L.arm, [1.2, -0.06], 0.07, 0.95, 0.5), new Ram(scene, M, L.artic, [0.62, 0.42], L.arm, [1.2, -0.06], 0.07, 0.95, -0.5), new Ram(scene, M, L.artic, [0.28, 0.72], top, [0, 0], 0.08, 0.95), new Ram(scene, M, bot, [0, 0], L.bucket, [-0.02, 0.45], 0.05, 0.42)];
  let W; return { wheels: { rim: 0.52, kind: 'rock' }, update(s) {
    W = W || this.w; spin(W, s); const rel = s.angle(s.by.bucket); bc.rotation.z = THREE.MathUtils.clamp(-rel * 0.62 + 0.1, -0.75, 0.95);
    top.matrix.copy(L.arm.matrix).multiply(mat(1.58, 0.36, 0, 0, 0, bc.rotation.z)).multiply(mat(0, 0.47, 0)); bot.matrix.copy(L.arm.matrix).multiply(mat(1.58, 0.36, 0, 0, 0, bc.rotation.z)).multiply(mat(-0.02, -0.55, 0)); for (const r of rams) r.update();
  }, eye: { link: 'chassis', p: [-0.42, 2.66, 0] }, exhaust: { link: 'chassis', p: [-1.48, 2.78, 0.45] }, lamps: { link: 'chassis', p: [0.2, 3.1, 0] } };
}

// ------------------------------------------------------------------ dump truck
function truck(scene, L, M) {
  M.wheel = M.paint; const r = new Kit();
  r.mirror(s => { r.add(M.frame, prism([[-3.0, 0.98], [1.0, 0.98], [1.15, 0.85], [1.15, 1.1], [0.9, 1.26], [-2.6, 1.3], [-3.0, 1.2]], 0.12, { r: 0.04 }), mat(0, 0, s * 0.42)).add(M.frame, prism([[-2.1, 0.68], [-0.8, 0.68], [-0.7, 0.86], [-1.2, 1.02, 0.1], [-1.7, 1.02, 0.1], [-2.2, 0.86]], 0.14, { r: 0.05 }), mat(0, 0, s * 0.6)).add(M.steel, cyl(0.1, 0.2, 18), mat(-1.45, 0.92, s * 0.6)).add(M.red, box(0.03, 0.1, 0.2, 0.01), mat(-3.03, 1.08, s * 0.62)); });
  for (const x of [-0.62, -2.28]) r.add(M.frame, cyl(0.15, 1.6, 20), mat(x, 0.78, 0)).add(M.frame, cyl(0.28, 0.5, 24), mat(x, 0.78, 0)).add(M.frame, cylX(0.11, 0.5, 16), mat(x + 0.3, 0.8, 0));
  r.add(M.frame, box(0.35, 0.24, 0.8, 0.03), mat(0.75, 1.02, 0)).add(M.steel, cylX(0.21, 0.5, 26), mat(1.1, 0.95, 0)).add(M.steel, cyl(0.07, 1.1, 18), mat(-2.55, 1.35, 0)).add(M.frame, cylX(0.07, 1.9, 14), mat(-0.2, 0.86, 0)); r.build(L.chassis);
  const t = new Kit();
  t.add(M.frame, prism([[-0.12, -0.18], [2.6, -0.25], [2.75, -0.05], [2.75, 0.2], [0.3, 0.25], [-0.12, 0.2]], 0.86, { r: 0.05 })).add(M.frame, cyl(0.16, 1.5, 20), mat(1.75, -0.17, 0)).add(M.frame, cyl(0.28, 0.5, 24), mat(1.75, -0.17, 0)); for (const y of [-0.16, 0.24]) t.add(M.frame, plan([[-0.18, -0.16], [0.35, -0.42], [0.35, 0.42], [-0.18, 0.16]], 0.07, { r: 0.08 }), mat(0, y, 0)); t.add(M.steel, cylY(0.075, 0.6, 18), mat(0, 0.04, 0));
  t.add(M.paint, prism([[1.42, 0.2], [2.92, 0.2], [3.05, 0.35], [3.02, 0.78, 0.15], [2.6, 1.02, 0.2], [1.42, 1.18]], 1.5, { r: 0.07, bevel: 0.06, bs: 3 })).add(M.paintDark, prism([[2.72, -0.12], [3.12, -0.12], [3.18, 0.12], [3.12, 0.3], [2.72, 0.3]], 2.3, { r: 0.06, bevel: 0.03 })).add(M.black, louvres(1.05, 0.42, 9), mat(3.05, 0.56, 0, 0, Math.PI / 2)).add(M.black, box(0.02, 0.5, 1.15, 0.01), mat(3.025, 0.56, 0));
  t.mirror(s => {
    t.add(M.paint, sheet(smoothPath([[0.8, -0.05], [0.93, 0.45], [1.25, 0.78], [1.75, 0.88], [2.25, 0.78], [2.6, 0.5], [2.72, 0.2]], 4), 0.04, 0.68), mat(0, 0, s * 1.05)).add(M.black, louvres(0.7, 0.4, 8), mat(2.1, 0.62, s * 0.765, 0, s < 0 ? Math.PI : 0)); lampBox(t, M, 3.1, 0.15, s * 0.8, 0, 1.25); lampBox(t, M, 2.95, 0.9, s * 0.6, 0, 0.8); mirror(t, M, [1.45, 1.55, s * 0.75], [1.75, 1.5, s * 1.28]);
    t.add(M.frame, rail([[0.62, -0.3, s * 1.2], [0.62, 0.45, s * 1.12], [0.62, 1.3, s * 1.0]], 0.02)).add(M.frame, rail([[0.98, -0.3, s * 1.2], [0.98, 0.45, s * 1.12]], 0.02)); for (const y of [-0.28, -0.02, 0.24]) t.add(M.steel, box(0.38, 0.025, 0.16, 0.005), mat(0.8, y, s * 1.17));
  });
  t.add(M.frame, box(1.5, 0.1, 1.75, 0.02), mat(0.75, 0.38, 0)); cab(t, M, [[0.12, 0.45], [1.38, 0.45], [1.5, 1.1], [1.28, 2.02], [0.12, 2.02]], 1.5, 0, 0, 0, { sill: 0.55, door: 0.3 }); cockpit(t, M, 0.62, 0.95, 0, true); for (const z of [-0.5, 0.5]) lampBox(t, M, 1.32, 2.13, z); beacon(t, M, 0.5, 2.09, -0.45);
  stack(t, M, 0.2, 0.5, -0.92, 1.7, 0.06); t.add(M.black, cylY(0.13, 0.5, 20), mat(0.25, 0.75, 0.95)).add(M.black, cylY(0.16, 0.06, 20), mat(0.25, 1.05, 0.95)); t.build(L.artic);
  const nm = decal('TYTAN', 0.9, 0.22); nm.position.set(2.15, 0.32, 0.785); const n2 = nm.clone(); n2.position.z *= -1; n2.rotation.y = Math.PI; L.artic.add(nm, n2);
  // Body: hopper with ribs; same shape as its load grid.
  const b = new Kit(), fl = [[-2.22, -0.42], [-1.15, -1.12], [1.75, -1.12], [2.22, -0.5], [2.22, 0.3]], f = mat(ADT.at[0], ADT.at[1], 0);
  b.add(M.bucket, sheet(fl, 0.05, 2.5), f); const side = [[-2.3, -0.4, 0], [-1.15, -1.17, 0], [1.75, -1.17, 0], [2.24, -0.52, 0], [2.24, 0.3, 0.02], [1.9, 0.02, 0.05], [-2.12, 0.02, 0.05], [-2.3, -0.06, 0.03]];
  b.mirror(s => { b.add(M.bucket, prism(side, 0.05, { r: 0 }), f.clone().multiply(mat(0, 0, s * 1.25))).add(M.bucket, sheet([[-2.28, 0.0], [2.2, 0.0]], 0.11, 0.13), f.clone().multiply(mat(0, 0.03, s * 1.29))); for (let i = 0; i < 6; i++) { const x = -1.35 + i * 0.62, y0 = x < -1.15 ? -1.0 : -1.12; b.add(M.bucket, box(0.1, -y0 - 0.05, 0.09, 0.012), f.clone().multiply(mat(x, y0 / 2 - 0.03, s * 1.315))); } });
  for (let i = 0; i < 6; i++) b.add(M.bucket, box(0.1, 0.09, 2.5, 0.012), f.clone().multiply(mat(-1.05 + i * 0.55, -1.2, 0))); b.add(M.bucket, sheet([[2.22, 0.3], [2.75, 0.42], [3.35, 0.42]], 0.045, 2.3), f); for (const z of [-0.5, 0.5]) b.add(M.frame, box(3.4, 0.12, 0.12, 0.015), f.clone().multiply(mat(0.1, -1.28, z)));
  b.mirror(s => b.add(M.black, box(0.03, 0.62, 0.55, 0.01), mat(-0.62, -0.05, s * 0.98))); b.build(L.bed);
  // Tailgate: hangs from its top hinge, latched shut until the body rises.
  const g = new Kit(), gate = new Group(); gate.position.set(...GATE, 0); L.bed.add(gate); g.add(M.bucket, box(0.05, 0.52, 2.42, 0.012), mat(0, -0.26, 0)).add(M.bucket, box(0.09, 0.08, 2.42, 0.012), mat(-0.03, -0.46, 0)).add(M.bucket, box(0.09, 0.08, 2.42, 0.012), mat(-0.03, -0.1, 0)).add(M.steel, cyl(0.035, 2.66, 14), mat(0, 0, 0)); for (const z of [-0.8, 0, 0.8]) g.add(M.bucket, box(0.08, 0.4, 0.09, 0.012), mat(-0.03, -0.28, z)); g.mirror(s => g.add(M.frame, box(0.16, 0.12, 0.05, 0.01), mat(0.05, 0, s * 1.31))); g.build(gate);
  const hz = decal('', 1.9, 0.13, { hazard: true }); hz.position.set(3.185, 0.08, 0).setX(3.187); hz.rotation.y = Math.PI / 2; L.artic.add(hz);
  const rams = [-0.62, 0.62].map(z => new Ram(scene, M, L.chassis, [0.35, 0.8], L.bed, [2.0, 0.35], 0.085, 0.72, z)).concat([-0.3, 0.3].map(z => new Ram(scene, M, L.chassis, [0.55, 1.0], L.artic, [0.42, 0.02], 0.05, 0.4, z)));
  let W; return { wheels: { rim: 0.5, kind: 'rock' }, update(s) { W = W || this.w; spin(W, s); gate.rotation.z = -Math.max(0, s.by.bed.q - 0.03); for (const q of rams) q.update(); }, eye: { link: 'artic', p: [0.72, 1.78, 0] }, exhaust: { link: 'artic', p: [0.08, 2.3, -0.92] }, lamps: { link: 'artic', p: [3.1, 0.6, 0] } };
}

// ------------------------------------------------------------------ bulldozer
function dozer(scene, L, M) {
  const c = new Kit(); const run = crawler(c, M, scene, L.chassis, { x0: -1.4, x1: 1.4, r: 0.42, w: 0.6, z: 1.0, pitch: 0.2, grousers: 1 });
  c.add(M.frame, prism([[-1.85, 0.5], [1.5, 0.5], [1.75, 0.75], [1.75, 1.0], [-1.85, 1.0]], 1.25, { r: 0.08 })).add(M.frame, box(0.3, 0.25, 1.9, 0.03), mat(0.4, 0.55, 0)).add(M.frame, cyl(0.12, 1.9, 18), mat(-1.0, 0.5, 0));
  c.add(M.paint, prism([[0.1, 0.95], [1.92, 0.95], [1.98, 1.2], [1.92, 1.62, 0.12], [1.5, 1.72, 0.2], [0.1, 1.86]], 1.08, { r: 0.05, bevel: 0.05, bs: 3 })).add(M.black, box(0.03, 0.62, 0.85, 0.01), mat(1.965, 1.3, 0)).add(M.steel, louvres(0.82, 0.6, 9), mat(1.985, 1.3, 0, 0, Math.PI / 2)).add(M.black, louvres(0.9, 0.42, 9), mat(1.05, 1.32, 0.545)).add(M.black, louvres(0.9, 0.42, 9), mat(1.05, 1.32, -0.545, 0, Math.PI));
  stack(c, M, 1.05, 1.72, 0.22, 0.75); c.add(M.black, cylY(0.09, 0.3, 18), mat(0.6, 1.9, -0.22)).add(M.black, cylY(0.13, 0.06, 18), mat(0.6, 2.08, -0.22));
  c.mirror(s => {
    c.add(M.paint, prism([[-1.55, 0.94], [0.15, 0.94], [0.3, 1.1], [0.1, 1.3], [-1.55, 1.3]], 0.72, { r: 0.05, bevel: 0.025 }), mat(0, 0, s * 0.92)).add(M.steel, merge(Array.from({ length: 5 }, (_, i) => box(0.7, 0.016, 0.02, 0.003).translate(0, 0, (i - 2) * 0.1))), mat(-0.1, 1.31, s * 1.0)).add(M.paint, rail([[-1.45, 1.3, s * 1.22], [-1.45, 1.75, s * 1.22], [-0.75, 1.75, s * 1.22], [-0.65, 1.3, s * 1.22]]));
    c.add(M.paint, prism([[0.6, 1.02], [1.75, 1.02], [1.72, 1.4], [1.35, 1.78, 0.1], [1.2, 1.78, 0.1], [0.95, 1.4]], 0.05, { r: 0.05 }), mat(0, 0, s * 0.57)); lampBox(c, M, 1.6, 1.86, s * 0.42); c.add(M.steel, cyl(0.06, 0.2, 14), mat(1.3, 1.66, s * 0.62)).add(M.red, box(0.03, 0.09, 0.16, 0.01), mat(-2.03, 1.75, s * 0.62));
  });
  c.add(M.paint, prism([[-2.0, 0.9], [-1.35, 0.9], [-1.35, 1.72], [-1.55, 1.85, 0.1], [-2.0, 1.75, 0.1]], 1.5, { r: 0.07, bevel: 0.04, bs: 3 })).add(M.black, cylY(0.07, 0.06, 16), mat(-1.7, 1.86, 0.45));
  cab(c, M, [[-1.32, 1.3], [-0.02, 1.3], [0.05, 1.75], [-0.15, 2.92], [-1.25, 2.92]], 1.34, 0, 0, 0, { sill: 0.45, door: -1.05 }); cockpit(c, M, -0.8, 1.76, 0); c.add(M.frame, prism([[-1.35, 2.98], [0.0, 2.98], [0.0, 3.06], [-1.35, 3.06]], 1.5, { r: 0.03, bevel: 0.03 })); for (const s of [-1, 1]) for (const x of [-1.32, -0.08]) c.add(M.paintDark, box(0.09, 1.7, 0.09, 0.015), mat(x, 2.15, s * 0.74)); for (const z of [-0.5, 0.5]) { lampBox(c, M, 0.03, 3.13, z); lampBox(c, M, -1.38, 3.13, z, Math.PI); } beacon(c, M, -0.7, 3.09, 0.4);
  c.add(M.frame, merge([-0.55, 0.55].map(z => prism([[-2.15, 0.45], [-1.7, 0.45], [-1.7, 1.55], [-2.05, 1.55]], 0.09, { r: 0.05 }).translate(0, 0, z)))); c.build(L.chassis);
  for (const s of [-1, 1]) { const n = decal('TYTAN D8', 0.95, 0.17); n.position.set(0.62, 1.64, s * 0.556); n.rotation.y = s < 0 ? Math.PI : 0; L.chassis.add(n); }
  // Blade: rolled mouldboard, cutting edge, end bits, push arms.
  const b = new Kit(), W = 3.3, cv = Array.from({ length: 13 }, (_, i) => { const t = i / 12; return [2.44 - 0.2 * Math.sin(t * Math.PI * 0.95) + 0.1 * t * t, -0.55 + t * 1.02]; });
  b.add(M.bucket, sheet(cv, -0.04, W)).add(M.bucket, prism([[1.95, -0.3], [2.25, -0.5], [2.2, -0.25], [2.08, 0.1]], W - 0.3, { r: 0.02 })).add(M.bucket, prism([[2.02, 0.12], [2.24, 0.12], [2.34, 0.42], [2.12, 0.36]], W - 0.3, { r: 0.02 })).add(M.tool, prism([[2.4, -0.74], [2.53, -0.72], [2.47, -0.42], [2.42, -0.42]], W + 0.02, { r: 0.004 })).add(M.steel, merge(Array.from({ length: 13 }, (_, i) => cylX(0.018, 0.03, 8).translate(2.485, -0.52, (i / 12 - 0.5) * (W - 0.2)))));
  b.mirror(s => { b.add(M.tool, prism([[2.36, -0.76], [2.6, -0.74], [2.52, -0.3], [2.42, -0.3]], 0.26, { r: 0.01 }), mat(0, 0, s * (W / 2 - 0.1))).add(M.bucket, prism([[2.18, -0.5], [2.5, -0.55], [2.56, -0.1], [2.62, 0.45], [2.4, 0.5], [2.2, 0.1]], 0.04, { r: 0.05 }), mat(0, 0, s * W / 2)); b.add(M.paint, prism([[-0.15, -0.14, 0.1], [2.1, -0.4], [2.15, -0.18], [0.15, 0.13], [-0.15, 0.13, 0.1]], 0.2, { r: 0.05 }), mat(0, 0, s * 1.42)).add(M.steel, cyl(0.1, 0.5, 20), mat(0, 0, s * 1.3)).add(M.steel, cyl(0.055, 0.22, 14), mat(2.12, 0.05, s * 0.62)).add(M.paint, between([1.2, -0.15, s * 1.4], [2.15, 0.25, s * 1.15], 0.045)); });
  b.add(M.bucket, box(0.05, 0.16, 1.4, 0.01), mat(2.38, 0.53, 0)); b.build(L.blade);
  const r = new Kit(); r.add(M.frame, box(0.24, 0.3, 2.0, 0.03), mat(-0.95, 0.12, 0)); for (const z of [-0.45, 0.45]) r.add(M.frame, prism([[-0.95, 0.0], [0.05, -0.09, 0.08], [0.08, 0.07, 0.08], [-0.95, 0.22]], 0.12, { r: 0.05 }), mat(0, 0, z));
  for (const z of [-0.8, 0, 0.8]) r.add(M.bucket, prism([[-1.08, 0.35], [-0.92, 0.35], [-0.88, -0.35], [-0.78, -0.66], [-0.9, -0.78], [-1.0, -0.62], [-1.06, -0.35]], 0.075, { r: 0.05 }), mat(0, 0, z)).add(M.tool, prism([[-1.02, -0.66], [-0.86, -0.62], [-0.72, -0.86], [-0.76, -0.88], [-1.0, -0.76]], 0.1, { r: 0.015 }), mat(-0.02, 0, z)).add(M.steel, cyl(0.03, 0.14, 10), mat(-0.98, 0.18, z)); r.build(L.ripper);
  const rams = [-0.62, 0.62].map(z => new Ram(scene, M, L.chassis, [1.3, 1.66], L.blade, [2.12, 0.05], 0.06, 0.62, z)).concat([-0.3, 0.3].map(z => new Ram(scene, M, L.chassis, [-1.9, 1.5], L.ripper, [-0.85, 0.2], 0.06, 0.5, z)));
  return { update(m) { run([m.track[0].s, m.track[1].s]); for (const q of rams) q.update(); }, eye: { link: 'chassis', p: [-0.72, 2.6, 0] }, exhaust: { link: 'chassis', p: [0.92, 2.53, 0.22] }, lamps: { link: 'chassis', p: [1.6, 1.95, 0] } };
}

// ------------------------------------------------------------------ tractor
function tractor(scene, L, M) {
  const c = new Kit(); M.wheel = new THREE.MeshStandardMaterial({ color: 0xd8d3c5, roughness: 0.45 }); M.wheelHub = M.paintDark;
  c.add(M.frame, prism([[-1.7, 0.6], [1.9, 0.62], [2.05, 0.75], [2.05, 1.0], [-1.7, 1.12]], 0.46, { r: 0.06 })).add(M.frame, cyl(0.16, 1.35, 20), mat(-1.2, 0.9, 0)).add(M.frame, cyl(0.29, 0.6, 26), mat(-1.2, 0.9, 0)).add(M.frame, prism([[-0.1, -0.1], [0.1, -0.1], [0.12, 0.12], [-0.12, 0.12]], 1.45), mat(1.5, 0.66, 0)).add(M.frame, cyl(0.16, 0.4, 20), mat(1.5, 0.66, 0));
  c.add(M.paint, prism([[0.18, 0.95], [2.05, 0.95], [2.18, 1.15], [2.16, 1.45, 0.12], [1.85, 1.62, 0.25], [0.18, 1.78]], 0.74, { r: 0.05, bevel: 0.09, bs: 4 })).add(M.black, prism([[2.0, 1.0], [2.2, 1.12], [2.2, 1.42], [2.05, 1.55]], 0.5, { r: 0.05, bevel: 0.02 })).add(M.steel, louvres(0.42, 0.34, 7), mat(2.21, 1.27, 0, 0, Math.PI / 2));
  c.mirror(s => {
    c.add(M.black, louvres(0.8, 0.34, 8), mat(1.35, 1.27, s * 0.375, 0, s < 0 ? Math.PI : 0)).add(M.lamp, box(0.03, 0.1, 0.13, 0.012), mat(2.15, 1.42, s * 0.24));
    c.add(M.paint, sheet(smoothPath([[-2.16, 1.0], [-2.08, 1.45], [-1.78, 1.82], [-1.25, 1.97], [-0.7, 1.88], [-0.36, 1.6], [-0.22, 1.22]], 4), 0.035, 0.58), mat(0, 0, s * 0.93)).add(M.red, box(0.03, 0.09, 0.18, 0.01), mat(-2.12, 1.45, s * 1.0));
    c.add(M.black, sheet(arc(1.5, 0.66, 0.76, 2.4, 0.7, 8).map(p => [p[0], p[1]]), 0.02, 0.42), mat(0, 0, s * 0.92)).add(M.frame, prism([[-0.05, 0.6], [0.35, 0.6], [0.35, 1.72, 0.05], [0.05, 1.8, 0.05]], 0.09, { r: 0.05, holes: [[0.2, 1.7, 0.035]] }), mat(0, 0, s * 0.56)).add(M.frame, box(0.3, 0.2, 0.3, 0.02), mat(0.15, 0.85, s * 0.4));
    for (const y of [0.45, 0.72, 0.98]) c.add(M.black, box(0.3, 0.03, 0.22, 0.006), mat(-0.22, y, s * 0.78)); mirror(c, M, [-0.02, 2.2, s * 0.68], [0.12, 2.2, s * 1.12]);
  });
  c.add(M.interior, box(1.4, 0.1, 1.2, 0.02), mat(-0.8, 1.15, 0)); cab(c, M, [[-1.42, 1.25], [-0.08, 1.25], [0.1, 1.72], [-0.08, 2.72], [-1.42, 2.72]], 1.3, 0, 0, 0, { sill: 0.3, door: -1.15 }); cockpit(c, M, -0.92, 1.72, 0, true); c.add(M.paint, prism([[-1.55, 2.75], [0.06, 2.75], [0.0, 2.88, 0.1], [-1.45, 2.9, 0.1]], 1.36, { r: 0.03, bevel: 0.05, bs: 3 }));
  for (const z of [-0.5, 0.5]) { lampBox(c, M, 0.04, 2.8, z); lampBox(c, M, -1.52, 2.8, z, Math.PI); } beacon(c, M, -1.2, 2.93, 0.5); stack(c, M, 0.12, 1.62, 0.62, 1.05, 0.045); for (let i = 0; i < 6; i++) c.add(M.paintDark, prism([[0, 0], [0.24, 0.02], [0.24, 0.32], [0, 0.32]], 0.07, { r: 0.05 }), mat(2.1, 0.68, (i - 2.5) * 0.082)); c.build(L.chassis);
  const n = decal('TYTAN 160', 0.9, 0.17, { color: '#f0ece2' }); n.position.set(0.95, 1.55, 0.375); const n2 = n.clone(); n2.position.z *= -1; n2.rotation.y = Math.PI; L.chassis.add(n, n2);
  const a = new Kit(); a.mirror(s => a.add(M.paintDark, prism([[-0.1, -0.09, 0.08], [1.55, 0.06, 0.3], [2.6, -0.1, 0.1], [2.84, -0.08, 0.08], [2.84, 0.08, 0.08], [2.6, 0.12], [1.6, 0.28, 0.3], [-0.1, 0.09, 0.08]], 0.13, { r: 0.05, holes: [[2.75, 0, 0.035]] }), mat(0, 0, s * 0.56)).add(M.steel, cyl(0.06, 0.2, 16), mat(0, 0, s * 0.56)).add(M.steel, tube([[0.1, 0.12, s * 0.5], [1.5, 0.27, s * 0.5], [2.3, 0.12, s * 0.5]], 0.013, 18, 6)).add(M.steel, cyl(0.045, 0.2, 14), mat(1.15, -0.02, s * 0.56))); a.add(M.paintDark, cyl(0.07, 1.1, 18), mat(1.9, 0.13, 0)); a.build(L.arm);
  bucketLdr(L.bucket, M, { ...TRC, ears: [-0.62, -0.5, 0.5, 0.62] }, 0);
  const h = new Kit(); h.mirror(s => h.add(M.frame, prism([[-0.86, -0.05, 0.05], [0.06, -0.05, 0.05], [0.06, 0.05, 0.05], [-0.86, 0.05, 0.05]], 0.05), mat(0, 0, s * 0.36))); h.build(L.hitch);
  // Plough: headstock, diagonal beam, three bodies with twisted mouldboards, coulters.
  const p = new Kit(), blue = M.implement; p.add(blue, prism([[-0.05, -0.12], [0.05, -0.12], [0.05, 0.6], [-0.05, 0.6]], 0.08).translate(0, 0, 0.3)).add(blue, prism([[-0.05, -0.12], [0.05, -0.12], [0.05, 0.6], [-0.05, 0.6]], 0.08).translate(0, 0, -0.3)).add(blue, box(0.1, 0.1, 0.9, 0.012), mat(0, 0, 0)).add(blue, box(0.1, 0.1, 0.7, 0.012), mat(0, 0.55, 0)).add(blue, between([-0.1, 0.05, -0.5], [-2.35, 0.05, 0.55], 0.065)).add(blue, between([0, 0.55, 0], [-1.2, 0.08, 0], 0.035));
  for (let i = 0; i < 3; i++) { const x = -0.55 - i * 0.7, z = -0.5 + i * 0.5, m = mat(x, 0, z); p.add(blue, prism([[-0.12, 0.05], [0.05, 0.05], [0.02, -0.3], [0.08, -0.62], [-0.1, -0.62], [-0.16, -0.3]], 0.05, { r: 0.05 }), m); p.add(M.tool, mould(), m); p.add(M.tool, prism([[-0.28, -0.76], [0.1, -0.78], [0.02, -0.66], [-0.28, -0.6]], 0.03, { r: 0.01 }), mat(x, 0, z - 0.02)); p.add(M.tool, cyl(0.19, 0.012, 28), mat(x + 0.42, -0.42, z - 0.05)).add(blue, between([x + 0.42, -0.42, z - 0.1], [x + 0.2, 0.05, z - 0.02], 0.022)); } p.build(L.plough);
  const rams = [new Ram(scene, M, L.chassis, [0.25, 0.85], L.arm, [1.15, -0.02], 0.045, 0.72, 0.56), new Ram(scene, M, L.chassis, [0.25, 0.85], L.arm, [1.15, -0.02], 0.045, 0.72, -0.56), new Ram(scene, M, L.arm, [1.75, 0.3], L.bucket, [-0.02, 0.46], 0.04, 0.55, 0.56), new Ram(scene, M, L.arm, [1.75, 0.3], L.bucket, [-0.02, 0.46], 0.04, 0.55, -0.56), new Ram(scene, M, L.chassis, [-1.55, 1.15], L.plough, [0, 0.5], 0.035, 0.38)];
  let W; return { wheels: { rim: 0.6, kind: 'ag', dish: -0.1 }, update(s) { W = W || this.w; spin(W, s); for (const q of rams) q.update(); }, eye: { link: 'chassis', p: [-0.8, 2.52, 0] }, exhaust: { link: 'chassis', p: [0.0, 2.72, 0.62] }, lamps: { link: 'chassis', p: [2.2, 1.45, 0] } };
}
function mould() {                             // twisted mouldboard turning soil to the right
  const nu = 10, nv = 6, pos = [], idx = []; for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { const u = i / nu, v = j / nv, tw = u * u * 0.9; pos.push(0.12 - u * 0.72, -0.74 + v * 0.44 + u * 0.06, 0.02 + u * 0.3 + Math.sin(v * 1.6) * tw * 0.26 + v * v * u * 0.06); }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * (nv + 1) + j, b = a + nv + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); return g;
}

const BUILD = { excavator: [excavator, 0xe3a008], loader: [loader, 0xe3a008], truck: [truck, 0xe3a008], dozer: [dozer, 0xe3a008], tractor: [tractor, 0xa81f1a] };

export class Model {
  constructor(scene, machine) {
    this.m = machine; const [fn, color] = BUILD[machine.spec.id], M = this.M = materials(color), links = this.links = {};
    if (machine.spec.id === 'tractor') { M.implement = materials(0x1f4f8a).paint; M.paintDark.color.set(0x33363b); M.bucket.color.set(0x3a3d42); }
    for (const l of machine.links) { const g = links[l.id] = new Group(); g.matrixAutoUpdate = false; g.prev = l.world.clone(); g.matrix.copy(l.world); scene.add(g); }
    this.r = fn(scene, links, M); if (this.r.wheels) this.r.w = wheelSet(M, links, machine.spec.units, this.r.wheels);
    this.dirt = 0.32; this.wet = 0; this.weather = [...new Set(Object.values(M))].filter(m => m.userData.u);
  }
  snapshot() { for (const l of this.m.links) this.links[l.id].prev.copy(l.world); }
  update(alpha, dt, lights) {
    const m = this.m; this.M.glass.opacity = this.inside ? 0.045 : 0.24;
    for (const l of m.links) { const g = this.links[l.id], a = g.prev.elements, b = l.world.elements, o = g.matrix.elements; for (let i = 0; i < 16; i++) o[i] = a[i] + (b[i] - a[i]) * alpha; g.matrixWorldNeedsUpdate = true; }
    this.r.update(m);
    // Paint collects dirt while working and washes off when wading or in rain.
    const w = m.world.water, i = m.world.soil.idx(m.body.pos.x, m.body.pos.z), deep = i >= 0 ? w.W[i] : 0, act = Math.abs(m.speed) * 0.0016 + m.dig * 0.004;
    this.dirt = Math.min(0.85, Math.max(0.18, this.dirt + act * dt - (deep > 0.3 ? 0.05 * dt : 0) - w.rain * 0.004 * dt)); this.wet += ((deep > 0.3 || w.rain > 0 ? 1 : 0) - this.wet) * Math.min(1, dt * (deep > 0.3 || w.rain > 0 ? 0.8 : 0.03));
    for (const q of this.weather) { const u = q.userData.u; u.uDirt.value = this.dirt; u.uGround.value = m.origin.y; u.uWet.value = this.wet; }
    const on = m.on && lights; this.M.lamp.emissiveIntensity = on ? 9 : 0.2; this.M.red.emissiveIntensity = on ? (m.speed < -0.1 || Math.abs(m.in.drive || 0) < 0.05 ? 4 : 1.5) : 0.1;
    this.M.beacon.emissiveIntensity = m.on ? (Math.sin(performance.now() * 0.009) > 0.5 ? 7 : 0.3) : 0.2;
  }
  point(o, out) { return out.set(...o.p).applyMatrix4(this.links[o.link].matrix); }
}
