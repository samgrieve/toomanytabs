import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

export type DB = Database.Database;

const MIGRATIONS: string[] = [
  `
  CREATE TABLE profiles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    color TEXT NOT NULL,
    code TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE rooms (
    code TEXT PRIMARY KEY,
    host_id TEXT NOT NULL,
    data TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE games (
    id TEXT PRIMARY KEY,
    room_code TEXT,
    mode TEXT NOT NULL,
    seed INTEGER NOT NULL,
    day INTEGER NOT NULL,
    party_size INTEGER NOT NULL,
    started_at INTEGER NOT NULL,
    ended_at INTEGER,
    result TEXT,
    reason TEXT,
    rounds INTEGER,
    content TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'online'
  );
  CREATE TABLE participants (
    game_id TEXT NOT NULL,
    hero_unit_id TEXT NOT NULL,
    hero_id TEXT NOT NULL,
    hero_name TEXT NOT NULL,
    hero_version TEXT NOT NULL,
    hero_hash TEXT NOT NULL,
    player_id TEXT NOT NULL,
    player_name TEXT NOT NULL,
    result TEXT,
    PRIMARY KEY (game_id, hero_unit_id)
  );
  CREATE TABLE events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id TEXT NOT NULL,
    action_id INTEGER NOT NULL,
    seq INTEGER NOT NULL,
    ts INTEGER NOT NULL,
    type TEXT NOT NULL,
    day INTEGER NOT NULL,
    battle_no INTEGER NOT NULL,
    round INTEGER NOT NULL,
    turn_no INTEGER NOT NULL,
    actor_player_id TEXT,
    actor_unit_id TEXT,
    data TEXT NOT NULL,
    undone INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX events_game ON events(game_id, action_id);
  CREATE INDEX events_type ON events(type);
  CREATE INDEX participants_player ON participants(player_id);
  `,
  `
  CREATE TABLE content (
    kind TEXT NOT NULL,
    id TEXT NOT NULL,
    status TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    updated_by TEXT NOT NULL,
    PRIMARY KEY (kind, id)
  );
  `,
  `
  CREATE TABLE content_art (
    id TEXT PRIMARY KEY,
    mime TEXT NOT NULL,
    data BLOB NOT NULL,
    created_at INTEGER NOT NULL
  );
  `,
];

export function openDb(file = process.env.TOOMANYTABS_DB ?? path.resolve('data/toomanytabs.db')): DB {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)');
  const row = db.prepare("SELECT value FROM meta WHERE key = 'schema'").get() as { value: string } | undefined;
  let version = row ? Number(row.value) : 0;
  while (version < MIGRATIONS.length) {
    db.transaction(() => {
      db.exec(MIGRATIONS[version]);
      version++;
      db.prepare("INSERT INTO meta(key, value) VALUES('schema', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(
        String(version),
      );
    })();
  }
  return db;
}
