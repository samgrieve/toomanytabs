import { create } from 'zustand';
import type { Action, GameEvent, GameState, UndoMeta } from '../engine';
import type { ClientMsg, PresenceHover, Profile, RoomView, ServerMsg } from '../shared/protocol';
import { PLAYER_COLORS } from '../shared/protocol';
import { registerDefs, setCustomContent, type CustomContent } from '../content';

const CONTENT_KEY = 'toomanytabs.content';

/** Load Workshop content into the registry, keeping the current game's own snapshot on top. */
function applyContent(custom: CustomContent, game: GameState | null) {
  setCustomContent(custom);
  registerDefs(game?.defs);
}

// Offline play uses the last content this browser saw.
try {
  const cached = localStorage.getItem(CONTENT_KEY);
  if (cached) setCustomContent(JSON.parse(cached));
} catch {
  /* ignore */
}

export type Route =
  | { page: 'home' }
  | { page: 'room'; code: string }
  | { page: 'local' }
  | { page: 'ledger'; tab?: string; gameId?: string }
  | { page: 'admin' }
  | { page: 'workshop'; kind?: 'hero' | 'foe' | 'encounter' | 'loot'; id?: string };

export type Pending =
  | null
  | { kind: 'face'; rolledIndex: number; target: 'any-hero' | 'any-foe' }
  | { kind: 'fallback'; skillId: string; target: 'any-hero' | 'any-foe' }
  | { kind: 'locked'; index: number; target: 'any-hero' | 'any-foe' }
  | { kind: 'tweak-move'; unitId: string };

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'error';
}

export interface Transport {
  send(msg: ClientMsg): void;
  close(): void;
}

interface Store {
  conn: 'connecting' | 'online' | 'offline';
  transportKind: 'online' | 'local';
  profile: Profile;
  room: RoomView | null;
  game: GameState | null;
  meta: UndoMeta | null;
  lastEvents: GameEvent[];
  eventBatch: number;
  presence: Record<string, PresenceHover | null>;
  toasts: Toast[];
  route: Route;
  viewHeroId: string | null;
  selectedUnit: string | null;
  pending: Pending;
  tweak: boolean;
  logDetail: boolean;
  /** Bumps whenever the content registry changes. */
  contentRev: number;
  transport: Transport | null;

  send(msg: ClientMsg): void;
  act(action: Action): void;
  toast(text: string, kind?: Toast['kind']): void;
  receive(msg: ServerMsg): void;
  set(p: Partial<Store>): void;
}

const PROFILE_KEY = 'toomanytabs.profile';

function loadProfile(): Profile {
  try {
    // Profiles saved before the rename live under the old key.
    const raw = localStorage.getItem(PROFILE_KEY) ?? localStorage.getItem('rollbound.profile');
    if (raw) {
      const p = JSON.parse(raw) as Profile;
      if (p.id && p.name) return p;
    }
  } catch {
    /* ignore */
  }
  const id = 'p-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const p = { id, name: '', color: PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)] };
  return p;
}

export function saveProfile(p: Profile) {
  localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
}

let toastId = 0;

export const useStore = create<Store>((set, get) => ({
  conn: 'connecting',
  transportKind: 'online',
  profile: loadProfile(),
  room: null,
  game: null,
  meta: null,
  lastEvents: [],
  eventBatch: 0,
  presence: {},
  toasts: [],
  route: { page: 'home' },
  viewHeroId: null,
  selectedUnit: null,
  pending: null,
  tweak: false,
  logDetail: false,
  contentRev: 0,
  transport: null,

  send(msg) {
    get().transport?.send(msg);
  },
  act(action) {
    get().send({ t: 'action', action });
  },
  toast(text, kind = 'info') {
    const id = ++toastId;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, kind }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === 'error' ? 4200 : 3000);
  },
  set(p) {
    set(p);
  },
  receive(msg) {
    switch (msg.t) {
      case 'welcome': {
        saveProfile({ id: msg.profile.id, name: msg.profile.name, color: msg.profile.color });
        set({ profile: msg.profile });
        return;
      }
      case 'room':
        set({ room: msg.room });
        // The room was closed under us (e.g. by an admin): head home.
        if (!msg.room && get().route.page === 'room') location.hash = '#/';
        return;
      case 'content': {
        const custom = { heroes: msg.heroes, foes: msg.foes, encounters: msg.encounters ?? [], loot: msg.loot ?? [] };
        applyContent(custom, get().game);
        try {
          localStorage.setItem(CONTENT_KEY, JSON.stringify(custom));
        } catch {
          /* storage full: offline play falls back to the built-ins */
        }
        set({ contentRev: get().contentRev + 1 });
        return;
      }
      case 'game': {
        const prev = get().game;
        if (msg.state?.defs && msg.state.gameId !== prev?.gameId) registerDefs(msg.state.defs);
        const patch: Partial<Store> = {
          game: msg.state,
          meta: msg.meta,
          lastEvents: msg.events,
          eventBatch: get().eventBatch + 1,
        };
        // Clear stale UI modes when the turn changes.
        const prevTurn = prev?.battle?.heroTurn?.unitId ?? prev?.battle?.foeTurn?.unitId;
        const nextTurn = msg.state?.battle?.heroTurn?.unitId ?? msg.state?.battle?.foeTurn?.unitId;
        if (prevTurn !== nextTurn || !msg.state) patch.pending = null;
        if (!msg.state) {
          patch.viewHeroId = null;
          patch.selectedUnit = null;
          patch.tweak = false;
        }
        set(patch);
        return;
      }
      case 'presence':
        set((s) => ({ presence: { ...s.presence, [msg.playerId]: msg.hover } }));
        return;
      case 'error':
        get().toast(msg.message, 'error');
        return;
      case 'toast':
        get().toast(msg.message);
        return;
    }
  },
}));

export const myId = () => useStore.getState().profile.id;
