import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { openDb } from './db';
import { Hub, Room } from './rooms';
import { handleApi, readBody } from './stats/api';
import { importLocalGame } from './importer';
import { ContentError, ContentStore } from './content';
import type { ContentKind } from '../content/validate';
import { ART_MAX_BYTES, getArt, readBytes, saveArt } from './art';
import { AdminAuth, handleAdmin } from './admin';

const PORT = Number(process.env.PORT ?? 8787);
const here = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIR = process.env.TOOMANYTABS_CLIENT ?? path.resolve(here, '../client');

const db = openDb();
const content = new ContentStore(db);
const hub = new Hub(db, content);
const admin = new AdminAuth(process.env.ADMIN_PASSWORD);
// Deleted games are copied here as JSON first, beside the database.
const TRASH_DIR = db.memory ? null : path.join(path.dirname(db.name), 'deleted');

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
};

function serveStatic(req: http.IncomingMessage, res: http.ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://local');
  let file = path.join(CLIENT_DIR, decodeURIComponent(url.pathname));
  if (!file.startsWith(CLIENT_DIR)) {
    res.writeHead(403).end();
    return;
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(CLIENT_DIR, 'index.html');
  if (!fs.existsSync(file)) {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('Client not built. Run `npm run build`, or use `npm run dev` during development.');
    return;
  }
  const ext = path.extname(file);
  const immutable = file.includes(`${path.sep}assets${path.sep}`);
  res.writeHead(200, {
    'content-type': TYPES[ext] ?? 'application/octet-stream',
    'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const handled = await handleApi(db, req, res, async (url) => {
    if (await handleAdmin(admin, db, hub, TRASH_DIR, req, res, url)) return true;
    // The full database holds everyone's profile codes, so it needs the admin sign-in.
    if (url.pathname === '/api/backup.db' && !admin.isAdmin(req)) {
      res.writeHead(401, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'Sign in to the admin zone first.' }));
      return true;
    }
    // Room save download / upload (safety net for hosts with ephemeral disks).
    const save = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]+)\/save$/);
    if (save && req.method === 'GET') {
      const room = hub.rooms.get(save[1]);
      if (!room) {
        res.writeHead(404).end();
        return true;
      }
      res.writeHead(200, {
        'content-type': 'application/json',
        'content-disposition': `attachment; filename="toomanytabs-room-${room.code}.json"`,
      });
      res.end(JSON.stringify({ kind: 'toomanytabs-room', version: 1, room: room.toData() }));
      return true;
    }
    if (url.pathname === '/api/rooms/load' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      if (body?.kind !== 'toomanytabs-room') throw new Error('Not a room save file.');
      const data = body.room;
      let code = data.code as string;
      while (hub.rooms.has(code)) code = code.slice(0, 4) + String.fromCharCode(65 + Math.floor(Math.random() * 26));
      const room = Room.fromData({ ...data, code }, hub);
      hub.rooms.set(code, room);
      room.saveNow();
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ code }));
      return true;
    }
    if (url.pathname === '/api/import-local' && req.method === 'POST') {
      try {
        const result = importLocalGame(db, JSON.parse(await readBody(req)));
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(result));
      } catch (err) {
        res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: `Could not import: ${(err as Error).message}` }));
      }
      return true;
    }
    // Token images for Workshop heroes and foes.
    if (url.pathname === '/api/art' && req.method === 'POST') {
      try {
        const id = saveArt(db, await readBytes(req, ART_MAX_BYTES));
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id }));
      } catch (err) {
        res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: (err as Error).message }));
      }
      return true;
    }
    const art = url.pathname.match(/^\/api\/art\/([a-f0-9]{24})$/);
    if (art && req.method === 'GET') {
      const a = getArt(db, art[1]);
      if (!a) res.writeHead(404).end();
      else res.writeHead(200, { 'content-type': a.mime, 'cache-control': 'public, max-age=31536000, immutable' }).end(a.data);
      return true;
    }
    // Workshop content (heroes and foes made in the app).
    if (url.pathname === '/api/content' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({ items: content.list() }));
      return true;
    }
    const item = url.pathname.match(/^\/api\/content\/(hero|foe|encounter|loot)\/([a-z0-9-]+)$/);
    if (item && (req.method === 'PUT' || req.method === 'DELETE')) {
      const [, kind, id] = item as unknown as [string, ContentKind, string];
      try {
        if (req.method === 'DELETE') {
          content.remove(kind, id);
          res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true }));
          return true;
        }
        const body = JSON.parse(await readBody(req, 2_000_000)) as { data: { id?: string }; by?: string; create?: boolean };
        if (body?.data?.id !== id) throw new ContentError('The id in the address and the data differ.');
        if (body.create && content.rows().some((r) => r.kind === kind && r.id === id))
          throw new ContentError(`There’s already a ${kind} with the id "${id}". Change the name or id.`);
        const saved = content.save(kind, body.data, String(body.by ?? '').slice(0, 60) || 'someone');
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ item: saved }));
      } catch (err) {
        const e = err as ContentError;
        res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: e.message, report: e.report }));
      }
      return true;
    }
    if (url.pathname === '/api/health') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, rooms: hub.rooms.size }));
      return true;
    }
    return false;
  });
  if (!handled) serveStatic(req, res);
});

const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  if (!req.url?.startsWith('/ws')) return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => hub.connection(ws));
});

// Keep connections alive through proxies.
setInterval(() => {
  for (const ws of wss.clients) if (ws.readyState === 1) ws.ping();
}, 25_000).unref();

function shutdown() {
  hub.flush();
  db.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, () => {
  console.log(`Too Many Tabs server on http://localhost:${PORT}  (db: ${db.name})`);
  console.log(admin.enabled ? 'Admin zone on at #/admin.' : 'Admin zone off (set ADMIN_PASSWORD to turn it on).');
});
