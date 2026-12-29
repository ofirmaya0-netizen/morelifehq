// People a member knows from the nights, and which of them are around now.
// A connection is two waves (clubHi, clubnight.mjs): both sides said yes, on a night both held a place for. It outlives the night.
// "Around now" is off until the member turns it on, for 1, 3 or 8 hours, and is seen only by connections who are sharing at the same
// moment. The phone's position is rounded to about a kilometre before it is written, never shown as a point, kept without a history
// and deleted when the time is up.
//
// clubNear/<member>        { memberId, lat, lng (two decimals), area, city, at, until }
// clubNudge/<from>~<to>    { at }   "I am around, are you?": a notification, once in two hours
import { all, pool } from './store.mjs';
import { hash } from './auth.mjs';
import { json, fail, now } from './util.mjs';
import { live } from './model.mjs';
import { AREAS } from './club-guide.mjs';
import { stateOf, nightsOf } from './club.mjs';
import { hiTag } from './clubnight.mjs';
import { apart, tellPhones } from './clubapp.mjs';

const H = 36e5, conKey = (a, b) => hash('con|' + a + '|' + b).slice(0, 20), pic = (x) => (x.photo ? '/api/public/image/' + x.photo : ''), first = (x) => x.firstName || x.name.split(' ')[0], short = (x) => first(x) + (x.lastName ? ' ' + x.lastName[0].toLocaleUpperCase('tr') + '.' : '');
const km = (a, b) => { const R = 6371, r = Math.PI / 180, x = (b.lng - a.lng) * r * Math.cos((a.lat + b.lat) / 2 * r), y = (b.lat - a.lat) * r; return Math.sqrt(x * x + y * y) * R; };
// the neighbourhood of the guide the rounded point falls in, else its city, else nothing
function areaOf(p) { let best = null; for (const [c, x] of Object.entries(AREAS)) for (const [a, at] of Object.entries(x.areas)) { const n = km(p, { lng: at[0], lat: at[1] }); if (!best || n < best.n) best = { n, area: a, city: c }; } return best && best.n <= 60 ? { area: best.n <= 4 ? best.area : '', city: best.city } : { area: '', city: '' }; }
const pairs = async (s) => (await s.list('clubHi/')).map((k) => { const [, e, p] = k.split('/'), [a, b] = p.split('~'); return { e, a, b }; });
// → { other member's id: [events they waved at each other on] }
export function metOf(ps, mid) { const back = new Set(ps.filter((x) => x.b === mid).map((x) => x.a)), out = {}; for (const x of ps) if (x.a === mid && back.has(x.b)) (out[x.b] = out[x.b] || []).push(x.e); return out; } // on whichever night each of them waved
const onNow = async (s, mid) => { const n = await s.get('clubNear/' + mid); if (!n) return null; if (Date.parse(n.until) > Date.now()) return n; await s.del('clubNear/' + mid); return null; };

export async function peopleView(s, m) {
  const [ps, ms, mine, ns] = await Promise.all([pairs(s), all('clubMember/'), onNow(s, m.id), nightsOf(s, m)]), met = metOf(ps, m.id), sent = new Set(ps.filter((x) => x.a === m.id).map((x) => x.b)), by = new Map(ms.filter((x) => x.id !== m.id && !x.erasedAt && stateOf(x) === 'active' && !apart(m, x)).map((x) => [x.id, x]));
  const evs = new Map(); const title = async (k) => { if (!evs.has(k)) { const e0 = await s.get('events/' + k), e = e0 && (live(e0) || e0); evs.set(k, e ? { id: k, title: e.title, date: e.date || '' } : null); } return evs.get(k); };
  const went = new Set(ns.map((x) => x.eventId)), know = Object.keys(met).filter((k) => by.has(k)), fellow = m.seen ? [...by.values()].filter((x) => x.seen && !sent.has(x.id)) : [];
  const both = async (x) => (await nightsOf(s, x)).map((n) => n.eventId).filter((k) => went.has(k));
  const list = (await pool(know, 8, async (k) => { const x = by.get(k), n = mine ? await onNow(s, k) : null, far = n ? km(mine, n) : 0, same = await both(x), nights = (await Promise.all((same.length ? same : met[k]).map(title))).filter(Boolean).sort((a, b) => b.date.localeCompare(a.date));
    return { k: conKey(m.id, k), name: first(x), photo: pic(x), line: (x.about || {}).line || '', ig: (x.about || {}).ig || '', nights: nights.slice(0, 5).map((q) => ({ title: q.title, date: q.date })), count: nights.length, near: n && far <= 60 ? { area: n.area, city: n.city, far: far < 2 ? 'walk' : far < 6 ? 'close' : 'city', until: n.until } : null, nudged: !!(n && await nudgedAt(s, m.id, k)) }; })).sort((a, b) => !!b.near - !!a.near || (a.near ? ['walk', 'close', 'city'].indexOf(a.near.far) - ['walk', 'close', 'city'].indexOf(b.near.far) : b.count - a.count) || a.name.localeCompare(b.name, 'tr'));
  const same = went.size ? (await pool(fellow, 12, async (x) => { const k = await both(x); if (!k.length) return null; const n = (await Promise.all(k.map(title))).filter(Boolean).sort((a, b) => b.date.localeCompare(a.date)); return n.length ? { e: n[0].id, k: hiTag(n[0].id, x.id), name: short(x), photo: pic(x), line: (x.about || {}).line || '', last: n[0].title, count: n.length, d: n[0].date } : null; })).filter(Boolean).sort((a, b) => b.count - a.count || b.d.localeCompare(a.d)).slice(0, 40).map(({ d, ...x }) => x) : [];
  return json({ people: list, same, seen: !!m.seen, nights: went.size, me: mine ? { until: mine.until, area: mine.area, city: mine.city } : null }, 200, { 'cache-control': 'no-store' });
}
const nudgedAt = async (s, a, b) => { const n = await s.get('clubNudge/' + a + '~' + b); return !!n && Date.now() - Date.parse(n.at) < 2 * H; };

export const NEAR_ACTS = ['near', 'nudge', 'unlink'];
export async function nearAct(s, m, b, tr) {
  const t = (en, y) => (tr ? y : en);
  if (b.action === 'near') {
    if (b.on !== true) { await s.del('clubNear/' + m.id); return json({ ok: true, me: null }); }
    const lat = Math.round(+b.lat * 100) / 100, lng = Math.round(+b.lng * 100) / 100, was = await onNow(s, m.id); if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || b.lat === null || b.lng === null) return fail(400, t('Your phone did not share a location.', 'Telefonun konum paylaşmadı.'));
    const hours = +b.hours || 0; if (!hours && !was) return fail(409, t('Sharing has ended.', 'Paylaşım bitti.')); if (hours && ![1, 3, 8].includes(hours)) return fail(400, 'Bad request');
    const n = { memberId: m.id, lat, lng, ...areaOf({ lat, lng }), at: now(), until: hours ? new Date(Date.now() + hours * H).toISOString() : was.until }; await s.set('clubNear/' + m.id, n); return json({ ok: true, me: { until: n.until, area: n.area, city: n.city } });
  }
  const ps = await pairs(s), to = Object.keys(metOf(ps, m.id)).find((k) => conKey(m.id, k) === b.k), u = to && await s.get('clubMember/' + to); if (!u) return fail(404, t('This connection is gone.', 'Bu bağlantı artık yok.'));
  if (b.action === 'unlink') { for (const x of ps) if (x.a === m.id && x.b === to) await s.del('clubHi/' + x.e + '/' + m.id + '~' + to); return json({ ok: true }); } // the other side is not told
  const mine = await onNow(s, m.id), n = mine && !apart(m, u) && stateOf(u) === 'active' ? await onNow(s, to) : null; if (!n) return fail(409, t('They are not sharing right now.', 'Şu an paylaşımı kapalı.')); if (await nudgedAt(s, m.id, to)) return fail(409, t('You already said hello.', 'Az önce haber verdin.'));
  await s.set('clubNudge/' + m.id + '~' + to, { at: now() }); await tellPhones(s, to, { title: first(m), body: u.lang === 'tr' ? 'Yakınlardayım' + (mine.area ? ', ' + mine.area : '') + '. Görüşelim mi?' : 'I am around' + (mine.area ? ', ' + mine.area : '') + '. Shall we meet?', go: 'people' }); return json({ ok: true });
}
// The time is up: nothing of it stays. Runs with the club's scheduled work; reading does the same for the one read.
export async function nearSweep(s) { let n = 0; for (const k of await s.list('clubNear/')) { const x = await s.get(k); if (!x || Date.parse(x.until) <= Date.now()) { await s.del(k); n += 1; } } for (const k of await s.list('clubNudge/')) { const x = await s.get(k); if (!x || Date.now() - Date.parse(x.at) > 24 * H) await s.del(k); } return n; }
export const nearExport = async (s, mid) => { const n = await s.get('clubNear/' + mid); return { sharingNow: n ? { area: n.area, lat: n.lat, lng: n.lng, until: n.until } : null, connections: Object.keys(metOf(await pairs(s), mid)).length }; };
export const nearErase = async (s, mid) => { await s.del('clubNear/' + mid); for (const k of await s.list('clubNudge/')) if (k.split('/')[1].split('~').includes(mid)) await s.del(k); };
