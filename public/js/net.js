// The TV's connection to the server. Keeps the room across page reloads and short drops.
export class Net {
  constructor(on) { this.on = on; this.last = new Map(); this.connect(); }
  connect() {
    const ws = this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onopen = () => { let s = {}; try { s = JSON.parse(sessionStorage.getItem('gw-room') || '{}'); } catch { /* start a new room */ } ws.send(JSON.stringify({ t: 'host', room: s.room, key: s.key })); };
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.t === 'hosted') { sessionStorage.setItem('gw-room', JSON.stringify({ room: m.room, key: m.key })); this.last.clear(); } this.on(m); };
    ws.onclose = (e) => { this.on({ t: 'offline' }); if (e.code !== 4001) setTimeout(() => this.connect(), 1200); };
  }
  raw(m) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  to(p, m) { if (p < 100) this.raw({ t: 'to', p, m }); }
  /** Sends a player's status only when something changed. */
  state(p, m) { const s = JSON.stringify(m); if (this.last.get(p) === s) return; this.last.set(p, s); this.to(p, m); }
}
