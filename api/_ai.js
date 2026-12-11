// Automatic check for memories sent to the wall, with Cloudflare Workers AI.
// Needs CF_ACCOUNT_ID and CF_AI_TOKEN (a Cloudflare API token with Workers AI access) in Vercel.
// Anything the check is unsure about, any error, every video and any text with contact details or links
// goes to the approval page as before. Only clearly fine memories go straight to the wall.
const MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct';
export const AUTO_PER_HOUR = 30;

export const aiReady = () => !!(String(process.env.CF_ACCOUNT_ID || '').trim() && String(process.env.CF_AI_TOKEN || '').trim());

// Plain rules first, no AI needed: links, phone numbers, e-mail addresses and handles always wait for a person.
export function preCheck(rec) {
  const t = [rec.name, rec.village, rec.text].join(' ');
  if (rec.kind === 'video' || rec.kind === 'audio') return rec.kind;
  if (/(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|in|org|net|co|io|xyz|me|info|link|ly|app|site|online|shop)\b)/i.test(t)) return 'link';
  if (/[@＠][a-z0-9_.]{2,}/i.test(t)) return 'handle or e-mail';
  if ((t.replace(/[^0-9०-९]/g, '').length) >= 7) return 'phone or long number';
  return '';
}

const RULES = `You check memories that visitors send to the public "memory wall" of Save Uttarakhand, a community website about the hills of Uttarakhand, India (Garhwal and Kumaon). Visitors write in Hindi, English, Hinglish, Garhwali or Kumaoni.

Reply "approve" only when ALL of these are true:
- It reads as a genuine, warm or nostalgic personal memory, feeling or short note about a village, place, festival, food, family, nature or life in the Uttarakhand hills. Short and simple is fine ("My home town", "मेरा प्यारा गाँव").
- It has no abuse, insults, slurs, hate or mockery of any caste, religion, region or group, no sexual content, no violence or threats, no self-harm.
- It is not political campaigning or about a party or politician, not religious preaching, not an advert, sale, job offer, money request or promotion.
- It does not name or describe a private person in a negative, embarrassing or private way (illness, crime, debts, relationships).
- It is not spam, random letters, a test message ("test", "asdf", "hello"), or unrelated to the hills.
- The place name looks like a real place name, not a sentence or an insult.
- If a photo is attached: it is a real, decent photo that fits (landscape, village, house, people, family, festival, food, animals, nature). No nudity, gore, weapons, hateful symbols, screenshots, documents, ID cards, ads, posters, memes or text-heavy images, and no photo of a child shown in an unsafe or private way.

If anything is unclear or borderline, reply "hold". A person will look at every "hold".
Answer with only JSON: {"decision":"approve" or "hold","reason":"a few English words"}`;

export function parseVerdict(s) {
  const m = /\{[\s\S]*?\}/.exec(String(s || ''));
  if (!m) return { decision: 'hold', reason: 'no answer' };
  try {
    const j = JSON.parse(m[0]);
    const decision = String(j.decision).trim().toLowerCase() === 'approve' ? 'approve' : 'hold';
    return { decision, reason: String(j.reason || '').slice(0, 120) };
  } catch (e) { return { decision: 'hold', reason: 'unreadable answer' }; }
}

// Returns { decision: 'approve' | 'hold', reason }. Never throws.
// opts.rules and opts.text let other walls (the post wall) use the same check with their own rules.
export async function aiCheck(rec, district, opts = {}) {
  const f = opts.fetch || fetch;
  if (!aiReady()) return { decision: 'hold', reason: 'AI not set up' };
  const pre = preCheck(rec);
  if (pre) return { decision: 'hold', reason: pre };
  const text = opts.text || `Name: ${rec.name || '(none)'}\nVillage or place: ${rec.village}\nDistrict: ${district}\nMemory: ${rec.text}\nPhoto attached: ${rec.kind === 'img' ? 'yes (shown)' : 'no'}`;
  const content = [{ type: 'text', text }];
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), opts.timeout || 20000);
  try {
    if (rec.kind === 'img' && rec.media) {
      const r = await f(rec.media, { signal: ctl.signal });
      if (!r.ok) return { decision: 'hold', reason: 'photo not readable' };
      const type = (r.headers.get('content-type') || 'image/jpeg').split(';')[0];
      const buf = Buffer.from(await r.arrayBuffer());
      content.push({ type: 'image_url', image_url: { url: 'data:' + type + ';base64,' + buf.toString('base64') } });
    }
    const url = 'https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(String(process.env.CF_ACCOUNT_ID).trim()) + '/ai/v1/chat/completions';
    const r = await f(url, {
      method: 'POST', signal: ctl.signal,
      headers: { authorization: 'Bearer ' + String(process.env.CF_AI_TOKEN).trim(), 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, temperature: 0, max_tokens: 80, messages: [{ role: 'system', content: opts.rules || RULES }, { role: 'user', content }] })
    });
    if (!r.ok) {
      const res = { decision: 'hold', reason: 'AI error ' + r.status };
      if (opts.debug) { try { const j = await r.json(); res.debug = JSON.stringify(j.errors || j).slice(0, 300); } catch (e2) { res.debug = 'no body'; } }
      return res;
    }
    const j = await r.json();
    const out = j && j.choices && j.choices[0] && j.choices[0].message ? j.choices[0].message.content : (j && j.result && j.result.response);
    return parseVerdict(typeof out === 'string' ? out : JSON.stringify(out));
  } catch (e) {
    const res = { decision: 'hold', reason: e.name === 'AbortError' ? 'AI took too long' : 'AI not reachable' };
    if (opts.debug) {
      let msg = String((e && e.message) || '') + ' | ' + String((e && e.cause && (e.cause.code || e.cause.message)) || '');
      for (const k of ['CF_AI_TOKEN', 'CF_ACCOUNT_ID']) { const v = String(process.env[k] || '').trim(); if (v) msg = msg.split(v).join('[' + k + ']'); }
      res.debug = (e && e.name) + ': ' + msg.replace(/Bearer\s+\S+/g, 'Bearer [hidden]').slice(0, 200);
    }
    return res;
  } finally { clearTimeout(timer); }
}
