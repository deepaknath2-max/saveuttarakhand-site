// Approval desk for the daily page: suggested words and sayings, recordings of how a word is said,
// and this week's leaderboard names (hide a bad name). Uses the same YAAD_ADMIN_KEY password.
import { del } from '@vercel/blob';
import { r2Key, r2Delete } from './_r2.js';
import { adminOk, adminWant } from './_yaad.js';
import { dbReady, redis, one, pairs, idOk, devOk, json, body } from './_wall.js';
import { R, dayNo, weekNo, streakNow, players } from './_roz.js';

const off = () => json({ error: 'off', db: dbReady(), key: !!process.env.YAAD_ADMIN_KEY }, 503);
const parse = (s) => { try { return JSON.parse(s); } catch (e) { return null; } };

async function gate(request) {
  if (!dbReady() || !process.env.YAAD_ADMIN_KEY) return off();
  if (adminWant().length < 8) return json({ error: 'short' }, 503);
  if (!adminOk(request)) return json({ error: 'key' }, 401);
  return null;
}

async function delMedia(u) {
  if (!u) return;
  const k = r2Key(u);
  try { if (k) await r2Delete(k); else await del(u); } catch (e) { /* tidied later */ }
}

export async function GET(request) {
  const g = await gate(request); if (g) return g;
  const d = dayNo(), wk = weekNo(d);
  const [sIds, yIds, pRows, extra] = await redis([['ZRANGE', R.SUGP, 0, 99], ['ZRANGE', R.SAYP, 0, 99], ['ZREVRANGE', R.lbp(wk), 0, 49, 'WITHSCORES'], ['LLEN', R.WORDS]]);
  const sRows = (sIds || []).length ? await redis(sIds.map((id) => ['GET', R.sug(id)])) : [];
  const yRows = (yIds || []).length ? await redis(yIds.map((id) => ['GET', R.sayP(id)])) : [];
  const devs = [], pts = {};
  for (let i = 0; i + 1 < (pRows || []).length; i += 2) { devs.push(pRows[i]); pts[pRows[i]] = Number(pRows[i + 1]); }
  const ps = await players(devs);
  const board = ps.map((p, i) => ({ dev: devs[i], name: p.name || '', d: p.d === undefined ? -1 : Number(p.d), pts: pts[devs[i]], streak: streakNow(p, d), hidden: p.hidden === '1' }));
  // Daily question counts for today and the last 7 days (counting started 16 Dec 2026).
  const days = [0, 1, 2, 3, 4, 5, 6].map((k) => d - k);
  const cs = await redis(days.flatMap((x) => [['GET', R.cPlay(x)], ['GET', R.cDone(x)], ['GET', R.cBack(x)]]));
  const daily = days.map((x, k) => ({ day: x, play: Number(cs[k * 3]) || 0, done: Number(cs[k * 3 + 1]) || 0, back: Number(cs[k * 3 + 2]) || 0 }));
  return json({ suggestions: sRows.map(parse).filter(Boolean), says: yRows.map(parse).filter(Boolean), board, extraWords: Number(extra || 0), daily });
}

export async function POST(request) {
  const g = await gate(request); if (g) return g;
  const b = await body(request, 2000);
  if (!b) return json({ error: 'bad' }, 400);
  const a = b.action;
  if (a === 'sapprove' || a === 'sreject') {
    if (!idOk(b.id)) return json({ error: 'bad' }, 400);
    const s = parse(await one(['GET', R.sug(b.id)]));
    const cmds = [['DEL', R.sug(b.id)], ['ZREM', R.SUGP, b.id]];
    if (a === 'sapprove') {
      if (!s) return json({ error: 'gone' }, 404);
      const word = { id: 'u' + s.id, w: String(b.text || s.text).slice(0, 160), rom: '', lg: s.lg, hi: String(b.mean || s.mean).slice(0, 200), en: String(b.mean || s.mean).slice(0, 200), kind: s.kind, by: s.name || '' };
      cmds.push(['RPUSH', R.WORDS, JSON.stringify(word)]);
    }
    await redis(cmds);
    return json({ ok: true });
  }
  if (a === 'yapprove' || a === 'yreject') {
    if (!idOk(b.id)) return json({ error: 'bad' }, 400);
    const s = parse(await one(['GET', R.sayP(b.id)]));
    if (!s) { await one(['ZREM', R.SAYP, b.id]); return json({ error: 'gone' }, 404); }
    const cmds = [['DEL', R.sayP(b.id)], ['ZREM', R.SAYP, b.id]];
    if (a === 'yapprove') cmds.push(['LPUSH', R.say(s.w), JSON.stringify({ name: s.name, d: s.d, media: s.media, at: s.at })], ['LTRIM', R.say(s.w), 0, 19]);
    await redis(cmds);
    if (a === 'yreject') await delMedia(s.media);
    return json({ ok: true });
  }
  if (a === 'hide' || a === 'unhide') {
    if (!devOk(b.dev)) return json({ error: 'bad' }, 400);
    await one(a === 'hide' ? ['HSET', R.pl(b.dev), 'hidden', '1'] : ['HDEL', R.pl(b.dev), 'hidden']);
    return json({ ok: true });
  }
  return json({ error: 'bad' }, 400);
}
