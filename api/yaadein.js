// GET: approved memories for everyone. POST: a visitor sends a memory. When the AI check is set up and
// finds it clearly fine, it goes straight to the wall; otherwise it waits on the approval page.
import { head, put } from '@vercel/blob';
import { json, ready, readWall, writeWall, publicItem, body, PENDING, MEDIA, PHOTO_MAX, VIDEO_MAX } from './_yaad.js';
import { aiReady, aiCheck, AUTO_PER_HOUR } from './_ai.js';

// The AI check can take up to 20 seconds; give the function room for it.
export const maxDuration = 60;
import { r2Ready, r2Key, r2Head, r2Delete } from './_r2.js';
import { yaadToWall } from './_yaadwall.js';

const DIST = ['Almora', 'Bageshwar', 'Chamoli', 'Champawat', 'Dehradun', 'Haridwar', 'Nainital', 'Pauri Garhwal', 'Pithoragarh', 'Rudraprayag', 'Tehri Garhwal', 'Udham Singh Nagar', 'Uttarkashi'];

const clean = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

export async function GET() {
  if (!ready()) return json({ on: false, items: [] }, 200, { 'cache-control': 'public, s-maxage=300' });
  try {
    const w = await readWall(false);
    // Brings any memory that is not on the Pahadi Wall yet over to it (older ones too). Never blocks the list.
    try { await yaadToWall(w.items); } catch (e) { /* tried again on the next visit */ }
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
    const key = r2Key(u.href);
    if (key && !key.startsWith('yaad/media/')) return json({ error: 'media' }, 400);
    let h;
    if (key) {
      if (!r2Ready()) return json({ error: 'media' }, 400);
      try { h = await r2Head(key); } catch (e) { h = null; }
      if (!h) return json({ error: 'media' }, 400);
      h.url = u.href;
    } else {
      if (u.protocol !== 'https:' || !u.hostname.endsWith('.public.blob.vercel-storage.com') || !u.pathname.startsWith('/' + MEDIA) || u.search || u.hash) return json({ error: 'media' }, 400);
      try { h = await head(u.href); } catch (e) { return json({ error: 'media' }, 400); }
    }
    const ct = (h && h.contentType) || '';
    if (ct.startsWith('image/') && h.size <= PHOTO_MAX) kind = 'img';
    else if (ct.startsWith('video/') && h.size <= VIDEO_MAX) kind = 'video';
    else {
      if (key) { try { await r2Delete(key); } catch (e) { /* tidied later */ } }
      return json({ error: 'media' }, 400);
    }
    media = h.url;
  }
  const id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const rec = { id, cid, at: Date.now(), d, village, name, text, lang, kind, media };
  if (aiReady()) {
    const v = await aiCheck(rec, DIST[d]);
    if (v.decision === 'approve') {
      try {
        const wall = await readWall(true);
        const lastHour = wall.items.filter((x) => x.ai && Date.now() - x.at < 3600000).length;
        if (lastHour < AUTO_PER_HOUR) {
          await writeWall([Object.assign(publicItem(rec), { ai: 1 })].concat(wall.items.filter((x) => x.id !== id)));
          try { await yaadToWall([publicItem(rec)]); } catch (e) { /* the next wall visit adds it */ }
          return json({ ok: true, id, live: true });
        }
        rec.aiWhy = 'AI said fine, but over ' + AUTO_PER_HOUR + ' auto-approvals this hour';
      } catch (e) { rec.aiWhy = 'AI said fine, but the wall could not be saved'; }
    } else rec.aiWhy = 'AI held it: ' + (v.reason || 'unsure');
  }
  await put(PENDING + id + '.json', JSON.stringify(rec), { access: 'public', addRandomSuffix: false, contentType: 'application/json' });
  return json({ ok: true, id });
}
