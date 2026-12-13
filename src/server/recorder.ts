import type { GameEvent, GameState, SessionListener } from '../engine';
import type { DB } from './db';

export interface EventRow {
  game_id: string;
  action_id: number;
  seq: number;
  ts: number;
  type: string;
  day: number;
  battle_no: number;
  round: number;
  turn_no: number;
  actor_player_id: string | null;
  actor_unit_id: string | null;
  data: string;
  undone: number;
}

/**
 * Writes every committed engine event to SQLite. Undone actions are marked
 * `undone = 1` (never deleted) so stats use the final timeline while undo counts
 * remain available.
 */
export class SqliteRecorder {
  private insert;
  private markUndone;
  constructor(private db: DB) {
    this.insert = db.prepare(`INSERT INTO events
      (game_id, action_id, seq, ts, type, day, battle_no, round, turn_no, actor_player_id, actor_unit_id, data, undone)
      VALUES (@game_id, @action_id, @seq, @ts, @type, @day, @battle_no, @round, @turn_no, @actor_player_id, @actor_unit_id, @data, @undone)`);
    this.markUndone = db.prepare('UPDATE events SET undone = 1 WHERE game_id = ? AND action_id = ?');
  }

  /** Called once when a game is created (setup events get action_id 0). */
  startGame(state: GameState, opts: { roomCode: string | null; seed: number; playerNames: Record<string, string>; source?: string }) {
    const db = this.db;
    db.transaction(() => {
      db.prepare(
        `INSERT OR IGNORE INTO games (id, room_code, mode, seed, day, party_size, started_at, content, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        state.gameId,
        opts.roomCode,
        state.mode,
        opts.seed,
        state.day,
        state.party.length,
        state.createdAt,
        JSON.stringify(state.content),
        opts.source ?? 'online',
      );
      const ins = db.prepare(
        `INSERT OR IGNORE INTO participants (game_id, hero_unit_id, hero_id, hero_name, hero_version, hero_hash, player_id, player_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const seat of state.seats) {
        const unit = state.units[seat.heroId];
        const stamp = state.content.find((c) => c.kind === 'hero' && c.id === unit.defId)!;
        ins.run(state.gameId, seat.heroId, unit.defId, unit.name, stamp.version, stamp.hash, seat.playerId, opts.playerNames[seat.playerId] ?? seat.playerId);
      }
      this.writeEvents(state.gameId, 0, state.log);
    })();
  }

  writeEvents(gameId: string, actionId: number, events: GameEvent[]) {
    for (const e of events) this.insert.run(toRow(gameId, actionId, e));
    for (const e of events) if (e.type === 'game_ended') this.finishGame(gameId, e);
  }

  private finishGame(gameId: string, e: GameEvent) {
    const result = e.data.result as string;
    const rounds = this.db
      .prepare("SELECT MAX(round) AS r FROM events WHERE game_id = ? AND undone = 0")
      .get(gameId) as { r: number | null };
    this.db
      .prepare('UPDATE games SET ended_at = ?, result = ?, reason = ?, rounds = ? WHERE id = ?')
      .run(e.ts, result, String(e.data.reason ?? ''), rounds.r ?? 0, gameId);
    this.db.prepare('UPDATE participants SET result = ? WHERE game_id = ?').run(result, gameId);
  }

  listener(gameId: string, now: () => number): SessionListener {
    return {
      onApplied: ({ actionId, events }) => {
        this.db.transaction(() => this.writeEvents(gameId, actionId, events))();
      },
      onUndone: ({ actionIds, requester, state, labels }) => {
        this.db.transaction(() => {
          for (const id of actionIds) this.markUndone.run(gameId, id);
          // A game_ended can only follow an irreversible step, so results never need rewinding.
          this.insert.run(
            toRow(gameId, -1, {
              seq: 0,
              ts: now(),
              type: 'undo',
              day: state.day,
              battleNo: state.battle?.no ?? 0,
              round: state.battle?.round ?? 0,
              turnNo: state.turnNo,
              actorPlayerId: requester,
              actorUnitId: null,
              data: { steps: actionIds.length, labels },
            }),
          );
        })();
      },
    };
  }
}

export function toRow(gameId: string, actionId: number, e: GameEvent): EventRow {
  return {
    game_id: gameId,
    action_id: actionId,
    seq: e.seq,
    ts: e.ts,
    type: e.type,
    day: e.day,
    battle_no: e.battleNo,
    round: e.round,
    turn_no: e.turnNo,
    actor_player_id: e.actorPlayerId,
    actor_unit_id: e.actorUnitId,
    data: JSON.stringify(e.data),
    undone: 0,
  };
}
