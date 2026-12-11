// Approval page for the village map: pins waiting for a person, the newest pins on the map, approve, reject, remove.
import { adminOk, adminWant } from './_yaad.js';
import { dbReady, idOk, json, body } from './_wall.js';
import { G, hashVals, redis, one, parse } from './_gaon.js';
import { del } from '@vercel/blob';
import { r2Key, r2Delete } from './_r2.js';

async function delPhoto(u) {
  if (!u) return;
  const k = r2Key(u);
  try { if (k) await r2Delete(k); else await del(u); } catch (e) { /* tidied later */ }
}

async function gate(request) {
  if (!dbReady()) return json({ error: 'off' }, 503);
  if (adminWant().length < 8) return json({ error: 'short' }, 503);
  if (!adminOk(request)) return json({ error: 'key' }, 401);
  return null;
}

export async function GET(request) {
  const g = await gate(request); if (g) return g;
  const [pending, live] = await Promise.all([hashVals(G.PEND), hashVals(G.LIVE)]);
  pending.sort((a, b) => a.at - b.at);
  live.sort((a, b) => b.at - a.at);
  return json({ pending: pending.slice(0, 100), live: live.slice(0, 60), total: live.length });
}

export async function POST(request) {
  const g = await gate(request); if (g) return g;
  const b = await body(request, 2000);
  if (!b || !idOk(b.id)) return json({ error: 'bad' }, 400);
  const [pRaw, lRaw] = await redis([['HGET', G.PEND, b.id], ['HGET', G.LIVE, b.id]]);
  const p = parse(pRaw || lRaw);
  if (!p) return json({ error: 'gone' }, 404);
  if (b.action === 'approve') {
    p.why = 'approved by admin';
    await redis([['HSET', G.LIVE, b.id, JSON.stringify(p)], ['HDEL', G.PEND, b.id], ['DEL', G.rep(b.id)]]);
    return json({ ok: true });
  }
  if (b.action === 'reject' || b.action === 'remove') {
    await redis([['HDEL', G.PEND, b.id], ['HDEL', G.LIVE, b.id], ['DEL', G.rep(b.id)]]);
    await delPhoto(p.media);
    return json({ ok: true });
  }
  return json({ error: 'bad' }, 400);
}
