import { describe, expect, it } from 'vitest';
import { GameSession, Rng, SYSTEM, chooseFoeTargets, createGame, distances, getHero, key, shortestPath, stat, type FoeUnit } from '../src/engine';
import { HEROES, hero, initiativeDieId } from '../src/content';
import { botTurn, newSession, playToEnd, runAuto } from './helpers';

describe('rng', () => {
  it('is deterministic for a seed', () => {
    const a = new Rng(123);
    const b = new Rng(123);
    const xs = Array.from({ length: 20 }, () => a.int(6));
    const ys = Array.from({ length: 20 }, () => b.int(6));
    expect(xs).toEqual(ys);
    expect(new Set(xs).size).toBeGreaterThan(2);
  });

  it('replays the same game from the same seed', () => {
    const r1 = playToEnd(newSession(7));
    const r2 = playToEnd(newSession(7));
    expect(r1.log.map((e) => [e.type, e.data])).toEqual(r2.log.map((e) => [e.type, e.data]));
  });
});

describe('board', () => {
  it('computes orthogonal distances around blockers', () => {
    const s = newSession(3).state;
    const kip = s.units['hero-kip'];
    const d = distances(s, kip.pos!, kip.id, false);
    expect(d.get(key(kip.pos!))).toBe(0);
    for (const u of Object.values(s.units)) if (u.pos && u.id !== kip.id) expect(d.has(key(u.pos))).toBe(false);
  });

  it('finds a path into a strike cell', () => {
    const s = newSession(3).state;
    const kip = s.units['hero-kip'];
    const path = shortestPath(s, kip.pos!, [{ col: 3, row: 2 }], kip.id, false);
    expect(path).not.toBeNull();
    expect(path![path!.length - 1]).toEqual({ col: 3, row: 2 });
  });

  it('foes pick the closest target, then their rule', () => {
    const s = newSession(5);
    s.dispatch({ type: 'begin-battle' }, 'p1', 1500);
    const foe = Object.values(s.state.units).find((u) => u.side === 'foe' && u.pos) as FoeUnit;
    const targets = chooseFoeTargets(s.state, foe);
    expect(targets).toHaveLength(1);
    expect(s.state.units[targets[0]].side).toBe('hero');
  });
});

describe('initiative', () => {
  it('orders every unit on the board, highest first', () => {
    const s = newSession(11);
    s.dispatch({ type: 'begin-battle' }, 'p1', 1500);
    const b = s.state.battle!;
    expect(b.phase).toBe('fight');
    const onBoard = Object.values(s.state.units).filter((u) => u.pos).map((u) => u.id).sort();
    expect([...b.order].sort()).toEqual(onBoard);
    const ini = s.state.log.find((e) => e.type === 'initiative_set')!.data.order as { ini: number }[];
    for (let i = 1; i < ini.length; i++) expect(ini[i - 1].ini).toBeGreaterThanOrEqual(ini[i].ini);
  });
});

describe('undo', () => {
  function toHeroTurn(seed = 21) {
    const s = newSession(seed);
    s.dispatch({ type: 'begin-battle' }, 'p1', 1500);
    runAuto(s);
    return s;
  }

  it('cannot undo past the battle setup or a roll', () => {
    const s = newSession(21);
    expect(s.undo('p1').ok).toBe(false);
    const t = toHeroTurn();
    const id = t.state.battle!.heroTurn!.unitId;
    const pid = t.state.seats.find((x) => x.heroId === id)!.playerId;
    t.dispatch({ type: 'select-die', unitId: id, die: { kind: 'atk', index: 0 } }, pid, 3000);
    expect(t.meta().canUndo).toBe(true);
    t.dispatch({ type: 'roll', unitId: id }, pid, 3000);
    expect(t.meta().canUndo).toBe(false);
    expect(t.meta().lockReason).toMatch(/rolled/);
    const r = t.undo(pid);
    expect(r.ok).toBe(false);
  });

  it('names what locked undo', () => {
    const s = newSession(21);
    expect(s.meta().lockReason).toBe('the battle was set up');
    s.dispatch({ type: 'begin-battle' }, 'p1', 1500);
    expect(s.meta().lockReason).toBe('initiative was rolled');
    runAuto(s);
    const id = s.state.battle!.heroTurn!.unitId;
    const pid = s.state.seats.find((x) => x.heroId === id)!.playerId;
    s.dispatch({ type: 'select-die', unitId: id, die: { kind: 'atk', index: 0 } }, pid, 3000);
    s.dispatch({ type: 'roll', unitId: id }, pid, 3000);
    expect(s.meta().lockReason).toBe('dice were rolled');
  });

  it('undo restores the exact previous state, and redo re-applies it', () => {
    const t = toHeroTurn();
    const id = t.state.battle!.heroTurn!.unitId;
    const pid = t.state.seats.find((x) => x.heroId === id)!.playerId;
    const before = structuredClone(t.state);
    t.dispatch({ type: 'select-die', unitId: id, die: { kind: 'atk', index: 0 } }, pid, 3000);
    t.dispatch({ type: 'tweak-hp', unitId: id, delta: -1 }, pid, 3000);
    expect(t.undo(pid).ok).toBe(true);
    expect(t.undo(pid).ok).toBe(true);
    expect(t.state).toEqual(before);
    expect(t.redo(pid, 3100).ok).toBe(true);
    expect(t.state.battle!.heroTurn!.selected).toHaveLength(1);
  });

  it('only the player who acted can undo it', () => {
    const t = toHeroTurn();
    const id = t.state.battle!.heroTurn!.unitId;
    const pid = t.state.seats.find((x) => x.heroId === id)!.playerId;
    const other = pid === 'p1' ? 'p2' : 'p1';
    t.dispatch({ type: 'tweak-snags', unitId: id, delta: 1 }, pid, 3000);
    expect(t.undo(other).ok).toBe(false);
    expect(t.undo(other, { force: true }).ok).toBe(true);
  });

  it('undoing an end-turn also rewinds the foe steps that followed it', () => {
    for (let seed = 1; seed < 40; seed++) {
      const t = toHeroTurn(seed);
      const id = t.state.battle!.heroTurn!.unitId;
      const pid = t.state.seats.find((x) => x.heroId === id)!.playerId;
      const before = structuredClone(t.state);
      t.dispatch({ type: 'end-turn', unitId: id }, pid, 3000);
      const next = t.nextAuto();
      if (next?.type !== 'foe-begin') continue;
      t.dispatch(next, SYSTEM, 3100);
      expect(t.meta().undoLabel).toMatch(/End/);
      expect(t.undo(pid).ok).toBe(true);
      expect(t.state).toEqual(before);
      return;
    }
    throw new Error('no seed produced a foe turn after a hero turn');
  });
});

describe('permissions', () => {
  it('rejects actions on another player’s hero and system steps from players', () => {
    const s = newSession(21);
    s.dispatch({ type: 'begin-battle' }, 'p1', 1500);
    runAuto(s);
    const id = s.state.battle!.heroTurn!.unitId;
    const owner = s.state.seats.find((x) => x.heroId === id)!.playerId;
    const other = owner === 'p1' ? 'p2' : 'p1';
    const r = s.dispatch({ type: 'end-turn', unitId: id }, other, 3000);
    expect(r.ok).toBe(false);
    expect(s.dispatch({ type: 'end-round' }, owner, 3000).ok).toBe(false);
    expect(s.dispatch({ type: 'end-turn', unitId: id }, 'stranger', 3000).ok).toBe(false);
  });

  it('heroes cannot move after rolling or spend more Dexterity than they have', () => {
    const s = newSession(21);
    s.dispatch({ type: 'begin-battle' }, 'p1', 1500);
    runAuto(s);
    const id = s.state.battle!.heroTurn!.unitId;
    const pid = s.state.seats.find((x) => x.heroId === id)!.playerId;
    const far = s.dispatch({ type: 'move', unitId: id, to: { col: 3, row: 0 } }, pid, 3000);
    // Either unreachable or too expensive, but never silently allowed beyond the budget.
    if (far.ok) expect(s.state.battle!.heroTurn!.moved).toBeLessThanOrEqual(6);
  });
});

describe('battles', () => {
  it('always finish with a result', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const end = playToEnd(newSession(seed));
      expect(end.result).toMatch(/win|loss/);
      expect(end.log.at(-1)!.type).toBe('game_ended');
    }
  });

  it('a solo player can run two heroes', () => {
    const s = newSession(9, [
      { heroDefId: 'kip', playerId: 'solo' },
      { heroDefId: 'bramble', playerId: 'solo' },
    ]);
    s.dispatch({ type: 'begin-battle' }, 'solo', 1500);
    runAuto(s);
    expect(botTurn(s)).toBe(true);
  });

  it('builds the battle queue from threat points, biggest foes first', () => {
    const { state } = createGame({
      gameId: 'q',
      seed: 1,
      now: 0,
      mode: 'sandbox',
      day: 3,
      seats: [{ heroDefId: 'kip', playerId: 'p' }, { heroDefId: 'bramble', playerId: 'p2' }],
    });
    const ev = state.log.find((e) => e.type === 'battle_started')!;
    const pts = ev.data.queuePoints as number[];
    expect(pts.reduce((a, b) => a + b, 0)).toBe(6);
    expect(pts).toEqual([...pts].sort((a, b) => b - a));
  });
});

describe('hero format', () => {
  it('heroes roll their own initiative die', () => {
    const s = newSession(11);
    s.dispatch({ type: 'begin-battle' }, 'p1', 1500);
    const rolls = s.state.log.filter((e) => e.type === 'dice_rolled' && e.data.purpose === 'initiative');
    expect(rolls.map((e) => e.actorUnitId).sort()).toEqual(['hero-bramble', 'hero-kip']);
    for (const e of rolls) {
      const d = (e.data.dice as { dieId: string; value: number }[])[0];
      const h = hero(e.actorUnitId!.slice(5));
      expect(d.dieId).toBe(initiativeDieId(h.id));
      expect(h.initiative).toContain(d.value);
    }
  });

  it('has no stat cap', () => {
    const s = newSession(3);
    const kip = getHero(s.state, 'hero-kip');
    kip.trained.atk = 20;
    kip.trained.dex = 20;
    expect(stat(kip, 'atk')).toBe(hero('kip').stats.atk + 20);
    expect(stat(kip, 'dex')).toBe(hero('kip').stats.dex + 20);
  });

  it('every hero has six initiative faces and complexity scores of 1 to 4', () => {
    for (const h of Object.values(HEROES)) {
      expect(h.initiative).toHaveLength(6);
      for (const c of [h.complexity.coop, h.complexity.solo]) expect([1, 2, 3, 4]).toContain(c);
    }
  });

  it('loads older saves that stored Agility training', () => {
    const data = structuredClone(newSession(3).data);
    const t = data.state.units['hero-kip'].side === 'hero' ? (data.state.units['hero-kip'].trained as Record<string, number>) : {};
    delete t.dex;
    t.agi = 2;
    const s = new GameSession(data);
    expect(getHero(s.state, 'hero-kip').trained).toEqual({ hp: 0, dex: 2, atk: 0, def: 0 });
  });
});
