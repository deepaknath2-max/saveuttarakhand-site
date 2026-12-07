// Approval desk for the memory wall. Every call needs the YAAD_ADMIN_KEY password in the x-yaad-key header.
import { list, del } from '@vercel/blob';
import { aiReady } from './_ai.js';
import { json, ready, adminOk, adminWant, readJson, readWall, writeWall, body, publicItem, PENDING, MEDIA } from './_yaad.js';

const off = () => json({ error: 'off', blob: ready(), key: !!process.env.YAAD_ADMIN_KEY }, 503);

export async function GET(request) {
  if (!ready() || !process.env.YAAD_ADMIN_KEY) return off();
  if (adminWant().length < 8) return json({ error: 'short' }, 503);
  if (!adminOk(request)) return json({ error: 'key' }, 401);
  const res = await list({ prefix: PENDING, limit: 200 });
  const pending = [];
  for (const b of res.blobs) {
    const p = await readJson(b.url, false);
    if (p && p.id) pending.push(p);
  }
  pending.sort((a, b) => a.at - b.at);
  const wall = await readWall(true);
  // Tidy up uploads older than a day that no memory points to (abandoned or rejected forms).
  let tidied = 0;
  try {
    const used = new Set(pending.concat(wall.items).map((x) => x.media).filter(Boolean));
    const media = await list({ prefix: MEDIA, limit: 1000 });
    const old = media.blobs.filter((b) => !used.has(b.url) && Date.now() - new Date(b.uploadedAt).getTime() > 86400000).map((b) => b.url);
    if (old.length) { await del(old); tidied = old.length; }
  } catch (e) { /* tidying is optional */ }
  return json({ pending, wall: wall.items, tidied, ai: aiReady() });
}

export async function POST(request) {
  if (!ready() || !process.env.YAAD_ADMIN_KEY) return off();
  if (adminWant().length < 8) return json({ error: 'short' }, 503);
  if (!adminOk(request)) return json({ error: 'key' }, 401);
  const b = await body(request, 2000);
  const id = b && typeof b.id === 'string' && /^[a-z0-9]{6,12}-[a-z0-9]{1,8}$/.test(b.id) ? b.id : '';
  if (!id) return json({ error: 'bad' }, 400);
  if (b.action === 'approve' || b.action === 'reject') {
    const path = PENDING + id + '.json';
    const p = await readJson(path, true);
    if (!p) return json({ error: 'gone' }, 404);
    if (b.action === 'approve') {
      const wall = await readWall(true);
      const items = [publicItem(p)].concat(wall.items.filter((x) => x.id !== id));
      await writeWall(items);
      await del(path);
    } else {
      await del(p.media ? [path, p.media] : [path]);
    }
    return json({ ok: true });
  }
  if (b.action === 'hide') {
    const wall = await readWall(true);
    const it = wall.items.find((x) => x.id === id);
    if (!it) return json({ error: 'gone' }, 404);
    await writeWall(wall.items.filter((x) => x.id !== id));
    if (it.media) await del(it.media);
    return json({ ok: true });
  }
  return json({ error: 'bad' }, 400);
}
