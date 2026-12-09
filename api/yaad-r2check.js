// Temporary check that the R2 keys can write to the bucket. Shows only lengths and shapes, never the keys. Removed once uploads work.
import { AwsClient } from 'aws4fetch';
const raw = (k) => String(process.env[k] || '');
const code = (t) => ((t || '').match(/<Code>([^<]{0,60})<\/Code>/) || [])[1] || '';
async function tryKeys(id, sec, acc) {
  const aws = new AwsClient({ accessKeyId: id, secretAccessKey: sec, service: 's3', region: 'auto' });
  const u = 'https://' + acc + '.r2.cloudflarestorage.com/saveuttarakhand-media/yaad/check/ping.txt';
  const p = await aws.fetch(u, { method: 'PUT', headers: { 'content-type': 'text/plain' }, body: 'ok' });
  const out = { put: p.status, putCode: code(await p.text()) };
  if (p.ok) { const d = await aws.fetch(u, { method: 'DELETE' }); out.del = d.status; }
  return out;
}
export async function GET() {
  const id = raw('R2_ACCESS_KEY_ID').trim(), s = raw('R2_SECRET_ACCESS_KEY'), acc = raw('CF_ACCOUNT_ID').trim().toLowerCase();
  const hex64 = s.match(/[0-9a-f]{64}/gi) || [];
  const out = {
    env: process.env.VERCEL_ENV || '', deployedCommit: (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7),
    idLen: id.length, secLen: s.length, secTrimLen: s.trim().length, secLines: s.split(/\r?\n/).length,
    secHasSpace: /\s/.test(s.trim()), secQuoted: /^\s*["']/.test(s), secHex64Runs: hex64.length,
    secLooksBase64: /^[A-Za-z0-9+/=_-]+$/.test(s.trim()), secHasDots: (s.match(/\./g) || []).length,
    secHasLabel: /secret|access|key|token|=|:/i.test(s),
  };
  try { out.asSaved = await tryKeys(id, s.trim(), acc); } catch (e) { out.asSavedErr = String(e.message).slice(0, 80); }
  if (hex64.length === 1) { try { out.hex64Only = await tryKeys(id, hex64[0], acc); } catch (e) { out.hex64Err = String(e.message).slice(0, 80); } }
  return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}
