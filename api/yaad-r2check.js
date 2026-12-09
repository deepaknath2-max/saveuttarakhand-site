// Temporary: checks an uploaded R2 test file the way a memory post does, then removes it. Only touches files under 100 bytes. Removed after the test.
import { r2Ready, r2Key, r2Head, r2Delete } from './_r2.js';
export async function GET(req) {
  const u = new URL(req.url).searchParams.get('u') || '';
  const key = r2Key(u);
  const out = { ready: r2Ready(), keyOk: !!key };
  if (key) {
    const h = await r2Head(key).catch(() => null);
    out.head = h;
    out.kind = h && h.contentType.startsWith('image/') ? 'img' : h && h.contentType.startsWith('video/') ? 'video' : '';
    if (h && h.size < 100) out.deleted = await r2Delete(key).catch(() => false);
  }
  return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}
