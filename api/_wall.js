// Shared helpers for the post wall ("Pahadi Wall"): posts, likes, comments and reports.
// Storage: an Upstash Redis database connected to this project in Vercel (Storage > Upstash for Redis).
// Vercel sets KV_REST_API_URL and KV_REST_API_TOKEN for it; UPSTASH_REDIS_REST_URL / _TOKEN also work.
// Photos go to the same storage as the memory wall (R2 or Vercel Blob), under wall/media/.
import { head } from '@vercel/blob';
import { createHash } from 'node:crypto';
import { r2Ready, r2Key, r2Head } from './_r2.js';
import { PHOTO_MAX, VIDEO_MAX, AUDIO_MAX } from './_yaad.js';

export const WALL_MEDIA = 'wall/media/';
export const DIST = ['Almora', 'Bageshwar', 'Chamoli', 'Champawat', 'Dehradun', 'Haridwar', 'Nainital', 'Pauri Garhwal', 'Pithoragarh', 'Rudraprayag', 'Tehri Garhwal', 'Udham Singh Nagar', 'Uttarkashi'];
export const PAGE = 20;
export const TEXT_MAX = 500;
export const COMMENT_MAX = 300;
export const HIDE_AFTER_REPORTS = 3;
export const AUTO_PER_HOUR = 40;

// Per IP, per hour.
export const LIMITS = { post: 6, comment: 30, like: 200, report: 20, pin: 6 };

const env = (a, b) => String(process.env[a] || process.env[b] || '').trim().replace(/\/+$/, '');
const URL_ = () => env('KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL');
const TOKEN = () => env('KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN');
export const dbReady = () => !!(URL_() && TOKEN());

// Runs several Redis commands in one request. Returns the results in order; throws on a failed command.
export async function redis(cmds) {
  const r = await fetch(URL_() + '/pipeline', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + TOKEN(), 'content-type': 'application/json' },
    body: JSON.stringify(cmds.map((c) => c.map(String)))
  });
  if (!r.ok) throw new Error('db ' + r.status);
  const out = await r.json();
  return out.map((x) => { if (x && x.error) throw new Error('db ' + x.error); return x ? x.result : null; });
}
export const one = async (cmd) => (await redis([cmd]))[0];

// Redis HGETALL comes back as a flat list.
export const pairs = (a) => { const o = {}; if (Array.isArray(a)) for (let i = 0; i + 1 < a.length; i += 2) o[a[i]] = a[i + 1]; return o; };

export const K = {
  post: (id) => 'w:p:' + id,
  likes: (id) => 'w:l:' + id,
  comments: (id) => 'w:c:' + id,
  reports: (id) => 'w:r:' + id,
  pendC: (cid) => 'w:cp:' + cid,
  NEW: 'w:new', TOP: 'w:top', PEND: 'w:pend', CPEND: 'w:cpend',
  tag: (t) => 'w:t:' + t,
  contest: (wk) => 'w:ct:' + wk
};

// Day and week numbers by Indian time; weeks start on Monday. The photo contest runs one theme a week.
const IST = 19800000;
export const dayNo = (t = Date.now()) => Math.floor((t + IST) / 86400000);
export const weekNo = (d) => Math.floor((d + 3) / 7);
export const THEMES = 12;

// Kinds a post can have besides an ordinary post: a grandparents' story or folk song, a photo for this week's contest,
// or a suggestion for the site or for working together for Uttarakhand.
export const TAGS = ['kahani', 'contest', 'sujhav'];
// "yaad" posts come from the memory wall on the home page; visitors can't post with that tag here.
const LISTED = { kahani: 1, sujhav: 1, yaad: 1 };
// Redis commands that put a post into its kind's list when it goes live, and take it out again.
export const liveCmds = (p) => {
  const c = [];
  if (LISTED[p.tag]) c.push(['ZADD', K.tag(p.tag), p.at, p.id]);
  if (p.tag === 'contest' && p.wk) c.push(['ZADD', K.contest(p.wk), p.likes || 0, p.id], ['EXPIRE', K.contest(p.wk), 120 * 86400]);
  return c;
};
export const offCmds = (p) => {
  const c = [];
  if (LISTED[p.tag]) c.push(['ZREM', K.tag(p.tag), p.id]);
  if (p.tag === 'contest' && p.wk) c.push(['ZREM', K.contest(p.wk), p.id]);
  return c;
};

export const clean = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0009\u000b-\u001f\u007f<>]/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max) : '');
export const newId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
export const idOk = (v) => typeof v === 'string' && /^[a-z0-9]{6,12}-[a-z0-9]{1,8}$/.test(v);
export const devOk = (v) => typeof v === 'string' && /^d[a-z0-9]{10,30}$/.test(v);

// A short one-way tag of the sender's network address, for limits only; the address itself is never kept.
export function ipTag(request) {
  const ip = (request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'x').split(',')[0].trim();
  return createHash('sha256').update('su-wall:' + ip).digest('hex').slice(0, 16);
}

// Counts one action for this network address this hour; false when over the limit.
export async function allowed(request, kind) {
  const key = 'w:rl:' + kind + ':' + ipTag(request) + ':' + Math.floor(Date.now() / 3600000);
  const [n] = await redis([['INCR', key], ['EXPIRE', key, 3700]]);
  return n <= LIMITS[kind];
}

// Checks that a link points to a photo, video or audio file this site's upload step stored under wall/media/.
// Returns { url, kind } with kind 'img', 'video' or 'audio', or null.
export async function mediaOk(link) {
  let u;
  try { u = new URL(String(link)); } catch (e) { return null; }
  const key = r2Key(u.href);
  let h = null;
  if (key) {
    if (!r2Ready() || !key.startsWith(WALL_MEDIA)) return null;
    try { h = await r2Head(key); } catch (e) { h = null; }
  } else {
    if (u.protocol !== 'https:' || !u.hostname.endsWith('.public.blob.vercel-storage.com') || !u.pathname.startsWith('/' + WALL_MEDIA) || u.search || u.hash) return null;
    try { h = await head(u.href); } catch (e) { h = null; }
  }
  if (!h) return null;
  const type = String(h.contentType || ''), size = Number(h.size || 0);
  const kind = type.startsWith('image/') ? 'img' : type.startsWith('video/') ? 'video' : type.startsWith('audio/') ? 'audio' : '';
  const max = kind === 'img' ? PHOTO_MAX : kind === 'video' ? VIDEO_MAX : AUDIO_MAX;
  if (!kind || !(size > 0) || size > max) return null;
  return { url: u.href, kind };
}

// What visitors may see of a post.
export const publicPost = (p) => ({
  id: p.id, at: Number(p.at), name: p.name || '', d: Number(p.d), place: p.place || '', text: p.text,
  media: p.media || '', mk: p.media ? (p.mk || 'img') : '', likes: Number(p.likes || 0), cc: Number(p.cc || 0), tag: p.tag || ''
});

export const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status,
  headers: Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' }, headers)
});

export async function body(request, limit) {
  const text = await request.text();
  if (text.length > limit) return null;
  try { return JSON.parse(text); } catch (e) { return null; }
}

export const POST_RULES = `You check posts that visitors send to the public "Pahadi Wall" of Save Uttarakhand, a community website about Uttarakhand, India (Garhwal and Kumaon). Visitors write in Hindi, English, Hinglish, Garhwali or Kumaoni.

Reply "approve" only when ALL of these are true:
- It is about life, places, villages, nature, culture, festivals, food, people, the environment, local problems or good news of Uttarakhand, or a friendly greeting or wish to the hill community. Short and simple is fine.
- It has no abuse, insults, slurs, hate or mockery of any caste, religion, region, gender or group, no sexual content, no violence or threats, no self-harm.
- It is not political campaigning or about a party or politician by name, not religious preaching, not an advert, sale, job offer, money or donation request, lottery, or promotion.
- It does not name or describe a private person in a negative, embarrassing or private way (illness, crime, debts, relationships), and has no one's phone number, address or ID.
- It is not spam, random letters, a test message ("test", "asdf", "hello"), or unrelated to Uttarakhand.
- Talking about a real local problem (a broken road, water shortage, migration, forest fire) is fine when it is calm and names no private person.
- It may be a grandparent's story, a folk tale, a folk song or a memory, told in the post or in an attached recording. That is welcome.
- It may be a suggestion or idea for the Save Uttarakhand website (a new section, a feature, something to fix) or for how people can work together for Uttarakhand. That is welcome too.
- A video or audio clip may be attached; you cannot see or hear it, so judge only the words. A person checks every clip.
- If a photo is attached: it is a real, decent photo that fits (landscape, village, house, people, family, festival, food, animals, nature). No nudity, gore, weapons, hateful symbols, screenshots, documents, ID cards, ads, posters, memes or text-heavy images, and no photo of a child shown in an unsafe or private way.

If anything is unclear or borderline, reply "hold". A person will look at every "hold".
Answer with only JSON: {"decision":"approve" or "hold","reason":"a few English words"}`;

export const COMMENT_RULES = `You check comments that visitors write under posts on the public "Pahadi Wall" of Save Uttarakhand, a community website about Uttarakhand, India. Visitors write in Hindi, English, Hinglish, Garhwali or Kumaoni.

Reply "approve" only when ALL of these are true:
- It is a friendly, respectful reply that fits the post: agreement, a memory, a question, thanks, praise, a wish, or a polite different view.
- It has no abuse, insults, slurs, hate or mockery of anyone or any caste, religion, region, gender or group, no sexual content, no threats.
- It is not political campaigning, religious preaching, an advert, a sale, a money request or promotion, and has no phone number, link, address or ID.
- It does not describe a private person in a negative, embarrassing or private way.
- It is not spam or random letters.

If anything is unclear or borderline, reply "hold". A person will look at every "hold".
Answer with only JSON: {"decision":"approve" or "hold","reason":"a few English words"}`;

// How many posts and comments the AI approved on its own this hour; over the limit, the rest wait for a person.
export async function autoOk() {
  const key = 'w:auto:' + Math.floor(Date.now() / 3600000);
  const [n] = await redis([['INCR', key], ['EXPIRE', key, 3700]]);
  return n <= AUTO_PER_HOUR;
}
