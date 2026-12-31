// The night itself, and the day after, for members who were let in: a camera with twelve shots that open together the next
// day at noon, "what was that song", a wave to somebody else on the list, a word about the night, and lost things.
//
// clubNight/<event>            what HQ set: { hold, tracks, told }   hold: the album waits for HQ · tracks: "01:15 Artist - Title" lines
// clubShot/<event>/<id>        { id, memberId, by, img, at, hidden, reported } · clubFilm/<event>/<member>/<n> the shots used (atomic)
// clubMark/<event>/<member>/<iso>   a moment a member wants the name of
// clubHi/<event>/<from>~<to>   a wave; two waves show each other's Instagram and nothing else does
// clubRate/<event>/<member>    { stars, text, at } · clubLost/<event>/<id> { memberId, name, text, at, status: open | found | none, note }
import { all, pool } from './store.mjs';
import { id, token, hash } from './auth.mjs';
import { json, fail, now, str, int, body } from './util.mjs';
import { live } from './model.mjs';
import { stateOf, placeOf, noteTix, nightsOf } from './club.mjs';
import { say as write, tellMember } from './clubdesk.mjs';
import { sendClub } from './email.mjs';
import { tellPhones, apart } from './clubapp.mjs';

export const FILM = 12;
const H = 36e5, RATE_DAYS = 14, LOST_DAYS = 30, MARKS = 40, isT = (v) => /^\d{2}:\d{2}$/.test(v || '');
const ist = (d, t) => Date.parse(d + 'T' + t + ':00+03:00'), nextDay = (d) => new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10);
export const opensAt = (e) => ist(e.date, isT(e.doors) ? e.doors : isT(e.time) ? e.time : '20:00');
// An end hour before the start hour is the morning after.
export function endsAt(e) { const from = isT(e.time) ? e.time : isT(e.doors) ? e.doors : '20:00'; if (isT(e.endTime)) return ist(e.endDate || (e.endTime <= from ? nextDay(e.date) : e.date), e.endTime); return ist(e.endDate || e.date, from) + 8 * H; }
export function revealAt(e) { const end = endsAt(e), noon = ist(new Date(end + 3 * H).toISOString().slice(0, 10), '12:00'); return noon > end ? noon : noon + 24 * H; } // the first noon after the end
const onNow = (e) => Date.now() >= opensAt(e) - H && Date.now() < endsAt(e) + H;
const nKey = (e) => 'clubNight/' + e, nightOf = async (s, e) => ({ hold: false, tracks: '', told: '', ...((await s.get(nKey(e))) || {}) });
const tag = (eid, mid) => hash('hi|' + eid + '|' + mid).slice(0, 20); // stands for a person on one night's list, and says nothing else
// the list the artist sent, in the order it was played: hours before noon belong to the morning after
const tracksOf = (x) => String(x || '').split('\n').map((l) => /^\s*(\d{1,2})[:.](\d{2})\s*[-–]?\s*(.+)$/.exec(l)).filter(Boolean).map((g) => ({ at: g[1].padStart(2, '0') + ':' + g[2], n: (+g[1] < 12 ? 24 : 0) * 60 + g[1] * 60 + +g[2], what: g[3].trim().slice(0, 160) })).sort((a, b) => a.n - b.n).slice(0, 400);
const clock = (iso) => new Date(Date.parse(iso) + 3 * H).toISOString().slice(11, 16);
const played = (tr, iso) => { const c = clock(iso), n = (+c.slice(0, 2) < 12 ? 24 : 0) * 60 + c.slice(0, 2) * 60 + +c.slice(3); let hit = ''; for (const t of tr) if (t.n <= n) hit = t.what; return hit; };
const pic = (x) => x.url || '/api/public/image/' + x.img;

async function mineAt(s, m, eid) { // → { e, r, in } for a night this member holds or held a place for
  const k = str(eid, 40).replace(/[^A-Za-z0-9_-]/g, ''), r = k && await placeOf(s, m, k), e0 = r && await s.get('events/' + k), e = e0 && (live(e0) || e0); if (r && r.ticket && e) await noteTix(s, m, [k]); return r && e && e.date ? { id: k, e, r, in: !!r.checkedInAt } : null;
}
async function wavesOf(s, m, eid, ms) { // who waved back, and how many wait for an answer
  const mine = (await s.list('clubHi/' + eid + '/')).map((k) => k.split('/')[2].split('~')), out = { sent: [], met: [], waiting: 0 };
  for (const [a, b] of mine) if (a === m.id) { if (mine.some(([c, d]) => c === b && d === a)) { const x = ms ? ms.find((y) => y.id === b) : await s.get('clubMember/' + b); if (x && !x.erasedAt) out.met.push({ k: tag(eid, b), name: x.firstName || x.name.split(' ')[0], photo: x.photo ? '/api/public/image/' + x.photo : '', ig: (x.about || {}).ig || '' }); } else out.sent.push(tag(eid, b)); }
  out.waiting = mine.filter(([a, b]) => b === m.id && !mine.some(([c, d]) => c === m.id && d === a)).length; return out;
}
export async function nightView(s, m, eid) {
  const x = await mineAt(s, m, eid); if (!x) return fail(404, 'Not found'); const { e } = x, n = await nightOf(s, x.id), t = Date.now(), over = t >= endsAt(e), out = { id: x.id, title: e.title, date: e.date, venue: e.venue || '', image: e.imageId ? '/api/public/image/' + e.imageId : '', in: x.in, now: onNow(e), over, pass: '/pass?t=' + x.r.passToken, waves: await wavesOf(s, m, x.id) };
  if (!x.in) return json(out);
  const [film, marks, shots, rate, lost] = await Promise.all([s.list('clubFilm/' + x.id + '/' + m.id + '/'), all('clubMark/' + x.id + '/' + m.id + '/'), all('clubShot/' + x.id + '/'), s.get('clubRate/' + x.id + '/' + m.id), all('clubLost/' + x.id + '/')]), tr = over ? tracksOf(n.tracks) : [], open = !n.hold && t >= revealAt(e), far = new Set(open ? (await all('clubMember/')).filter((q) => apart(m, q)).map((q) => q.id) : []);
  // those who were there and chose to be seen, for somebody who was there and is seen too
  const there = over && m.seen ? (await pool((await all('clubMember/')).filter((q) => q.id !== m.id && !q.erasedAt && q.seen && !apart(m, q) && stateOf(q) === 'active'), 12, async (q) => { const y = await placeOf(s, q, x.id); return y && y.checkedInAt ? { k: tag(x.id, q.id), name: (q.firstName || q.name.split(' ')[0]) + (q.lastName ? ' ' + q.lastName[0].toLocaleUpperCase('tr') + '.' : ''), photo: q.photo ? '/api/public/image/' + q.photo : '', line: (q.about || {}).line || '' } : null; })).filter(Boolean).sort((a, b) => !!b.photo - !!a.photo || a.name.localeCompare(b.name, 'tr')).slice(0, 80) : [];
  return json({ ...out, there, left: Math.max(0, FILM - film.length), opens: new Date(revealAt(e)).toISOString(), open, taken: shots.length, album: open ? shots.filter((q) => !q.hidden && !(q.memberId && far.has(q.memberId))).sort((a, b) => a.at.localeCompare(b.at)).map((q) => ({ id: q.id, url: pic(q), by: q.by, at: clock(q.at), mine: q.memberId === m.id })) : [],
    marks: marks.sort((a, b) => a.at.localeCompare(b.at)).map((q) => ({ at: clock(q.at), what: played(tr, q.at) })), tracks: tr.length > 0, rate: rate ? { stars: rate.stars, text: rate.text } : null, canRate: over && t < endsAt(e) + RATE_DAYS * 24 * H, lost: lost.filter((q) => q.memberId === m.id).map((q) => ({ text: q.text, status: q.status, note: q.note || '' })), canLose: t < endsAt(e) + LOST_DAYS * 24 * H });
}
export const NIGHT_ACTS = ['shot', 'shotdel', 'report', 'mark', 'wave', 'rate', 'lost'];
export async function nightAct(s, m, b, set, tr) {
  const t = (en, y) => (tr ? y : en), x = await mineAt(s, m, b.event); if (!x) return fail(404, t('This night was not found.', 'Bu gece bulunamadı.')); const { e } = x, { pushClub } = await import('./push.mjs');
  if (b.action === 'wave') {
    if (!m.seen) return fail(409, t('Turn on “Be seen, and see” first.', 'Önce “Görün ve gör”ü aç.')); if (!x.in && Date.now() > endsAt(e)) return fail(409, t('This night is closed.', 'Bu gece kapandı.'));
    const who = (await all('clubMember/')).find((q) => q.id !== m.id && !q.erasedAt && q.seen && !apart(m, q) && tag(x.id, q.id) === b.to), y = who && await placeOf(s, who, x.id); if (!y || stateOf(who) !== 'active' || (Date.now() > endsAt(e) && !y.checkedInAt)) return fail(404, t('This person is no longer on the list.', 'Bu kişi artık listede değil.'));
    const k = 'clubHi/' + x.id + '/' + m.id + '~' + who.id; if (await s.get(k)) { await s.del(k); return json({ ok: true, on: false }); } await s.set(k, { at: now() }); return json({ ok: true, on: true, met: !!(await s.get('clubHi/' + x.id + '/' + who.id + '~' + m.id)) });
  }
  if (!x.in) return fail(409, t('This opens once you are let in at the door.', 'Kapıdan girince açılır.'));
  if (b.action === 'shot') {
    if (!onNow(e)) return fail(409, t('The camera works only during the night.', 'Kamera yalnızca gece boyunca çalışır.'));
    const g = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(b.dataUrl || '').slice(0, 2800000)), buf = g && Buffer.from(g[1], 'base64'); if (!buf || buf.length < 100 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf.length > 2000000) return fail(400, t('This picture could not be used.', 'Bu fotoğraf kullanılamadı.'));
    let n = 0; for (let k = 1; k <= FILM && !n; k++) if (await s.create('clubFilm/' + x.id + '/' + m.id + '/' + k, { at: now() })) n = k; if (!n) return fail(409, t('Your film is finished.', 'Filmin bitti.'));
    const q = { id: id(), memberId: m.id, by: m.firstName || m.name.split(' ')[0], img: 'c' + token(20), at: now(), hidden: false }; await s.setBin('images/' + q.img, buf, 'image/jpeg'); await s.set('clubShot/' + x.id + '/' + q.id, q); return json({ ok: true, left: FILM - n });
  }
  if (b.action === 'shotdel' || b.action === 'report') {
    const k = 'clubShot/' + x.id + '/' + (str(b.shot, 40).replace(/[^A-Za-z0-9_-]/g, '') || '-'), q = await s.get(k), n = await nightOf(s, x.id); if (!q || (q.memberId !== m.id && (n.hold || Date.now() < revealAt(e)))) return fail(404, 'Not found');
    if (b.action === 'shotdel') { if (q.memberId !== m.id) return fail(403, 'Not yours'); if (q.img) await s.delBin('images/' + q.img); await s.del(k); return json({ ok: true }); }
    if (q.cleared) return json({ ok: true, kept: true }); q.hidden = true; q.reported = now(); await s.set(k, q); pushClub('Fotoğraf bildirildi · ' + e.title, 'Kare gizlendi, HQ’dan bakın.'); return json({ ok: true }); // out of sight first, HQ decides after
  }
  if (b.action === 'mark') { if (!onNow(e)) return fail(409, t('This works only during the night.', 'Bu yalnızca gece boyunca çalışır.')); const at = now(); if ((await s.list('clubMark/' + x.id + '/' + m.id + '/')).length >= MARKS) return fail(409, t('That is a lot of songs. Dance.', 'Epey şarkı oldu. Şimdi dans et.')); await s.set('clubMark/' + x.id + '/' + m.id + '/' + at, { at }); return json({ ok: true, at: clock(at) }); }
  if (b.action === 'rate') { if (Date.now() < endsAt(e)) return fail(409, t('Tell us when it is over.', 'Gece bitince söyle.')); if (Date.now() > endsAt(e) + RATE_DAYS * 24 * H) return fail(409, t('This night is closed.', 'Bu gece kapandı.')); const n = int(b.stars, 0, 5, 0); if (!n) return fail(400, t('Choose from one to five.', 'Birden beşe bir puan seç.')); await s.set('clubRate/' + x.id + '/' + m.id, { memberId: m.id, name: m.name, stars: n, text: str(b.text, 1000), at: now() }); return json({ ok: true }); }
  if (b.action === 'lost') {
    const text = str(b.text, 400); if (!text) return fail(400, t('What did you lose?', 'Ne kaybettin?')); if (Date.now() > endsAt(e) + LOST_DAYS * 24 * H) return fail(409, t('Please write to us about it.', 'Bunun için bize yaz.')); if ((await all('clubLost/' + x.id + '/')).filter((q) => q.memberId === m.id).length >= 5) return fail(409, t('Please write to us about it.', 'Bunun için bize yaz.'));
    await s.set('clubLost/' + x.id + '/' + id(), { memberId: m.id, name: m.name, text, at: now(), status: 'open', note: '' }); pushClub('Kayıp eşya · ' + e.title, m.name + ': ' + text); return json({ ok: true });
  }
  return fail(400, 'Bad request');
}
// How the year went. "Most often together" names only a member who, like this one, chose to be seen.
export async function yearView(s, m) {
  const y = new Date(Date.now() + 3 * H).toISOString().slice(0, 4), ns = []; for (const q of await nightsOf(s, m)) { const e0 = await s.get('events/' + q.eventId), e = e0 && (live(e0) || e0), date = (e && e.date) || q.day; if (date.startsWith(y)) ns.push({ ...q, title: e ? e.title : '', date }); } // the event's own date: HQ may have moved it
  ns.sort((a, b) => a.date.localeCompare(b.date)); const names = ns.map((q) => ({ title: q.title, date: q.date }));
  const with0 = {}; let marks = 0, shots = 0, hi = 0; for (const q of ns) { marks += (await s.list('clubMark/' + q.eventId + '/' + m.id + '/')).length; shots += (await s.list('clubFilm/' + q.eventId + '/' + m.id + '/')).length; hi += (await wavesOf(s, m, q.eventId)).met.length; }
  if (m.seen) await pool((await all('clubMember/')).filter((q) => q.id !== m.id && q.seen && !q.erasedAt), 8, async (q) => { for (const z of await nightsOf(s, q)) if (ns.some((n) => n.eventId === z.eventId)) with0[q.id] = { name: q.firstName || q.name, n: ((with0[q.id] || {}).n || 0) + 1 }; });
  const top = Object.values(with0).sort((a, b) => b.n - a.n)[0]; // by person: two members can share a first name
  return json({ year: y, nights: ns.length, first: names[0] || null, last: names[names.length - 1] || null, with: top && top.n > 1 ? top : null, marks, shots, hi });
}

/* ---------- HQ: /club/nights[/<event>[/shots/<id> | /lost/<id>]] ---------- */
export async function nightAdmin(req, parts, url, s, set, me, member) {
  const m = req.method, [, , eid0, what, kid] = parts, eid = str(eid0, 40).replace(/[^A-Za-z0-9_-]/g, ''), avg = (rs) => (rs.length ? Math.round(rs.reduce((n, r) => n + r.stars, 0) / rs.length * 10) / 10 : 0);
  if (!eid) { // nights that began, newest first
    const evs = (await all('events/')).map((e0) => live(e0) || null).filter((e) => e && e.date && Date.now() > opensAt(e) - H && Date.now() < endsAt(e) + 120 * 24 * H).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 40);
    return json({ nights: await pool(evs, 6, async (e) => { const [rs, sh, lo] = await Promise.all([all('clubRate/' + e.id + '/'), all('clubShot/' + e.id + '/'), all('clubLost/' + e.id + '/')]); return { id: e.id, title: e.title, date: e.date, now: onNow(e), avg: avg(rs), rates: rs.length, shots: sh.length, reported: sh.filter((q) => q.reported && q.hidden).length, lost: lo.filter((q) => q.status === 'open').length }; }) });
  }
  const e0 = await s.get('events/' + eid), e = e0 && (live(e0) || e0); if (!e || !e.date) return fail(404, 'Etkinlik bulunamadı.');
  const full = async () => {
    const [n, rs, sh, lo, mk] = await Promise.all([nightOf(s, eid), all('clubRate/' + eid + '/'), all('clubShot/' + eid + '/'), s.list('clubLost/' + eid + '/').then((ks) => pool(ks, 16, async (k) => ({ id: k.split('/')[2], ...(await s.get(k)) }))), all('clubMark/' + eid + '/')]), tr = tracksOf(n.tracks), top = {};
    for (const q of mk) { const w = played(tr, q.at) || clock(q.at).slice(0, 4) + '0'; top[w] = (top[w] || 0) + 1; }
    return json({ id: eid, title: e.title, date: e.date, now: onNow(e), opens: new Date(revealAt(e)).toISOString(), open: !n.hold && Date.now() >= revealAt(e), hold: n.hold, tracks: n.tracks, read: tr.length, avg: avg(rs), rates: rs.sort((a, b) => b.at.localeCompare(a.at)), shots: sh.sort((a, b) => a.at.localeCompare(b.at)).map((q) => ({ id: q.id, by: q.by, at: clock(q.at), url: pic(q), hidden: !!q.hidden, reported: !!q.reported })), lost: lo.sort((a, b) => b.at.localeCompare(a.at)), songs: Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 15), marks: mk.length });
  };
  if (m === 'GET') return full(); const b = m === 'DELETE' ? {} : await body(req), k = str(kid, 40).replace(/[^A-Za-z0-9_-]/g, '') || '-';
  if (!what && m === 'PUT') { const n = await nightOf(s, eid); if ('hold' in b) n.hold = b.hold === true; if ('tracks' in b) n.tracks = String(b.tracks || '').slice(0, 20000); await s.set(nKey(eid), n); return full(); }
  if (what === 'shots') { const q = await s.get('clubShot/' + eid + '/' + k); if (!q) return fail(404, 'Fotoğraf bulunamadı.'); if (m === 'DELETE') { if (q.img) await s.delBin('images/' + q.img); await s.del('clubShot/' + eid + '/' + k); } else { q.hidden = b.hidden === true; if (!q.hidden) { q.cleared = true; q.reported = ''; } await s.set('clubShot/' + eid + '/' + k, q); } return full(); }
  if (what === 'lost' && m === 'PUT') {
    const q = await s.get('clubLost/' + eid + '/' + k); if (!q) return fail(404, 'Kayıt bulunamadı.'); if (!['found', 'none', 'open'].includes(b.status)) return fail(400, 'Geçersiz durum.'); q.status = b.status; q.note = str(b.note, 400); await s.set('clubLost/' + eid + '/' + k, q);
    const u = await member(q.memberId); if (u && b.status !== 'open') { const tr = u.lang === 'tr'; await write(s, u.id, 'hq', u.concierge || set.desk.person || set.desk.name, (b.status === 'found' ? (tr ? 'Bulduk: ' : 'We found it: ') : tr ? 'Aradık ama bulamadık: ' : 'We looked but could not find it: ') + q.text + (q.note ? '\n' + q.note : ''), null, { auto: true }); await tellMember(s, u, set, url.origin, true); }
    return full();
  }
  return fail(404, 'Bulunamadı.');
}
// At noon the album opens: one e-mail to every member who was there. Late runs still send it, for a day.
export async function nightRun(s, set, origin) {
  let n = 0; for (const e0 of await all('events/')) {
    const e = live(e0); if (!e || !e.date || Date.now() < revealAt(e) || Date.now() > revealAt(e) + 24 * H) continue; const c = await nightOf(s, e.id); if (c.told || c.hold) continue; if (!(await s.create('clubTold/' + e.id, { at: now() }))) continue;
    const shots = (await all('clubShot/' + e.id + '/')).filter((q) => !q.hidden).length;
    for (const m of (await all('clubMember/')).filter((q) => q.email && stateOf(q) === 'active')) { const y = await placeOf(s, m, e.id); if (!y || !y.checkedInAt) continue; if (y.ticket) await noteTix(s, m, [e.id]); await tellPhones(s, m.id, { title: e.title, body: m.lang === 'tr' ? (shots ? 'Film çıktı.' : 'Nasıldı?') : shots ? 'The film is ready.' : 'How was it?', go: 'night', e: e.id }); const r = await sendClub('night', m, { origin, name: set.name, desk: e.title, night: e.id, shots }); if (r.status === 'sent') n += 1; }
  }
  return n;
}
/* ---------- KVKK ---------- */
const mineIn = async (s, p, test) => (await s.list(p)).filter((k) => test(k.split('/')));
export async function nightExport(s, mid) { const by = (await all('clubShot/')).filter((q) => q.memberId === mid); return { photographs: by.map((q) => ({ at: q.at, url: pic(q) })), songMoments: (await mineIn(s, 'clubMark/', (k) => k[2] === mid)).map((k) => k.split('/')[3]), ratings: (await all('clubRate/')).filter((q) => q.memberId === mid).map((q) => ({ at: q.at, stars: q.stars, text: q.text })), lostItems: (await all('clubLost/')).filter((q) => q.memberId === mid).map((q) => ({ at: q.at, text: q.text, status: q.status })) }; }
export async function nightErase(s, mid) {
  for (const k of await s.list('clubShot/')) { const q = await s.get(k); if (q && q.memberId === mid) { if (q.img) await s.delBin('images/' + q.img); await s.del(k); } }
  for (const k of await s.list('clubLost/')) { const q = await s.get(k); if (q && q.memberId === mid) await s.del(k); }
  for (const p of ['clubMark/', 'clubFilm/', 'clubRate/']) for (const k of await mineIn(s, p, (q) => q[2] === mid)) await s.del(k); for (const k of await mineIn(s, 'clubHi/', (q) => q[2].split('~').includes(mid))) await s.del(k);
}
export const hiTag = tag;
