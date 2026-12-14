import { describeAction } from './describe';
import { RuleError } from './helpers';
import { apply, nextAutoAction } from './rules';
import { SYSTEM, type Action, type GameEvent, type GameState, type HeroUnit, type PlayerId } from './types';

export interface UndoEntry {
  actionId: number;
  action: Action;
  actor: PlayerId;
  label: string;
  before: GameState;
}

export interface RedoEntry {
  action: Action;
  actor: PlayerId;
  label: string;
}

export interface SessionData {
  state: GameState;
  undo: UndoEntry[];
  redo: RedoEntry[];
  lock: { reason: string; at: number } | null;
  nextActionId: number;
}

export interface UndoMeta {
  canUndo: boolean;
  undoLabel: string | null;
  undoBy: PlayerId | null;
  canRedo: boolean;
  redoLabel: string | null;
  lockReason: string | null;
}

/** Hooks for recording (stats) — the server writes to SQLite, local play keeps an array. */
export interface SessionListener {
  onApplied?(e: { actionId: number; action: Action; actor: PlayerId; events: GameEvent[]; irreversible: boolean; state: GameState }): void;
  onUndone?(e: { actionIds: number[]; requester: PlayerId; state: GameState; labels: string[] }): void;
}

export type DispatchResult = { ok: true; actionId: number } | { ok: false; error: string };

/**
 * Wraps the pure engine with history: free undo/redo back to the last
 * irreversible step (a roll or a reveal), then a hard lock.
 */
export class GameSession {
  data: SessionData;
  constructor(
    data: SessionData,
    public listener: SessionListener = {},
  ) {
    this.data = migrateSession(data);
  }

  static start(state: GameState, lockReason = 'the battle was set up'): GameSession {
    return new GameSession({ state, undo: [], redo: [], lock: { reason: lockReason, at: state.createdAt }, nextActionId: 1 });
  }

  get state() {
    return this.data.state;
  }

  dispatch(action: Action, actor: PlayerId, now: number, opts: { fromRedo?: boolean } = {}): DispatchResult {
    let res;
    try {
      res = apply(this.data.state, action, { playerId: actor }, now);
    } catch (err) {
      if (err instanceof RuleError) return { ok: false, error: err.message };
      throw err;
    }
    const actionId = this.data.nextActionId++;
    const label = describeAction(this.data.state, action);
    if (res.irreversible) {
      this.data.undo = [];
      this.data.lock = { reason: res.lockReason ?? 'something was revealed', at: now };
    } else {
      this.data.undo.push({ actionId, action, actor, label, before: this.data.state });
    }
    if (!opts.fromRedo) this.data.redo = [];
    this.data.state = res.state;
    this.listener.onApplied?.({ actionId, action, actor, events: res.events, irreversible: res.irreversible, state: res.state });
    return { ok: true, actionId };
  }

  /** Entries an undo by `requester` would rewind: trailing system steps plus the last player action. */
  private undoSlice(): UndoEntry[] | null {
    const u = this.data.undo;
    let i = u.length - 1;
    while (i >= 0 && u[i].actor === SYSTEM) i--;
    if (i < 0) return null;
    return u.slice(i);
  }

  undo(requester: PlayerId, opts: { force?: boolean } = {}): DispatchResult {
    const slice = this.undoSlice();
    if (!slice) return { ok: false, error: this.data.lock ? `Locked: ${this.data.lock.reason}.` : 'Nothing to undo.' };
    const target = slice[0];
    if (target.actor !== requester && !opts.force)
      return { ok: false, error: `Only the player who did "${target.label}" can undo it.` };
    this.data.undo.splice(this.data.undo.length - slice.length);
    this.data.state = target.before;
    // Only the player's own action goes on the redo stack; system steps re-run on their own.
    this.data.redo.push({ action: target.action, actor: target.actor, label: target.label });
    this.listener.onUndone?.({
      actionIds: slice.map((x) => x.actionId),
      requester,
      state: this.data.state,
      labels: slice.map((x) => x.label),
    });
    return { ok: true, actionId: target.actionId };
  }

  redo(requester: PlayerId, now: number): DispatchResult {
    const r = this.data.redo[this.data.redo.length - 1];
    if (!r) return { ok: false, error: 'Nothing to redo.' };
    if (r.actor !== requester) return { ok: false, error: `Only the player who did "${r.label}" can redo it.` };
    this.data.redo.pop();
    return this.dispatch(r.action, r.actor, now, { fromRedo: true });
  }

  nextAuto(): Action | null {
    return nextAutoAction(this.data.state);
  }

  meta(): UndoMeta {
    const slice = this.undoSlice();
    const r = this.data.redo[this.data.redo.length - 1];
    return {
      canUndo: !!slice,
      undoLabel: slice ? slice[0].label : null,
      undoBy: slice ? slice[0].actor : null,
      canRedo: !!r,
      redoLabel: r?.label ?? null,
      lockReason: this.data.lock?.reason ?? null,
    };
  }
}

/** Saves made before Agility was renamed Dexterity store trained points under `agi`. */
function migrateState(s: GameState): GameState {
  for (const u of Object.values(s.units)) {
    if (u.side !== 'hero') continue;
    if (typeof u.buffHp !== 'number') u.buffHp = 0;
    if (!Array.isArray(u.loot)) u.loot = [];
    if (typeof u.training !== 'number') u.training = 0;
    const t = u.trained as HeroUnit['trained'] & { agi?: number };
    if (t.agi !== undefined) {
      t.dex = (t.dex ?? 0) + t.agi;
      delete t.agi;
    }
  }
  return s;
}

export function migrateSession(d: SessionData): SessionData {
  migrateState(d.state);
  for (const u of d.undo) migrateState(u.before);
  return d;
}
