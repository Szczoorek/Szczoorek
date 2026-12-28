/** Connection to a server. Anything that moves bytes can be a Link: a WebSocket or an engine running in the same page. */
export interface Link { send(d: Uint8Array): void; close(): void; }
export interface LinkEvents { open(): void; data(d: Uint8Array): void; close(reason: string): void; }
export type Connect = (e: LinkEvents) => Link;

export const websocket = (url: string): Connect => e => {
  const ws = new WebSocket(url);
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => e.open();
  ws.onmessage = m => e.data(new Uint8Array(m.data as ArrayBuffer));
  ws.onclose = c => e.close(c.reason);
  return { send: d => { if (ws.readyState === WebSocket.OPEN) ws.send(d as Uint8Array<ArrayBuffer>); }, close: () => { ws.onclose = null; ws.close(); } };
};
export const defaultUrl = () => new URLSearchParams(location.search).get('server') ?? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`;
