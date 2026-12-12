// Cloudflare R2 for visitors' photos and videos (bucket saveuttarakhand-media, served at media.saveuttarakhand.org).
// Needs R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and CF_ACCOUNT_ID in Vercel. Without them uploads stay on Vercel Blob.
import { AwsClient } from 'aws4fetch';

export const R2_BUCKET = 'saveuttarakhand-media';
export const R2_PUBLIC = 'https://media.saveuttarakhand.org';
const env = (k) => String(process.env[k] || '').trim();

export const r2Ready = () => !!(env('R2_ACCESS_KEY_ID') && env('R2_SECRET_ACCESS_KEY') && /^[0-9a-f]{32}$/i.test(env('CF_ACCOUNT_ID')));

let client = null;
const aws = () => client || (client = new AwsClient({ accessKeyId: env('R2_ACCESS_KEY_ID'), secretAccessKey: env('R2_SECRET_ACCESS_KEY'), service: 's3', region: 'auto' }));
const endpoint = (key) => 'https://' + env('CF_ACCOUNT_ID').toLowerCase() + '.r2.cloudflarestorage.com/' + R2_BUCKET + '/' + key;

// A link the visitor's browser can PUT one file to for the next few minutes, with exactly this content type.
export async function presignPut(key, type, seconds = 900) {
  const u = new URL(endpoint(key));
  u.searchParams.set('X-Amz-Expires', String(seconds));
  const signed = await aws().sign(u.href, { method: 'PUT', headers: { 'content-type': type }, aws: { signQuery: true, allHeaders: true } });
  return signed.url;
}

// Size and type of a stored file, or null if it isn't there.
export async function r2Head(key) {
  const r = await aws().fetch(endpoint(key), { method: 'HEAD' });
  if (!r.ok) return null;
  return { size: Number(r.headers.get('content-length') || 0), contentType: (r.headers.get('content-type') || '').split(';')[0] };
}

export async function r2Delete(key) {
  const r = await aws().fetch(endpoint(key), { method: 'DELETE' });
  return r.ok || r.status === 404;
}

// The object key for one of our public R2 links, or '' for any other link.
export function r2Key(url) {
  let u;
  try { u = new URL(String(url)); } catch (e) { return ''; }
  if (u.origin !== R2_PUBLIC || u.search || u.hash) return '';
  const key = u.pathname.slice(1);
  return /^(yaad|wall)\/media\/m\d{10,14}-[a-z0-9]{6,16}\.[a-z0-9]{2,4}$/.test(key) ? key : '';
}

// Small JSON files the site keeps for itself (for example the news cache), read and written with the same keys.
export async function r2GetJson(key) {
  const r = await aws().fetch(endpoint(key), { method: 'GET' });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('r2 get ' + r.status);
  try { return JSON.parse(await r.text()); } catch (e) { return null; }
}

export async function r2PutJson(key, obj) {
  const r = await aws().fetch(endpoint(key), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj) });
  if (!r.ok) throw new Error('r2 put ' + r.status);
  return true;
}

// Keeps slow work running after the answer has gone out, where Vercel allows it (its waitUntil).
// Returns false where it can't, so the caller can do the work before answering instead.
export function inBackground(promise) {
  try {
    const ctx = globalThis[Symbol.for('@vercel/request-context')]?.get?.();
    if (ctx && typeof ctx.waitUntil === 'function') { ctx.waitUntil(promise.catch(() => {})); return true; }
  } catch (e) { /* not on Vercel */ }
  return false;
}
