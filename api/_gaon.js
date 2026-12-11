// Shared parts of the village map ("Apna gaon"): visitors pin their village with a memory and an optional photo.
import { redis, one, idOk } from './_wall.js';

export const G = {
  LIVE: 'g:live',          // hash: pin id -> pin as JSON, shown on the map
  PEND: 'g:pend',          // hash: pin id -> pin as JSON, waiting for a person
  rep: (id) => 'g:rep:' + id
};
export const MAX_PINS = 3000;
export const TEXT_MAX = 300;
// A box around Uttarakhand with a little room at the edges.
export const BOX = { s: 28.6, n: 31.6, w: 77.4, e: 81.2 };
// Pins are kept to about 100 metres, so a pin shows the village, not a house.
export const round3 = (v) => Math.round(v * 1000) / 1000;
export const inBox = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && lat >= BOX.s && lat <= BOX.n && lng >= BOX.w && lng <= BOX.e;

export const publicPin = (p) => ({ id: p.id, at: p.at, lat: p.lat, lng: p.lng, v: p.v, d: p.d, name: p.name || '', text: p.text || '', media: p.media || '' });

export const parse = (s) => { try { return JSON.parse(s); } catch (e) { return null; } };

export async function hashVals(key) {
  const a = (await one(['HGETALL', key])) || [];
  const out = [];
  for (let i = 1; i < a.length; i += 2) { const p = parse(a[i]); if (p && idOk(p.id)) out.push(p); }
  return out;
}
export { redis, one };
