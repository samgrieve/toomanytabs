import { randomUUID, randomInt } from 'node:crypto';
import type { WebSocket } from 'ws';
import { HEROES } from '../content';
import { GameSession, SYSTEM, createGame, type Action, type GameEvent, type SessionData } from '../engine';
import { PLAYER_COLORS, ROOM_CODE_ALPHABET, type ClientMsg, type Profile, type RoomOptions, type RoomView, type ServerMsg } from '../shared/protocol';
import type { DB } from './db';
import { SqliteRecorder } from './recorder';
import type { ContentStore } from './content';

interface Conn {
  ws: WebSocket;
  profile: Profile | null;
  room: Room | null;
}

interface PlayerEntry {
  profile: Profile;
  sockets: Set<Conn>;
  joinedAt: number;
}

interface RoomData {
  code: string;
  hostId: string;
  status: 'lobby' | 'playing';
  players: { profile: Profile; joinedAt: number }[];
  claims: Record<string, string>;
  options: RoomOptions;
  gameId: string | null;
  seed: number | null;
  session: SessionData | null;
}

const send = (c: Conn, m: ServerMsg) => {
  if (c.ws.readyState === 1) c.ws.send(JSON.stringify(m));
};

function newCode(taken: (c: string) => boolean): string {
  for (;;) {
    let c = '';
    for (let i = 0; i < 5; i++) c += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
    if (!taken(c)) return c;
  }
}

export class Room {
  players = new Map<string, PlayerEntry>();
  claims: Record<string, string> = {};
  options: RoomOptions = { day: 2, foeStepMs: 750 };
  status: 'lobby' | 'playing' = 'lobby';
  session: GameSession | null = null;
  gameId: string | null = null;
  seed: number | null = null;
  private timer: NodeJS.Timeout | null = null;
  private saveTimer: NodeJS.Timeout | null = null;

  constructor(
    public code: string,
    public hostId: string,
    private hub: Hub,
  ) {}

  // ---------------- views ----------------
  view(): RoomView {
    return {
      code: this.code,
      hostId: this.hostId,
      status: this.status,
      players: [...this.players.values()]
        .sort((a, b) => a.joinedAt - b.joinedAt)
        .map((p) => ({
          id: p.profile.id,
          name: p.profile.name,
          color: p.profile.color,
          connected: p.sockets.size > 0,
          isHost: p.profile.id === this.hostId,
        })),
      claims: this.claims,
      options: this.options,
      gameId: this.gameId,
    };
  }

  broadcast(m: ServerMsg, except?: Conn) {
    for (const p of this.players.values()) for (const c of p.sockets) if (c !== except) send(c, m);
  }

  broadcastRoom() {
    this.broadcast({ t: 'room', room: this.view() });
    this.save();
  }

  gameMsg(events: GameEvent[] = []): ServerMsg {
    return { t: 'game', state: this.session?.state ?? null, meta: this.session?.meta() ?? null, events };
  }

  broadcastGame(events: GameEvent[] = []) {
    this.broadcast(this.gameMsg(events));
    this.save();
  }

  // ---------------- membership ----------------
  join(c: Conn) {
    const prof = c.profile!;
    let p = this.players.get(prof.id);
    if (!p) {
      p = { profile: prof, sockets: new Set(), joinedAt: Date.now() };
      this.players.set(prof.id, p);
    }
    p.profile = prof;
    p.sockets.add(c);
    c.room = this;
    this.broadcastRoom();
    send(c, this.gameMsg());
  }

  leave(c: Conn, explicit: boolean) {
    const id = c.profile?.id;
    if (!id) return;
    const p = this.players.get(id);
    p?.sockets.delete(c);
    c.room = null;
    if (explicit && p && p.sockets.size === 0 && this.status === 'lobby') {
      this.players.delete(id);
      for (const [hero, pid] of Object.entries(this.claims)) if (pid === id) delete this.claims[hero];
      if (this.hostId === id) this.hostId = [...this.players.keys()][0] ?? id;
    }
    this.broadcastRoom();
  }

  isConnected(playerId: string) {
    return (this.players.get(playerId)?.sockets.size ?? 0) > 0;
  }

  // ---------------- messages ----------------
  handle(c: Conn, m: ClientMsg) {
    const me = c.profile!.id;
    switch (m.t) {
      case 'claim': {
        if (this.status !== 'lobby') return this.err(c, 'The game has already started.');
        if (!HEROES[m.heroDefId]) return this.err(c, 'Unknown hero.');
        const owner = this.claims[m.heroDefId];
        if (m.claim) {
          if (owner && owner !== me && this.isConnected(owner)) return this.err(c, 'Someone else has that hero.');
          this.claims[m.heroDefId] = me;
        } else if (owner === me) delete this.claims[m.heroDefId];
        return this.broadcastRoom();
      }
      case 'options': {
        if (me !== this.hostId) return this.err(c, 'Only the host can change options.');
        if (m.options.day !== undefined) this.options.day = Math.max(1, Math.min(10, Math.round(m.options.day)));
        if (m.options.foeStepMs !== undefined) this.options.foeStepMs = Math.max(0, Math.min(3000, Math.round(m.options.foeStepMs)));
        if (m.options.mode === 'sandbox' || m.options.mode === 'adventure') this.options.mode = m.options.mode;
        if (m.options.maxDays !== undefined) this.options.maxDays = Math.max(1, Math.min(30, Math.round(m.options.maxDays)));
        if (m.options.progressGoal !== undefined) this.options.progressGoal = Math.max(1, Math.min(99, Math.round(m.options.progressGoal)));
        if (this.session) this.session.data.state.settings.foeStepMs = this.options.foeStepMs;
        return this.broadcastRoom();
      }
      case 'start-game':
        return this.startGame(c);
      case 'back-to-lobby': {
        if (me !== this.hostId && this.session && !this.session.state.result)
          return this.err(c, 'Only the host can abandon a game in progress.');
        this.clearTimer();
        this.status = 'lobby';
        this.session = null;
        this.gameId = null;
        this.broadcastRoom();
        return this.broadcastGame();
      }
      case 'action':
        return this.act(c, m.action);
      case 'undo': {
        if (!this.session) return;
        const meta = this.session.meta();
        const force = !!meta.undoBy && !this.isConnected(meta.undoBy);
        const r = this.session.undo(me, { force });
        if (!r.ok) return this.err(c, r.error);
        this.clearTimer();
        this.broadcastGame();
        return this.schedule();
      }
      case 'redo': {
        if (!this.session) return;
        const r = this.session.redo(me, Date.now());
        if (!r.ok) return this.err(c, r.error);
        this.broadcastGame(this.lastEvents);
        return this.schedule();
      }
      case 'presence':
        return this.broadcast({ t: 'presence', playerId: me, hover: m.hover }, c);
      default:
        return;
    }
  }

  private lastEvents: GameEvent[] = [];

  private err(c: Conn, message: string) {
    send(c, { t: 'error', message });
  }

  private startGame(c: Conn) {
    const me = c.profile!.id;
    if (me !== this.hostId) return this.err(c, 'Only the host can start the game.');
    for (const id of Object.keys(this.claims)) if (!HEROES[id]) delete this.claims[id];
    const seats = Object.entries(this.claims)
      .filter(([, pid]) => this.players.has(pid))
      .map(([heroDefId, playerId]) => ({ heroDefId, playerId }));
    if (!seats.length) return this.err(c, 'Claim at least one hero first.');
    const order = Object.keys(HEROES);
    seats.sort((a, b) => order.indexOf(a.heroDefId) - order.indexOf(b.heroDefId));
    const gameId = randomUUID();
    const seed = randomInt(2 ** 31);
    const now = Date.now();
    let state;
    try {
      ({ state } = createGame({
        gameId,
        seed,
        now,
        mode: this.options.mode ?? 'sandbox',
        day: this.options.day,
        maxDays: this.options.maxDays,
        progressGoal: this.options.progressGoal,
        seats,
        foeStepMs: this.options.foeStepMs,
      }));
    } catch (e) {
      return this.err(c, (e as Error).message);
    }
    this.gameId = gameId;
    this.seed = seed;
    this.status = 'playing';
    const names = Object.fromEntries([...this.players.values()].map((p) => [p.profile.id, p.profile.name]));
    this.hub.recorder.startGame(state, { roomCode: this.code, seed, playerNames: names });
    this.session = GameSession.start(state, state.adventure ? 'the first encounter card was drawn' : undefined);
    this.attachRecorder();
    this.broadcastRoom();
    this.broadcastGame(state.log);
  }

  attachRecorder() {
    if (!this.session || !this.gameId) return;
    const listener = this.hub.recorder.listener(this.gameId, () => Date.now());
    this.session.listener = {
      onApplied: (e) => {
        this.lastEvents = e.events;
        listener.onApplied?.(e);
      },
      onUndone: (e) => listener.onUndone?.(e),
    };
  }

  private act(c: Conn, action: Action) {
    if (!this.session) return this.err(c, 'No game in progress.');
    const r = this.session.dispatch(action, c.profile!.id, Date.now());
    if (!r.ok) return this.err(c, r.error);
    this.broadcastGame(this.lastEvents);
    this.schedule();
  }

  /** Admin closed or deleted this room's game: back to the lobby, with a notice. */
  endGameByAdmin(message: string) {
    this.clearTimer();
    this.status = 'lobby';
    this.session = null;
    this.gameId = null;
    this.broadcast({ t: 'toast', message });
    this.broadcastRoom();
    this.broadcastGame();
  }

  /** Stop timers and drop every connection (the room is being deleted). */
  dispose(message: string) {
    this.clearTimer();
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    for (const p of this.players.values())
      for (const c of p.sockets) {
        send(c, { t: 'toast', message });
        send(c, { t: 'room', room: null });
        send(c, { t: 'game', state: null, meta: null, events: [] });
        c.room = null;
      }
    this.players.clear();
  }

  // ---------------- automatic foe steps ----------------
  clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  schedule() {
    this.clearTimer();
    const s = this.session;
    if (!s) return;
    const next = s.nextAuto();
    if (!next) return;
    const step = s.state.settings.foeStepMs;
    const delay = next.type === 'foe-begin' ? step + 250 : next.type === 'end-round' ? Math.max(400, step) : step;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.session) return;
      const a = this.session.nextAuto();
      if (!a) return;
      const r = this.session.dispatch(a, SYSTEM, Date.now());
      if (!r.ok) {
        console.error(`[room ${this.code}] auto step failed:`, r.error);
        return;
      }
      this.broadcastGame(this.lastEvents);
      this.schedule();
    }, delay);
  }

  // ---------------- persistence ----------------
  toData(): RoomData {
    return {
      code: this.code,
      hostId: this.hostId,
      status: this.status,
      players: [...this.players.values()].map((p) => ({ profile: p.profile, joinedAt: p.joinedAt })),
      claims: this.claims,
      options: this.options,
      gameId: this.gameId,
      seed: this.seed,
      session: this.session?.data ?? null,
    };
  }

  save() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveNow();
    }, 150);
  }

  saveNow() {
    this.hub.db
      .prepare(
        'INSERT INTO rooms(code, host_id, data, updated_at) VALUES(?, ?, ?, ?) ON CONFLICT(code) DO UPDATE SET host_id = excluded.host_id, data = excluded.data, updated_at = excluded.updated_at',
      )
      .run(this.code, this.hostId, JSON.stringify(this.toData()), Date.now());
  }

  static fromData(d: RoomData, hub: Hub): Room {
    const r = new Room(d.code, d.hostId, hub);
    for (const p of d.players) r.players.set(p.profile.id, { profile: p.profile, sockets: new Set(), joinedAt: p.joinedAt });
    r.claims = d.claims;
    r.options = d.options;
    r.status = d.status;
    r.gameId = d.gameId;
    r.seed = d.seed;
    if (d.session) {
      r.session = new GameSession(d.session);
      r.attachRecorder();
    }
    return r;
  }
}

export class Hub {
  rooms = new Map<string, Room>();
  recorder: SqliteRecorder;
  private conns = new Set<Conn>();

  constructor(
    public db: DB,
    private content?: ContentStore,
  ) {
    content?.subscribe(() => {
      const m = this.contentMsg();
      for (const c of this.conns) send(c, m);
    });
    this.recorder = new SqliteRecorder(db);
    const cutoff = Date.now() - 60 * 24 * 3600 * 1000;
    const rows = db.prepare('SELECT data FROM rooms WHERE updated_at > ?').all(cutoff) as { data: string }[];
    for (const row of rows) {
      try {
        const room = Room.fromData(JSON.parse(row.data), this);
        this.rooms.set(room.code, room);
        room.schedule();
      } catch (err) {
        console.error('Could not restore room', err);
      }
    }
    if (rows.length) console.log(`Restored ${this.rooms.size} room(s) from the database.`);
  }

  connection(ws: WebSocket) {
    const c: Conn = { ws, profile: null, room: null };
    this.conns.add(c);
    send(c, this.contentMsg());
    ws.on('message', (raw) => {
      let m: ClientMsg;
      try {
        m = JSON.parse(String(raw));
      } catch {
        return;
      }
      try {
        this.handle(c, m);
      } catch (err) {
        console.error(err);
        send(c, { t: 'error', message: 'Server error: ' + (err as Error).message });
      }
    });
    ws.on('close', () => {
      this.conns.delete(c);
      c.room?.leave(c, false);
    });
  }

  private contentMsg(): ServerMsg {
    return { t: 'content', ...(this.content?.playable() ?? { heroes: [], foes: [], encounters: [], loot: [] }) };
  }

  private handle(c: Conn, m: ClientMsg) {
    if (m.t === 'hello') {
      c.profile = this.upsertProfile(m.profile);
      send(c, { t: 'welcome', profile: c.profile });
      return;
    }
    if (!c.profile) return send(c, { t: 'error', message: 'Say hello first.' });
    switch (m.t) {
      case 'link-profile': {
        const row = this.db.prepare('SELECT id, name, color, code FROM profiles WHERE code = ?').get(m.code.trim().toUpperCase()) as
          | Profile
          | undefined;
        if (!row) return send(c, { t: 'error', message: 'No profile with that code.' });
        c.room?.leave(c, false);
        c.profile = row;
        send(c, { t: 'welcome', profile: row });
        return;
      }
      case 'create-room': {
        c.room?.leave(c, true);
        const code = newCode((x) => this.rooms.has(x));
        const room = new Room(code, c.profile.id, this);
        this.rooms.set(code, room);
        room.join(c);
        return;
      }
      case 'join-room': {
        const room = this.rooms.get(m.code.trim().toUpperCase());
        if (!room) return send(c, { t: 'error', message: `No room called ${m.code}.` });
        if (c.room && c.room !== room) c.room.leave(c, true);
        room.join(c);
        return;
      }
      case 'leave-room':
        c.room?.leave(c, true);
        send(c, { t: 'room', room: null });
        return;
      default:
        if (!c.room) return send(c, { t: 'error', message: 'Join a room first.' });
        c.room.handle(c, m);
    }
  }

  upsertProfile(p: Profile): Profile {
    const name = String(p.name || 'Adventurer').slice(0, 24).trim() || 'Adventurer';
    const color = PLAYER_COLORS.includes(p.color) ? p.color : PLAYER_COLORS[0];
    const id = /^[\w-]{6,64}$/.test(p.id) ? p.id : randomUUID();
    const now = Date.now();
    const existing = this.db.prepare('SELECT code FROM profiles WHERE id = ?').get(id) as { code: string } | undefined;
    let code = existing?.code;
    if (!code) {
      code = newCode((x) => !!this.db.prepare('SELECT 1 FROM profiles WHERE code = ?').get(x)) + String(randomInt(10));
      this.db.prepare('INSERT INTO profiles(id, name, color, code, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?)').run(id, name, color, code, now, now);
    } else {
      this.db.prepare('UPDATE profiles SET name = ?, color = ?, updated_at = ? WHERE id = ?').run(name, color, now, id);
    }
    // Keep names fresh in any room this player is in.
    for (const room of this.rooms.values()) {
      const entry = room.players.get(id);
      if (entry) {
        entry.profile = { id, name, color, code };
        room.broadcastRoom();
      }
    }
    return { id, name, color, code };
  }

  deleteRoom(code: string, message: string) {
    const room = this.rooms.get(code);
    if (!room) return false;
    room.dispose(message);
    this.rooms.delete(code);
    this.db.prepare('DELETE FROM rooms WHERE code = ?').run(code);
    return true;
  }

  /** Persist everything (used on shutdown). */
  flush() {
    for (const r of this.rooms.values()) r.saveNow();
  }
}
