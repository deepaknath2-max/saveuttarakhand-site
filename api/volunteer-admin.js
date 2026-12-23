// Volunteer list for the site's team. Every call needs the same YAAD_ADMIN_KEY password as the other admin pages.
import { adminOk, adminWant } from './_yaad.js';
import { dbReady, redis, idOk, json, body } from './_wall.js';
import { VOL, EVENTS } from './volunteer.js';

const PUB_LABEL = { on: 'Shown', wait: 'Asked, waiting for you', off: 'Asked, hidden by admin', no: 'Not asked' };

const off = () => json({ error: 'off', db: dbReady(), key: !!process.env.YAAD_ADMIN_KEY }, 503);

function gate(request) {
  if (!dbReady() || !process.env.YAAD_ADMIN_KEY) return off();
  if (adminWant().length < 8) return json({ error: 'short' }, 503);
  if (!adminOk(request)) return json({ error: 'key' }, 401);
  return null;
}

async function all() {
  const ids = (await redis([['ZREVRANGE', VOL.LIST, 0, 4999]]))[0] || [];
  if (!ids.length) return [];
  const rows = await redis(ids.map((id) => ['GET', VOL.item(id)]));
  return rows.map((s) => { try { return JSON.parse(s); } catch (e) { return null; } }).filter(Boolean);
}

// A spreadsheet cell: quoted, and a leading = + - @ made harmless so Excel never runs it as a formula.
const cell = (v) => { let s = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };

export async function GET(request) {
  const g = gate(request); if (g) return g;
  const list = await all();
  if (new URL(request.url).searchParams.has('csv')) {
    const head = ['Date', 'Signed up as', 'Name', 'Phone / WhatsApp', 'Email', 'District', 'How they want to help', 'Page language', 'Name on website'];
    const lines = [head.map(cell).join(',')].concat(list.map((v) => [
      new Date(v.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }), v.role === 'rep' ? 'District representative' : 'Volunteer', v.name, v.phone, v.email, v.district, v.help, v.lang === 'en' ? 'English' : 'Hindi', PUB_LABEL[v.show || 'no'] || 'Not asked'
    ].map(cell).join(',')));
    return new Response('﻿' + lines.join('\r\n') + '\r\n', {
      headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="volunteers.csv"', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' }
    });
  }
  const [b, q, ph, vi, ap, ao] = await redis([['GET', VOL.BADGES], ['GET', EVENTS.quiz], ['GET', EVENTS.sphoto], ['GET', EVENTS.svideo], ['GET', EVENTS.app], ['GET', EVENTS.appopen]]);
  const stats = { badges: Number(b) || 0, quiz: Number(q) || 0, sphoto: Number(ph) || 0, svideo: Number(vi) || 0, app: Number(ap) || 0, appopen: Number(ao) || 0, since: '2026-12-16' };
  return json({ items: list, stats });
}

// Show or hide a person in the public list on the Get involved page.
// Showing someone who didn't tick "show my name" needs asked:true: the admin confirms the person agreed.
async function setShow(b) {
  const raw = (await redis([['GET', VOL.item(b.id)]]))[0];
  if (!raw) return json({ error: 'gone' }, 404);
  let v; try { v = JSON.parse(raw); } catch (e) { return json({ error: 'bad' }, 400); }
  if (b.on === true) {
    if (!v.pub && b.asked !== true) return json({ error: 'consent' }, 400);
    v.pub = true; v.show = 'on'; if (b.asked === true) v.askedAt = Date.now();
    await redis([['SET', VOL.item(v.id), JSON.stringify(v)], ['ZADD', VOL.PUB, Number(v.at) || Date.now(), v.id]]);
  } else {
    v.show = v.pub ? 'off' : 'no';
    await redis([['SET', VOL.item(v.id), JSON.stringify(v)], ['ZREM', VOL.PUB, v.id]]);
  }
  return json({ ok: true, show: v.show });
}

export async function POST(request) {
  const g = gate(request); if (g) return g;
  const b = await body(request, 2000);
  if (!b || !idOk(b.id)) return json({ error: 'bad' }, 400);
  if (b.action === 'show') return setShow(b);
  if (b.action !== 'delete') return json({ error: 'bad' }, 400);
  await redis([['DEL', VOL.item(b.id)], ['ZREM', VOL.LIST, b.id], ['ZREM', VOL.REPS, b.id], ['ZREM', VOL.PUB, b.id]]);
  return json({ ok: true });
}
