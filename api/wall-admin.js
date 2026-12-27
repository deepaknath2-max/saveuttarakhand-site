// Approval desk for the post wall. Every call needs the same YAAD_ADMIN_KEY password as the memory wall.
import { del } from '@vercel/blob';
import { aiReady } from './_ai.js';
import { r2Key, r2Delete } from './_r2.js';
import { adminOk, adminWant } from './_yaad.js';
import { dbReady, redis, one, pairs, K, idOk, json, body, liveCmds, offCmds } from './_wall.js';

const off = () => json({ error: 'off', db: dbReady(), key: !!process.env.YAAD_ADMIN_KEY }, 503);

async function delPhoto(u) {
  if (!u) return;
  const k = r2Key(u);
  try { if (k) await r2Delete(k); else await del(u); } catch (e) { /* tidied later */ }
}

async function gate(request) {
  if (!dbReady() || !process.env.YAAD_ADMIN_KEY) return off();
  if (adminWant().length < 8) return json({ error: 'short' }, 503);
  if (!adminOk(request)) return json({ error: 'key' }, 401);
  return null;
}

export async function GET(request) {
  const g = await gate(request); if (g) return g;
  const [pIds, cIds, liveIds] = await redis([['ZRANGE', K.PEND, 0, 99], ['ZRANGE', K.CPEND, 0, 99], ['ZREVRANGE', K.NEW, 0, 49]]);
  const ids = (pIds || []).concat(liveIds || []);
  const rows = ids.length ? await redis(ids.map((id) => ['HGETALL', K.post(id)])) : [];
  const posts = rows.map(pairs);
  const pending = posts.slice(0, (pIds || []).length).filter((p) => p.id);
  const live = posts.slice((pIds || []).length).filter((p) => p.id);
  const cRows = (cIds || []).length ? await redis(cIds.map((c) => ['GET', K.pendC(c)])) : [];
  const comments = cRows.map((s) => { try { return JSON.parse(s); } catch (e) { return null; } }).filter(Boolean);
  return json({ pending, comments, live, ai: aiReady() });
}

async function dropPost(id) {
  const p = pairs(await one(['HGETALL', K.post(id)]));
  await redis([['DEL', K.post(id), K.likes(id), K.comments(id), K.reports(id)], ['ZREM', K.NEW, id], ['ZREM', K.TOP, id], ['ZREM', K.PEND, id]].concat(offCmds(p)));
  // A memory's photo also belongs to the memory wall on the home page, so it stays.
  if (p.tag !== 'yaad') await delPhoto(p.media);
}

export async function POST(request) {
  const g = await gate(request); if (g) return g;
  const b = await body(request, 2000);
  if (!b) return json({ error: 'bad' }, 400);
  const a = b.action;
  if (a === 'approve' || a === 'reject' || a === 'remove') {
    if (!idOk(b.id)) return json({ error: 'bad' }, 400);
    const p = pairs(await one(['HGETALL', K.post(b.id)]));
    if (!p.id) return json({ error: 'gone' }, 404);
    if (a === 'approve') {
      await redis([['HSET', K.post(b.id), 'st', 'live', 'why', 'approved by admin'], ['ZREM', K.PEND, b.id], ['ZADD', K.NEW, p.at, b.id], ['ZADD', K.TOP, p.likes || 0, b.id], ['DEL', K.reports(b.id)]].concat(liveCmds(p)));
    } else await dropPost(b.id);
    return json({ ok: true });
  }
  if (a === 'capprove' || a === 'creject') {
    if (!idOk(b.cid)) return json({ error: 'bad' }, 400);
    const raw = await one(['GET', K.pendC(b.cid)]);
    if (!raw) return json({ error: 'gone' }, 404);
    const c = JSON.parse(raw);
    const cmds = [['DEL', K.pendC(b.cid)], ['ZREM', K.CPEND, b.cid]];
    if (a === 'capprove') {
      const st = await one(['HGET', K.post(c.pid), 'st']);
      if (st) cmds.push(['LPUSH', K.comments(c.pid), JSON.stringify({ cid: c.cid, at: c.at, name: c.name, text: c.text })], ['HINCRBY', K.post(c.pid), 'cc', 1], ['DEL', K.reports(c.pid) + ':' + c.cid]);
    }
    await redis(cmds);
    return json({ ok: true });
  }
  if (a === 'cremove') {
    if (!idOk(b.id) || !idOk(b.cid)) return json({ error: 'bad' }, 400);
    const list = (await one(['LRANGE', K.comments(b.id), 0, 199])) || [];
    const raw = list.find((s) => { try { return JSON.parse(s).cid === b.cid; } catch (e) { return false; } });
    if (!raw) return json({ error: 'gone' }, 404);
    const n = await one(['LREM', K.comments(b.id), 1, raw]);
    if (n) await one(['HINCRBY', K.post(b.id), 'cc', -1]);
    return json({ ok: true });
  }
  return json({ error: 'bad' }, 400);
}
