import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { DB } from './db';

/** Token images are cropped to 256 × 256 in the browser; this cap leaves plenty of room. */
export const ART_MAX_BYTES = 300_000;

const SIGNATURES: { mime: string; test: (b: Buffer) => boolean }[] = [
  { mime: 'image/png', test: (b) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a },
  { mime: 'image/webp', test: (b) => b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP' },
  { mime: 'image/jpeg', test: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
];

export class ArtError extends Error {}

/** Store an image and return its id (a hash of its bytes, so the same image is stored once). */
export function saveArt(db: DB, data: Buffer): string {
  if (data.length === 0) throw new ArtError('The image is empty.');
  if (data.length > ART_MAX_BYTES) throw new ArtError(`The image is too big (${Math.round(data.length / 1000)} KB; the limit is ${ART_MAX_BYTES / 1000} KB).`);
  const kind = SIGNATURES.find((s) => s.test(data));
  if (!kind) throw new ArtError('Only PNG, WebP or JPEG images can be used.');
  const id = createHash('sha256').update(data).digest('hex').slice(0, 24);
  db.prepare('INSERT OR IGNORE INTO content_art (id, mime, data, created_at) VALUES (?, ?, ?, ?)').run(id, kind.mime, data, Date.now());
  return id;
}

export function getArt(db: DB, id: string): { mime: string; data: Buffer } | null {
  return (db.prepare('SELECT mime, data FROM content_art WHERE id = ?').get(id) as { mime: string; data: Buffer } | undefined) ?? null;
}

export function hasArt(db: DB, id: string): boolean {
  return !!db.prepare('SELECT 1 FROM content_art WHERE id = ?').get(id);
}

export function readBytes(req: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        reject(new ArtError(`The image is too big (the limit is ${limit / 1000} KB).`));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
