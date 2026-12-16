// The daily page. GET: today's word with its recordings, today's five quiz questions (without answers),
// this phone's answers so far, its streak, and this week's leaderboard.
// POST: answer one question, suggest a word or saying, or send a recording of how a word is said.
import { dbReady, redis, one, pairs, DIST, clean, newId, devOk, mediaOk, json, body } from './_wall.js';
import { R, PER_DAY, dayNo, weekNo, todayQs, QUIZ_BANK, allWords, wordOfDay, streakNow, nameOk, players, allowedRoz } from './_roz.js';

export const maxDuration = 30;

const lg = (v) => (v === 'en' ? 'en' : 'hi');
const parse = (s) => { try { return JSON.parse(s); } catch (e) { return null; } };

async function board(wk) {
  const [dRows, pRows] = await redis([['ZREVRANGE', R.lbd(wk), 0, 12, 'WITHSCORES'], ['ZREVRANGE', R.lbp(wk), 0, 24, 'WITHSCORES']]);
  const dist = [];
  for (let i = 0; i + 1 < (dRows || []).length; i += 2) dist.push({ d: Number(dRows[i]), pts: Number(dRows[i + 1]) });
  const devs = [], pts = {};
  for (let i = 0; i + 1 < (pRows || []).length; i += 2) { devs.push(pRows[i]); pts[pRows[i]] = Number(pRows[i + 1]); }
  const d = dayNo();
  const top = (await players(devs)).map((p, i) => ({ p, dev: devs[i] }))
    .filter((x) => x.p.hidden !== '1')
    .slice(0, 10)
    .map((x) => ({ name: x.p.name || '', d: x.p.d === undefined ? -1 : Number(x.p.d), pts: pts[x.dev], streak: streakNow(x.p, d) }));
  return { dist, top };
}

export async function GET(request) {
  if (!dbReady()) return json({ on: false });
  const q = new URL(request.url).searchParams;
  const L = lg(q.get('lang')), dev = q.get('dev') || '';
  const d = dayNo(), wk = weekNo(d);
  try {
    const list = await allWords();
    const w = wordOfDay(list, d);
    // ?lite=1: only today's word, for the home page.
    if (q.get('lite') === '1') return json({ on: true, day: d, word: w }, 200, { 'cache-control': 'public, s-maxage=300, stale-while-revalidate=600' });
    const idx = todayQs(d);
    const cmds = [['LRANGE', R.say(w.id), 0, 9]];
    if (devOk(dev)) cmds.push(['HGETALL', R.qz(d, dev)], ['HGETALL', R.pl(dev)], ['ZSCORE', R.lbp(wk), dev]);
    const res = await redis(cmds);
    const says = (res[0] || []).map(parse).filter(Boolean).map((s) => ({ name: s.name || '', d: s.d, media: s.media, at: s.at }));
    const qs = idx.map((i) => ({ q: QUIZ_BANK[i][L][0], o: QUIZ_BANK[i][L][1] }));
    let mine = [], me = { streak: 0, best: 0, wk: 0, done: false };
    if (devOk(dev)) {
      const ans = pairs(res[1]), p = pairs(res[2]);
      mine = idx.map((qi, k) => (ans[k] === undefined ? null : { pick: Number(ans[k]), a: QUIZ_BANK[qi].a, ex: QUIZ_BANK[qi][L][2] }));
      me = { streak: streakNow(p, d), best: Number(p.best || 0), wk: Number(res[3] || 0), done: ans.done === '1', name: p.name || '', d: p.d === undefined ? -1 : Number(p.d) };
    }
    const lb = await board(wk);
    return json({ on: true, day: d, word: w, words: list.length, says, qs, mine, me, lb });
  } catch (e) {
    return json({ on: false, error: 'db' }, 503);
  }
}

async function answer(b) {
  const dev = b.dev, i = Number(b.i), pick = Number(b.pick);
  if (!devOk(dev) || !(i >= 0 && i < PER_DAY && Number.isInteger(i)) || !(pick >= 0 && pick < 4 && Number.isInteger(pick))) return json({ error: 'bad' }, 400);
  const L = lg(b.lang), d = dayNo(), wk = weekNo(d);
  const idx = todayQs(d), qi = idx[i];
  const key = R.qz(d, dev);
  const [isNew, , all] = await redis([['HSETNX', key, i, pick], ['EXPIRE', key, 3 * 86400], ['HGETALL', key]]);
  const ans = pairs(all);
  let got = 0; for (let k = 0; k < PER_DAY; k++) if (ans[k] !== undefined) got++;
  if (Number(isNew) === 1 && got === 1) await redis([['INCR', R.cPlay(d)], ['EXPIRE', R.cPlay(d), 120 * 86400]]);
  const mine = Number(ans[i]);
  const out = { ok: true, pick: mine, a: QUIZ_BANK[qi].a, ex: QUIZ_BANK[qi][L][2] };
  let n = 0; for (let k = 0; k < PER_DAY; k++) if (ans[k] !== undefined) n++;
  if (n < PER_DAY) return json(out);
  // Last answer of the day: score it once, update the streak and the week's board.
  const first = await one(['HSETNX', key, 'done', '1']);
  let score = 0; for (let k = 0; k < PER_DAY; k++) if (Number(ans[k]) === QUIZ_BANK[idx[k]].a) score++;
  const p = pairs(await one(['HGETALL', R.pl(dev)]));
  if (!first) return json(Object.assign(out, { done: true, score, streak: streakNow(p, d) }));
  const name = clean(b.name, 24), dist = Number(b.d);
  const last = Number(p.last || -9);
  const streak = last === d - 1 ? Number(p.streak || 0) + 1 : last === d ? Number(p.streak || 1) : 1;
  const best = Math.max(streak, Number(p.best || 0));
  const set = ['HSET', R.pl(dev), 'last', d, 'streak', streak, 'best', best];
  if (nameOk(name)) set.push('name', name);
  const dOk = Number.isInteger(dist) && dist >= 0 && dist < DIST.length;
  if (dOk) set.push('d', dist);
  const cmds = [set, ['EXPIRE', R.pl(dev), 120 * 86400], ['INCR', R.cDone(d)], ['EXPIRE', R.cDone(d), 120 * 86400]];
  if (streak >= 2) cmds.push(['INCR', R.cBack(d)], ['EXPIRE', R.cBack(d), 120 * 86400]);
  // A full score gets a bonus point; a streak of a week or more gets one more.
  const pts = score + (score === PER_DAY ? 1 : 0) + (streak >= 7 ? 1 : 0);
  if (pts > 0) {
    cmds.push(['ZINCRBY', R.lbp(wk), pts, dev], ['EXPIRE', R.lbp(wk), 40 * 86400]);
    const home = dOk ? dist : (p.d !== undefined ? Number(p.d) : -1);
    if (home >= 0) cmds.push(['ZINCRBY', R.lbd(wk), pts, home], ['EXPIRE', R.lbd(wk), 40 * 86400]);
  }
  await redis(cmds);
  return json(Object.assign(out, { done: true, score, pts, streak, best }));
}

async function suggest(request, b) {
  const kind = b.kind === 'k' ? 'k' : 'w';
  const text = clean(b.text, kind === 'k' ? 160 : 40), mean = clean(b.mean, 200);
  const lgv = ['ga', 'ku', 'both', 'other'].includes(b.lg) ? b.lg : 'other';
  if (text.length < 2 || mean.length < 2) return json({ error: 'fill' }, 400);
  if (b.website) return json({ ok: true });
  if (!(await allowedRoz(request, 'suggest'))) return json({ error: 'slow' }, 429);
  const id = newId(), at = Date.now();
  const rec = { id, at, kind, text, mean, lg: lgv, name: clean(b.name, 24), d: Number.isInteger(Number(b.d)) ? Number(b.d) : -1, lang: lg(b.lang) };
  await redis([['SET', R.sug(id), JSON.stringify(rec), 'EX', 90 * 86400], ['ZADD', R.SUGP, at, id]]);
  return json({ ok: true, held: true });
}

async function say(request, b) {
  const list = await allWords();
  const w = list.find((x) => x.id === b.w);
  if (!w) return json({ error: 'bad' }, 400);
  if (!(await allowedRoz(request, 'say'))) return json({ error: 'slow' }, 429);
  const m = await mediaOk(b.media);
  if (!m || m.kind !== 'audio') return json({ error: 'media' }, 400);
  const id = newId(), at = Date.now();
  const rec = { id, at, w: w.id, word: w.w, media: m.url, name: clean(b.name, 24), d: Number.isInteger(Number(b.d)) ? Number(b.d) : -1 };
  await redis([['SET', R.sayP(id), JSON.stringify(rec), 'EX', 90 * 86400], ['ZADD', R.SAYP, at, id]]);
  return json({ ok: true, held: true });
}

// Site visitors, shown in every page's footer. Each phone or computer counts once in all and once a
// day (a HyperLogLog, so the count stays small however many come). Pages call this once a session.
const VK = 'su:visit:all', VD = (d) => 'su:visit:d:' + d;
async function visit(request, b) {
  if (!devOk(b.dev)) return json({ error: 'bad' }, 400);
  const kd = VD(dayNo());
  const add = await allowedRoz(request, 'visit');
  const cmds = add ? [['PFADD', VK, b.dev], ['PFADD', kd, b.dev], ['EXPIRE', kd, 259200]] : [];
  const out = await redis(cmds.concat([['PFCOUNT', VK], ['PFCOUNT', kd]]));
  const total = Number(out[out.length - 2]) || 0, today = Number(out[out.length - 1]) || 0;
  return json({ ok: true, total, today }, 200, { 'cache-control': 'no-store' });
}

export async function POST(request) {
  if (!dbReady()) return json({ error: 'off' }, 503);
  const b = await body(request, 3000);
  if (!b) return json({ error: 'bad' }, 400);
  try {
    if (b.act === 'ans') {
      if (!(await allowedRoz(request, 'ans'))) return json({ error: 'slow' }, 429);
      return await answer(b);
    }
    if (b.act === 'visit') return await visit(request, b);
    if (b.act === 'suggest') return await suggest(request, b);
    if (b.act === 'say') return await say(request, b);
    return json({ error: 'bad' }, 400);
  } catch (e) {
    return json({ error: 'db' }, 503);
  }
}
