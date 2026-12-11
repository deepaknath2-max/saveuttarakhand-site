// Volunteer sign-ups from the "Get involved" page (स्वयंसेवक बनें).
// Stored in the same Upstash Redis database as the post wall. Only the admin page can read them.
import { dbReady, redis, clean, newId, ipTag, json, body, DIST } from './_wall.js';

export const VOL = { item: (id) => 'v:s:' + id, LIST: 'v:list' };
const PER_HOUR = 5;

const phoneOk = (v) => /^[+0-9 ()-]{7,20}$/.test(v) && (v.match(/[0-9]/g) || []).length >= 7;
const emailOk = (v) => /^[^\s@]{1,64}@[^\s@]{1,100}\.[^\s@]{2,20}$/.test(v);

export async function GET() {
  return json({ on: dbReady() });
}

export async function POST(request) {
  if (!dbReady()) return json({ on: false }, 503);
  const b = await body(request, 6000);
  if (!b || typeof b !== 'object') return json({ error: 'bad' }, 400);
  // A hidden field that people never see; form-filling robots often do.
  if (b.website) return json({ ok: true });
  const name = clean(b.name, 80);
  const phone = clean(b.phone, 20);
  const email = clean(b.email, 120).toLowerCase();
  const help = clean(b.help, 1000);
  const d = Number.isInteger(b.d) && b.d >= 0 && b.d < DIST.length ? b.d : -1;
  const lang = b.lang === 'en' ? 'en' : 'hi';
  if (name.length < 2) return json({ error: 'name' }, 400);
  if (!phone && !email) return json({ error: 'contact' }, 400);
  if (phone && !phoneOk(phone)) return json({ error: 'phone' }, 400);
  if (email && !emailOk(email)) return json({ error: 'email' }, 400);
  const rl = 'v:rl:' + ipTag(request) + ':' + Math.floor(Date.now() / 3600000);
  const [n] = await redis([['INCR', rl], ['EXPIRE', rl, 3700]]);
  if (n > PER_HOUR) return json({ error: 'slow' }, 429);
  const id = newId();
  const at = Date.now();
  const rec = { id, at, name, phone, email, d, district: d >= 0 ? DIST[d] : '', help, lang };
  await redis([['SET', VOL.item(id), JSON.stringify(rec)], ['ZADD', VOL.LIST, at, id]]);
  return json({ ok: true });
}
