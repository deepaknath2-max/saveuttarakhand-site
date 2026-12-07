// Gives the visitor's browser a short-lived token to upload one photo or video straight to the store.
import { handleUpload } from '@vercel/blob/client';
import { json, ready, MEDIA, PHOTO_MAX, VIDEO_MAX, PHOTO_EXT, VIDEO_EXT } from './_yaad.js';

export async function POST(request) {
  if (!ready()) return json({ on: false }, 503);
  let b;
  try { b = await request.json(); } catch (e) { return json({ error: 'bad' }, 400); }
  try {
    const out = await handleUpload({
      body: b,
      request,
      onBeforeGenerateToken: async (pathname) => {
        const m = new RegExp('^' + MEDIA + 'm\\d{10,14}\\.([a-z0-9]{2,4})$').exec(pathname);
        const ext = m ? m[1] : '';
        const photo = PHOTO_EXT.indexOf(ext) >= 0, video = VIDEO_EXT.indexOf(ext) >= 0;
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
