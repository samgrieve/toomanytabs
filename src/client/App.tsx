import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useStore, type Route } from './store';
import { useLocal, useOnline } from './transport';
import { Home, RoomLobby } from './ui/Lobby';
import { Table } from './ui/Table';
import { Ledger } from './ui/Ledger';
import { Workshop } from './ui/workshop/Workshop';
import { Admin } from './ui/Admin';
import { TipLayer } from './ui/Tip';
import { Icon } from './ui/icons';

function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'room' && parts[1]) return { page: 'room', code: parts[1].toUpperCase() };
  if (parts[0] === 'local') return { page: 'local' };
  if (parts[0] === 'admin') return { page: 'admin' };
  if (parts[0] === 'workshop') {
    const kind = parts[1] === 'hero' || parts[1] === 'foe' || parts[1] === 'encounter' || parts[1] === 'loot' ? parts[1] : undefined;
    return { page: 'workshop', kind, id: kind ? parts[2] : undefined };
  }
  if (parts[0] === 'ledger') {
    if (parts[1] === 'games' && parts[2]) return { page: 'ledger', tab: 'games', gameId: parts[2] };
    return { page: 'ledger', tab: parts[1] };
  }
  return { page: 'home' };
}

export function go(hash: string) {
  if (location.hash !== hash) location.hash = hash;
}

export function App() {
  const route = useStore((s) => s.route);
  const room = useStore((s) => s.room);
  const game = useStore((s) => s.game);

  useEffect(() => {
    const onHash = () => {
      const r = parseRoute(location.hash);
      const prev = useStore.getState().route;
      useStore.getState().set({ route: r });
      if (r.page === 'local') useLocal();
      else if ((r.page !== 'ledger' && r.page !== 'admin') || useStore.getState().transportKind !== 'online') {
        const t = useOnline();
        if (r.page === 'room' && !(prev.page === 'room' && prev.code === r.code)) t.send({ t: 'join-room', code: r.code });
        if (r.page === 'home' && prev.page === 'room') {
          t.send({ t: 'leave-room' });
          useStore.getState().set({ room: null, game: null, meta: null });
        }
      }
    };
    onHash();
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // When the server creates a room for us, follow it.
  useEffect(() => {
    if (room && route.page === 'home' && room.code !== 'LOCAL') go(`#/room/${room.code}`);
  }, [room, route.page]);

  let page;
  if (route.page === 'ledger') page = <Ledger key="ledger" />;
  else if (route.page === 'workshop') page = <Workshop key="workshop" />;
  else if (route.page === 'admin') page = <Admin key="admin" />;
  else if (route.page === 'room' || route.page === 'local') {
    if (!room) page = <Connecting key="connecting" />;
    else if (room.status === 'playing' && game) page = <Table key="table" />;
    else page = <RoomLobby key="lobby" />;
  } else page = <Home key="home" />;

  return (
    <>
      <AnimatePresence mode="wait">
        <motion.div
          key={(page as { key: string }).key}
          style={{ height: '100%' }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
        >
          {page}
        </motion.div>
      </AnimatePresence>
      <Toasts />
      <TipLayer />
    </>
  );
}

function Connecting() {
  const conn = useStore((s) => s.conn);
  return (
    <div className="center-screen">
      <div className="panel" style={{ padding: 28, textAlign: 'center', minWidth: 320 }}>
        <Icon name="dice" size={32} style={{ color: 'var(--amber)' }} />
        <h2 style={{ marginTop: 10 }}>{conn === 'offline' ? 'Reconnecting…' : 'Joining the table…'}</h2>
        <p className="muted">If this takes a while, the room code may be wrong.</p>
        <button className="btn" onClick={() => go('#/')}>
          Back
        </button>
      </div>
    </div>
  );
}

function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="toasts">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            className={`toast ${t.kind}`}
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
          >
            <Icon name={t.kind === 'error' ? 'x' : 'check'} size={16} />
            {t.text}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
