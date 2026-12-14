import { HEROES } from '../content';
import { GameSession, SYSTEM, createGame, type GameEvent, type SessionData } from '../engine';
import type { ClientMsg, RoomOptions, RoomView, ServerMsg } from '../shared/protocol';
import type { Transport } from './store';
import { useStore } from './store';

const KEY = 'toomanytabs.local';

interface LocalEventRow {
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

interface Saved {
  claims: Record<string, string>;
  options: RoomOptions;
  session: SessionData | null;
  seed: number | null;
  initial: SessionData['state'] | null;
  events: LocalEventRow[];
}

/**
 * Offline play: the same engine and session as the server, running in the browser.
 * Games are kept in localStorage and can be exported to the server's Ledger later.
 */
export class LocalHost implements Transport {
  private data: Saved;
  private session: GameSession | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private emit: (m: ServerMsg) => void) {
    let saved: Saved | null = null;
    try {
      saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    } catch {
      saved = null;
    }
    this.data = saved ?? { claims: {}, options: { day: 2, foeStepMs: 750 }, session: null, seed: null, initial: null, events: [] };
    if (this.data.session) this.attach(new GameSession(this.data.session));
    queueMicrotask(() => {
      this.emitRoom();
      this.emitGame([]);
      this.schedule();
    });
  }

  private me() {
    return useStore.getState().profile;
  }

  private room(): RoomView {
    const me = this.me();
    return {
      code: 'LOCAL',
      hostId: me.id,
      status: this.session ? 'playing' : 'lobby',
      players: [{ id: me.id, name: me.name || 'You', color: me.color, connected: true, isHost: true }],
      claims: this.data.claims,
      options: this.data.options,
      gameId: this.session?.state.gameId ?? null,
    };
  }

  private emitRoom() {
    this.emit({ t: 'room', room: this.room() });
    this.persist();
  }

  private emitGame(events: GameEvent[]) {
    this.emit({ t: 'game', state: this.session?.state ?? null, meta: this.session?.meta() ?? null, events });
    this.persist();
  }

  private persist() {
    this.data.session = this.session?.data ?? null;
    localStorage.setItem(KEY, JSON.stringify(this.data));
  }

  private attach(s: GameSession) {
    this.session = s;
    s.listener = {
      onApplied: ({ actionId, events }) => {
        for (const e of events) this.data.events.push(row(actionId, e));
        this.last = events;
      },
      onUndone: ({ actionIds, requester, state, labels }) => {
        for (const r of this.data.events) if (actionIds.includes(r.action_id)) r.undone = 1;
        this.data.events.push(
          row(-1, {
            seq: 0,
            ts: Date.now(),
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
      },
    };
  }

  private last: GameEvent[] = [];

  send(m: ClientMsg) {
    const me = this.me().id;
    const err = (message: string) => this.emit({ t: 'error', message });
    switch (m.t) {
      case 'claim':
        if (m.claim) this.data.claims[m.heroDefId] = me;
        else delete this.data.claims[m.heroDefId];
        return this.emitRoom();
      case 'options':
        Object.assign(this.data.options, m.options);
        if (this.session) this.session.data.state.settings.foeStepMs = this.data.options.foeStepMs;
        return this.emitRoom();
      case 'start-game': {
        const order = Object.keys(HEROES);
        const seats = Object.keys(this.data.claims)
          .sort((a, b) => order.indexOf(a) - order.indexOf(b))
          .map((heroDefId) => ({ heroDefId, playerId: me }));
        if (!seats.length) return err('Pick at least one hero.');
        const seed = Math.floor(Math.random() * 2 ** 31);
        let state;
        try {
          ({ state } = createGame({
            gameId: crypto.randomUUID(),
            seed,
            now: Date.now(),
            mode: this.data.options.mode ?? 'sandbox',
            day: this.data.options.day,
            maxDays: this.data.options.maxDays,
            progressGoal: this.data.options.progressGoal,
            seats,
            foeStepMs: this.data.options.foeStepMs,
          }));
        } catch (e) {
          return err((e as Error).message);
        }
        this.data.seed = seed;
        this.data.initial = state;
        this.data.events = [];
        this.attach(GameSession.start(state, state.adventure ? 'the first encounter card was drawn' : undefined));
        this.emitRoom();
        return this.emitGame(state.log);
      }
      case 'back-to-lobby':
        this.clear();
        this.session = null;
        this.emitRoom();
        return this.emitGame([]);
      case 'action': {
        if (!this.session) return;
        const r = this.session.dispatch(m.action, me, Date.now());
        if (!r.ok) return err(r.error);
        this.emitGame(this.last);
        return this.schedule();
      }
      case 'undo': {
        if (!this.session) return;
        const r = this.session.undo(me);
        if (!r.ok) return err(r.error);
        this.clear();
        this.emitGame([]);
        return this.schedule();
      }
      case 'redo': {
        if (!this.session) return;
        const r = this.session.redo(me, Date.now());
        if (!r.ok) return err(r.error);
        this.emitGame(this.last);
        return this.schedule();
      }
      default:
        return;
    }
  }

  private clear() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private schedule() {
    this.clear();
    const s = this.session;
    const next = s?.nextAuto();
    if (!s || !next) return;
    const step = s.state.settings.foeStepMs;
    const delay = next.type === 'foe-begin' ? step + 250 : next.type === 'end-round' ? Math.max(400, step) : step;
    this.timer = setTimeout(() => {
      const a = this.session?.nextAuto();
      if (!a || !this.session) return;
      const r = this.session.dispatch(a, SYSTEM, Date.now());
      if (r.ok) this.emitGame(this.last);
      this.schedule();
    }, delay);
  }

  /** Export the finished (or current) local game for import into the server Ledger. */
  exportGame() {
    if (!this.data.initial || this.data.seed === null) return null;
    const me = this.me();
    return {
      kind: 'toomanytabs-local-game' as const,
      version: 1 as const,
      seed: this.data.seed,
      playerNames: { [me.id]: me.name || 'You' },
      initial: this.data.initial,
      events: this.data.events,
    };
  }

  close() {
    this.clear();
  }
}

function row(actionId: number, e: GameEvent): LocalEventRow {
  return {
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
