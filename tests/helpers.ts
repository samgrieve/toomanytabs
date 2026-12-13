import {
  GameSession,
  SYSTEM,
  dexterityLeft,
  boardFoes,
  createGame,
  distances,
  fromKey,
  getHero,
  inStrikeRange,
  rollableDice,
  type GameState,
} from '../src/engine';

export function newSession(seed = 42, seats = [
  { heroDefId: 'kip', playerId: 'p1' },
  { heroDefId: 'bramble', playerId: 'p2' },
], day = 3) {
  const { state } = createGame({ gameId: 'g1', seed, now: 1000, mode: 'sandbox', day, seats });
  return GameSession.start(state);
}

/** Run system steps until a player must act. */
export function runAuto(s: GameSession, now = 2000, limit = 200) {
  let n = 0;
  for (let a = s.nextAuto(); a && n < limit; a = s.nextAuto(), n++) {
    const r = s.dispatch(a, SYSTEM, now);
    if (!r.ok) throw new Error(`auto step failed: ${r.error}`);
  }
}

/** A naive bot that plays the current hero's turn: approach, target, roll everything, resolve. */
export function botTurn(s: GameSession, now = 3000) {
  const st: GameState = s.state;
  const t = st.battle?.heroTurn;
  if (!t) return false;
  const id = t.unitId;
  const pid = st.seats.find((x) => x.heroId === id)!.playerId;
  const h = getHero(st, id);
  // Move next to the nearest foe if melee and nothing is in reach.
  if (h.form === 'melee' && !boardFoes(st).some((f) => inStrikeRange(st, h, f))) {
    const d = distances(st, h.pos!, h.id, false);
    let best: { k: string; cost: number; score: number } | null = null;
    for (const [k, cost] of d) {
      if (cost === 0 || cost > dexterityLeft(h, t) - 1) continue;
      const p = fromKey(k);
      const adj = boardFoes(st).some((f) => Math.abs(f.pos!.col - p.col) + Math.abs(f.pos!.row - p.row) === 1);
      const score = (adj ? 100 : 0) - cost - p.row;
      if (!best || score > best.score) best = { k, cost, score };
    }
    if (best) s.dispatch({ type: 'move', unitId: id, to: fromKey(best.k) }, pid, now);
  }
  const st2 = s.state;
  const h2 = getHero(st2, id);
  const target = boardFoes(st2).find((f) => inStrikeRange(st2, h2, f));
  if (target) s.dispatch({ type: 'target', unitId: id, targetId: target.id }, pid, now);
  for (const d of rollableDice(getHero(s.state, id))) {
    const t2 = s.state.battle!.heroTurn!;
    if (dexterityLeft(getHero(s.state, id), t2) <= 0) break;
    s.dispatch({ type: 'select-die', unitId: id, die: d }, pid, now);
  }
  if (s.state.battle?.heroTurn?.selected.length) s.dispatch({ type: 'roll', unitId: id }, pid, now);
  if (s.state.battle?.heroTurn?.targetId) s.dispatch({ type: 'strike', unitId: id }, pid, now);
  const rolled = s.state.battle?.heroTurn?.rolled ?? [];
  rolled.forEach((r, i) => {
    if (!s.state.battle?.heroTurn) return;
    if (r.face.kind === 'def') s.dispatch({ type: 'slot-armor', unitId: id, rolledIndex: i }, pid, now);
    if (r.face.kind === 'skill' || r.face.kind === 'snag')
      s.dispatch({ type: 'use-face', unitId: id, rolledIndex: i }, pid, now);
  });
  if (s.state.battle?.heroTurn) s.dispatch({ type: 'end-turn', unitId: id }, pid, now);
  return true;
}

export function playToEnd(s: GameSession, maxTurns = 300) {
  s.dispatch({ type: 'begin-battle' }, 'p1', 1500);
  for (let i = 0; i < maxTurns && !s.state.result; i++) {
    runAuto(s);
    if (s.state.result) break;
    if (!botTurn(s)) break;
  }
  return s.state;
}
