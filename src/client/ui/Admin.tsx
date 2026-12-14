import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ClosedGame, OpenGame } from '../../server/admin';
import { useStore } from '../store';
import { go } from '../App';
import { Icon } from './icons';

type Status = { enabled: boolean; signedIn: boolean };
type Confirm =
  | { kind: 'close-game'; game: OpenGame }
  | { kind: 'close-room'; game: OpenGame }
  | { kind: 'delete'; ids: string[] }
  | null;

async function api<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, body === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

const when = (t: number | null) =>
  t ? new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–';

function ago(t: number) {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

const RESULT_LABEL: Record<string, string> = { win: 'Win', loss: 'Loss', abandoned: 'Abandoned' };

export function Admin() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshStatus = useCallback(() => {
    api<Status>('/api/admin/status')
      .then(setStatus)
      .catch((e) => setError(String(e.message ?? e)));
  }, []);
  useEffect(refreshStatus, [refreshStatus]);

  const signOut = async () => {
    await api('/api/admin/logout', {}).catch(() => undefined);
    refreshStatus();
  };

  return (
    <div className="ledger admin">
      <header className="ledger-head">
        <button className="btn ghost" onClick={() => (history.length > 1 ? history.back() : go('#/'))}>
          <Icon name="back" /> Back
        </button>
        <div className="ledger-title">
          <h1>Admin</h1>
          <span className="muted">Close games that are still open, and delete finished ones to take them out of the Ledger.</span>
        </div>
        {status?.signedIn && (
          <>
            <a className="btn" href="/api/backup.db" download>
              <Icon name="download" size={15} /> Database backup
            </a>
            <button className="btn ghost" onClick={signOut}>
              <Icon name="door" size={15} /> Sign out
            </button>
          </>
        )}
      </header>
      <main className="ledger-body">
        {error && <div className="panel empty">Couldn’t reach the server: {error}</div>}
        {!error && !status && <div className="panel empty muted">Checking…</div>}
        {status && !status.enabled && (
          <div className="panel empty">
            <Icon name="lock" size={28} />
            <h3>The admin zone is switched off</h3>
            <p className="muted">
              Set <code>ADMIN_PASSWORD</code> on the server to turn it on. With <code>deploy.sh</code>, put a line like{' '}
              <code>ADMIN_PASSWORD=pick-something-long</code> in a file called <code>.env</code> next to the script, then deploy again.
            </p>
          </div>
        )}
        {status?.enabled && !status.signedIn && <SignIn onDone={refreshStatus} />}
        {status?.signedIn && <Games onSignedOut={refreshStatus} />}
      </main>
    </div>
  );
}

function SignIn({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/api/admin/login', { password });
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="panel admin-signin" onSubmit={submit}>
      <Icon name="lock" size={26} />
      <h3>Sign in</h3>
      <input className="field" type="password" autoFocus autoComplete="current-password" placeholder="Admin password" value={password} onChange={(e) => setPassword(e.target.value)} />
      {error && <div className="admin-error">{error}</div>}
      <button className="btn primary" disabled={busy || !password}>
        Sign in
      </button>
    </form>
  );
}

function Games({ onSignedOut }: { onSignedOut: () => void }) {
  const toast = useStore((s) => s.toast);
  const [data, setData] = useState<{ open: OpenGame[]; closed: ClosedGame[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<'all' | 'win' | 'loss' | 'abandoned'>('all');
  const [search, setSearch] = useState('');

  const load = useCallback(() => {
    api<{ open: OpenGame[]; closed: ClosedGame[] }>('/api/admin/games')
      .then((d) => {
        setData(d);
        setError(null);
        setPicked((p) => new Set([...p].filter((id) => d.closed.some((g) => g.gameId === id))));
      })
      .catch((e) => {
        if (String(e.message).startsWith('Sign in')) onSignedOut();
        else setError(String(e.message ?? e));
      });
  }, [onSignedOut]);
  useEffect(() => {
    load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [load]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.closed ?? []).filter(
      (g) =>
        (filter === 'all' || g.result === filter) &&
        (!q || [g.roomCode ?? '', g.mode, ...g.party.flatMap((p) => [p.heroName, p.playerName])].some((s) => s.toLowerCase().includes(q))),
    );
  }, [data, filter, search]);

  const run = async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      if (confirm.kind === 'close-game') {
        await api(`/api/admin/games/${confirm.game.gameId}/close`, {});
        toast('Game closed.');
      } else if (confirm.kind === 'close-room') {
        await api(`/api/admin/rooms/${confirm.game.roomCode}/close`, {});
        toast(`Room ${confirm.game.roomCode} closed.`);
      } else {
        const r = await api<{ deleted: number }>('/api/admin/games/delete', { ids: confirm.ids });
        toast(`Deleted ${r.deleted} game${r.deleted === 1 ? '' : 's'}.`);
        setPicked(new Set());
      }
      setConfirm(null);
      load();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (error) return <div className="panel empty">Couldn’t load games: {error}</div>;
  if (!data) return <div className="panel empty muted">Loading…</div>;

  const allShownPicked = shown.length > 0 && shown.every((g) => picked.has(g.gameId));
  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <div className="admin-body">
      {confirm && <ConfirmBar confirm={confirm} busy={busy} onYes={run} onNo={() => setConfirm(null)} />}

      <section className="panel admin-section">
        <div className="panel-title">
          Open games <span className="count">{data.open.length}</span>
        </div>
        {!data.open.length && <p className="muted pad">No games are open right now.</p>}
        {data.open.map((g) => (
          <div key={g.gameId} className="admin-row open">
            <span className="admin-where">
              {g.roomCode ? <span className="chip mono">{g.roomCode}</span> : <span className="res res-open">Stuck</span>}
            </span>
            <span className="admin-party">
              {g.party.map((p, i) => (
                <span key={i} className="admin-seat">
                  {p.connected !== null && <span className={`admin-dot ${p.connected ? 'on' : ''}`} title={p.connected ? 'Connected' : 'Not connected'} />}
                  {p.heroName} <span className="muted">· {p.playerName}</span>
                </span>
              ))}
            </span>
            <span className="admin-meta muted">
              {g.mode === 'adventure' ? `Adventure, day ${g.day}` : 'Single battle'}
              <br />
              {g.roomCode ? `${g.connected}/${g.inRoom} connected` : 'no room holds it any more'}
            </span>
            <span className="admin-meta muted">
              started {when(g.startedAt)}
              <br />
              last move {ago(g.lastActivity)}
            </span>
            <span className="admin-actions">
              <button className="btn small" onClick={() => setConfirm({ kind: 'close-game', game: g })}>
                Close
              </button>
              {g.roomCode && (
                <button className="btn small danger" onClick={() => setConfirm({ kind: 'close-room', game: g })}>
                  Close room
                </button>
              )}
            </span>
          </div>
        ))}
      </section>

      <section className="panel admin-section">
        <div className="panel-title">
          Closed games <span className="count">{data.closed.length}</span>
        </div>
        <div className="admin-tools">
          <label className="admin-check">
            <input
              type="checkbox"
              checked={allShownPicked}
              disabled={!shown.length}
              onChange={() => setPicked((p) => (allShownPicked ? new Set([...p].filter((id) => !shown.some((g) => g.gameId === id))) : new Set([...p, ...shown.map((g) => g.gameId)])))}
            />
            All shown
          </label>
          <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
            <option value="all">Every result</option>
            <option value="win">Wins</option>
            <option value="loss">Losses</option>
            <option value="abandoned">Abandoned</option>
          </select>
          <input className="field" placeholder="Search hero, player or room" value={search} onChange={(e) => setSearch(e.target.value)} />
          <span style={{ flex: 1 }} />
          <button className="btn danger" disabled={!picked.size} onClick={() => setConfirm({ kind: 'delete', ids: [...picked] })}>
            <Icon name="x" size={15} /> Delete {picked.size || ''} selected
          </button>
        </div>
        {!shown.length && <p className="muted pad">{data.closed.length ? 'No games match.' : 'No finished games yet.'}</p>}
        {shown.map((g) => (
          <div key={g.gameId} className={`admin-row closed ${picked.has(g.gameId) ? 'picked' : ''}`} onClick={() => toggle(g.gameId)}>
            <input type="checkbox" checked={picked.has(g.gameId)} onChange={() => toggle(g.gameId)} onClick={(e) => e.stopPropagation()} />
            <span className={`res res-${g.result === 'win' || g.result === 'loss' ? g.result : 'open'}`}>{RESULT_LABEL[g.result] ?? g.result}</span>
            <span className="admin-party">
              {g.party.map((p, i) => (
                <span key={i} className="admin-seat">
                  {p.heroName} <span className="muted">· {p.playerName}</span>
                </span>
              ))}
            </span>
            <span className="admin-meta muted">
              {g.mode === 'adventure' ? `Adventure, day ${g.day}` : 'Single battle'}
              {g.rounds ? ` · ${g.rounds} round${g.rounds === 1 ? '' : 's'}` : ''}
              <br />
              {g.roomCode ? `room ${g.roomCode}` : g.source === 'local' ? 'played offline' : ''} · {g.events} events
            </span>
            <span className="admin-meta muted">
              {when(g.startedAt)}
              {g.reason === 'closed by admin' && (
                <>
                  <br />
                  closed by admin
                </>
              )}
            </span>
            <a
              className="btn small ghost"
              href={`#/ledger/games/${g.gameId}`}
              onClick={(e) => e.stopPropagation()}
              title="Open in the Ledger"
            >
              <Icon name="chart" size={14} />
            </a>
          </div>
        ))}
      </section>
    </div>
  );
}

function ConfirmBar({ confirm, busy, onYes, onNo }: { confirm: NonNullable<Confirm>; busy: boolean; onYes: () => void; onNo: () => void }) {
  let text: string;
  let yes: string;
  if (confirm.kind === 'close-game') {
    text = confirm.game.roomCode
      ? `Close the game in room ${confirm.game.roomCode}? It's recorded as abandoned (not a win or a loss) and everyone goes back to the lobby.`
      : 'Close this stuck game? It’s recorded as abandoned (not a win or a loss).';
    yes = 'Close game';
  } else if (confirm.kind === 'close-room') {
    text = `Close room ${confirm.game.roomCode}? Its game is recorded as abandoned, the room is deleted and its players are sent home.`;
    yes = 'Close room';
  } else {
    const n = confirm.ids.length;
    text = `Delete ${n} game${n === 1 ? '' : 's'}? ${n === 1 ? 'It' : 'They'} and all ${n === 1 ? 'its' : 'their'} stats leave the Ledger. A copy is kept in data/deleted/ on the server.`;
    yes = `Delete ${n}`;
  }
  return (
    <div className="panel admin-confirm">
      <Icon name="flag" size={18} />
      <span>{text}</span>
      <button className="btn danger" disabled={busy} onClick={onYes}>
        {yes}
      </button>
      <button className="btn ghost" disabled={busy} onClick={onNo}>
        Cancel
      </button>
    </div>
  );
}
