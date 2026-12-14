import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import type { DiceLuck, FoeStats, GameSummary, HeroStats, Ledger as LedgerData, PlayerStats } from '../../server/stats/queries';
import { duration, pct, wilson } from '../../shared/stats';
import { useStore } from '../store';
import { go } from '../App';
import { Emblem } from './bits';
import { Icon } from './icons';
import { Tip } from './Tip';
import { describeEvent } from './Sidebars';
import type { GameEvent, GameState } from '../../engine';
import { FOES } from '../../content';

const TABS = [
  ['overview', 'Overview'],
  ['players', 'Players'],
  ['heroes', 'Heroes'],
  ['matrix', 'Player × Hero'],
  ['dice', 'Dice luck'],
  ['foes', 'Foes'],
  ['games', 'Games'],
] as const;

export function Ledger() {
  const route = useStore((s) => s.route);
  const tab = route.page === 'ledger' ? (route.tab ?? 'overview') : 'overview';
  const gameId = route.page === 'ledger' ? route.gameId : undefined;
  const [data, setData] = useState<LedgerData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const room = useStore((s) => s.room);

  useEffect(() => {
    let live = true;
    fetch('/api/ledger')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => live && setData(d))
      .catch((e) => live && setError(String(e.message ?? e)));
    return () => {
      live = false;
    };
  }, [tab, gameId]);

  return (
    <div className="ledger">
      <header className="ledger-head">
        <button className="btn ghost" onClick={() => (room && room.code !== 'LOCAL' ? go(`#/room/${room.code}`) : history.length > 1 ? history.back() : go('#/'))}>
          <Icon name="back" /> Back
        </button>
        <div className="ledger-title">
          <h1>The Ledger</h1>
          <span className="muted">Every roll, hit and undo, for the nerds at the table.</span>
        </div>
        <div className="ledger-exports">
          <button className="btn ghost" onClick={() => go('#/admin')} title="Close or delete games">
            <Icon name="lock" size={15} /> Admin
          </button>
          <ExportMenu />
        </div>
      </header>
      <nav className="ledger-tabs">
        {TABS.map(([id, label]) => (
          <button key={id} className={`tab ${tab === id && !gameId ? 'on' : ''}`} onClick={() => go(`#/ledger/${id}`)}>
            {label}
          </button>
        ))}
      </nav>
      <main className="ledger-body">
        {error && <div className="panel empty">Couldn’t load stats: {error}. Is the server running?</div>}
        {!error && !data && <div className="panel empty muted">Tallying…</div>}
        {data && gameId && <GameDetail id={gameId} />}
        {data && !gameId && data.overview.games === 0 && (
          <div className="panel empty">
            <Icon name="chart" size={28} />
            <h3>No games recorded yet</h3>
            <p className="muted">Finish a battle and it lands here: per player, per hero, per player × hero, dice luck and more.</p>
          </div>
        )}
        {data && !gameId && data.overview.games > 0 && (
          <motion.div key={tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
            {tab === 'overview' && <Overview d={data} />}
            {tab === 'players' && <PlayersTable rows={data.players} />}
            {tab === 'heroes' && <HeroesTable rows={data.heroes} />}
            {tab === 'matrix' && <Matrix d={data} />}
            {tab === 'dice' && <DiceTable rows={data.dice} />}
            {tab === 'foes' && <FoesTable rows={data.foes} />}
            {tab === 'games' && <GamesList rows={data.games} />}
          </motion.div>
        )}
      </main>
    </div>
  );
}

function ExportMenu() {
  const [open, setOpen] = useState(false);
  const links: [string, string][] = [
    ['/api/export/events.csv', 'Events (CSV)'],
    ['/api/export/games.csv', 'Games (CSV)'],
    ['/api/export/participants.csv', 'Participants (CSV)'],
    ['/api/export/all.json', 'Everything (JSON)'],
  ];
  return (
    <div className="export">
      <button className="btn" onClick={() => setOpen((o) => !o)}>
        <Icon name="download" size={15} /> Export raw data
      </button>
      {open && (
        <div className="export-menu panel" onMouseLeave={() => setOpen(false)}>
          {links.map(([href, label]) => (
            <a key={href} href={href} className="export-item" download>
              {label}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

// ----------------------------------------------------------------------------
// Overview
// ----------------------------------------------------------------------------

function StatTile({ label, value, sub, icon }: { label: string; value: ReactNode; sub?: ReactNode; icon: string }) {
  return (
    <div className="tile panel">
      <div className="tile-label">
        <Icon name={icon} size={14} /> {label}
      </div>
      <div className="tile-value">{value}</div>
      {sub && <div className="tile-sub">{sub}</div>}
    </div>
  );
}

function Overview({ d }: { d: LedgerData }) {
  const o = d.overview;
  const ci = o.finished ? wilson(o.wins, o.finished) : null;
  return (
    <div className="overview">
      <div className="tiles">
        <StatTile icon="flag" label="Games played" value={o.games} sub={`${o.finished} finished · ${o.games - o.finished} abandoned`} />
        <StatTile icon="crown" label="Party win rate" value={pct(o.winRate)} sub={ci ? `${o.wins}–${o.losses} · 95% CI ${pct(ci[0])}–${pct(ci[1])}` : 'no finished games'} />
        <StatTile icon="hourglass" label="Average battle" value={o.avgRounds !== null ? o.avgRounds.toFixed(1) : '—'} sub={`rounds · ${duration(o.avgDurationMs)}`} />
        <StatTile icon="star" label="Longest win streak" value={o.longestWinStreak} sub={o.currentStreak ? `current: ${o.currentStreak.length} ${o.currentStreak.result === 'win' ? 'win' : 'loss'}${o.currentStreak.length > 1 ? (o.currentStreak.result === 'win' ? 's' : 'es') : ''}` : ''} />
        <StatTile icon="atk" label="Damage dealt" value={o.damageDealt.toLocaleString()} sub="by heroes, after Defense" />
        <StatTile icon="dice" label="Dice rolled" value={o.rolls.toLocaleString()} sub="by players" />
        <StatTile icon="users" label="Players" value={o.players} sub={o.commonParty ? `favourite party: ${o.commonParty.heroes.join(' + ')} (${o.commonParty.games})` : ''} />
      </div>
      <div className="two-col">
        <section className="panel">
          <div className="panel-title">
            <Icon name="users" size={15} /> Top players
          </div>
          <MiniRank rows={d.players.filter((p) => p.games > 0).map((p) => ({ id: p.id, name: p.name, color: p.color, games: p.games, wins: p.wins }))} />
        </section>
        <section className="panel">
          <div className="panel-title">
            <Icon name="star" size={15} /> Heroes
          </div>
          <MiniRank rows={d.heroes.filter((h) => h.games > 0).map((h) => ({ id: h.id, name: h.name, color: h.color, games: h.games, wins: h.wins, heroId: h.id }))} />
        </section>
      </div>
      <section className="panel" style={{ marginTop: 14 }}>
        <div className="panel-title">
          <Icon name="log" size={15} /> Recent games
        </div>
        <GamesList rows={d.games.slice(0, 6)} compact />
      </section>
    </div>
  );
}

function MiniRank({ rows }: { rows: { id: string; name: string; color: string; games: number; wins: number; heroId?: string }[] }) {
  const sorted = [...rows].sort((a, b) => b.wins / b.games - a.wins / a.games || b.games - a.games);
  if (!sorted.length) return <p className="muted pad">No finished games yet.</p>;
  return (
    <ol className="mini-rank">
      {sorted.map((r) => (
        <li key={r.id}>
          {r.heroId ? <Emblem heroId={r.heroId} size={22} /> : <span className="avatar" style={{ background: r.color, width: 22, height: 22, fontSize: 10 }}>{r.name.slice(0, 1)}</span>}
          <span className="mr-name">{r.name}</span>
          <RateBar wins={r.wins} games={r.games} />
        </li>
      ))}
    </ol>
  );
}

/** Win rate with its Wilson interval: a thin bar, the CI as a band, n beside it. */
function RateBar({ wins, games }: { wins: number; games: number }) {
  if (!games) return <span className="muted">—</span>;
  const [lo, hi] = wilson(wins, games);
  const p = wins / games;
  return (
    <Tip content={<><b>{pct(p, 1)} win rate</b>{wins} of {games} games · 95% interval {pct(lo)}–{pct(hi)}{games < 5 ? '. Small sample: treat with suspicion.' : ''}</>}>
      <span className={`ratebar ${games < 5 ? 'small-n' : ''}`}>
        <span className="rb-track">
          <span className="rb-ci" style={{ left: `${lo * 100}%`, width: `${(hi - lo) * 100}%` }} />
          <span className="rb-mark" style={{ left: `${p * 100}%` }} />
        </span>
        <span className="rb-num mono">{pct(p)}</span>
        <span className="rb-n mono">n={games}</span>
      </span>
    </Tip>
  );
}

// ----------------------------------------------------------------------------
// Sortable table
// ----------------------------------------------------------------------------

interface Col<T> {
  key: string;
  label: string;
  tip?: string;
  num?: boolean;
  sort?: (r: T) => number | string | null;
  render: (r: T) => ReactNode;
}

function SortTable<T extends { id?: string }>({ rows, cols, initial, rowKey, onRow }: { rows: T[]; cols: Col<T>[]; initial: string; rowKey: (r: T) => string; onRow?: (r: T) => void }) {
  const [sortKey, setSortKey] = useState(initial);
  const [dir, setDir] = useState<1 | -1>(-1);
  const sorted = useMemo(() => {
    const col = cols.find((c) => c.key === sortKey);
    if (!col?.sort) return rows;
    return [...rows].sort((a, b) => {
      const x = col.sort!(a);
      const y = col.sort!(b);
      if (x === null && y === null) return 0;
      if (x === null) return 1;
      if (y === null) return -1;
      return (x < y ? -1 : x > y ? 1 : 0) * dir;
    });
  }, [rows, cols, sortKey, dir]);
  return (
    <div className="table-wrap panel">
      <table className="stats-table">
        <thead>
          <tr>
            {cols.map((c) => (
              <th
                key={c.key}
                className={`${c.num ? 'num' : ''} ${c.sort ? 'sortable' : ''} ${sortKey === c.key ? 'sorted' : ''}`}
                onClick={() => {
                  if (!c.sort) return;
                  if (sortKey === c.key) setDir((d) => (d === 1 ? -1 : 1));
                  else {
                    setSortKey(c.key);
                    setDir(-1);
                  }
                }}
              >
                {c.tip ? <Tip content={<><b>{c.label}</b>{c.tip}</>}>{c.label}</Tip> : c.label}
                {sortKey === c.key && <span className="sort-arrow">{dir === -1 ? '▾' : '▴'}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={rowKey(r)} onClick={onRow ? () => onRow(r) : undefined} className={onRow ? 'clickable' : ''}>
              {cols.map((c) => (
                <td key={c.key} className={c.num ? 'num' : ''}>
                  {c.render(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const n0 = (x: number | null | undefined) => (x === null || x === undefined ? '—' : Math.round(x).toLocaleString());
const n1 = (x: number | null | undefined) => (x === null || x === undefined ? '—' : x.toFixed(1));

function PlayerCell({ name, color }: { name: string; color: string }) {
  return (
    <span className="cell-player">
      <span className="avatar" style={{ background: color, width: 22, height: 22, fontSize: 10 }}>
        {name.slice(0, 1).toUpperCase()}
      </span>
      {name}
    </span>
  );
}

function PlayersTable({ rows }: { rows: PlayerStats[] }) {
  const cols: Col<PlayerStats>[] = [
    { key: 'name', label: 'Player', sort: (r) => r.name.toLowerCase(), render: (r) => <PlayerCell name={r.name} color={r.color} /> },
    { key: 'played', label: 'Games', num: true, sort: (r) => r.played, render: (r) => r.played, tip: 'Games joined, including unfinished ones.' },
    { key: 'rate', label: 'Win rate', sort: (r) => r.rate, render: (r) => <RateBar wins={r.wins} games={r.games} />, tip: 'Finished games only. The band is a 95% Wilson interval.' },
    { key: 'fav', label: 'Favourite hero', sort: (r) => r.favouriteHero, render: (r) => (r.favouriteHero ? <span className="cell-player"><Emblem heroId={r.favouriteHero} size={20} /> {r.heroes[0]?.name}</span> : '—') },
    { key: 'dealt', label: 'Dmg dealt', num: true, sort: (r) => r.damageDealt, render: (r) => n0(r.damageDealt) },
    { key: 'taken', label: 'Dmg taken', num: true, sort: (r) => r.damageTaken, render: (r) => n0(r.damageTaken), tip: 'Damage that reached Health (after Defense dice and Buff HP).' },
    { key: 'abs', label: 'Blocked', num: true, sort: (r) => r.absorbed, render: (r) => n0(r.absorbed), tip: 'Damage blocked by Defense dice in Ready slots.' },
    { key: 'buffg', label: 'Buff given', num: true, sort: (r) => r.buffGiven ?? 0, render: (r) => n0(r.buffGiven ?? 0), tip: 'Buff HP handed out by this player’s heroes.' },
    { key: 'buffs', label: 'Buff soaked', num: true, sort: (r) => r.buffSoaked ?? 0, render: (r) => n0(r.buffSoaked ?? 0), tip: 'Damage soaked by Buff HP on this player’s heroes.' },
    { key: 'heal', label: 'Healing', num: true, sort: (r) => r.healing, render: (r) => n0(r.healing) },
    { key: 'kills', label: 'Foes felled', num: true, sort: (r) => r.foesDefeated, render: (r) => n0(r.foesDefeated) },
    { key: 'kos', label: 'KOs', num: true, sort: (r) => r.kos, render: (r) => n0(r.kos), tip: 'Times knocked out.' },
    { key: 'mvp', label: 'MVPs', num: true, sort: (r) => r.mvps, render: (r) => n0(r.mvps), tip: 'Most damage + healing in a finished multi-hero game.' },
    { key: 'turn', label: 'Avg turn', num: true, sort: (r) => r.avgTurnMs, render: (r) => duration(r.avgTurnMs) },
    { key: 'undo', label: 'Undos', num: true, sort: (r) => r.undos, render: (r) => n0(r.undos) },
    { key: 'tweak', label: 'Tweaks', num: true, sort: (r) => r.tweaks, render: (r) => n0(r.tweaks) },
    { key: 'luck', label: 'Luck', num: true, sort: (r) => r.luck, render: (r) => <LuckBar luck={r.luck} />, tip: 'Actual ÷ expected dice value (Attack, Defense, skills). 1.00 = exactly average.' },
    { key: 'nem', label: 'Nemesis', sort: (r) => r.nemesis?.damage ?? null, render: (r) => (r.nemesis ? `${r.nemesis.name} (${r.nemesis.damage})` : '—'), tip: 'The foe type that has dealt this player the most damage.' },
  ];
  return <SortTable rows={rows} cols={cols} initial="played" rowKey={(r) => r.id} />;
}

function HeroesTable({ rows }: { rows: HeroStats[] }) {
  const cols: Col<HeroStats>[] = [
    { key: 'name', label: 'Hero', sort: (r) => r.name, render: (r) => <span className="cell-player"><Emblem heroId={r.id} size={22} /> <b>{r.name}</b> <span className="muted">{r.title}</span></span> },
    { key: 'played', label: 'Played', num: true, sort: (r) => r.played, render: (r) => r.played },
    { key: 'rate', label: 'Win rate', sort: (r) => r.rate, render: (r) => <RateBar wins={r.wins} games={r.games} /> },
    { key: 'dpg', label: 'Dmg / game', num: true, sort: (r) => r.damagePerGame, render: (r) => n1(r.damagePerGame) },
    { key: 'kills', label: 'Foes felled', num: true, sort: (r) => r.foesDefeated, render: (r) => n0(r.foesDefeated) },
    { key: 'kos', label: 'KOs', num: true, sort: (r) => r.kos, render: (r) => n0(r.kos) },
    { key: 'skill', label: 'Most-used skill', sort: (r) => r.skillUses[0]?.uses ?? null, render: (r) => (r.skillUses[0] ? `${r.skillUses[0].name} ×${r.skillUses[0].uses}` : '—') },
    { key: 'fb', label: 'Fallbacks', num: true, sort: (r) => r.fallbackUses.reduce((a, x) => a + x.uses, 0), render: (r) => r.fallbackUses.reduce((a, x) => a + x.uses, 0) },
    { key: 'partners', label: 'Best partner', render: (r) => { const best = [...r.partners].filter((p) => p.games).sort((a, b) => b.wins / b.games - a.wins / a.games)[0]; return best ? `${best.name} (${best.wins}/${best.games})` : '—'; } },
    { key: 'ver', label: 'Versions', render: (r) => <span className="versions">{r.versions.map((v) => <Tip key={v.hash} content={<><b>{v.version}</b>hash {v.hash} · {v.wins}/{v.games} wins</>}><span className="chip mono">{v.version}</span></Tip>)}</span>, tip: 'Each design change gets its own version, so you can compare balance before and after.' },
  ];
  return <SortTable rows={rows} cols={cols} initial="played" rowKey={(r) => r.id} />;
}

/** Diverging luck bar around 1.0 — blue = luckier than expected, red = unluckier. */
function LuckBar({ luck }: { luck: number | null }) {
  if (luck === null) return <span className="muted">—</span>;
  const delta = Math.max(-0.5, Math.min(0.5, luck - 1));
  const w = Math.abs(delta) * 100;
  return (
    <span className="luckbar">
      <span className="lb-track">
        <span className={`lb-fill ${delta >= 0 ? 'up' : 'down'}`} style={delta >= 0 ? { left: '50%', width: `${w}%` } : { right: '50%', width: `${w}%` }} />
        <span className="lb-mid" />
      </span>
      <span className="mono">{luck.toFixed(2)}</span>
    </span>
  );
}

function DiceTable({ rows }: { rows: DiceLuck[] }) {
  const kindName: Record<string, string> = { atk: 'Attack', def: 'Defense', skill: 'Skill', ini: 'Initiative' };
  const cols: Col<DiceLuck & { id: string }>[] = [
    { key: 'name', label: 'Player', sort: (r) => r.name, render: (r) => r.name },
    { key: 'kind', label: 'Die', sort: (r) => r.kind, render: (r) => kindName[r.kind] ?? r.kind },
    { key: 'rolls', label: 'Rolls', num: true, sort: (r) => r.rolls, render: (r) => r.rolls },
    { key: 'exp', label: 'Expected total', num: true, sort: (r) => r.expected, render: (r) => n1(r.expected) },
    { key: 'act', label: 'Actual total', num: true, sort: (r) => r.actual, render: (r) => n0(r.actual) },
    { key: 'luck', label: 'Luck index', num: true, sort: (r) => r.luck, render: (r) => <LuckBar luck={r.luck} /> },
    { key: 'snag', label: 'Snags (expected)', num: true, sort: (r) => r.snags - r.expectedSnags, render: (r) => `${r.snags} (${n1(r.expectedSnags)})` },
  ];
  return (
    <>
      <p className="muted explain">Luck index = total rolled value ÷ the value you’d expect on average. Above 1.00 the dice favoured you; below, they didn’t. Snags are tracked separately, since they fuel fallbacks.</p>
      <SortTable rows={rows.map((r) => ({ ...r, id: `${r.playerId}|${r.kind}` }))} cols={cols} initial="rolls" rowKey={(r) => r.id} />
    </>
  );
}

function FoesTable({ rows }: { rows: FoeStats[] }) {
  const cols: Col<FoeStats>[] = [
    { key: 'name', label: 'Foe', sort: (r) => r.name, render: (r) => <span className="cell-player"><Emblem foeId={r.id} size={22} /> {r.name}</span> },
    { key: 'pts', label: 'Points', num: true, sort: (r) => r.points, render: (r) => r.points },
    { key: 'app', label: 'Appearances', num: true, sort: (r) => r.appearances, render: (r) => r.appearances },
    { key: 'def', label: 'Defeated', num: true, sort: (r) => r.defeated, render: (r) => r.defeated },
    { key: 'dmg', label: 'Damage dealt', num: true, sort: (r) => r.damageDealt, render: (r) => r.damageDealt },
    { key: 'dpa', label: 'Dmg / appearance', num: true, sort: (r) => (r.appearances ? r.damageDealt / r.appearances : null), render: (r) => n1(r.appearances ? r.damageDealt / r.appearances : null) },
    { key: 'ko', label: 'KOs caused', num: true, sort: (r) => r.kosCaused, render: (r) => r.kosCaused },
  ];
  return <SortTable rows={rows} cols={cols} initial="dmg" rowKey={(r) => r.id} />;
}

// ----------------------------------------------------------------------------
// Player × hero heatmap
// ----------------------------------------------------------------------------

/** Sequential blue ramp, stepped for the dark surface: low = recedes, high = bright. */
const RAMP = ['#0e3d7e', '#0f4a96', '#1757ac', '#1b64be', '#2370cd', '#257de0', '#338ced', '#6aabf1', '#9dc8f7', '#cce3fd'];

function Matrix({ d }: { d: LedgerData }) {
  const players = d.players.filter((p) => p.games > 0);
  const heroes = d.heroes.filter((h) => h.games > 0);
  const cell = (pid: string, hid: string) => d.matrix.find((m) => m.playerId === pid && m.heroId === hid);
  return (
    <div className="matrix-wrap">
      <p className="muted explain">
        Win rate for each player with each hero (finished games). Colour = win rate, the number underneath = games played. Cells with fewer than 5 games are faded: the interval is too wide to read much into.
      </p>
      <div className="panel matrix-panel">
        <table className="matrix">
          <thead>
            <tr>
              <th />
              {heroes.map((h) => (
                <th key={h.id}>
                  <span className="mx-hero">
                    <Emblem heroId={h.id} size={26} />
                    {h.name}
                  </span>
                </th>
              ))}
              <th className="mx-total">All heroes</th>
            </tr>
          </thead>
          <tbody>
            {players.map((p) => (
              <tr key={p.id}>
                <th>
                  <PlayerCell name={p.name} color={p.color} />
                </th>
                {heroes.map((h) => {
                  const m = cell(p.id, h.id);
                  return <td key={h.id}>{m && m.games ? <HeatCell wins={m.wins} games={m.games} label={`${p.name} as ${h.name}`} /> : <span className="mx-empty">·</span>}</td>;
                })}
                <td className="mx-total">
                  <HeatCell wins={p.wins} games={p.games} label={`${p.name}, all heroes`} />
                </td>
              </tr>
            ))}
            <tr className="mx-total-row">
              <th>All players</th>
              {heroes.map((h) => (
                <td key={h.id}>
                  <HeatCell wins={h.wins} games={h.games} label={`${h.name}, all players`} />
                </td>
              ))}
              <td />
            </tr>
          </tbody>
        </table>
        <div className="mx-legend">
          <span>0%</span>
          <span className="mx-ramp" style={{ background: `linear-gradient(90deg, ${RAMP.join(',')})` }} />
          <span>100%</span>
          <span className="mx-legend-n">
            <span className="mx-swatch faded" /> fewer than 5 games
          </span>
        </div>
      </div>
    </div>
  );
}

function HeatCell({ wins, games, label }: { wins: number; games: number; label: string }) {
  if (!games) return <span className="mx-empty">·</span>;
  const p = wins / games;
  const step = Math.min(RAMP.length - 1, Math.floor(p * RAMP.length));
  const [lo, hi] = wilson(wins, games);
  const light = step >= 6;
  return (
    <Tip content={<><b>{label}</b>{wins} wins of {games} · {pct(p, 1)}<br />95% interval {pct(lo)}–{pct(hi)}</>}>
      <span className={`heat ${games < 5 ? 'faded' : ''}`} style={{ background: RAMP[step], color: light ? '#0b0b0b' : '#efefef' }}>
        <b>{pct(p)}</b>
        <small>n={games}</small>
      </span>
    </Tip>
  );
}

// ----------------------------------------------------------------------------
// Games
// ----------------------------------------------------------------------------

function GamesList({ rows, compact = false }: { rows: GameSummary[]; compact?: boolean }) {
  if (!rows.length) return <p className="muted pad">No games yet.</p>;
  return (
    <div className={`games-list ${compact ? 'compact' : ''}`}>
      {rows.map((g) => (
        <button key={g.id} className={`game-row r-${g.result ?? 'open'}`} onClick={() => go(`#/ledger/games/${g.id}`)}>
          <span className={`res res-${g.result ?? 'open'}`}>{g.result === 'win' ? 'Win' : g.result === 'loss' ? 'Loss' : g.result === 'abandoned' ? 'Abandoned' : 'Unfinished'}</span>
          <span className="gr-party">
            {g.party.map((p) => (
              <span key={p.heroId} className="gr-seat">
                <Emblem heroId={p.heroId} size={20} /> {p.heroName} <span className="muted">· {p.playerName}</span>
              </span>
            ))}
          </span>
          <span className="gr-meta mono">
            {g.rounds ? `${g.rounds}R` : ''} {duration(g.durationMs)}
          </span>
          {!compact && <span className="gr-meta">{g.mvp ? <>MVP <b>{g.mvp.heroName}</b></> : ''}</span>}
          {!compact && <span className="gr-meta mono">{g.undos} undo · {g.tweaks} tweak</span>}
          <span className="gr-date muted">{new Date(g.startedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
        </button>
      ))}
    </div>
  );
}

interface Detail {
  game: { id: string; result: string | null; started_at: number; ended_at: number | null; rounds: number | null; day: number; mode: string; content: { kind: string; name: string; version: string; hash: string }[] };
  party: { hero_unit_id: string; hero_id: string; hero_name: string; player_name: string; hero_version: string }[];
  events: { id: number; type: string; ts: number; round: number; turn_no: number; actor_player_id: string | null; actor_unit_id: string | null; data: Record<string, unknown>; undone: number }[];
}

function GameDetail({ id }: { id: string }) {
  const [d, setD] = useState<Detail | null>(null);
  const [showUndone, setShowUndone] = useState(false);
  useEffect(() => {
    fetch(`/api/games/${id}`)
      .then((r) => r.json())
      .then(setD);
  }, [id]);
  if (!d) return <div className="panel empty muted">Loading…</div>;
  // Fake a tiny state so the table's event describer can resolve names.
  const units: Record<string, { name: string }> = {};
  for (const p of d.party) units[p.hero_unit_id] = { name: p.hero_name };
  for (const e of d.events) if (e.type === 'foe_entered') units[e.data.foeId as string] = { name: nameOfFoe(e.data.foeDefId as string) };
  const fake = { units } as unknown as GameState;
  const per: Record<string, { dealt: number; taken: number; healed: number }> = {};
  for (const p of d.party) per[p.hero_unit_id] = { dealt: 0, taken: 0, healed: 0 };
  for (const e of d.events) {
    if (e.undone) continue;
    if (e.type === 'damage') {
      if (per[e.data.sourceId as string]) per[e.data.sourceId as string].dealt += Number(e.data.dealt);
      if (per[e.data.targetId as string]) per[e.data.targetId as string].taken += Number(e.data.dealt);
    }
    if (e.type === 'healed' && e.actor_unit_id && per[e.actor_unit_id]) per[e.actor_unit_id].healed += Number(e.data.effective);
  }
  const lines = d.events
    .filter((e) => showUndone || !e.undone)
    .map((e) => {
      const ev: GameEvent = { seq: e.id, ts: e.ts, type: e.type, day: d.game.day, battleNo: 1, round: e.round, turnNo: e.turn_no, actorPlayerId: e.actor_player_id, actorUnitId: e.actor_unit_id, data: e.data };
      const text = e.type === 'undo' ? { icon: 'undo', text: `Undo: ${(e.data.labels as string[]).join(', ')}`, cls: 'tweak' } : describeEvent(fake, ev, true);
      return text ? { e, text } : null;
    })
    .filter(Boolean) as { e: Detail['events'][number]; text: { icon: string; text: string; cls: string } }[];
  return (
    <div className="game-detail">
      <button className="btn ghost small" onClick={() => go('#/ledger/games')}>
        <Icon name="back" size={14} /> All games
      </button>
      <div className="gd-head">
        <h2>{d.game.result === 'win' ? 'Victory' : d.game.result === 'loss' ? 'Defeat' : d.game.result === 'abandoned' ? 'Abandoned game' : 'Unfinished game'}</h2>
        <span className="muted">
          {new Date(d.game.started_at).toLocaleString()} · {d.game.rounds ?? '?'} rounds · {duration(d.game.ended_at ? d.game.ended_at - d.game.started_at : null)} · threat day {d.game.day}
        </span>
      </div>
      <div className="gd-party">
        {d.party.map((p) => (
          <div key={p.hero_unit_id} className="panel gd-hero">
            <Emblem heroId={p.hero_id} size={36} />
            <div>
              <b>{p.hero_name}</b> <span className="chip mono">{p.hero_version}</span>
              <div className="muted">{p.player_name}</div>
            </div>
            <div className="gd-nums mono">
              <span><b>{per[p.hero_unit_id]?.dealt}</b> dealt</span>
              <span><b>{per[p.hero_unit_id]?.taken}</b> taken</span>
              <span><b>{per[p.hero_unit_id]?.healed}</b> healed</span>
            </div>
          </div>
        ))}
      </div>
      <section className="panel">
        <div className="panel-title">
          <Icon name="log" size={15} /> Play-by-play
          <label className="count log-toggle">
            <input type="checkbox" checked={showUndone} onChange={(e) => setShowUndone(e.target.checked)} /> show undone
          </label>
        </div>
        <ol className="replay">
          {lines.map(({ e, text }) => (
            <li key={e.id} className={`log-item ${text.cls} ${e.undone ? 'undone' : ''}`}>
              <Icon name={text.icon} size={13} />
              <span>
                {e.round > 0 && <span className="mono muted">R{e.round} </span>}
                {text.text}
              </span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function nameOfFoe(id: string) {
  return FOES[id]?.name ?? id;
}
