// Shared helpers for the daily page ("Roz ka Pahad"): word of the day, daily quiz, streaks and the weekly leaderboard.
// Uses the same Upstash Redis database as the Pahadi Wall.
import { redis, one, pairs, ipTag, dayNo, weekNo } from './_wall.js';
import { QUIZ, WORDS } from './_rozdata.js';

export const PER_DAY = 5;
// Day and week numbers by Indian time, so the day changes at midnight in India. Weeks start on Monday.
export { dayNo, weekNo };

export const R = {
  WORDS: 'r:words',
  sug: (id) => 'r:sg:' + id, SUGP: 'r:sgp',
  say: (w) => 'r:say:' + w, sayP: (id) => 'r:sy:' + id, SAYP: 'r:syp',
  qz: (d, dev) => 'r:qz:' + d + ':' + dev,
  pl: (dev) => 'r:pl:' + dev,
  lbd: (wk) => 'r:lbd:' + wk,
  lbp: (wk) => 'r:lbp:' + wk,
  // Plain daily counts for the admin page (started 16 Dec 2026): phones that answered today's first
  // question, finished all five, and came back on a streak of 2 days or more. No names are kept here.
  cPlay: (d) => 'r:c:play:' + d, cDone: (d) => 'r:c:done:' + d, cBack: (d) => 'r:c:back:' + d
};

// Per network address, per hour.
const LIMITS = { ans: 60, suggest: 10, say: 10, visit: 300 };
export async function allowedRoz(request, kind) {
  const key = 'r:rl:' + kind + ':' + ipTag(request) + ':' + Math.floor(Date.now() / 3600000);
  const [n] = await redis([['INCR', key], ['EXPIRE', key, 3700]]);
  return n <= LIMITS[kind];
}

// The same five questions for everyone on a given day.
function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
function shuffle(a, r) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// Until 25 Dec 2026 the bank had 63 questions and was reshuffled every 12 days, so daily players
// started seeing old questions again after 12 days. Kept only so the answers given on those days still score right.
function oldQs(d) {
  const N = 63, per = Math.floor(N / PER_DAY);
  const cyc = Math.floor(d / per), slot = d % per;
  const a = shuffle(Array.from({ length: N }, (x, i) => i), rng(cyc * 2654435761 + 7));
  return a.slice(slot * PER_DAY, slot * PER_DAY + PER_DAY);
}

// From 26 Dec 2026 (day START) the questions run as one long line through the whole bank, five a day,
// with no question left out. Nothing comes back until every question has been asked once.
// The first round asks the questions added on 25 Dec (from NEW_FROM on) first, then the older ones.
// Each later round is a fresh shuffle, and its first questions are never ones from the end of the
// round before, so a question can't come back within a few days.
// When adding questions later: append them to the bank, then set START to the next day and NEW_FROM
// to the old bank size here, so the line starts again with the new questions first.
const START = 20813, NEW_FROM = 63, GAP = 80;
const rounds = [];
function round(c) {
  if (rounds[c]) return rounds[c];
  const N = QUIZ.length, all = Array.from({ length: N }, (x, i) => i);
  let a;
  if (c === 0) {
    a = shuffle(all.slice(NEW_FROM), rng(911)).concat(shuffle(all.slice(0, NEW_FROM), rng(912)));
  } else {
    a = shuffle(all, rng(c * 2654435761 + 13));
    const recent = new Set(round(c - 1).slice(-GAP));
    for (let i = 0; i < GAP; i++) {
      if (!recent.has(a[i])) continue;
      let j = GAP; while (j < N && recent.has(a[j])) j++;
      if (j < N) [a[i], a[j]] = [a[j], a[i]];
    }
  }
  rounds[c] = a;
  return a;
}
export function todayQs(d) {
  if (d < START) return oldQs(d);
  const N = QUIZ.length, p0 = (d - START) * PER_DAY, out = [];
  for (let k = 0; k < PER_DAY; k++) { const p = p0 + k; out.push(round(Math.floor(p / N))[p % N]); }
  return out;
}
export const QUIZ_BANK = QUIZ;

// The starting word list plus words and sayings that visitors suggested and the admin approved.
export async function allWords() {
  const extra = (await one(['LRANGE', R.WORDS, 0, 999])) || [];
  return WORDS.concat(extra.map((s) => { try { return JSON.parse(s); } catch (e) { return null; } }).filter(Boolean));
}
export const wordOfDay = (list, d) => list[((d % list.length) + list.length) % list.length];

// A player's streak as it stands today: it breaks once a whole day is missed.
export function streakNow(p, d) {
  const last = Number(p.last || -9), n = Number(p.streak || 0);
  return last >= d - 1 ? n : 0;
}

// Names shown on the public leaderboard: short, no links, no phone numbers.
export function nameOk(s) {
  if (!s) return true;
  if (/(https?:|www\.|\.com|\.in\b)/i.test(s)) return false;
  if ((s.match(/\d/g) || []).length >= 5) return false;
  return true;
}

export async function players(devs) {
  if (!devs.length) return [];
  const rows = await redis(devs.map((d) => ['HGETALL', R.pl(d)]));
  return rows.map(pairs);
}

export { pairs };
