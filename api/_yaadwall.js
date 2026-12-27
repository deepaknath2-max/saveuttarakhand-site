// Links the memory wall ("Mera gaon, meri yaad") to the Pahadi Wall.
// Every memory that is live on the memory wall also gets a Pahadi Wall post (tag "yaad"),
// so visitors can like and comment on it. Only what the person shared for the memory goes over:
// name, village, district, text and the photo or video. The post id is "y" + the memory id.
import { dbReady, redis, pairs, K, idOk, offCmds } from './_wall.js';

export const SEEN = 'w:yaadids'; // memory ids already brought over (kept after removal, so a removed post stays removed)
export const postId = (memId) => 'y' + memId;
// Test memories that should never be on the Pahadi Wall (the site builder's own test upload).
const SKIP = new Set(['mxdbk6qe-66fz7z']);

// Adds the given memory-wall items that are not on the Pahadi Wall yet. Returns how many were added.
export async function yaadToWall(items) {
  if (!dbReady()) return 0;
  for (const m of items || []) {
    if (m && SKIP.has(m.id) && Number((await redis([['EXISTS', K.post(postId(m.id))]]))[0])) await yaadOffWall(m.id);
  }
  const list = (items || []).filter((m) => m && typeof m.id === 'string' && !SKIP.has(m.id) && idOk(postId(m.id)) && m.text);
  if (!list.length) return 0;
  const seen = await redis(list.map((m) => ['SISMEMBER', SEEN, m.id]));
  const add = list.filter((m, i) => !Number(seen[i]));
  if (!add.length) return 0;
  const cmds = [];
  for (const m of add) {
    const id = postId(m.id), at = Number(m.at) || Date.now();
    const d = Number.isInteger(Number(m.d)) ? Number(m.d) : 0;
    const mk = m.media ? (m.kind === 'video' ? 'video' : 'img') : '';
    cmds.push(
      ['HSET', K.post(id), 'id', id, 'at', at, 'name', String(m.name || '').slice(0, 28), 'place', String(m.village || '').slice(0, 40), 'd', d,
        'text', String(m.text).slice(0, 500), 'media', m.media || '', 'mk', mk, 'likes', 0, 'cc', 0, 'tag', 'yaad', 'wk', '', 'st', 'live',
        'why', 'Memory from the home page wall', 'yid', m.id],
      ['ZADD', K.NEW, at, id], ['ZADD', K.TOP, 0, id], ['ZADD', K.tag('yaad'), at, id], ['SADD', SEEN, m.id]
    );
  }
  // Never overwrite a post that already exists (likes and comments stay).
  const exists = await redis(add.map((m) => ['EXISTS', K.post(postId(m.id))]));
  const keep = [];
  add.forEach((m, i) => { if (!Number(exists[i])) keep.push(...cmds.slice(i * 5, i * 5 + 5)); else keep.push(['SADD', SEEN, m.id]); });
  if (keep.length) await redis(keep);
  return add.filter((m, i) => !Number(exists[i])).length;
}

// Takes a memory's post off the Pahadi Wall (used when the memory is hidden on the approval page).
// The photo is not deleted here; the memory wall's own hide step handles its files.
export async function yaadOffWall(memId) {
  if (!dbReady()) return;
  const id = postId(memId);
  const p = pairs((await redis([['HGETALL', K.post(id)]]))[0]);
  await redis([['DEL', K.post(id), K.likes(id), K.comments(id), K.reports(id)], ['ZREM', K.NEW, id], ['ZREM', K.TOP, id], ['ZREM', K.PEND, id], ['ZREM', K.tag('yaad'), id], ['SADD', SEEN, memId]].concat(p.id ? offCmds(p) : []));
}
