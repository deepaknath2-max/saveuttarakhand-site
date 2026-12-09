// Temporary check that the R2 keys can write to the bucket. Removed once uploads work.
import { AwsClient } from 'aws4fetch';
const env = (k) => String(process.env[k] || '').trim();
const code = (t) => ((t || '').match(/<Code>([^<]{0,60})<\/Code>/) || [])[1] || '';
export async function GET() {
  const id = env('R2_ACCESS_KEY_ID'), sec = env('R2_SECRET_ACCESS_KEY'), acc = env('CF_ACCOUNT_ID').toLowerCase();
  const out = { idLen: id.length, idHex: /^[0-9a-f]+$/i.test(id), secLen: sec.length, secHex: /^[0-9a-f]+$/i.test(sec), accOk: /^[0-9a-f]{32}$/.test(acc) };
  try {
    const aws = new AwsClient({ accessKeyId: id, secretAccessKey: sec, service: 's3', region: 'auto' });
    const u = 'https://' + acc + '.r2.cloudflarestorage.com/saveuttarakhand-media/yaad/check/ping.txt';
    const p = await aws.fetch(u, { method: 'PUT', headers: { 'content-type': 'text/plain' }, body: 'ok' });
    out.put = p.status; out.putCode = code(await p.text());
    const h = await aws.fetch(u, { method: 'HEAD' }); out.head = h.status;
    const d = await aws.fetch(u, { method: 'DELETE' }); out.del = d.status; out.delCode = code(await d.text());
  } catch (e) { out.err = String(e && e.message || e).slice(0, 120); }
  return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}
