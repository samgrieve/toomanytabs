import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ROWS,
  COLS,
  boardFoes,
  diagonalAllowed,
  distances,
  inStrikeRange,
  isOnBoard,
  key,
  maxHp,
  samePos,
  seatOf,
  totalArmor,
  buffHp,
  type HeroUnit,
  type Pos,
  type Unit,
} from '../../engine';
import { FOES } from '../../content';
import { useStore } from '../store';
import { Emblem } from './bits';
import { Icon } from './icons';
import { Tip } from './Tip';
import { LANE_COLORS, ROW_NAMES, useView } from './view';

type CellMark = { kind: 'move'; cost: number } | { kind: 'deploy' } | { kind: 'tweak' } | { kind: 'place' } | null;

export function Board() {
  const v = useView();
  const { game, b, myTurn, curHero, ht, me } = v;
  const act = useStore((s) => s.act);
  const send = useStore((s) => s.send);
  const pending = useStore((s) => s.pending);
  const tweak = useStore((s) => s.tweak);
  const selectedUnit = useStore((s) => s.selectedUnit);
  const presence = useStore((s) => s.presence);
  const room = useStore((s) => s.room);
  const set = useStore((s) => s.set);
  const lastHover = useRef<string>('');

  const units = Object.values(game.units).filter((u) => u.pos && isOnBoard(u));
  const deploy = b?.phase === 'deploy';
  // A choice the table is waiting on, if it is mine to make.
  const choice = game.pending?.[0] && seatOf(game, game.pending[0].chooser) === me ? game.pending[0] : null;

  // ---- which cells / units are clickable right now ----
  const marks = useMemo(() => {
    const m = new Map<string, CellMark>();
    if (choice?.kind === 'place') {
      for (const p of choice.options) m.set(key(p), { kind: 'place' });
      return m;
    }
    if (pending?.kind === 'tweak-move') {
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (!units.some((u) => samePos(u.pos, { col: c, row: r }))) m.set(key({ col: c, row: r }), { kind: 'tweak' });
      return m;
    }
    if (deploy && selectedUnit) {
      const sel = game.units[selectedUnit];
      if (sel?.side === 'hero' && seatOf(game, sel.id) === me)
        for (let r = 2; r < ROWS; r++)
          for (let c = 0; c < COLS; c++) {
            const occ = units.find((u) => samePos(u.pos, { col: c, row: r }));
            if (!occ || (occ.side === 'hero' && occ.id !== sel.id)) m.set(key({ col: c, row: r }), { kind: 'deploy' });
          }
      return m;
    }
    if (myTurn && curHero && ht && !ht.rolled && !pending && !tweak) {
      const d = distances(game, curHero.pos!, curHero.id, diagonalAllowed(game));
      for (const [k, cost] of d) if (cost > 0 && cost <= v.dexLeft) m.set(k, { kind: 'move', cost });
    }
    return m;
  }, [game, pending, deploy, selectedUnit, myTurn, curHero, ht, tweak, v.dexLeft, me, units, choice]);

  const targetable = useMemo(() => {
    const s = new Set<string>();
    if (choice?.kind === 'target') {
      for (const id of choice.options) s.add(id);
    } else if (pending?.kind === 'face' || pending?.kind === 'fallback' || pending?.kind === 'locked') {
      for (const u of units) if ((pending.target === 'any-foe') === (u.side === 'foe') && !(u.side === 'hero' && u.ko)) s.add(u.id);
    } else if (myTurn && curHero && ht && !ht.rolled && !tweak) {
      for (const f of boardFoes(game)) if (inStrikeRange(game, curHero, f)) s.add(f.id);
    }
    return s;
  }, [pending, units, myTurn, curHero, ht, tweak, game, choice]);

  const clickCell = (pos: Pos) => {
    const k = key(pos);
    const mark = marks.get(k);
    if (!mark) return;
    if (mark.kind === 'place') return act({ type: 'choose', to: pos });
    if (mark.kind === 'tweak' && pending?.kind === 'tweak-move') {
      act({ type: 'tweak-move', unitId: pending.unitId, to: pos });
      set({ pending: null, selectedUnit: null });
    } else if (mark.kind === 'deploy' && selectedUnit) {
      act({ type: 'deploy', unitId: selectedUnit, to: pos });
      set({ selectedUnit: null });
    } else if (mark.kind === 'move' && curHero) act({ type: 'move', unitId: curHero.id, to: pos });
  };

  const clickUnit = (u: Unit) => {
    if (choice?.kind === 'target' && targetable.has(u.id)) return act({ type: 'choose', targetId: u.id });
    if (pending?.kind === 'locked' && targetable.has(u.id) && curHero) {
      act({ type: 'use-locked', unitId: curHero.id, index: pending.index, targetId: u.id });
      return set({ pending: null });
    }
    if (pending?.kind === 'face' && targetable.has(u.id) && curHero) {
      act({ type: 'use-face', unitId: curHero.id, rolledIndex: pending.rolledIndex, targetId: u.id });
      return set({ pending: null });
    }
    if (pending?.kind === 'fallback' && targetable.has(u.id) && curHero) {
      act({ type: 'fallback', unitId: curHero.id, skillId: pending.skillId, targetId: u.id });
      return set({ pending: null });
    }
    if (tweak) return set({ selectedUnit: selectedUnit === u.id ? null : u.id });
    if (deploy && u.side === 'hero') {
      if (selectedUnit && selectedUnit !== u.id && marks.get(key(u.pos!))?.kind === 'deploy') {
        act({ type: 'deploy', unitId: selectedUnit, to: u.pos! });
        return set({ selectedUnit: null });
      }
      if (seatOf(game, u.id) === me) return set({ selectedUnit: selectedUnit === u.id ? null : u.id, viewHeroId: u.id });
    }
    if (u.side === 'foe' && targetable.has(u.id) && curHero) {
      act({ type: 'target', unitId: curHero.id, targetId: ht?.targetId === u.id ? null : u.id });
      return;
    }
    if (u.side === 'hero') set({ viewHeroId: u.id });
  };

  const hover = (h: { kind: 'cell'; pos: Pos } | null) => {
    const k = h ? key(h.pos) : '';
    if (k === lastHover.current) return;
    lastHover.current = k;
    send({ t: 'presence', hover: h });
  };

  // ---- floating damage / heal numbers ----
  const [floaters, setFloaters] = useState<{ id: number; unitId: string; pos: Pos; delta: number }[]>([]);
  const prevHp = useRef<Record<string, { hp: number; pos: Pos | null }>>({});
  const fid = useRef(0);
  useEffect(() => {
    const prev = prevHp.current;
    const add: typeof floaters = [];
    for (const u of Object.values(game.units)) {
      const p = prev[u.id];
      if (p && p.hp !== u.hp) add.push({ id: ++fid.current, unitId: u.id, pos: (u.pos ?? p.pos)!, delta: u.hp - p.hp });
    }
    prevHp.current = Object.fromEntries(Object.values(game.units).map((u) => [u.id, { hp: u.hp, pos: u.pos }]));
    if (add.length) {
      setFloaters((f) => [...f, ...add.filter((a) => a.pos)]);
      const ids = new Set(add.map((a) => a.id));
      setTimeout(() => setFloaters((f) => f.filter((x) => !ids.has(x.id))), 1400);
    }
  }, [game]);

  const pct = (p: Pos) => ({ left: `${((p.col + 0.5) / COLS) * 100}%`, top: `${((p.row + 0.5) / ROWS) * 100}%` });

  // ---- foe intent arrows ----
  const arrows: { from: Pos; to: Pos; id: string }[] = [];
  if (v.ft && v.curFoe?.pos)
    for (const t of v.ft.targetIds) {
      const tu = game.units[t];
      if (tu?.pos) arrows.push({ from: v.curFoe.pos, to: tu.pos, id: `${v.curFoe.id}-${t}` });
    }
  if (ht?.targetId && curHero?.pos) {
    const tu = game.units[ht.targetId];
    if (tu?.pos && isOnBoard(tu)) arrows.push({ from: curHero.pos, to: tu.pos, id: `h-${ht.targetId}` });
  }

  return (
    <div className="board-wrap">
        <div className={`board ${tweak ? 'tweaking' : ''} ${diagonalAllowed(game) ? 'attrition' : ''}`} onMouseLeave={() => hover(null)}>
          <div className="lane-labels">
            {Array.from({ length: COLS }, (_, c) => (
              <span key={c} style={{ color: LANE_COLORS[c] }}>
                {['I', 'II', 'III', 'IV'][c]}
              </span>
            ))}
          </div>
          <div className="row-labels">
            {ROW_NAMES.map((n, r) => (
              <span key={n} className={r < 2 ? 'foe-side' : 'hero-side'}>
                {n}
              </span>
            ))}
          </div>
          {Array.from({ length: ROWS }, (_, r) =>
            Array.from({ length: COLS }, (_, c) => {
              const pos = { col: c, row: r };
              const mark = marks.get(key(pos));
              const watchers = Object.entries(presence).filter(([pid, h]) => pid !== me && h?.kind === 'cell' && samePos(h.pos, pos));
              return (
                <div
                  key={`${c}-${r}`}
                  className={`cell ${r < 2 ? 'foe-side' : 'hero-side'} ${mark ? `mark-${mark.kind}` : ''}`}
                  style={{ ['--lane' as string]: LANE_COLORS[c] }}
                  onClick={() => clickCell(pos)}
                  onMouseEnter={() => hover({ kind: 'cell', pos })}
                  data-cell={`${c},${r}`}
                >
                  <span className="socket" />
                  {mark?.kind === 'move' && <span className="cost mono">{mark.cost}</span>}
                  {watchers.map(([pid]) => {
                    const p = room?.players.find((x) => x.id === pid);
                    return p ? (
                      <span key={pid} className="watcher" style={{ background: p.color }} title={`${p.name} is looking here`}>
                        {p.name.slice(0, 1)}
                      </span>
                    ) : null;
                  })}
                </div>
              );
            }),
          )}
          <div className="the-line" />
          <svg className="arrows" viewBox="0 0 400 400" preserveAspectRatio="none">
            <defs>
              <marker id="ah-foe" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                <path d="M0 0L10 5L0 10z" fill="var(--foe)" />
              </marker>
              <marker id="ah-hero" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                <path d="M0 0L10 5L0 10z" fill="var(--amber)" />
              </marker>
            </defs>
            {arrows.map((a) => {
              const x1 = (a.from.col + 0.5) * 100;
              const y1 = (a.from.row + 0.5) * 100;
              const x2 = (a.to.col + 0.5) * 100;
              const y2 = (a.to.row + 0.5) * 100;
              const len = Math.hypot(x2 - x1, y2 - y1) || 1;
              const sx = x1 + ((x2 - x1) / len) * 34;
              const sy = y1 + ((y2 - y1) / len) * 34;
              const ex = x2 - ((x2 - x1) / len) * 40;
              const ey = y2 - ((y2 - y1) / len) * 40;
              const foe = !a.id.startsWith('h-');
              return (
                <motion.line
                  key={a.id}
                  x1={sx}
                  y1={sy}
                  x2={ex}
                  y2={ey}
                  className={foe ? 'arrow foe' : 'arrow hero'}
                  markerEnd={`url(#${foe ? 'ah-foe' : 'ah-hero'})`}
                  initial={{ pathLength: 0, opacity: 0 }}
                  animate={{ pathLength: 1, opacity: 1 }}
                  transition={{ duration: 0.35 }}
                />
              );
            })}
          </svg>
          {units.map((u) => (
            <Token
              key={u.id}
              u={u}
              style={pct(u.pos!)}
              active={v.curId === u.id}
              targetable={targetable.has(u.id)}
              targeted={ht?.targetId === u.id || (!!v.ft && v.ft.targetIds.includes(u.id))}
              selected={selectedUnit === u.id}
              onClick={() => clickUnit(u)}
            />
          ))}
          <AnimatePresence>
            {floaters.map((f) => (
              <motion.span
                key={f.id}
                className={`floater ${f.delta < 0 ? 'dmg' : 'heal'}`}
                style={pct(f.pos)}
                initial={{ opacity: 0, y: 0, scale: 0.6 }}
                animate={{ opacity: 1, y: -46, scale: 1 }}
                exit={{ opacity: 0, y: -70 }}
                transition={{ duration: 0.6 }}
              >
                {f.delta > 0 ? `+${f.delta}` : f.delta}
              </motion.span>
            ))}
          </AnimatePresence>
          {tweak && <TweakPopover />}
        </div>
    </div>
  );
}

function Token({
  u,
  style,
  active,
  targetable,
  targeted,
  selected,
  onClick,
}: {
  u: Unit;
  style: { left: string; top: string };
  active: boolean;
  targetable: boolean;
  targeted: boolean;
  selected: boolean;
  onClick: () => void;
}) {
  const max = u.side === 'hero' ? maxHp(u as HeroUnit) : u.maxHp;
  const armor = totalArmor(u);
  const buff = buffHp(u);
  const frac = Math.max(0, u.hp / max);
  const R = 46;
  const C = 2 * Math.PI * R;
  const color = u.side === 'hero' ? (u as HeroUnit).color : 'var(--foe)';
  const f = u.side === 'foe' ? FOES[u.defId] : null;
  return (
    <motion.div
      className={`token ${u.side} ${active ? 'active' : ''} ${targetable ? 'targetable' : ''} ${targeted ? 'targeted' : ''} ${selected ? 'selected' : ''}`}
      style={{ ['--tc' as string]: color }}
      initial={{ opacity: 0, scale: 0.4, left: style.left, top: style.top }}
      animate={{ opacity: 1, scale: 1, left: style.left, top: style.top }}
      exit={{ opacity: 0, scale: 0.3 }}
      transition={{ type: 'spring', stiffness: 260, damping: 26 }}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      data-unit={u.id}
    >
      <Tip
        as="div"
        className="token-inner"
        content={
          <>
            <b>{u.name}</b>
            {u.side === 'foe' && f ? (
              <>
                {f.family} · {f.points} pt · {f.form} · targets the {f.target}
                <br />
                Attack {f.atk} · Defense {f.def} · Initiative {f.initiative}
                {f.skills.map((s) => (
                  <div key={s.id} style={{ marginTop: 4 }}>
                    <i>{s.name}:</i> {s.text}
                  </div>
                ))}
              </>
            ) : (
              <>Health {u.hp}/{max}{buff > 0 ? ` +${buff} Buff HP` : ''} · Defense {armor}</>
            )}
          </>
        }
      >
        <svg className="hp-ring" viewBox="0 0 100 100">
          <circle cx="50" cy="50" r={R} className="track" />
          <circle cx="50" cy="50" r={R} className="fill" strokeDasharray={`${C * frac} ${C}`} transform="rotate(-90 50 50)" />
        </svg>
        <span className="token-face">
          <Emblem heroId={u.side === 'hero' ? u.defId : undefined} foeId={u.side === 'foe' ? u.defId : undefined} size={44} />
        </span>
        <span className="token-hp mono">{u.hp}</span>
        {armor > 0 && (
          <span className="token-armor mono">
            <Icon name="def" size={11} stroke={2.4} />
            {armor}
          </span>
        )}
        {buff > 0 && <span className="token-buff mono">+{buff}</span>}
        {f && <span className="token-pts mono">{f.points}</span>}
        <span className="token-form">
          <Icon name={u.form} size={11} stroke={2.2} />
        </span>
      </Tip>
      <span className="token-name">{u.name}</span>
      {targeted && (
        <span className="crosshair">
          <Icon name="target" size={16} stroke={2.2} />
        </span>
      )}
    </motion.div>
  );
}

function TweakPopover() {
  const { game } = useView();
  const selectedUnit = useStore((s) => s.selectedUnit);
  const act = useStore((s) => s.act);
  const set = useStore((s) => s.set);
  const u = selectedUnit ? game.units[selectedUnit] : null;
  if (!u || !u.pos) return null;
  const left = `${((u.pos.col + 0.5) / COLS) * 100}%`;
  const top = `${((u.pos.row + 0.5) / ROWS) * 100}%`;
  return (
    <motion.div className="tweak-pop panel" style={{ left, top }} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} onClick={(e) => e.stopPropagation()}>
      <div className="tp-title">
        <Icon name="wrench" size={14} /> {u.name}
        <button className="btn ghost small icon" onClick={() => set({ selectedUnit: null })}>
          <Icon name="x" size={14} />
        </button>
      </div>
      <div className="tp-row">
        <span>Health</span>
        <button className="btn small icon" onClick={() => act({ type: 'tweak-hp', unitId: u.id, delta: -1 })}>
          <Icon name="minus" size={14} />
        </button>
        <b className="mono">{u.hp}</b>
        <button className="btn small icon" onClick={() => act({ type: 'tweak-hp', unitId: u.id, delta: 1 })}>
          <Icon name="plus" size={14} />
        </button>
      </div>
      {u.side === 'hero' && (
        <div className="tp-row">
          <span>Buff HP</span>
          <button className="btn small icon" disabled={buffHp(u) === 0} onClick={() => act({ type: 'tweak-buff', unitId: u.id, delta: -1 })}>
            <Icon name="minus" size={14} />
          </button>
          <b className="mono">{buffHp(u)}</b>
          <button className="btn small icon" onClick={() => act({ type: 'tweak-buff', unitId: u.id, delta: 1 })}>
            <Icon name="plus" size={14} />
          </button>
        </div>
      )}
      {u.side === 'hero' && (
        <div className="tp-row">
          <span>Snags</span>
          <button className="btn small icon" onClick={() => act({ type: 'tweak-snags', unitId: u.id, delta: -1 })}>
            <Icon name="minus" size={14} />
          </button>
          <b className="mono">{(u as HeroUnit).snags}</b>
          <button className="btn small icon" onClick={() => act({ type: 'tweak-snags', unitId: u.id, delta: 1 })}>
            <Icon name="plus" size={14} />
          </button>
        </div>
      )}
      <div className="tp-actions">
        <button className="btn small" onClick={() => set({ pending: { kind: 'tweak-move', unitId: u.id } })}>
          Move…
        </button>
        <button className="btn small" disabled={totalArmor(u) === 0} onClick={() => act({ type: 'tweak-clear-armor', unitId: u.id })}>
          Clear Defense dice
        </button>
      </div>
    </motion.div>
  );
}
