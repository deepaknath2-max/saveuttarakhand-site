// The post wall. GET: posts (newest or most liked), one post, or a post's comments.
// POST: a visitor sends a post or comment, likes or unlikes, or reports something.
// Posts and comments go up at once only when the AI check finds them clearly fine; the rest wait on the approval page.
import { aiReady, aiCheck } from './_ai.js';
import {
  dbReady, redis, one, pairs, K, DIST, PAGE, TEXT_MAX, COMMENT_MAX, HIDE_AFTER_REPORTS,
  clean, newId, idOk, devOk, allowed, mediaOk, publicPost, json, body, POST_RULES, COMMENT_RULES, autoOk,
  TAGS, THEMES, dayNo, weekNo, liveCmds, offCmds
} from './_wall.js';

// The AI check can take up to 25 seconds; give the function room so a slow check never cuts a post off.
export const maxDuration = 60;

const off = () => json({ on: false, items: [] }, 200, { 'cache-control': 'public, s-maxage=300' });

async function postsByIds(ids) {
  if (!ids.length) return [];
  const rows = await redis(ids.map((id) => ['HGETALL', K.post(id)]));
  return rows.map(pairs).filter((p) => p.id && p.st === 'live').map(publicPost);
}

export async function GET(request) {
  if (!dbReady()) return off();
  const q = new URL(request.url).searchParams;
  try {
    if (q.get('c')) {
      const id = q.get('c');
      if (!idOk(id)) return json({ error: 'bad' }, 400);
      const list = await one(['LRANGE', K.comments(id), 0, 99]);
      const items = (list || []).map((s) => { try { return JSON.parse(s); } catch (e) { return null; } }).filter(Boolean);
      return json({ on: true, items }, 200, { 'cache-control': 'public, s-maxage=15, stale-while-revalidate=60' });
    }
    if (q.get('post')) {
      const id = q.get('post');
      if (!idOk(id)) return json({ error: 'bad' }, 400);
      const items = await postsByIds([id]);
      return json({ on: true, items }, 200, { 'cache-control': 'public, s-maxage=30' });
    }
    const top = q.get('sort') === 'top';
    const o = Math.max(0, Math.min(2000, parseInt(q.get('o') || '0', 10) || 0));
    const tag = q.get('tag');
    if (tag === 'kahani' || tag === 'contest' || tag === 'sujhav' || tag === 'yaad') {
      const wk = weekNo(dayNo());
      const key = tag === 'contest' ? K.contest(wk) : K.tag(tag);
      const [ids2, prevIds] = await redis([['ZREVRANGE', key, o, o + PAGE - 1], ['ZREVRANGE', K.contest(wk - 1), 0, 2]]);
      const items = await postsByIds(ids2 || []);
      const out = { on: true, ai: aiReady(), items, more: (ids2 || []).length === PAGE, tag };
      if (tag === 'contest') Object.assign(out, { wk, theme: wk % THEMES, prevTheme: (wk - 1) % THEMES, prev: o ? [] : await postsByIds(prevIds || []) });
      return json(out, 200, { 'cache-control': 'public, s-maxage=15, stale-while-revalidate=60' });
    }
    const ids = await one(['ZREVRANGE', top ? K.TOP : K.NEW, o, o + PAGE - 1]);
    const items = await postsByIds(ids || []);
    return json({ on: true, ai: aiReady(), items, more: (ids || []).length === PAGE }, 200, { 'cache-control': 'public, s-maxage=15, stale-while-revalidate=60' });
  } catch (e) {
    return json({ on: true, items: [], error: 'db' }, 200, { 'cache-control': 'public, s-maxage=10' });
  }
}

async function check(rec, rules, text) {
  if (!aiReady()) return { decision: 'hold', reason: 'AI not set up' };
  return aiCheck(rec, '', { rules, text });
}

async function newPost(request, b) {
  if (!(await allowed(request, 'post'))) return json({ error: 'slow' }, 429);
  const name = clean(b.name, 28), place = clean(b.place, 40), text = clean(b.text, TEXT_MAX);
  const d = Number(b.d);
  if (!text || text.length < 2 || !Number.isInteger(d) || d < 0 || d >= DIST.length) return json({ error: 'bad' }, 400);
  let media = '', mk = '';
  if (b.media) { const m = await mediaOk(b.media); if (!m) return json({ error: 'media' }, 400); media = m.url; mk = m.kind; }
  const tag = TAGS.includes(b.tag) ? b.tag : '';
  if (tag === 'contest' && mk !== 'img') return json({ error: 'contest-photo' }, 400);
  const wk = tag === 'contest' ? weekNo(dayNo()) : '';
  const id = newId(), at = Date.now();
  const rec = { name, village: place || DIST[d], text, kind: mk, media };
  const attached = mk === 'img' ? 'a photo (shown)' : mk === 'video' ? 'a video clip (not shown)' : mk === 'audio' ? 'an audio clip (not shown)' : 'nothing';
  // Saved first as waiting for approval, so the post is never lost if the AI check is slow or fails.
  const fields = ['id', id, 'at', at, 'name', name, 'place', place, 'd', d, 'text', text, 'media', media, 'mk', mk, 'likes', 0, 'cc', 0, 'tag', tag, 'wk', wk, 'st', 'pend', 'why', 'AI check did not finish'];
  await redis([['HSET', K.post(id)].concat(fields), ['ZADD', K.PEND, at, id]]);
  const v = await check(rec, POST_RULES, `Name: ${name || '(none)'}\nPlace: ${place || '(none)'}\nDistrict: ${DIST[d]}\nKind: ${tag === 'kahani' ? 'a story or folk song' : tag === 'contest' ? 'a photo for the weekly photo contest' : tag === 'sujhav' ? 'a suggestion for the website or for working together for Uttarakhand' : 'ordinary post'}\nPost: ${text}\nAttached: ${attached}`);
  const live = v.decision === 'approve' && (await autoOk());
  const why = live ? 'AI approved' : (v.decision === 'approve' ? 'AI said fine, but too many auto-approvals this hour' : (v.reason === 'video' || v.reason === 'audio' ? 'A person checks every ' + v.reason + ' clip' : 'AI held it: ' + (v.reason || 'unsure')));
  if (live) await redis([['HSET', K.post(id), 'st', 'live', 'why', why], ['ZREM', K.PEND, id], ['ZADD', K.NEW, at, id], ['ZADD', K.TOP, 0, id]].concat(liveCmds({ id, at, tag, wk, likes: 0 })));
  else await redis([['HSET', K.post(id), 'why', why]]);
  return json({ ok: true, id, live });
}

async function like(request, b, on) {
  if (!idOk(b.id) || !devOk(b.dev)) return json({ error: 'bad' }, 400);
  if (!(await allowed(request, 'like'))) return json({ error: 'slow' }, 429);
  const p = pairs(await one(['HGETALL', K.post(b.id)]));
  if (p.st !== 'live') return json({ error: 'gone' }, 404);
  const changed = await one([on ? 'SADD' : 'SREM', K.likes(b.id), b.dev]);
  if (changed) {
    const cmds = [['HINCRBY', K.post(b.id), 'likes', on ? 1 : -1], ['ZINCRBY', K.TOP, on ? 1 : -1, b.id]];
    if (p.tag === 'contest' && p.wk) cmds.push(['ZINCRBY', K.contest(p.wk), on ? 1 : -1, b.id]);
    await redis(cmds);
  }
  const n = await one(['HGET', K.post(b.id), 'likes']);
  return json({ ok: true, likes: Math.max(0, Number(n || 0)) });
}

async function comment(request, b) {
  if (!idOk(b.id)) return json({ error: 'bad' }, 400);
  if (!(await allowed(request, 'comment'))) return json({ error: 'slow' }, 429);
  const name = clean(b.name, 28), text = clean(b.text, COMMENT_MAX).replace(/\n+/g, ' ');
  if (!text) return json({ error: 'bad' }, 400);
  const p = pairs(await one(['HGETALL', K.post(b.id)]));
  if (p.st !== 'live') return json({ error: 'gone' }, 404);
  const cid = newId(), at = Date.now();
  const c = { cid, at, name, text };
  const v = await check({ name, village: p.place || DIST[Number(p.d)] || '', text }, COMMENT_RULES, `Post: ${String(p.text).slice(0, 300)}\nComment by: ${name || '(none)'}\nComment: ${text}`);
  const live = v.decision === 'approve' && (await autoOk());
  if (live) await redis([['LPUSH', K.comments(b.id), JSON.stringify(c)], ['LTRIM', K.comments(b.id), 0, 199], ['HINCRBY', K.post(b.id), 'cc', 1]]);
  else await redis([['SET', K.pendC(cid), JSON.stringify(Object.assign({ pid: b.id, why: 'AI held it: ' + (v.reason || 'unsure') }, c))], ['ZADD', K.CPEND, at, cid]]);
  return json({ ok: true, cid, live, item: live ? c : null });
}

async function report(request, b) {
  if (!idOk(b.id) || !devOk(b.dev)) return json({ error: 'bad' }, 400);
  if (!(await allowed(request, 'report'))) return json({ error: 'slow' }, 429);
  if (b.cid) {
    if (!idOk(b.cid)) return json({ error: 'bad' }, 400);
    const key = K.reports(b.id) + ':' + b.cid;
    const [, n] = await redis([['SADD', key, b.dev], ['SCARD', key], ['EXPIRE', key, 60 * 86400]]);
    if (n >= HIDE_AFTER_REPORTS) {
      const list = (await one(['LRANGE', K.comments(b.id), 0, 199])) || [];
      const raw = list.find((s) => { try { return JSON.parse(s).cid === b.cid; } catch (e) { return false; } });
      if (raw) {
        const c = JSON.parse(raw);
        const removed = await one(['LREM', K.comments(b.id), 1, raw]);
        const cmds = [['SET', K.pendC(b.cid), JSON.stringify(Object.assign({ pid: b.id, why: n + ' reports from visitors' }, c))], ['ZADD', K.CPEND, Date.now(), b.cid]];
        if (removed) cmds.push(['HINCRBY', K.post(b.id), 'cc', -1]);
        await redis(cmds);
      }
    }
    return json({ ok: true });
  }
  const [, n, raw] = await redis([['SADD', K.reports(b.id), b.dev], ['SCARD', K.reports(b.id)], ['HGETALL', K.post(b.id)]]);
  const p = pairs(raw);
  if (n >= HIDE_AFTER_REPORTS && p.st === 'live') {
    await redis([['HSET', K.post(b.id), 'st', 'pend', 'why', n + ' reports from visitors'], ['ZREM', K.NEW, b.id], ['ZREM', K.TOP, b.id], ['ZADD', K.PEND, Date.now(), b.id]].concat(offCmds(p)));
  }
  return json({ ok: true });
}

export async function POST(request) {
  if (!dbReady()) return json({ on: false }, 503);
  const b = await body(request, 6000);
  if (!b || typeof b !== 'object') return json({ error: 'bad' }, 400);
  if (b.website) return json({ ok: true }); // filled only by bots
  try {
    if (b.act === 'post') return await newPost(request, b);
    if (b.act === 'like') return await like(request, b, true);
    if (b.act === 'unlike') return await like(request, b, false);
    if (b.act === 'comment') return await comment(request, b);
    if (b.act === 'report') return await report(request, b);
    return json({ error: 'bad' }, 400);
  } catch (e) {
    return json({ error: 'db' }, 500);
  }
}
