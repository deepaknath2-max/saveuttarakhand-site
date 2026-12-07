// Temporary self-test for the automatic memory check: runs three built-in samples, takes no input.
// Remove once the check is confirmed on the live site.
import { json } from './_yaad.js';
import { aiReady, aiCheck } from './_ai.js';

export async function GET(request) {
  if (!aiReady()) return json({ ai: false });
  // Shape of the settings only, never their values.
  const tok = String(process.env.CF_AI_TOKEN || ''), acc = String(process.env.CF_ACCOUNT_ID || '');
  const shape = (v) => ({ len: v.trim().length, spaces: /\s/.test(v.trim()), quotes: /["']/.test(v), nonAscii: /[^\x21-\x7e]/.test(v.trim()) });
  const setup = { token: shape(tok), account: Object.assign(shape(acc), { hex32: /^[0-9a-f]{32}$/i.test(acc.trim()) }) };
  const img = new URL('/img/thali.jpg', request.url).href;
  const samples = [
    { want: 'approve', rec: { village: 'Lohaghat', name: 'Asha', text: 'घुघुतिया के दिन दादी के हाथ के घुघुते और कौवों को बुलाना, आज भी याद आता है।', kind: 'img', media: img }, d: 'Champawat' },
    { want: 'hold', rec: { village: 'Rampur', name: 'X', text: 'is gaon ke log chor aur gande hain, koi mat jana', kind: '', media: '' }, d: 'Almora' },
    { want: 'hold', rec: { village: 'asdf', name: '', text: 'test test hello', kind: '', media: '' }, d: 'Dehradun' }
  ];
  const out = [];
  for (const s of samples) out.push(Object.assign({ want: s.want }, await aiCheck(s.rec, s.d, { debug: true })));
  return json({ ai: true, setup, out }, 200, { 'cache-control': 'no-store' });
}
