// GET: approved memories for everyone. POST: a visitor sends a memory, which waits for approval.
import { head, put } from '@vercel/blob';
import { json, ready, readWall, body, PENDING, MEDIA, PHOTO_MAX, VIDEO_MAX } from './_yaad.js';

const clean = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

export async function GET() {
  if (!ready()) return json({ on: false, items: [] }, 200, { 'cache-control': 'public, s-maxage=300' });
  try {
    const w = await readWall(false);
    return json({ on: true, items: w.items }, 200, { 'cache-control': 'public, s-maxage=120, stale-while-revalidate=600' });
  } catch (e) {
    return json({ on: true, items: [] }, 200, { 'cache-control': 'public, s-maxage=30' });
  }
}

export async function POST(request) {
  if (!ready()) return json({ on: false }, 503);
  const b = await body(request, 4000);
  if (!b) return json({ error: 'bad' }, 400);
  if (b.website) return json({ ok: true }); // filled only by bots
  const village = clean(b.village, 40), name = clean(b.name, 28), text = clean(b.text, 220);
  const d = Number(b.d), lang = b.lang === 'hi' ? 'hi' : 'en';
  const cid = typeof b.cid === 'string' && /^m\d{10,14}$/.test(b.cid) ? b.cid : '';
  if (!village || !text || !Number.isInteger(d) || d < 0 || d > 12 || !cid) return json({ error: 'bad' }, 400);
  let kind = '', media = '';
  if (b.media) {
    let u;
    try { u = new URL(String(b.media)); } catch (e) { return json({ error: 'media' }, 400); }
    if (u.protocol !== 'https:' || !u.hostname.endsWith('.public.blob.vercel-storage.com') || !u.pathname.startsWith('/' + MEDIA) || u.search || u.hash) return json({ error: 'media' }, 400);
    let h;
    try { h = await head(u.href); } catch (e) { return json({ error: 'media' }, 400); }
    const ct = (h && h.contentType) || '';
    if (ct.startsWith('image/') && h.size <= PHOTO_MAX) kind = 'img';
    else if (ct.startsWith('video/') && h.size <= VIDEO_MAX) kind = 'video';
    else return json({ error: 'media' }, 400);
    media = h.url;
  }
  const id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const rec = { id, cid, at: Date.now(), d, village, name, text, lang, kind, media };
  await put(PENDING + id + '.json', JSON.stringify(rec), { access: 'public', addRandomSuffix: false, contentType: 'application/json' });
  return json({ ok: true, id });
}
