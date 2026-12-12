// The village map. GET: every pin on the map. POST: a visitor pins a village, or reports a pin.
// A pin goes up at once only when the AI check finds it clearly fine; the rest wait on the approval page.
import { aiReady, aiCheck } from './_ai.js';
import { dbReady, DIST, clean, newId, idOk, devOk, allowed, mediaOk, json, body, autoOk } from './_wall.js';
import { G, MAX_PINS, TEXT_MAX, round3, inBox, publicPin, hashVals, redis, one } from './_gaon.js';

export const maxDuration = 60;
const HIDE_AFTER = 3;

// ?place=: find a village or town by name, for the map's search box. It asks Photon (komoot's free
// search over OpenStreetMap data) inside Uttarakhand only, and lets the CDN keep each answer a day,
// so the same name typed again does not go back to Photon.
const PHOTON = 'https://photon.komoot.io/api';
const PBOX = '77.4,28.6,81.2,31.6';
const s60 = (v) => String(v == null ? '' : v).slice(0, 60);
async function findPlace(q, lat, lon) {
  q = String(q || '').normalize('NFC').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (q.length < 3) return json({ ok: false, features: [] }, 400, { 'cache-control': 'no-store' });
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 6000);
  try {
    // Prefer places near where the map is looking, like a phone map does (rounded, so answers can be cached).
    lat = Math.round(Number(lat) * 10) / 10; lon = Math.round(Number(lon) * 10) / 10;
    const near = (lat >= 28.6 && lat <= 31.6 && lon >= 77.4 && lon <= 81.2) ? '&lat=' + lat + '&lon=' + lon + '&zoom=10&location_bias_scale=0.4' : '';
    const r = await fetch(PHOTON + '?q=' + encodeURIComponent(q) + '&limit=15&bbox=' + PBOX + near, { signal: ctl.signal, headers: { 'user-agent': 'saveuttarakhand.org village map', accept: 'application/json' } });
    if (!r.ok) throw new Error('photon ' + r.status);
    const j = await r.json();
    const features = (Array.isArray(j && j.features) ? j.features : []).slice(0, 15).filter((f) => f && f.geometry && f.geometry.type === 'Point' && Array.isArray(f.geometry.coordinates)).map((f) => {
      const p = f.properties || {};
      return { type: 'Feature', geometry: { type: 'Point', coordinates: [Number(f.geometry.coordinates[0]), Number(f.geometry.coordinates[1])] },
        properties: { name: s60(p.name), osm_key: s60(p.osm_key), osm_value: s60(p.osm_value), county: s60(p.county), city: s60(p.city), district: s60(p.district), state: s60(p.state), countrycode: s60(p.countrycode) } };
    });
    return json({ ok: true, features }, 200, { 'cache-control': 'public, s-maxage=86400, stale-while-revalidate=604800' });
  } catch (e) {
    return json({ ok: false, features: [] }, 502, { 'cache-control': 'no-store' });
  } finally { clearTimeout(tm); }
}

export async function GET(request) {
  const sp = request ? new URL(request.url).searchParams : null;
  const place = sp ? sp.get('place') : null;
  if (place !== null) return findPlace(place, sp.get('lat'), sp.get('lon'));
  if (!dbReady()) return json({ on: false, pins: [] }, 200, { 'cache-control': 'public, s-maxage=300' });
  // ?count=1: just the number of villages on the map, for the home page.
  const countOnly = request && new URL(request.url).searchParams.get('count') === '1';
  try {
    if (countOnly) return json({ on: true, n: Number((await one(['HLEN', G.LIVE])) || 0) }, 200, { 'cache-control': 'public, s-maxage=120, stale-while-revalidate=600' });
    const pins = (await hashVals(G.LIVE)).sort((a, b) => b.at - a.at).slice(0, MAX_PINS).map(publicPin);
    return json({ on: true, pins }, 200, { 'cache-control': 'public, s-maxage=30, stale-while-revalidate=120' });
  } catch (e) {
    return json({ on: true, pins: [], error: 'db' }, 200, { 'cache-control': 'public, s-maxage=10' });
  }
}

async function addPin(request, b) {
  if (b.website) return json({ ok: true, live: false });
  const lat = Number(b.lat), lng = Number(b.lng), d = Number(b.d);
  const v = clean(b.v, 40), name = clean(b.name, 28), text = clean(b.text, TEXT_MAX);
  if (!inBox(lat, lng)) return json({ error: 'where' }, 400);
  if (!v || v.length < 2 || !Number.isInteger(d) || d < 0 || d >= DIST.length) return json({ error: 'bad' }, 400);
  if (!(await allowed(request, 'pin'))) return json({ error: 'slow' }, 429);
  let media = '';
  if (b.media) { const m = await mediaOk(b.media); if (!m || m.kind !== 'img') { console.error('gaon photo not accepted', String(b.media).slice(0, 80)); return json({ error: 'media' }, 400); } media = m.url; }
  const id = newId(), at = Date.now();
  const pin = { id, at, lat: round3(lat), lng: round3(lng), v, d, name, text, media, why: 'AI check did not finish' };
  // Saved first as waiting, so the pin is never lost if the AI check is slow or fails.
  await one(['HSET', G.PEND, id, JSON.stringify(pin)]);
  const verdict = aiReady() ? await aiCheck({ name, village: v, text: text || v, kind: media ? 'img' : '', media }, DIST[d]) : { decision: 'hold', reason: 'AI not set up' };
  const live = verdict.decision === 'approve' && (await autoOk());
  pin.why = live ? 'AI approved' : (verdict.decision === 'approve' ? 'AI said fine, but too many auto-approvals this hour' : 'AI held it: ' + (verdict.reason || 'unsure'));
  if (live) await redis([['HSET', G.LIVE, id, JSON.stringify(pin)], ['HDEL', G.PEND, id]]);
  else await one(['HSET', G.PEND, id, JSON.stringify(pin)]);
  return json({ ok: true, id, live, pin: live ? publicPin(pin) : null });
}

async function report(request, b) {
  if (!idOk(b.id) || !devOk(b.dev)) return json({ error: 'bad' }, 400);
  if (!(await allowed(request, 'report'))) return json({ error: 'slow' }, 429);
  const [, n, raw] = await redis([['SADD', G.rep(b.id), b.dev], ['SCARD', G.rep(b.id)], ['HGET', G.LIVE, b.id]]);
  if (n >= HIDE_AFTER && raw) {
    const p = JSON.parse(raw); p.why = n + ' reports from visitors';
    await redis([['HSET', G.PEND, b.id, JSON.stringify(p)], ['HDEL', G.LIVE, b.id], ['EXPIRE', G.rep(b.id), 60 * 86400]]);
  }
  return json({ ok: true });
}

export async function POST(request) {
  if (!dbReady()) return json({ error: 'off' }, 503);
  const b = await body(request, 4000);
  if (!b) return json({ error: 'bad' }, 400);
  try {
    if (b.act === 'pin') return await addPin(request, b);
    if (b.act === 'report') return await report(request, b);
  } catch (e) { console.error('gaon POST', b && b.act, e && e.message); return json({ error: 'db' }, 500); }
  return json({ error: 'bad' }, 400);
}
