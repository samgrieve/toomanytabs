import type { GameState } from '../engine';
import type { DB } from './db';
import { SqliteRecorder, type EventRow } from './recorder';

export interface LocalGameExport {
  kind: 'toomanytabs-local-game';
  version: 1;
  seed: number;
  playerNames: Record<string, string>;
  /** Initial state right after setup (its log holds the setup events). */
  initial: GameState;
  /** Every event recorded during play, with undone flags, in order. */
  events: Omit<EventRow, 'game_id'>[];
}

/** Backfill stats from a game played offline in the browser. Idempotent per game id. */
export function importLocalGame(db: DB, data: LocalGameExport) {
  if (data?.kind !== 'toomanytabs-local-game') throw new Error('Not a local game export.');
  const exists = db.prepare('SELECT 1 FROM games WHERE id = ?').get(data.initial.gameId);
  if (exists) return { imported: false, reason: 'already imported', gameId: data.initial.gameId };
  const rec = new SqliteRecorder(db);
  const ins = db.prepare(`INSERT INTO events
      (game_id, action_id, seq, ts, type, day, battle_no, round, turn_no, actor_player_id, actor_unit_id, data, undone)
      VALUES (@game_id, @action_id, @seq, @ts, @type, @day, @battle_no, @round, @turn_no, @actor_player_id, @actor_unit_id, @data, @undone)`);
  db.transaction(() => {
    rec.startGame(data.initial, { roomCode: null, seed: data.seed, playerNames: data.playerNames, source: 'local' });
    for (const e of data.events) ins.run({ ...e, game_id: data.initial.gameId });
    const end = data.events.filter((e) => e.type === 'game_ended' && !e.undone).at(-1);
    if (end) {
      const d = JSON.parse(end.data);
      const rounds = Math.max(0, ...data.events.filter((e) => !e.undone).map((e) => e.round));
      db.prepare('UPDATE games SET ended_at = ?, result = ?, reason = ?, rounds = ? WHERE id = ?').run(end.ts, d.result, d.reason ?? '', rounds, data.initial.gameId);
      db.prepare('UPDATE participants SET result = ? WHERE game_id = ?').run(d.result, data.initial.gameId);
    }
  })();
  return { imported: true, gameId: data.initial.gameId, events: data.events.length };
}
