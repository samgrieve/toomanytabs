import type { IncomingMessage, ServerResponse } from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DB } from '../db';
import { computeLedger, gameDetail } from './queries';

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  return [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n') + '\n';
}

function send(res: ServerResponse, status: number, body: string | Buffer, type: string, extra: Record<string, string> = {}) {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', ...extra });
  res.end(body);
}

const json = (res: ServerResponse, value: unknown, status = 200) => send(res, status, JSON.stringify(value), 'application/json');

/** Handles /api/* routes. Returns false if the route is not an API route. */
export async function handleApi(db: DB, req: IncomingMessage, res: ServerResponse, extra: (url: URL) => Promise<boolean> | boolean): Promise<boolean> {
  const url = new URL(req.url ?? '/', 'http://local');
  if (!url.pathname.startsWith('/api/')) return false;
  try {
    if (await extra(url)) return true;
    if (url.pathname === '/api/ledger') return json(res, computeLedger(db)), true;
    const g = url.pathname.match(/^\/api\/games\/([\w-]+)$/);
    if (g) {
      const detail = gameDetail(db, g[1]);
      return detail ? json(res, detail) : json(res, { error: 'not found' }, 404), true;
    }
    const exp = url.pathname.match(/^\/api\/export\/(events|games|participants)\.(csv|json)$/);
    if (exp) {
      const [, table, fmt] = exp;
      const rows = db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all() as Record<string, unknown>[];
      const name = `toomanytabs-${table}-${new Date().toISOString().slice(0, 10)}.${fmt}`;
      const disp = { 'content-disposition': `attachment; filename="${name}"` };
      if (fmt === 'csv') send(res, 200, toCsv(rows), 'text/csv; charset=utf-8', disp);
      else send(res, 200, JSON.stringify(rows, null, 1), 'application/json', disp);
      return true;
    }
    if (url.pathname === '/api/export/all.json') {
      const all = {
        exportedAt: Date.now(),
        games: db.prepare('SELECT * FROM games').all(),
        participants: db.prepare('SELECT * FROM participants').all(),
        events: db.prepare('SELECT * FROM events ORDER BY id').all(),
        profiles: db.prepare('SELECT id, name, color, created_at FROM profiles').all(),
      };
      send(res, 200, JSON.stringify(all), 'application/json', {
        'content-disposition': `attachment; filename="toomanytabs-all-${new Date().toISOString().slice(0, 10)}.json"`,
      });
      return true;
    }
    if (url.pathname === '/api/backup.db') {
      const tmp = path.join(os.tmpdir(), `toomanytabs-backup-${Date.now()}.db`);
      await db.backup(tmp);
      const buf = fs.readFileSync(tmp);
      fs.rmSync(tmp, { force: true });
      send(res, 200, buf, 'application/octet-stream', {
        'content-disposition': `attachment; filename="toomanytabs-${new Date().toISOString().slice(0, 10)}.db"`,
      });
      return true;
    }
    json(res, { error: 'not found' }, 404);
    return true;
  } catch (err) {
    console.error(err);
    json(res, { error: String((err as Error).message) }, 500);
    return true;
  }
}

export function readBody(req: IncomingMessage, limit = 20_000_000): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('body too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
