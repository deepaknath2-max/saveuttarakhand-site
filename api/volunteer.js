// Volunteer and district-representative sign-ups from the "Get involved" page (स्वयंसेवक बनें), and the badge counter.
// Stored in the same Upstash Redis database as the post wall. Only the admin page can read them.
import { dbReady, redis, clean, newId, ipTag, json, body, DIST } from './_wall.js';

export const VOL = { item: (id) => 'v:s:' + id, LIST: 'v:list', REPS: 'v:reps', BADGES: 'b:n' };
const PER_HOUR = 5;
const BADGES_PER_HOUR = 6;
// Plain counts of things people make on the site, for the admin page only. Counting started on 16 Dec 2026;
// nothing before that was recorded. Only the event itself is counted: no name, no photo, no IP is kept.
export const EVENTS = { quiz: 'c:quiz', sphoto: 'c:sphoto', svideo: 'c:svideo', app: 'c:app', appopen: 'c:appopen' };
const EVENTS_PER_HOUR = 20;

const phoneOk = (v) => /^[+0-9 ()-]{7,20}$/.test(v) && (v.match(/[0-9]/g) || []).length >= 7;
const emailOk = (v) => /^[^\s@]{1,64}@[^\s@]{1,100}\.[^\s@]{2,20}$/.test(v);

// Real numbers for the site: how many people signed up (volunteers and district representatives)
// and how many badges were made. Kept at the edge for a minute so busy pages don't hit the database each time.
export async function GET() {
  if (!dbReady()) return json({ on: false });
  try {
    const [n, r, b] = await redis([['ZCARD', VOL.LIST], ['ZCARD', VOL.REPS], ['GET', VOL.BADGES]]);
    return json({ on: true, n: Number(n) || 0, reps: Number(r) || 0, badges: Number(b) || 0 }, 200, { 'cache-control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' });
  } catch (e) {
    return json({ on: true });
  }
}

// A badge made on the home page gets the next real badge number.
async function badge(request) {
  const rl = 'b:rl:' + ipTag(request) + ':' + Math.floor(Date.now() / 3600000);
  const [k] = await redis([['INCR', rl], ['EXPIRE', rl, 3700]]);
  if (k > BADGES_PER_HOUR) return json({ error: 'slow' }, 429);
  const [no] = await redis([['INCR', VOL.BADGES]]);
  return json({ ok: true, no: Number(no) });
}

async function event(request, kind) {
  const rl = 'c:rl:' + kind + ':' + ipTag(request) + ':' + Math.floor(Date.now() / 3600000);
  const [k] = await redis([['INCR', rl], ['EXPIRE', rl, 3700]]);
  if (k > EVENTS_PER_HOUR) return json({ ok: true });
  await redis([['INCR', EVENTS[kind]]]);
  return json({ ok: true });
}

export async function POST(request) {
  if (!dbReady()) return json({ on: false }, 503);
  const b = await body(request, 6000);
  if (!b || typeof b !== 'object') return json({ error: 'bad' }, 400);
  // A hidden field that people never see; form-filling robots often do.
  if (b.website) return json({ ok: true });
  if (b.kind === 'badge') return badge(request);
  if (typeof b.kind === 'string' && Object.prototype.hasOwnProperty.call(EVENTS, b.kind)) return event(request, b.kind);
  const name = clean(b.name, 80);
  const phone = clean(b.phone, 20);
  const email = clean(b.email, 120).toLowerCase();
  const help = clean(b.help, 1000);
  const d = Number.isInteger(b.d) && b.d >= 0 && b.d < DIST.length ? b.d : -1;
  const lang = b.lang === 'en' ? 'en' : 'hi';
  const role = b.role === 'rep' ? 'rep' : 'vol';
  if (role === 'rep' && d < 0) return json({ error: 'dist' }, 400);
  if (name.length < 2) return json({ error: 'name' }, 400);
  if (!phone && !email) return json({ error: 'contact' }, 400);
  if (phone && !phoneOk(phone)) return json({ error: 'phone' }, 400);
  if (email && !emailOk(email)) return json({ error: 'email' }, 400);
  const rl = 'v:rl:' + ipTag(request) + ':' + Math.floor(Date.now() / 3600000);
  const [n] = await redis([['INCR', rl], ['EXPIRE', rl, 3700]]);
  if (n > PER_HOUR) return json({ error: 'slow' }, 429);
  const id = newId();
  const at = Date.now();
  const rec = { id, at, name, phone, email, d, district: d >= 0 ? DIST[d] : '', help, lang, role };
  const cmds = [['SET', VOL.item(id), JSON.stringify(rec)], ['ZADD', VOL.LIST, at, id]];
  if (role === 'rep') cmds.push(['ZADD', VOL.REPS, at, id]);
  await redis(cmds);
  return json({ ok: true });
}
