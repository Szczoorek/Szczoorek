/** Wires network, world, interface and input together. */
import { Commands, decode, type Handlers } from '../../shared/messages.ts';
import { PROTOCOL } from '../../shared/protocol.ts';
import type { Quality } from './gfx/stage.ts';
import { Stage } from './gfx/stage.ts';
import { Diorama } from './diorama.ts';
import { Game } from './game.ts';
import { Hud } from './hud.ts';
import { Icons } from './icons.ts';
import { Lobby } from './lobby.ts';
import { MapView } from './minimap.ts';
import type { Connect, Link } from './net.ts';
import { Overlay } from './overlay.ts';
import { Sounds } from './sound.ts';
import { clamp, el, store } from './util.ts';

export interface ClientOptions {
  connect: Connect;
  /** Replaces the login form, for hosts where accounts make no sense (the offline demo). */
  onHello?: (lobby: Lobby, cmd: Commands) => void;
}

export function startClient(o: ClientOptions) {
  const view = el('canvas.view'), over = el('canvas.over'), veil = el('div.veil', {}, el('p', {}, 'Entering the world…'));
  veil.hidden = true;
  let stage: Stage;
  try { stage = new Stage(view); } catch { document.body.append(el('div.fatal.panel', {}, 'This game needs WebGL 2. Turn on hardware acceleration in your browser settings, or try another browser.')); return; }
  const sounds = new Sounds(), overlay = new Overlay(over);
  const game = new Game(stage, sounds, { stats: s => hud.stats(s), target: e => hud.target(e), enter: () => {}, ready: () => { veil.hidden = true; } });
  const map = new MapView(game), hud = new Hud(game, new Icons(), map, overlay), scene = new Diorama(game);
  let link: Link | null = null, playing = false, reason = '', ping = 0;
  const cmd = new Commands(d => link?.send(d));
  game.cmd = cmd;
  const lobby = new Lobby(cmd, scene);
  hud.root.hidden = true;
  document.body.append(view, over, hud.root, lobby.root, veil);

  stage.adaptive = store.get('adaptive', true); game.chase = store.get('chase', true); overlay.names = store.get('names', true);
  // Software renderers and phones start lower; anyone can change it in the menu.
  const gl = stage.renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info'), gpu = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  hud.applyQuality(store.get<Quality>('quality', /swiftshader|llvmpipe|software/i.test(gpu) ? 'low' : matchMedia('(pointer: coarse)').matches ? 'medium' : 'high'));

  const toLobby = () => { playing = false; hud.root.hidden = true; lobby.root.hidden = false; veil.hidden = true; game.held.x = game.held.y = 0; stage.yawGoal = stage.yaw = Math.PI / 4; if (game.content) { map.reset(); scene.build(); } };
  const handlers: Partial<Handlers> = {
    ...game.handlers,
    hello: v => { if (v !== PROTOCOL) lobby.status('The server runs another version. Reload the page.'); },
    content: c => { game.setContent(c); lobby.setContent(c); scene.build(); if (o.onHello) o.onHello(lobby, cmd); else lobby.login(); },
    auth: a => { toLobby(); lobby.characters(a.characters); },
    error: t => { reason = t; if (playing) hud.notice('bad', t); else lobby.fail(t); },
    left: () => toLobby(),
    enter: e => {
      playing = true; map.reset(); game.handlers.enter!(e);
      hud.enter(game.content, e.name, game.content.vocations[e.voc]?.key ?? '');
      hud.root.hidden = false; lobby.root.hidden = true; veil.hidden = false;
      stage.zoomGoal = store.get('zoom', innerWidth < innerHeight ? 21 : 24); stage.zoom = stage.zoomGoal + 10;
      (document.activeElement as HTMLElement | null)?.blur();
    },
    pong: t => { ping = performance.now() - t; },
    inventory: (e, b) => { game.handlers.inventory!(e, b); hud.inventory(); },
    skills: s => hud.setSkills(s), quests: q => hud.setQuests(q), conditions: c => hud.setConditions(c),
    container: (t, d, _x, _y, l) => hud.openContainer(t, d, l), containerClose: () => hud.closeContainer(),
    chat: (c, id, f, t) => hud.message(c, id, f, t), notice: (tone, t) => hud.notice(tone, t),
    dialog: d => hud.setDialog(d), shop: s => hud.setShop(s), dialogClose: () => hud.closeDialog(), zone: (n, s) => hud.zone(n, s),
  };
  const connect = () => {
    reason = '';
    lobby.status('Connecting…');
    link = o.connect({
      open: () => cmd.hello(),
      data: d => { try { decode(d, handlers); } catch (e) { console.error(e); } },
      close: r => { link = null; toLobby(); lobby.status(reason || r || 'Cannot reach the server.', connect); },
    });
  };
  connect();
  setInterval(() => { if (playing) cmd.ping(performance.now()); }, 5000);

  // --- input ------------------------------------------------------------------------------------------------------------------------
  const keys = new Set<string>(), typing = () => /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '') && (document.activeElement as HTMLInputElement).type !== 'checkbox';
  const axis = () => {
    const h = (a: string, b: string) => +(keys.has(a) || keys.has(b));
    game.held.x = h('KeyD', 'ArrowRight') - h('KeyA', 'ArrowLeft'); game.held.y = h('KeyS', 'ArrowDown') - h('KeyW', 'ArrowUp');
  };
  addEventListener('keydown', e => {
    sounds.unlock();
    if (!playing) return;
    if (typing()) { if (e.key === 'Escape') (document.activeElement as HTMLElement).blur(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const d = /^Digit(\d)$/.exec(e.code);
    if (d) { hud.press((Number(d[1]) + 9) % 10); e.preventDefault(); return; }
    if (/^(Key[WASD]|Arrow)/.test(e.code)) { keys.add(e.code); axis(); e.preventDefault(); return; }
    const once: Record<string, () => void> = {
      Tab: () => game.nextTarget(e.shiftKey ? -1 : 1), Space: () => game.nextTarget(), KeyF: () => { if (!hud.isOpen('container') || !hud.takeAll()) game.interactNearest(); },
      KeyI: () => hud.toggle('bag'), KeyC: () => hud.toggle('skills'), KeyK: () => hud.toggle('spells'), KeyL: () => hud.toggle('quests'), KeyM: () => hud.toggle('map'),
      Escape: () => hud.escape(), Enter: () => hud.focusChat(), Slash: () => hud.focusChat('/'), KeyQ: () => { stage.yawGoal -= Math.PI / 4; }, KeyE: () => { stage.yawGoal += Math.PI / 4; },
    };
    const f = once[e.code];
    if (f && !e.repeat) { e.preventDefault(); f(); }
  });
  addEventListener('keyup', e => { keys.delete(e.code); axis(); });
  addEventListener('blur', () => { keys.clear(); axis(); });

  const at = (e: PointerEvent) => game.pick((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
  let mouse: PointerEvent | null = null, press: { x: number; y: number; button: number; yaw: number; walk: boolean; since: number } | null = null, pinch = 0;
  const touches = new Map<number, PointerEvent>();
  view.addEventListener('contextmenu', e => e.preventDefault());
  view.addEventListener('pointerdown', e => {
    sounds.unlock(); (document.activeElement as HTMLElement | null)?.blur();
    if (!playing) return;
    if (e.pointerType === 'touch') { touches.set(e.pointerId, e); if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); press = null; return; } }
    view.setPointerCapture(e.pointerId);
    mouse = e;
    press = { x: e.clientX, y: e.clientY, button: e.button, yaw: stage.yawGoal, walk: false, since: performance.now() };
    if (e.button === 0) { const p = at(e); if (p) { game.interact(p); press.walk = !p.entity && !p.usable && !p.items.length; } }
  });
  view.addEventListener('pointermove', e => {
    mouse = e;
    if (touches.has(e.pointerId)) { touches.set(e.pointerId, e); if (touches.size === 2) { const [a, b] = [...touches.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); stage.zoomGoal = clamp(stage.zoomGoal * (pinch / d), 10, 42); pinch = d; return; } }
    if (press?.button === 2) stage.yawGoal = press.yaw - (e.clientX - press.x) * 0.008;
  });
  const up = (e: PointerEvent) => { touches.delete(e.pointerId); press = null; };
  view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
  view.addEventListener('pointerleave', () => { mouse = null; });
  view.addEventListener('wheel', e => { e.preventDefault(); if (playing) { stage.zoomGoal = clamp(stage.zoomGoal * Math.exp(e.deltaY * 0.0011), 10, 42); store.set('zoom', stage.zoomGoal); } }, { passive: false });

  // --- frame ----------------------------------------------------------------------------------------------------------------------------
  const resize = () => { stage.resize(innerWidth, innerHeight); overlay.resize(innerWidth, innerHeight); game.fx.setScale(stage.pixelScale); };
  addEventListener('resize', resize); resize();
  let last = performance.now(), n = 0, fps = 60;
  const frame = () => {
    requestAnimationFrame(frame);
    const now = performance.now(), ms = now - last, dt = Math.min(0.1, ms / 1000);
    last = now; n++;
    fps += (1000 / Math.max(1, ms) - fps) * 0.05;
    if (!game.content) return;
    if (playing) {
      if (mouse && mouse.pointerType !== 'touch' && n % 3 === 0) { game.hover = at(mouse); view.style.cursor = game.hover?.entity || game.hover?.usable || game.hover?.items.length ? 'pointer' : 'default'; }
      else if (!mouse) game.hover = null;
      // Holding the button keeps walking towards the pointer.
      if (press?.walk && mouse && now - press.since > 320) { press.since = now - 140; const p = at(mouse); if (p) game.walkTo(p.x, p.y); }
      game.update(dt); hud.frame();
    } else scene.update(dt);
    game.fx.setScale(stage.pixelScale);
    stage.render(ms);
    overlay.draw(game);
  };
  frame();
  const api = { game, hud, stage, cmd, stats: () => ({ fps: Math.round(fps), ping: Math.round(ping), draws: stage.renderer.info.render.calls, triangles: stage.renderer.info.render.triangles, entities: game.ents.size, scale: stage.scale }) };
  (window as any).isoria = api;
  return api;
}
