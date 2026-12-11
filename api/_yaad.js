// Shared helpers for the public memory wall ("Mera gaon, meri yaad").
// Storage: one public Vercel Blob store connected to this project (BLOB_READ_WRITE_TOKEN).
// Layout: yaad/media/* (uploaded photos and videos), yaad/pending/<id>.json (waiting for approval),
// yaad/wall.json (approved memories, the only list visitors read).
import { get, put } from '@vercel/blob';
import { createHash, timingSafeEqual } from 'node:crypto';

export const WALL = 'yaad/wall.json';
export const PENDING = 'yaad/pending/';
export const MEDIA = 'yaad/media/';
export const WALL_MAX = 300;
export const PHOTO_MAX = 4 * 1024 * 1024;
export const VIDEO_MAX = 20 * 1024 * 1024;
export const PHOTO_EXT = ['jpg', 'jpeg', 'png', 'webp'];
export const VIDEO_EXT = ['mp4', 'webm', 'mov', 'm4v'];
// Audio is only for the post wall (wall/media/).
export const AUDIO_MAX = 10 * 1024 * 1024;
export const AUDIO_EXT = ['mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'wav', 'weba'];

export const ready = () => !!process.env.BLOB_READ_WRITE_TOKEN;

export const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status,
  headers: Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' }, headers)
});

export async function readJson(pathOrUrl, fresh) {
  const r = await get(pathOrUrl, { access: 'public', useCache: !fresh });
  if (!r || r.statusCode !== 200 || !r.stream) return null;
  const text = await new Response(r.stream).text();
  try { return JSON.parse(text); } catch (e) { return null; }
}

export async function readWall(fresh) {
  const w = await readJson(WALL, fresh);
  return w && Array.isArray(w.items) ? w : { items: [] };
}

export async function writeWall(items) {
  return put(WALL, JSON.stringify({ items: items.slice(0, WALL_MAX), updated: Date.now() }), {
    access: 'public', addRandomSuffix: false, allowOverwrite: true,
    contentType: 'application/json', cacheControlMaxAge: 60
  });
}

// The admin password as saved in Vercel, without stray spaces or line breaks around it.
export const adminWant = () => String(process.env.YAAD_ADMIN_KEY || '').trim();

export function adminOk(request) {
  const want = adminWant();
  let got = request.headers.get('x-yaad-key') || '';
  try { got = decodeURIComponent(got); } catch (e) { /* keep as sent */ }
  got = got.trim();
  if (want.length < 8 || !got) return false;
  const a = createHash('sha256').update(want).digest();
  const b = createHash('sha256').update(got).digest();
  return timingSafeEqual(a, b);
}

export async function body(request, limit) {
  const text = await request.text();
  if (text.length > limit) return null;
  try { return JSON.parse(text); } catch (e) { return null; }
}

// The fields visitors may see on the wall; nothing else from a submission is kept public.
export const publicItem = (p) => ({ id: p.id, cid: p.cid, at: p.at, d: p.d, village: p.village, name: p.name, text: p.text, kind: p.kind, media: p.media });
