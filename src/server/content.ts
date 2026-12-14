import type { DB } from './db';
import type { EncounterDef, FoeDef, HeroDef, LootDef } from '../content/schema';
import { BUILTIN_IDS, setCustomContent, type CustomContent } from '../content';
import { CONTENT_KINDS, normalizeHero, upgradeHero, validate, type ContentKind, type ContentStatus, type Report } from '../content/validate';
import { contentHash } from '../engine/rng';
import { hasArt } from './art';

export type ContentData = HeroDef | FoeDef | EncounterDef | LootDef;

export interface ContentRow {
  kind: ContentKind;
  id: string;
  status: ContentStatus;
  data: ContentData;
  hash: string;
  createdAt: number;
  updatedAt: number;
  updatedBy: string;
}

/** A version of a hero or foe that already has games in the Ledger. */
export interface PlayedVersion {
  version: string;
  hash: string;
  games: number;
}

export interface WorkshopItem extends ContentRow {
  report: Report;
  played: PlayedVersion[];
}

export class ContentError extends Error {
  constructor(
    message: string,
    public report?: Report,
  ) {
    super(message);
  }
}

/** Workshop content stored in the server's database. Only "ready" content is playable. */
export class ContentStore {
  private onChange: (() => void)[] = [];

  constructor(private db: DB) {
    this.refresh();
  }

  subscribe(fn: () => void) {
    this.onChange.push(fn);
  }

  rows(): ContentRow[] {
    const rows = this.db.prepare('SELECT * FROM content ORDER BY kind, id').all() as {
      kind: ContentKind;
      id: string;
      status: ContentStatus;
      data: string;
      created_at: number;
      updated_at: number;
      updated_by: string;
    }[];
    return rows.map((r) => {
      const raw = JSON.parse(r.data);
      const data = r.kind === 'hero' ? upgradeHero(raw) : raw;
      return {
        kind: r.kind,
        id: r.id,
        status: r.status,
        data,
        hash: contentHash(data),
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        updatedBy: r.updated_by,
      };
    });
  }

  /** Custom content the engine can run, for the registry and for browsers. */
  playable(): Required<CustomContent> {
    const rows = this.rows().filter((r) => r.status === 'ready');
    return {
      heroes: rows.filter((r) => r.kind === 'hero').map((r) => r.data as HeroDef),
      foes: rows.filter((r) => r.kind === 'foe').map((r) => r.data as FoeDef),
      encounters: rows.filter((r) => r.kind === 'encounter').map((r) => r.data as EncounterDef),
      loot: rows.filter((r) => r.kind === 'loot').map((r) => r.data as LootDef),
    };
  }

  /** Everything, with validation and which versions have been played, for the Workshop. */
  list(): WorkshopItem[] {
    const played = this.playedVersions();
    return this.rows().map((r) => ({
      ...r,
      report: validate(r.kind, r.data),
      played: played.get(`${r.kind}:${r.id}`) ?? [],
    }));
  }

  /** Validate and save one hero or foe. Throws ContentError if it has errors. */
  save(kind: ContentKind, input: unknown, by: string): WorkshopItem {
    if (!CONTENT_KINDS.includes(kind)) throw new ContentError('Unknown content kind.');
    let data = input as ContentData;
    let report = validate(kind, data);
    if (report.errors.length) throw new ContentError(`It has ${report.errors.length} problem(s) to fix first.`, report);
    const art = (data as { art?: string }).art;
    if (art && !hasArt(this.db, art)) throw new ContentError('Its token image isn’t on this server. Upload the image again.');
    if (kind === 'hero') {
      data = normalizeHero(data as HeroDef);
      report = validate(kind, data);
    }
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO content (kind, id, status, data, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(kind, id) DO UPDATE SET status = excluded.status, data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
      )
      .run(kind, data.id, report.status, JSON.stringify(data), now, now, by);
    this.refresh();
    return this.list().find((x) => x.kind === kind && x.id === data.id)!;
  }

  remove(kind: ContentKind, id: string): boolean {
    if (BUILTIN_IDS.has(id)) throw new ContentError('Built-in content can’t be deleted.');
    const r = this.db.prepare('DELETE FROM content WHERE kind = ? AND id = ?').run(kind, id);
    this.refresh();
    return r.changes > 0;
  }

  private refresh() {
    setCustomContent(this.playable());
    for (const fn of this.onChange) fn();
  }

  private playedVersions(): Map<string, PlayedVersion[]> {
    const out = new Map<string, Map<string, PlayedVersion>>();
    const add = (key: string, version: string, hash: string) => {
      let m = out.get(key);
      if (!m) out.set(key, (m = new Map()));
      const v = m.get(hash) ?? { version, hash, games: 0 };
      v.games++;
      m.set(hash, v);
    };
    const games = this.db.prepare('SELECT content FROM games').all() as { content: string }[];
    for (const g of games) {
      try {
        for (const s of JSON.parse(g.content) as { kind: string; id: string; version: string; hash: string }[])
          if ((CONTENT_KINDS as string[]).includes(s.kind)) add(`${s.kind}:${s.id}`, s.version, s.hash);
      } catch {
        /* ignore malformed rows */
      }
    }
    return new Map([...out].map(([k, m]) => [k, [...m.values()]]));
  }
}
