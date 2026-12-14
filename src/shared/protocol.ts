import type { Action, GameEvent, GameState, Pos, UndoMeta } from '../engine';
import type { EncounterDef, FoeDef, HeroDef, LootDef } from '../content/schema';

export interface Profile {
  id: string;
  name: string;
  color: string;
  /** Short code to link this profile on another device. */
  code?: string;
}

export interface RoomPlayer {
  id: string;
  name: string;
  color: string;
  connected: boolean;
  isHost: boolean;
}

export interface RoomOptions {
  /** Sandbox: one battle on this day. Adventure: the day cycle from day 1. */
  mode?: 'sandbox' | 'adventure';
  day: number;
  foeStepMs: number;
  /** Adventure: how many days the party has. */
  maxDays?: number;
  /** Adventure: progress needed to finish the campaign. */
  progressGoal?: number;
}

export interface RoomView {
  code: string;
  hostId: string;
  status: 'lobby' | 'playing';
  players: RoomPlayer[];
  /** heroDefId → playerId */
  claims: Record<string, string>;
  options: RoomOptions;
  gameId: string | null;
}

export type PresenceHover = { kind: 'cell'; pos: Pos } | { kind: 'unit'; unitId: string } | { kind: 'die'; index: number };

export type ClientMsg =
  | { t: 'hello'; profile: Profile }
  | { t: 'link-profile'; code: string }
  | { t: 'create-room' }
  | { t: 'join-room'; code: string }
  | { t: 'leave-room' }
  | { t: 'claim'; heroDefId: string; claim: boolean }
  | { t: 'options'; options: Partial<RoomOptions> }
  | { t: 'start-game' }
  | { t: 'back-to-lobby' }
  | { t: 'action'; action: Action }
  | { t: 'undo' }
  | { t: 'redo' }
  | { t: 'presence'; hover: PresenceHover | null };

export type ServerMsg =
  | { t: 'welcome'; profile: Profile }
  | { t: 'room'; room: RoomView | null }
  | { t: 'game'; state: GameState | null; meta: UndoMeta | null; events: GameEvent[] }
  | { t: 'presence'; playerId: string; hover: PresenceHover | null }
  | { t: 'error'; message: string }
  | { t: 'toast'; message: string }
  /** Playable Workshop content. Sent on connect and whenever it changes. */
  | { t: 'content'; heroes: HeroDef[]; foes: FoeDef[]; encounters?: EncounterDef[]; loot?: LootDef[] };

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export const PLAYER_COLORS = ['#e8a33d', '#5fb3d9', '#7fcf7a', '#d96c8a', '#a78bfa', '#f07c4f', '#4fd1c5', '#e5d36a'];
