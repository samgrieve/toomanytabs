import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DB } from './db';
import type { Hub } from './rooms';
import { readBody } from './stats/api';

/**
 * The admin zone: close games that are still open and delete finished ones
 * (which takes their stats out of the Ledger). Locked by ADMIN_PASSWORD; when
 * that isn't set, every admin route answers "disabled".
 */

const COOKIE = 'tmt_admin';
const SESSION_MS = 30 * 24 * 3600 * 1000;
const MAX_FAILS = 5;
const FAIL_WINDOW_MS = 10 * 60 * 1000;

export interface OpenGame {
  gameId: string;
  /** Room that is playing it right now, or null for a stuck game no room holds any more. */
  roomCode: string | null;
  mode: string;
  day: number;
  startedAt: number;
  lastActivity: number;
  party: { heroName: string; playerName: string; connected: boolean | null }[];
  /** Players in the room (also those who haven't claimed a hero). */
  connected: number;
  inRoom: number;
}

export interface ClosedGame {
  gameId: string;
  roomCode: string | null;
  mode: string;
  day: number;
  startedAt: number;
  endedAt: number | null;
  result: string;
  reason: string;
  rounds: number | null;
  source: string;
  party: { heroName: string; playerName: string }[];
  events: number;
}

interface GameRow {
  id: string;
  room_code: string | null;
  mode: string;
  day: number;
  started_at: number;
  ended_at: number | null;
  result: string | null;
  reason: string | null;
  rounds: number | null;
  source: string;
}

function partyOf(db: DB) {
  const rows = db.prepare('SELECT game_id, hero_name, player_id, player_name FROM participants ORDER BY rowid').all() as {
    game_id: string;
    hero_name: string;
    player_id: string;
    player_name: string;
  }[];
  const by = new Map<string, typeof rows>();
  for (const r of rows) by.set(r.game_id, [...(by.get(r.game_id) ?? []), r]);
  return by;
}

export function listAdminGames(db: DB, hub: Hub): { open: OpenGame[]; closed: ClosedGame[] } {
  const games = db.prepare('SELECT * FROM games ORDER BY started_at DESC').all() as GameRow[];
  const parties = partyOf(db);
  const lastTs = new Map(
    (db.prepare('SELECT game_id, MAX(ts) AS ts, COUNT(*) AS n FROM events GROUP BY game_id').all() as { game_id: string; ts: number; n: number }[]).map(
      (r) => [r.game_id, r],
    ),
  );
  const roomOf = new Map<string, string>();
  for (const room of hub.rooms.values()) if (room.gameId) roomOf.set(room.gameId, room.code);

  const open: OpenGame[] = [];
  const closed: ClosedGame[] = [];
  for (const g of games) {
    const party = parties.get(g.id) ?? [];
    if (g.ended_at === null) {
      const code = roomOf.get(g.id) ?? null;
      const room = code ? hub.rooms.get(code) : undefined;
      open.push({
        gameId: g.id,
        roomCode: code,
        mode: g.mode,
        day: room?.session?.state.day ?? g.day,
        startedAt: g.started_at,
        lastActivity: lastTs.get(g.id)?.ts ?? g.started_at,
        party: party.map((p) => ({ heroName: p.hero_name, playerName: p.player_name, connected: room ? room.isConnected(p.player_id) : null })),
        connected: room ? [...room.players.keys()].filter((id) => room.isConnected(id)).length : 0,
        inRoom: room?.players.size ?? 0,
      });
    } else {
      closed.push({
        gameId: g.id,
        roomCode: g.room_code,
        mode: g.mode,
        day: g.day,
        startedAt: g.started_at,
        endedAt: g.ended_at,
        result: g.result ?? 'abandoned',
        reason: g.reason ?? '',
        rounds: g.rounds,
        source: g.source,
        party: party.map((p) => ({ heroName: p.hero_name, playerName: p.player_name })),
        events: lastTs.get(g.id)?.n ?? 0,
      });
    }
  }
  return { open, closed };
}

/** Ends an open game as abandoned (neither a win nor a loss). Any room playing it goes back to its lobby. */
export function closeGame(db: DB, hub: Hub, gameId: string, now = Date.now()) {
  const g = db.prepare('SELECT ended_at FROM games WHERE id = ?').get(gameId) as { ended_at: number | null } | undefined;
  if (!g) throw new AdminError('No game with that id.', 404);
  for (const room of hub.rooms.values()) if (room.gameId === gameId) room.endGameByAdmin('An admin closed this game.');
  if (g.ended_at !== null) return { closed: false };
  db.transaction(() => {
    const rounds = db.prepare('SELECT MAX(round) AS r FROM events WHERE game_id = ? AND undone = 0').get(gameId) as { r: number | null };
    db.prepare("UPDATE games SET ended_at = ?, result = 'abandoned', reason = 'closed by admin', rounds = ? WHERE id = ?").run(now, rounds.r ?? 0, gameId);
    db.prepare("UPDATE participants SET result = 'abandoned' WHERE game_id = ?").run(gameId);
  })();
  return { closed: true };
}

/** Closes the room's game (if any), disconnects its players from it and deletes the room. */
export function closeRoom(db: DB, hub: Hub, code: string, now = Date.now()) {
  const room = hub.rooms.get(code);
  if (!room) throw new AdminError('No room with that code.', 404);
  if (room.gameId) closeGame(db, hub, room.gameId, now);
  hub.deleteRoom(code, 'An admin closed this room.');
  return { closed: true };
}

/**
 * Deletes finished games with their participants and events, so they leave the
 * Ledger. A JSON copy of each is written to `trashDir` first (when given).
 */
export function deleteGames(db: DB, hub: Hub, ids: string[], trashDir: string | null, now = Date.now()) {
  const unique = [...new Set(ids)];
  if (!unique.length) throw new AdminError('Pick at least one game.');
  const rows = unique.map((id) => db.prepare('SELECT * FROM games WHERE id = ?').get(id) as GameRow | undefined);
  const missing = unique.filter((_, i) => !rows[i]);
  if (missing.length) throw new AdminError(`No game with id ${missing[0]}.`, 404);
  const open = rows.filter((r) => r!.ended_at === null);
  if (open.length) throw new AdminError('Close a game before deleting it.');

  if (trashDir) {
    fs.mkdirSync(trashDir, { recursive: true });
    const stamp = new Date(now).toISOString().replace(/[:.]/g, '-');
    for (const id of unique) {
      const copy = {
        kind: 'toomanytabs-deleted-game',
        version: 1,
        deletedAt: now,
        game: db.prepare('SELECT * FROM games WHERE id = ?').get(id),
        participants: db.prepare('SELECT * FROM participants WHERE game_id = ?').all(id),
        events: db.prepare('SELECT * FROM events WHERE game_id = ? ORDER BY id').all(id),
      };
      fs.writeFileSync(path.join(trashDir, `${stamp}-${id}.json`), JSON.stringify(copy));
    }
  }

  // A room still showing the result screen of a deleted game goes back to its lobby.
  for (const room of hub.rooms.values()) if (room.gameId && unique.includes(room.gameId)) room.endGameByAdmin('An admin deleted this game.');

  let events = 0;
  db.transaction(() => {
    for (const id of unique) {
      events += db.prepare('DELETE FROM events WHERE game_id = ?').run(id).changes;
      db.prepare('DELETE FROM participants WHERE game_id = ?').run(id);
      db.prepare('DELETE FROM games WHERE id = ?').run(id);
    }
  })();
  return { deleted: unique.length, events };
}

export class AdminError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// Sign-in
// ---------------------------------------------------------------------------

export class AdminAuth {
  private key: Buffer | null;
  private fails = new Map<string, number[]>();

  constructor(password: string | undefined) {
    const pw = password?.trim();
    // The signing key comes from the password, so changing it signs everyone out.
    this.key = pw ? createHash('sha256').update(`toomanytabs-admin:${pw}`).digest() : null;
  }

  get enabled() {
    return this.key !== null;
  }

  /** Returns a cookie value, or null if the password is wrong. */
  login(password: string, now = Date.now()): string | null {
    if (!this.key) return null;
    const given = createHash('sha256').update(`toomanytabs-admin:${String(password).trim()}`).digest();
    if (!timingSafeEqual(given, this.key)) return null;
    return this.token(now + SESSION_MS);
  }

  private token(expires: number) {
    const sig = createHmac('sha256', this.key!).update(String(expires)).digest('base64url');
    return `${expires}.${sig}`;
  }

  verify(token: string | undefined, now = Date.now()): boolean {
    if (!this.key || !token) return false;
    const [exp, sig] = token.split('.');
    const expires = Number(exp);
    if (!Number.isFinite(expires) || expires < now || !sig) return false;
    const want = Buffer.from(this.token(expires));
    const got = Buffer.from(token);
    return want.length === got.length && timingSafeEqual(want, got);
  }

  /** True when this address has failed too often lately. */
  locked(ip: string, now = Date.now()) {
    const list = (this.fails.get(ip) ?? []).filter((t) => now - t < FAIL_WINDOW_MS);
    this.fails.set(ip, list);
    return list.length >= MAX_FAILS;
  }

  failed(ip: string, now = Date.now()) {
    this.fails.set(ip, [...(this.fails.get(ip) ?? []), now]);
  }

  isAdmin(req: IncomingMessage) {
    return this.verify(readCookie(req, COOKIE));
  }
}

function readCookie(req: IncomingMessage, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}

function cookie(value: string, maxAgeS: number) {
  return `${COOKIE}=${encodeURIComponent(value)}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${maxAgeS}`;
}

const json = (res: ServerResponse, value: unknown, status = 200, headers: Record<string, string> = {}) => {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers }).end(JSON.stringify(value));
  return true;
};

/** Handles /api/admin/* routes. Returns false for anything else. */
export async function handleAdmin(
  auth: AdminAuth,
  db: DB,
  hub: Hub,
  trashDir: string | null,
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
): Promise<boolean> {
  if (!url.pathname.startsWith('/api/admin/')) return false;
  const route = url.pathname.slice('/api/admin'.length);
  const signedIn = auth.isAdmin(req);

  if (route === '/status' && req.method === 'GET') return json(res, { enabled: auth.enabled, signedIn });
  if (!auth.enabled) return json(res, { error: 'The admin zone is switched off. Set ADMIN_PASSWORD on the server to turn it on.' }, 403);

  if (route === '/login' && req.method === 'POST') {
    const ip = req.socket.remoteAddress ?? '?';
    if (auth.locked(ip)) return json(res, { error: 'Too many wrong passwords. Try again in a few minutes.' }, 429);
    let password = '';
    try {
      password = String(JSON.parse(await readBody(req, 10_000))?.password ?? '');
    } catch {
      /* treated as wrong */
    }
    const token = auth.login(password);
    if (!token) {
      auth.failed(ip);
      return json(res, { error: 'Wrong password.' }, 401);
    }
    return json(res, { ok: true }, 200, { 'set-cookie': cookie(token, SESSION_MS / 1000) });
  }
  if (route === '/logout' && req.method === 'POST') return json(res, { ok: true }, 200, { 'set-cookie': cookie('', 0) });

  if (!signedIn) return json(res, { error: 'Sign in first.' }, 401);

  try {
    if (route === '/games' && req.method === 'GET') return json(res, listAdminGames(db, hub));
    const close = route.match(/^\/games\/([\w-]+)\/close$/);
    if (close && req.method === 'POST') return json(res, closeGame(db, hub, close[1]));
    const room = route.match(/^\/rooms\/([A-Z0-9]+)\/close$/);
    if (room && req.method === 'POST') return json(res, closeRoom(db, hub, room[1]));
    if (route === '/games/delete' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req, 1_000_000)) as { ids?: unknown };
      const ids = Array.isArray(body?.ids) ? body.ids.map(String) : [];
      return json(res, deleteGames(db, hub, ids, trashDir));
    }
  } catch (err) {
    if (err instanceof AdminError) return json(res, { error: err.message }, err.status);
    throw err;
  }
  return json(res, { error: 'not found' }, 404);
}
