// Volunteer and district-representative sign-ups from the "Get involved" page (स्वयंसेवक बनें), and the badge counter.
// Stored in the same Upstash Redis database as the post wall. Only the admin page can read them.
import { dbReady, redis, clean, newId, ipTag, json, body, DIST } from './_wall.js';
import { aiReady, aiCheck } from './_ai.js';

// PUB holds the sign-ups shown in the public "our people" list on the Get involved page.
// Only people who ticked "show my name" go there, and only after the name passes a check
// (the AI check, or the admin page). Phone, e-mail and the help text are never shown.
export const VOL = { item: (id) => 'v:s:' + id, LIST: 'v:list', REPS: 'v:reps', BADGES: 'b:n', PUB: 'v:pub' };
const PUB_MAX = 600;
const AUTO_PER_HOUR = 30;

// What the public list shows of one person: the name they typed, role, district number and joining month.
export const publicPerson = (v) => ({ n: v.name, r: v.role === 'rep' ? 'rep' : 'vol', d: Number.isInteger(v.d) ? v.d : -1, m: new Date(Number(v.at) + 19800000).toISOString().slice(0, 7) });

const NAME_RULES = `You check a name that a person typed when signing up as a volunteer or district representative for Save Uttarakhand, a community website about the hills of Uttarakhand, India. The person asked for this name to be shown in a public list of volunteers. Names may be in Hindi (Devanagari), English or any Indian language, with or without a surname, and may use initials.

Reply "approve" only when ALL of these are true:
- It looks like a real person's name (for example "Pooja Rawat", "दीपक", "R. S. Negi", "Kamla Devi Bisht").
- It has no abuse, insult, slur, sexual word, joke, or mockery of any caste, religion, region or group.
- It is not a slogan, sentence, party or politician name, brand, website, advert, handle, number, emoji-only text, random letters or a test ("test", "abc", "asdf").
- It is not the name of a famous politician, film star or other celebrity.

If anything is unclear, reply "hold". A person will look at every "hold".
Answer with only JSON: {"decision":"approve" or "hold","reason":"a few English words"}`;

async function nameOk(name) {
  if (!aiReady()) return false;
  const key = 'v:auto:' + Math.floor(Date.now() / 3600000);
  const [n] = await redis([['INCR', key], ['EXPIRE', key, 3700]]);
  if (n > AUTO_PER_HOUR) return false;
  const v = await aiCheck({ name, village: '', text: name }, '', { rules: NAME_RULES, text: 'Name: ' + name, timeout: 8000 });
  return v.decision === 'approve';
}

// The people shown in the public list, newest first.
async function publicList() {
  const ids = (await redis([['ZREVRANGE', VOL.PUB, 0, PUB_MAX - 1]]))[0] || [];
  if (!ids.length) return [];
  const rows = await redis(ids.map((id) => ['GET', VOL.item(id)]));
  return rows.map((s) => { try { return JSON.parse(s); } catch (e) { return null; } }).filter((v) => v && v.show === 'on').map(publicPerson);
}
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
// With ?list=1 the answer also carries the public list of people (see publicPerson).
export async function GET(request) {
  if (!dbReady()) return json({ on: false });
  try {
    const [n, r, b] = await redis([['ZCARD', VOL.LIST], ['ZCARD', VOL.REPS], ['GET', VOL.BADGES]]);
    const out = { on: true, n: Number(n) || 0, reps: Number(r) || 0, badges: Number(b) || 0 };
    let want = false;
    try { want = new URL(request.url).searchParams.has('list'); } catch (e) { want = false; }
    if (want) out.people = await publicList();
    return json(out, 200, { 'cache-control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' });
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
  const pub = b.pub === true;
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
  // show: 'on' = in the public list, 'wait' = asked to be shown, waits for the admin page, 'no' = didn't ask.
  const show = pub ? ((await nameOk(name).catch(() => false)) ? 'on' : 'wait') : 'no';
  const rec = { id, at, name, phone, email, d, district: d >= 0 ? DIST[d] : '', help, lang, role, pub, show };
  const cmds = [['SET', VOL.item(id), JSON.stringify(rec)], ['ZADD', VOL.LIST, at, id]];
  if (role === 'rep') cmds.push(['ZADD', VOL.REPS, at, id]);
  if (show === 'on') cmds.push(['ZADD', VOL.PUB, at, id]);
  await redis(cmds);
  return json({ ok: true, shown: show === 'on', person: show === 'on' ? publicPerson(rec) : null });
}
