// Page visits and ticket-link presses of the event pages: one record each, 'hits/<event>/<day>/<view|ticket>/<id>'. Nothing personal.
// Counting them needs only the keys. Where a visit came from is written into the key as well ('<id>~<source, medium, campaign>'), so a
// report never opens them one by one; records from before that are read once per finished day and kept as that day's totals in
// 'hitday/<event>/<day>'. The records themselves stay.
import { pool } from './store.mjs';
import { id } from './auth.mjs';
import { istToday } from './util.mjs';

const pack = (v) => { const t = v.s || v.m || v.c ? Buffer.from(JSON.stringify([v.s, v.m, v.c])).toString('base64url') : '-'; return t.length <= 300 ? '~' + t : ''; };
function unpack(k) { // '||' style campaign key, or null when the record has to be opened
  const i = k.lastIndexOf('~'); if (i < 0) return null; const t = k.slice(i + 1); if (t === '-') return '||';
  try { return JSON.parse(Buffer.from(t, 'base64url').toString('utf8')).join('|'); } catch { return null; }
}
export const hitSet = (s, eventId, kind, v) => s.set('hits/' + eventId + '/' + istToday() + '/' + kind + '/' + id() + pack(v), v);

// Visits of one event between two days: { views, tickets, by: { 'source|medium|campaign': [views, tickets] }, unread }. The totals are
// always complete; `unread` counts visits whose origin could not be read before `until` (they are in the totals only, and the next call goes on).
export async function hitsOf(s, eventId, from, to, until = Infinity) {
  const out = { views: 0, tickets: 0, by: {}, unread: 0 }, days = {}, today = istToday();
  const add = (by, key, kind, n = 1) => { const x = by[key] || (by[key] = [0, 0]); x[kind === 'ticket' ? 1 : 0] += n; };
  for (const k of await s.list('hits/' + eventId + '/')) { const [, , d, kind] = k.split('/'); if (d < from || d > to) continue; (days[d] = days[d] || []).push(k); out[kind === 'ticket' ? 'tickets' : 'views'] += 1; }
  await pool(Object.keys(days).sort().reverse(), 2, async (d) => {
    const keys = days[d], old = keys.filter((k) => unpack(k) == null), by = {};
    let sum = null;
    if (old.length) { // a kept total counts only while it covers exactly these records
      sum = await s.get('hitday/' + eventId + '/' + d); if (sum && sum.n !== old.length) sum = null;
      if (!sum) {
        if (Date.now() > until) { out.unread += old.length; } else {
          const got = {}; await pool(old, 24, async (k) => { const v = (await s.get(k)) || {}; add(got, [v.s || '', v.m || '', v.c || ''].join('|'), k.split('/')[3]); });
          sum = { n: old.length, by: got }; if (d < today) await s.set('hitday/' + eventId + '/' + d, sum);
        }
      }
    }
    if (sum) for (const [k, n] of Object.entries(sum.by)) { add(by, k, 'view', n[0]); add(by, k, 'ticket', n[1]); }
    for (const k of keys) { const u = unpack(k); if (u != null) add(by, u, k.split('/')[3]); }
    for (const [k, n] of Object.entries(by)) { add(out.by, k, 'view', n[0]); add(out.by, k, 'ticket', n[1]); }
  });
  return out;
}
// The last seven days, for Özet: keys only.
export async function hitsWeek(s, eventId, day) {
  const lists = await Promise.all([0, 1, 2, 3, 4, 5, 6].map((n) => s.list('hits/' + eventId + '/' + day(-n) + '/'))), n = (kind) => lists.reduce((a, l) => a + l.filter((k) => k.split('/')[3] === kind).length, 0);
  return { views: n('view'), tickets: n('ticket') };
}
