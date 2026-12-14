import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { GameSession, createGame } from '../src/engine';
import { openDb } from '../src/server/db';
import { SqliteRecorder } from '../src/server/recorder';
import { Hub, Room } from '../src/server/rooms';
import { computeLedger } from '../src/server/stats/queries';
import { AdminAuth, closeGame, closeRoom, deleteGames, listAdminGames } from '../src/server/admin';
import { botTurn, runAuto } from './helpers';

type DB = ReturnType<typeof openDb>;

function startGame(db: DB, gameId: string, seed = 4) {
  const rec = new SqliteRecorder(db);
  const { state } = createGame({ gameId, seed, now: 1000, mode: 'sandbox', day: 2, seats: [{ heroDefId: 'kip', playerId: 'p1' }] });
  rec.startGame(state, { roomCode: 'ROOMA', seed, playerNames: { p1: 'Ash' } });
  const s = GameSession.start(state);
  s.listener = rec.listener(gameId, () => 5000);
  return s;
}

function finish(s: GameSession) {
  s.dispatch({ type: 'begin-battle' }, 'p1', 1500);
  for (let i = 0; i < 300 && !s.state.result; i++) {
    runAuto(s);
    if (s.state.result) break;
    if (!botTurn(s)) break;
  }
}

function setup() {
  const db = openDb(':memory:');
  const hub = new Hub(db);
  return { db, hub };
}

describe('admin: games', () => {
  it('lists open (in a room or stuck) and closed games', () => {
    const { db, hub } = setup();
    finish(startGame(db, 'done'));
    startGame(db, 'stuck');
    const live = startGame(db, 'live');
    const room = new Room('ROOMA', 'p1', hub);
    room.status = 'playing';
    room.gameId = 'live';
    room.session = live;
    hub.rooms.set('ROOMA', room);

    const { open, closed } = listAdminGames(db, hub);
    expect(open.map((g) => [g.gameId, g.roomCode]).sort()).toEqual([
      ['live', 'ROOMA'],
      ['stuck', null],
    ]);
    expect(closed.map((g) => g.gameId)).toEqual(['done']);
    expect(closed[0].events).toBeGreaterThan(0);
    expect(open.find((g) => g.gameId === 'live')!.party).toEqual([{ heroName: expect.any(String), playerName: 'Ash', connected: false }]);
  });

  it('closing a game records it as abandoned and sends its room to the lobby', () => {
    const { db, hub } = setup();
    const live = startGame(db, 'live');
    const room = new Room('ROOMA', 'p1', hub);
    room.status = 'playing';
    room.gameId = 'live';
    room.session = live;
    hub.rooms.set('ROOMA', room);

    expect(closeGame(db, hub, 'live', 9000)).toEqual({ closed: true });
    const g = db.prepare('SELECT * FROM games WHERE id = ?').get('live') as any;
    expect(g).toMatchObject({ result: 'abandoned', reason: 'closed by admin', ended_at: 9000 });
    expect((db.prepare('SELECT result FROM participants WHERE game_id = ?').get('live') as any).result).toBe('abandoned');
    expect(room.status).toBe('lobby');
    expect(room.session).toBeNull();
    expect(room.gameId).toBeNull();
    // Abandoned games count as neither a win nor a loss.
    const l = computeLedger(db);
    expect(l.overview.finished).toBe(0);
    expect(() => closeGame(db, hub, 'nope')).toThrow(/No game/);
  });

  it('closing a room deletes it', () => {
    const { db, hub } = setup();
    const live = startGame(db, 'live');
    const room = new Room('ROOMA', 'p1', hub);
    room.status = 'playing';
    room.gameId = 'live';
    room.session = live;
    hub.rooms.set('ROOMA', room);
    room.saveNow();

    closeRoom(db, hub, 'ROOMA');
    expect(hub.rooms.has('ROOMA')).toBe(false);
    expect(db.prepare('SELECT 1 FROM rooms WHERE code = ?').get('ROOMA')).toBeUndefined();
    expect((db.prepare('SELECT result FROM games WHERE id = ?').get('live') as any).result).toBe('abandoned');
  });

  it('deleting games removes them and their stats from the Ledger, keeping a JSON copy', () => {
    const { db, hub } = setup();
    finish(startGame(db, 'a', 4));
    finish(startGame(db, 'b', 5));
    startGame(db, 'open');
    expect(computeLedger(db).overview.games).toBe(3);

    expect(() => deleteGames(db, hub, ['open'], null)).toThrow(/Close a game/);
    expect(() => deleteGames(db, hub, [], null)).toThrow(/at least one/);
    expect(() => deleteGames(db, hub, ['zzz'], null)).toThrow(/No game/);

    const trash = fs.mkdtempSync(path.join(os.tmpdir(), 'tmt-trash-'));
    const r = deleteGames(db, hub, ['a', 'a'], trash, 1_700_000_000_000);
    expect(r.deleted).toBe(1);
    expect(r.events).toBeGreaterThan(0);
    for (const t of ['games', 'participants', 'events']) {
      const col = t === 'games' ? 'id' : 'game_id';
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE ${col} = 'a'`).get()).toEqual({ n: 0 });
    }
    const l = computeLedger(db);
    expect(l.overview.games).toBe(2);
    expect(l.games.map((g) => g.id).sort()).toEqual(['b', 'open']);

    const files = fs.readdirSync(trash);
    expect(files).toHaveLength(1);
    const copy = JSON.parse(fs.readFileSync(path.join(trash, files[0]), 'utf8'));
    expect(copy.kind).toBe('toomanytabs-deleted-game');
    expect(copy.game.id).toBe('a');
    expect(copy.events.length).toBe(r.events);
    fs.rmSync(trash, { recursive: true, force: true });
  });
});

describe('admin: sign-in', () => {
  it('is off without a password', () => {
    const a = new AdminAuth(undefined);
    expect(a.enabled).toBe(false);
    expect(a.login('')).toBeNull();
    expect(new AdminAuth('   ').enabled).toBe(false);
  });

  it('issues tokens that verify, expire and die with a new password', () => {
    const a = new AdminAuth('hunter2');
    expect(a.login('wrong')).toBeNull();
    const t = a.login('hunter2', 1000)!;
    expect(a.verify(t, 2000)).toBe(true);
    expect(a.verify(t, 1000 + 31 * 24 * 3600 * 1000)).toBe(false);
    const [exp, sig] = t.split('.');
    expect(a.verify(`${Number(exp) + 1}.${sig}`, 2000)).toBe(false);
    expect(a.verify(undefined)).toBe(false);
    expect(new AdminAuth('other').verify(t, 2000)).toBe(false);
  });

  it('pauses after 5 wrong passwords from one address', () => {
    const a = new AdminAuth('pw');
    for (let i = 0; i < 5; i++) {
      expect(a.locked('1.2.3.4', 1000)).toBe(false);
      a.failed('1.2.3.4', 1000);
    }
    expect(a.locked('1.2.3.4', 2000)).toBe(true);
    expect(a.locked('5.6.7.8', 2000)).toBe(false);
    expect(a.locked('1.2.3.4', 1000 + 11 * 60 * 1000)).toBe(false);
  });
});
