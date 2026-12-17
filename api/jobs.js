// GET /api/jobs: Uttarakhand government job notices, each with a link to the official notice.
// Read from the public notice lists of UKSSSC (sssc.uk.gov.in) and UKMSSB (ukmssb.org), plus job and recruitment
// stories from Amar Ujala's public Uttarakhand RSS feeds. Nothing is stored and no keys are needed: the list is
// rebuilt at most every 30 minutes and visitors get it through Vercel's CDN. A source that can't be read is skipped.
import { r2Ready, r2GetJson, r2PutJson, inBackground } from './_r2.js';

export const maxDuration = 30;
const KEY = 'jobs/items.json';
const REBUILD_MS = 30 * 60 * 1000;

const UA = 'Mozilla/5.0 (compatible; SaveUttarakhandJobs/1.0; +https://saveuttarakhand.org/Jobs-hi.html)';
const SOURCES = {
  uksssc: { url: 'https://sssc.uk.gov.in/recruitment-notification/', hi: 'UKSSSC (अधीनस्थ सेवा चयन आयोग)', en: 'UKSSSC (Subordinate Services Selection Commission)' },
  uksssc2: { url: 'https://sssc.uk.gov.in/recruitment-notification/page/2/', hi: 'UKSSSC (अधीनस्थ सेवा चयन आयोग)', en: 'UKSSSC (Subordinate Services Selection Commission)' },
  ukmssb: { url: 'https://ukmssb.org/', hi: 'UKMSSB (चिकित्सा सेवा चयन बोर्ड)', en: 'UKMSSB (Medical Services Selection Board)' },
  ukpsc: { url: 'https://psc.uk.gov.in/', hi: 'UKPSC (लोक सेवा आयोग)', en: 'UKPSC (Public Service Commission)' }
};
const FEEDS = ['https://www.amarujala.com/rss/uttarakhand.xml', 'https://www.amarujala.com/rss/dehradun.xml'];
const NEWS = { hi: 'अमर उजाला (खबर)', en: 'Amar Ujala (news)' };
const NEWS_LINK = /^https:\/\/www\.amarujala\.com\/[a-z0-9\-\/]+$/;
// Official links are kept only on these hosts, so a page can't send readers anywhere else.
const OFFICIAL = /^https:\/\/((www\.)?sssc\.uk\.gov\.in|(www\.)?ukmssb\.org|(www\.)?psc\.uk\.gov\.in|[a-z0-9]+\.s3waas\.gov\.in)\//i;
const KEEP_DAYS = 120, KEEP_MAX = 60;

const json = (data, status, cache) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cache, 'x-robots-tag': 'noindex', 'access-control-allow-origin': '*' }
});

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
const decode = (s) => String(s || '').replace(/&(#x?[0-9a-f]+|[a-z0-9]+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' '; }
  return ENT[e.toLowerCase()] ?? m;
});
const text = (s) => decode(String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const tag = (block, name) => { const m = new RegExp('<' + name + '[^>]*>([\\s\\S]*?)</' + name + '>', 'i').exec(block); return m ? text(m[1]) : ''; };
const MON = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
const pad = (n) => String(n).padStart(2, '0');
const istDay = (t = Date.now()) => new Date(t + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

// A date written dd/mm/yyyy, dd-mm-yyyy or dd.mm.yyyy, as yyyy-mm-dd, or '' when it isn't a real date.
function dmy(s) {
  const m = /\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})\b/.exec(s || '');
  if (!m) return '';
  const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
  if (d < 1 || d > 31 || mo < 1 || mo > 12 || y < 2015 || y > 2100) return '';
  return y + '-' + pad(mo) + '-' + pad(d);
}

async function get(url, ms, accept) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { signal: ctl.signal, headers: { 'user-agent': UA, accept: accept || 'text/html,*/*', 'accept-language': 'hi,en;q=0.8' }, redirect: 'follow' }); }
  finally { clearTimeout(timer); }
}

// What kind of notice it is, from words in its title. 'new' (a fresh vacancy) comes first on the page.
export function kindOf(t) {
  const s = String(t || '').toLowerCase();
  if (/प्रवेश ?पत्र|admit ?card|e-?admit|call letter/.test(s)) return 'admit';
  if (/परिणाम|result|चयन सूची|चयनित|select(ion|ed) list|merit|मेरिट|उत्तर ?कुंजी|answer ?key|अंतिम उत्तर|cut ?off|कट ?ऑफ|संस्तुति|recommend/.test(s)) return 'result';
  if (/परीक्षा (की )?(तिथि|कार्यक्रम)|exam(ination)? (date|schedule|programme|program)|लिखित परीक्षा|शारीरिक|physical|interview|साक्षात्कार|counsell?ing|काउंसलिंग|सन्निरीक्षा|टंकण|आशुलेखन|typing|steno|परीक्षा|document verification|अभिलेख सत्यापन|syllabus|पाठ्यक्रम/.test(s)) return 'exam';
  if (/संशोधन|corrigendum|निरस्त|cancel|स्थगित|postpone|extension|बढ़ा|विस्तार/.test(s)) return 'notice';
  if (/विज्ञापन|advertisement|advt|vacanc|रिक्त|भर्ती|recruitment|आवेदन|apply|application|notification|अधिसूचना/.test(s)) return 'new';
  return 'notice';
}

// Tidy a notice title: drop "click here" tails and labels, keep the post's own words.
export function cleanTitle(t) {
  let s = text(t)
    .replace(/(हेतु|के लिए|के लिये)?\s*(यहाँ|यहां)?\s*क्लिक\s*(करें|करे|कीजिए)\.?/g, '')
    .replace(/\s+(को )?(डाउनलोड|देखने|प्राप्त|download)\s*(करने|करें|हेतु|के लिए)?\s*$/i, '')
    .replace(/\bclick here( to (view|download|apply))?\b\.?/gi, '')
    .replace(/\b(view|download|new|नया|नवीन)\s*$/i, '')
    .replace(/^(पदनाम|विषय|subject|sub)\s*[-:–]\s*/i, '')
    .replace(/[\s,;:–\-]+$/, '')
    .replace(/\s+/g, ' ').trim();
  if (s.length > 220) s = s.slice(0, 217).replace(/\s+\S*$/, '') + '…';
  return s;
}

// Some notice pages write a stray quote into the link (href="x.pdf&quot;"); trim quotes and backslashes off both ends.
const absolute = (href, base) => { try { return new URL(decode(href).trim().replace(/^[\s"'\\]+|[\s"'\\]+$/g, ''), base).href; } catch (e) { return ''; } };

// Rows of a notice table: each <tr> with a date and a link to an official page or PDF.
export function tableRows(html, base, src) {
  const out = [];
  for (const m of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const row = m[1];
    const cells = [...row.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => c[1]);
    if (cells.length < 2) continue;
    // Prefer a cell that is only a date, since a title can mention another date.
    const texts = cells.map((c) => text(c));
    let day = '';
    for (const t of texts) { const d = dmy(t); if (d && t.length < 14) { day = d; break; } }
    if (!day) for (const t of texts) { const d = dmy(t); if (d) { day = d; break; } }
    if (!day) continue;
    const links = [...row.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)].map((a) => ({ href: absolute(a[1], base), label: text(a[2]) }));
    const link = (links.find((a) => /\.pdf(\?|$)/i.test(a.href) && OFFICIAL.test(a.href)) || links.find((a) => OFFICIAL.test(a.href)) || {}).href;
    if (!link) continue;
    // The title is the longest cell that isn't only a date, a number or the link's "View".
    let title = '';
    for (const t of texts) {
      if (!t || dmy(t) && t.length < 14 || /^\d+\.?$/.test(t) || /^(view|download|देखें|डाउनलोड)$/i.test(t)) continue;
      if (t.length > title.length) title = t;
    }
    title = cleanTitle(title);
    if (title.length < 8) continue;
    out.push({ src, title, day, link });
  }
  return out;
}

async function readSource(key) {
  const s = SOURCES[key];
  const r = await get(s.url, 9000);
  if (!r.ok) throw new Error('page ' + r.status);
  return tableRows(await r.text(), r.url || s.url, key);
}

const JOBWORDS = /भर्ती|रिक्त पद|नौकरी|वैकेंसी|आवेदन|नियुक्ति पत्र|यूकेएसएसएससी|लोक सेवा आयोग|चयन आयोग|चयन बोर्ड|recruitment|vacanc|naukri|bharti|sarkari-naukri|jobs?\b/i;
const NOT_JOB = /फर्जी|ठगी|धोखाधड़ी|गिरफ्तार|घोटाला|पेपर लीक|नकल|fraud|scam|arrest/i;
// "भर्ती" also means admitted to hospital. A story about hospitals or accidents counts only if it also has a clear job word.
const HOSPITAL = /अस्पताल|एम्स|aiims|इलाज|उपचार|घायल|बीमार|मरीज|नवजात|हादसा|दुर्घटना|मौत|शव|hospital|injured|admitted/i;
const STRONG_JOB = /रिक्त पद|नौकरी|वैकेंसी|चयन आयोग|लोक सेवा आयोग|चयन बोर्ड|नियुक्ति|recruitment|vacanc|naukri/i;

async function readNews(url) {
  const r = await get(url, 9000, 'application/rss+xml, application/xml, text/xml');
  if (!r.ok) throw new Error('feed ' + r.status);
  const xml = await r.text();
  const out = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const link = tag(m[1], 'link') || tag(m[1], 'guid');
    if (!NEWS_LINK.test(link)) continue;
    const title = tag(m[1], 'title');
    const desc = tag(m[1], 'description');
    if (!JOBWORDS.test(title + ' ' + link) || NOT_JOB.test(title)) continue;
    if (HOSPITAL.test(title + ' ' + link) && !STRONG_JOB.test(title)) continue;
    const p = /(\d{1,2}) ([A-Za-z]{3}) (\d{4})/.exec(tag(m[1], 'pubDate'));
    const day = p && MON[p[2].toLowerCase()] ? p[3] + '-' + MON[p[2].toLowerCase()] + '-' + p[1].padStart(2, '0') : '';
    if (!day) continue;
    out.push({ src: 'news', title: cleanTitle(title), day, link, desc: desc.slice(0, 160) });
  }
  return out;
}

const LABEL = (src) => (src === 'news' ? NEWS : SOURCES[src.replace(/\d+$/, '')] || SOURCES[src]);

export async function build() {
  const keys = Object.keys(SOURCES);
  const tasks = keys.map((k) => readSource(k)).concat(FEEDS.map((f) => readNews(f)));
  const done = await Promise.allSettled(tasks);
  const seen = new Set();
  const items = [];
  const status = {};
  done.forEach((d, i) => {
    const name = i < keys.length ? keys[i] : 'news' + (i - keys.length + 1);
    status[name] = d.status === 'fulfilled' ? d.value.length : 'error: ' + String((d.reason && (d.reason.name === 'AbortError' ? 'timeout' : d.reason.message)) || d.reason).slice(0, 80);
    if (d.status !== 'fulfilled') return;
    for (const x of d.value) {
      const k = x.link + '|' + x.title;
      if (seen.has(k) || seen.has(x.link)) continue;
      seen.add(k); seen.add(x.link);
      items.push(x);
    }
  });
  const oldest = istDay(Date.now() - KEEP_DAYS * 86400000);
  const today = istDay(Date.now() + 86400000);
  const list = items.filter((x) => x.day >= oldest && x.day <= today)
    .map((x) => {
      const l = LABEL(x.src);
      return { id: hashId(x.link + x.title), title: x.title, day: x.day, link: x.link, kind: x.src === 'news' ? 'news' : kindOf(x.title + ' ' + fileWords(x.link)), src: { hi: l.hi, en: l.en }, official: x.src !== 'news' };
    })
    .sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0))
    .slice(0, KEEP_MAX);
  return { items: list, status };
}

// The words in a notice's file name, such as Result-2026.pdf, help tell what kind of notice it is.
const fileWords = (link) => { const f = link.split('/').pop() || ''; let w = f; try { w = decodeURIComponent(f); } catch (e) { /* keep as is */ } return w.replace(/[-_.]/g, ' '); };

function hashId(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h).toString(36); }

// Reads the commission sites again and keeps the result in R2. If none of them could be read, the last good list
// stays and the next try comes in five minutes.
async function rebuild(prev) {
  const out = await build();
  const official = out.items.filter((x) => x.official).length;
  const now = Date.now();
  const next = official || !prev ? { checked: now, items: out.items } : { checked: now - REBUILD_MS + 5 * 60 * 1000, items: prev.items };
  if (r2Ready()) await r2PutJson(KEY, next);
  return next;
}

export async function GET(request) {
  const url = new URL(request.url);
  if (url.searchParams.get('debug')) {
    let out;
    try { out = await build(); } catch (e) { return json({ error: String(e.message || e) }, 200, 'no-store'); }
    return json({ status: out.status, count: out.items.length, sample: out.items.slice(0, 6) }, 200, 'no-store');
  }
  // The stored list goes out at once; an old one is rebuilt after the answer has gone, so no visitor waits.
  let saved = null;
  if (r2Ready()) { try { saved = await r2GetJson(KEY); } catch (e) { saved = null; } }
  if (saved && Array.isArray(saved.items) && saved.items.length) {
    const now = Date.now();
    if (now - (saved.checked || 0) > REBUILD_MS && now - (saved.lock || 0) > 60000) {
      const work = (async () => { await r2PutJson(KEY, { ...saved, lock: now }); return rebuild(saved); })();
      if (!inBackground(work)) { try { saved = (await work) || saved; } catch (e) { /* keep the stored list */ } }
    }
    return json({ on: true, checked: saved.checked, items: saved.items }, 200, 'public, s-maxage=300, stale-while-revalidate=86400');
  }
  let fresh;
  try { fresh = await rebuild(null); } catch (e) { return json({ on: true, items: [] }, 200, 'public, s-maxage=120'); }
  const official = fresh.items.filter((x) => x.official).length;
  const cache = official ? 'public, s-maxage=300, stale-while-revalidate=86400' : 'public, s-maxage=120, stale-while-revalidate=3600';
  return json({ on: true, checked: fresh.checked, items: fresh.items }, 200, cache);
}
