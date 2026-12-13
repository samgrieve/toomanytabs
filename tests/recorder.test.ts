import { describe, expect, it } from 'vitest';
import { GameSession, createGame, contentHash } from '../src/engine';
import { HEROES } from '../src/content';
import { openDb } from '../src/server/db';
import { SqliteRecorder } from '../src/server/recorder';
import { computeLedger } from '../src/server/stats/queries';
import { wilson } from '../src/shared/stats';
import { botTurn, runAuto } from './helpers';

function recordedGame(db: ReturnType<typeof openDb>, gameId: string, seed: number, seats: { heroDefId: string; playerId: string }[]) {
  const rec = new SqliteRecorder(db);
  const { state } = createGame({ gameId, seed, now: 1000, mode: 'sandbox', day: 2, seats });
  rec.startGame(state, { roomCode: 'TEST', seed, playerNames: { p1: 'Ash', p2: 'Bea', solo: 'Cy' } });
  const s = GameSession.start(state);
  s.listener = rec.listener(gameId, () => 5000);
  return s;
}

function finish(s: GameSession) {
  const first = s.state.seats[0].playerId;
  s.dispatch({ type: 'begin-battle' }, first, 1500);
  for (let i = 0; i < 300 && !s.state.result; i++) {
    runAuto(s);
    if (s.state.result) break;
    if (!botTurn(s)) break;
  }
}

describe('recorder + ledger', () => {
  it('records games, participants and content hashes', () => {
    const db = openDb(':memory:');
    const s = recordedGame(db, 'g-a', 4, [
      { heroDefId: 'kip', playerId: 'p1' },
      { heroDefId: 'bramble', playerId: 'p2' },
    ]);
    finish(s);
    const g = db.prepare('SELECT * FROM games WHERE id = ?').get('g-a') as any;
    expect(g.result).toMatch(/win|loss/);
    const parts = db.prepare('SELECT * FROM participants WHERE game_id = ?').all('g-a') as any[];
    expect(parts).toHaveLength(2);
    const kip = parts.find((p) => p.hero_id === 'kip');
    expect(kip.hero_hash).toBe(contentHash(HEROES.kip));
    expect(kip.hero_version).toBe(HEROES.kip.version);
    expect(kip.result).toBe(g.result);
  });

  it('excludes undone events from stats but counts the undo', () => {
    const db = openDb(':memory:');
    const s = recordedGame(db, 'g-u', 8, [{ heroDefId: 'kip', playerId: 'p1' }, { heroDefId: 'bramble', playerId: 'p2' }]);
    s.dispatch({ type: 'begin-battle' }, 'p1', 1500);
    runAuto(s);
    const id = s.state.battle!.heroTurn!.unitId;
    const pid = s.state.seats.find((x) => x.heroId === id)!.playerId;
    s.dispatch({ type: 'tweak-hp', unitId: id, delta: -1 }, pid, 3000);
    s.dispatch({ type: 'tweak-snags', unitId: id, delta: 2 }, pid, 3000);
    expect(s.undo(pid).ok).toBe(true);
    const tweaks = db.prepare("SELECT undone FROM events WHERE game_id = 'g-u' AND type = 'tweak' ORDER BY id").all() as any[];
    expect(tweaks.map((t) => t.undone)).toEqual([0, 1]);
    const ledger = computeLedger(db);
    const me = ledger.players.find((p) => p.id === pid)!;
    expect(me.tweaks).toBe(1);
    expect(me.undos).toBe(1);
  });

  it('attributes player × hero exactly when one player runs two heroes', () => {
    const db = openDb(':memory:');
    finish(recordedGame(db, 'g-solo', 12, [{ heroDefId: 'kip', playerId: 'solo' }, { heroDefId: 'bramble', playerId: 'solo' }]));
    finish(recordedGame(db, 'g-duo', 13, [{ heroDefId: 'kip', playerId: 'p1' }, { heroDefId: 'bramble', playerId: 'p2' }]));
    const l = computeLedger(db);
    const solo = l.players.find((p) => p.id === 'solo')!;
    expect(solo.played).toBe(1); // one game, even with two heroes
    expect(solo.heroes.map((h) => h.heroId).sort()).toEqual(['bramble', 'kip']);
    const cells = l.matrix.filter((m) => m.playerId === 'solo');
    expect(cells).toHaveLength(2);
    expect(l.heroes.find((h) => h.id === 'kip')!.played).toBe(2);
    expect(l.matrix.find((m) => m.playerId === 'p1')!.heroId).toBe('kip');
    // Damage attribution: dealt by p1 only counts Kip's damage in the duo game.
    const p1 = l.players.find((p) => p.id === 'p1')!;
    const kipDmg = (db.prepare("SELECT data FROM events WHERE game_id='g-duo' AND type='damage' AND undone=0").all() as any[])
      .map((r) => JSON.parse(r.data))
      .filter((d) => d.sourceId === 'hero-kip')
      .reduce((a, d) => a + d.dealt, 0);
    expect(p1.damageDealt).toBe(kipDmg);
  });

  it('computes dice luck as actual over expected', () => {
    const db = openDb(':memory:');
    finish(recordedGame(db, 'g-luck', 21, [{ heroDefId: 'kip', playerId: 'p1' }, { heroDefId: 'bramble', playerId: 'p2' }]));
    const rows = (db.prepare("SELECT actor_player_id, data FROM events WHERE type = 'dice_rolled' AND undone = 0").all() as any[])
      .filter((r) => JSON.parse(r.data).purpose !== 'foe' && r.actor_player_id === 'p1')
      .flatMap((r) => JSON.parse(r.data).dice)
      .filter((d: any) => d.kind !== 'ini');
    const exp = rows.reduce((a: number, d: any) => a + d.expected, 0);
    const act = rows.reduce((a: number, d: any) => a + d.value, 0);
    const p1 = computeLedger(db).players.find((p) => p.id === 'p1')!;
    expect(p1.luck).toBeCloseTo(act / exp, 6);
  });

  it('wilson interval behaves', () => {
    const [lo, hi] = wilson(3, 4);
    expect(lo).toBeGreaterThan(0.2);
    expect(hi).toBeLessThan(1);
    expect(wilson(0, 0)).toEqual([0, 1]);
  });
});
