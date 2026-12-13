import type { ClientMsg, ServerMsg } from '../shared/protocol';
import { useStore, type Transport } from './store';
import { LocalHost } from './local';

/** WebSocket transport with automatic reconnect; re-sends hello + join after reconnect. */
export class SocketTransport implements Transport {
  private ws: WebSocket | null = null;
  private retry = 0;
  private closed = false;
  private queue: ClientMsg[] = [];

  constructor(private onMessage: (m: ServerMsg) => void) {
    this.connect();
  }

  private url() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    return `${proto}://${location.host}/ws`;
  }

  private connect() {
    useStore.getState().set({ conn: 'connecting' });
    const ws = new WebSocket(this.url());
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      useStore.getState().set({ conn: 'online' });
      const { profile, route } = useStore.getState();
      this.raw({ t: 'hello', profile: { id: profile.id, name: profile.name || 'Adventurer', color: profile.color } });
      if (route.page === 'room') this.raw({ t: 'join-room', code: route.code });
      for (const m of this.queue.splice(0)) this.raw(m);
    };
    ws.onmessage = (e) => {
      try {
        this.onMessage(JSON.parse(String(e.data)));
      } catch (err) {
        console.error(err);
      }
    };
    ws.onclose = () => {
      if (this.closed) return;
      useStore.getState().set({ conn: 'offline' });
      const delay = Math.min(8000, 400 * 2 ** this.retry++);
      setTimeout(() => this.connect(), delay);
    };
  }

  private raw(m: ClientMsg) {
    this.ws?.send(JSON.stringify(m));
  }

  send(m: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.raw(m);
    else if (m.t !== 'presence') this.queue.push(m);
  }

  close() {
    this.closed = true;
    this.ws?.close();
  }
}

export function useOnline() {
  const s = useStore.getState();
  if (s.transport && s.transportKind === 'online') return s.transport;
  s.transport?.close();
  const t = new SocketTransport((m) => useStore.getState().receive(m));
  s.set({ transport: t, transportKind: 'online' });
  return t;
}

export function useLocal() {
  const s = useStore.getState();
  if (s.transport && s.transportKind === 'local') return s.transport;
  s.transport?.close();
  const t = new LocalHost((m) => useStore.getState().receive(m));
  s.set({ transport: t, transportKind: 'local', conn: 'online' });
  return t;
}
