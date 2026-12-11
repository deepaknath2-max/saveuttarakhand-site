// Gives the visitor's browser a short-lived way to upload one photo or video straight to storage
// (memory wall: yaad/media/, photos or videos; post wall: wall/media/, photos only):
// a signed Cloudflare R2 link when R2 is set up ({ r2: 1 } requests), otherwise a Vercel Blob token.
import { handleUpload } from '@vercel/blob/client';
import { WALL_MEDIA } from './_wall.js';
import { json, ready, MEDIA, PHOTO_MAX, VIDEO_MAX, PHOTO_EXT, VIDEO_EXT } from './_yaad.js';
import { r2Ready, presignPut, R2_PUBLIC } from './_r2.js';

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'];

async function r2Link(b) {
  if (!r2Ready()) return json({ mode: 'blob' });
  const m = new RegExp('^(' + MEDIA + '|' + WALL_MEDIA + ')(m\\d{10,14})\\.([a-z0-9]{2,4})$').exec(String(b.pathname || ''));
  const ext = m ? m[3] : '', type = String(b.type || ''), size = Number(b.size);
  const wallPhoto = !!m && m[1] === WALL_MEDIA;
  const photo = PHOTO_EXT.indexOf(ext) >= 0 && PHOTO_TYPES.indexOf(type) >= 0;
  const video = VIDEO_EXT.indexOf(ext) >= 0 && VIDEO_TYPES.indexOf(type) >= 0;
  if ((!photo && !video) || (wallPhoto && !photo) || !Number.isFinite(size) || size <= 0 || size > (photo ? PHOTO_MAX : VIDEO_MAX)) return json({ error: 'bad' }, 400);
  const key = m[1] + m[2] + '-' + Math.random().toString(36).slice(2, 10) + '.' + ext;
  try {
    return json({ mode: 'r2', put: await presignPut(key, type), url: R2_PUBLIC + '/' + key });
  } catch (e) { return json({ mode: 'blob' }); }
}

export async function POST(request) {
  if (!ready()) return json({ on: false }, 503);
  let b;
  try { b = await request.json(); } catch (e) { return json({ error: 'bad' }, 400); }
  if (b && b.r2) return r2Link(b);
  try {
    const out = await handleUpload({
      body: b,
      request,
      onBeforeGenerateToken: async (pathname) => {
        const m = new RegExp('^(' + MEDIA + '|' + WALL_MEDIA + ')m\\d{10,14}\\.([a-z0-9]{2,4})$').exec(pathname);
        const ext = m ? m[2] : '';
        const photo = PHOTO_EXT.indexOf(ext) >= 0, video = VIDEO_EXT.indexOf(ext) >= 0 && m[1] === MEDIA;
        if (!photo && !video) throw new Error('Not allowed');
        return {
          allowedContentTypes: photo ? ['image/jpeg', 'image/png', 'image/webp'] : ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'],
          maximumSizeInBytes: photo ? PHOTO_MAX : VIDEO_MAX,
          addRandomSuffix: true,
          validUntil: Date.now() + 15 * 60 * 1000
        };
      }
    });
    return json(out);
  } catch (e) {
    return json({ error: 'upload' }, 400);
  }
}
