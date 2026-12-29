// Who sits at a table. When an event's tables have a limit of people (venue.mjs, limitsOf), every table reservation gets a
// QR code and a page of its own, /table-guests?t=<key>: the holder's link lists the table and can add or remove people, the
// QR's link lets whoever scans it add themselves. Everybody gives their details there and gets an entry pass in their own
// name; the table never holds more people than its limit. At the door the table's QR opens the table: who belongs to it, who
// is in, and how many still have to give their details.
//
// tlimit/<eventId>           { seats: { <plan table id>: n } } what HQ set; without it the numbers that come with the plan
// tguest/<eventId>/<key>     a reservation's links: { key, token (the holder's), join (the QR's), openedAt }
// ttok/<token | join>        → { eventId, key, host? }
// A person at a table is an approved guest of the event like any other (`rsvps/<eventId>/<id>`), with
// `tbl: { key, at, host?, made? }`; `made`: the record exists only because of the table, so it goes when they are removed.
import { all, pool } from './store.mjs';
import { token, id, hash } from './auth.mjs';
import { json, fail, now, str, int, body, intlPhone, normPhone, dateEn, isBot } from './util.mjs';
import { live, guestEvent } from './model.mjs';
import { personIn, plusIn, ageLimitOf, upsertContactFromRsvp } from './person.mjs';
import { hqTables, limitsOf, planFor, saveLimits } from './venue.mjs';
import { approve, endMs } from './guestflow.mjs';
import { formConsent, NOTICE_VERSION } from './kvkk.mjs';

const clean = (t) => str(t, 60).replace(/[^A-Za-z0-9_-]/g, '');
const recKey = (ev, key) => 'tguest/' + ev + '/' + key;
const heads = (rs) => rs.reduce((n, r) => n + (r.guests || 1), 0);
const byTime = (a, b) => (b.tbl.host ? 1 : 0) - (a.tbl.host ? 1 : 0) || a.tbl.at.localeCompare(b.tbl.at) || a.id.localeCompare(b.id);
const rsvps = (ev) => all('rsvps/' + ev + '/');
const at = (rs, key) => rs.filter((r) => r.tbl && r.tbl.key === key && r.status === 'approved').sort(byTime);
// Tables sold as tickets have a named ticket with its own QR for every seat already.
const ours = (t) => t.key.startsWith('q-') || t.key.startsWith('m-');

// A reservation's links, made the first time they are needed.
async function ensure(s, ev, key) {
  let g = await s.get(recKey(ev, key));
  if (!g) {
    g = { key, token: token(18), join: token(12), createdAt: now() };
    if (await s.create(recKey(ev, key), g)) { await s.set('ttok/' + g.token, { eventId: ev, key, host: true }); await s.set('ttok/' + g.join, { eventId: ev, key }); } else g = await s.get(recKey(ev, key));
  }
  return g;
}
async function find(s, t) {
  const ref = t && await s.get('ttok/' + t), e0 = ref && await s.get('events/' + ref.eventId); if (!e0) return null;
  const { tables, enquiries } = await hqTables(e0), tbl = tables.find((x) => x.key === ref.key);
  return { ref, e0, e: live(e0) || e0, tbl, q: ref.key.startsWith('q-') ? enquiries.find((x) => x.id === ref.key.slice(2)) : null };
}

/* ---------- putting people at a table ---------- */
// p: { name, email?, phone, gender, birthDate? }. Answers { r } or { error, code }. Somebody who is on the event's list
// already keeps their record and pass and is only tied to the table; somebody new becomes an approved guest and gets a pass.
// One person at a time per table, so the last place is given once; a lock left behind lapses in 20 seconds.
async function seat(s, e0, tbl, p, o, origin) {
  const k = 'splitLock/tg-' + e0.id + '-' + tbl.key;
  for (let n = 0; n < 60; n++) {
    if (await s.create(k, { at: Date.now() })) { try { return await seat1(s, e0, tbl, p, o, origin); } finally { await s.del(k); } }
    const was = await s.get(k); if (was && Date.now() - was.at > 20000) await s.del(k); else await new Promise((r) => setTimeout(r, 60 + Math.random() * 120));
  }
  return { error: 'busy' };
}
async function seat1(s, e0, tbl, p, o, origin) {
  const rs = await rsvps(e0.id), e = live(e0) || e0, mine = at(rs, tbl.key), tel = normPhone(p.phone);
  const same = (r) => r.phone && normPhone(r.phone) === tel;
  let r = p.email ? rs.find((x) => x.email === p.email) : null;
  // typed in by the holder first, now giving their own details: the same person, not one more
  if (!r) r = mine.find((x) => same(x) && (!x.email || !p.email)) || (p.email ? null : rs.find((x) => same(x) && x.status === 'approved')) || null;
  const live2 = new Set(o.keys);
  if (r && r.tbl && r.status === 'approved' && r.tbl.key !== tbl.key && live2.has(r.tbl.key)) return { error: 'other' };
  if (r && r.tbl && r.tbl.key === tbl.key && r.status === 'approved') {
    if (!r.email && p.email && (await s.create('rsvpEmail/' + e0.id + '/' + hash(p.email), { id: r.id }))) {
      Object.assign(r, { email: p.email, birthDate: p.birthDate, gender: p.gender || r.gender, notice: NOTICE_VERSION }); await upsertContactFromRsvp(s, r);
      await approve(s, e0, r, origin); return { r, filled: true };
    }
    return { r, already: true };
  }
  if (r && r.status === 'rejected') return { error: 'no' };
  const need = r ? r.guests || 1 : 1; if (heads(mine) + need > tbl.limit) return { error: need > 1 && heads(mine) < tbl.limit ? 'party' : 'full' };
  const fresh = !r, before = r && { ...r }, seatOf = { key: tbl.key, at: now(), ...(o.host ? { host: true } : {}) };
  if (fresh) {
    r = { id: id(), eventId: e0.id, name: p.name, email: p.email || '', phone: p.phone, gender: p.gender, ...(p.birthDate ? { birthDate: p.birthDate } : {}), note: '', guests: 1, status: 'pending', createdAt: now(), decidedAt: '', passToken: '', checkedInAt: '', scanCount: 0, showName: false, referredBy: '', utm: {}, via: 'table', notice: NOTICE_VERSION, tbl: { ...seatOf, made: true } };
    if (o.by) { r.plusOfName = o.by; }
    if (r.email && !(await s.create('rsvpEmail/' + e0.id + '/' + hash(r.email), { id: r.id }))) return { error: 'busy' };
  } else r.tbl = r.tbl && r.tbl.made ? { ...seatOf, made: true } : seatOf;
  const was = r.status; r.status = 'approved'; await s.set('rsvps/' + e0.id + '/' + r.id, r);
  // two people taking the last place at the same moment: whoever came first keeps it
  let room = 0; for (const x of at(await rsvps(e0.id), tbl.key)) { room += x.guests || 1; if (x.id === r.id) break; }
  if (room > tbl.limit) {
    if (fresh) { await s.del('rsvps/' + e0.id + '/' + r.id); if (r.email) await s.del('rsvpEmail/' + e0.id + '/' + hash(r.email)); } else await s.set('rsvps/' + e0.id + '/' + r.id, before);
    return { error: 'full' };
  }
  if (fresh) r.contactId = await upsertContactFromRsvp(s, r);
  // the pass goes out by e-mail and WhatsApp like after any approval; somebody who was approved before has theirs
  if (was !== 'approved') await approve(s, e0, r, origin); else await s.set('rsvps/' + e0.id + '/' + r.id, r);
  return { r, fresh };
}
// For members who open places at their own table (clubplus.mjs): what the table still takes, one more person, one person less.
export async function tableRoom(s, e0, key) { if (!(await limitsOf(s, e0)).on) return null; const { tables } = await hqTables(e0), tbl = tables.find((x) => x.key === key), people = tbl ? at(await rsvps(e0.id), key) : []; return tbl ? { tbl, keys: tables.map((x) => x.key), label: tbl.label || '', max: tbl.limit, count: heads(people), people } : null; }
export const seatMember = (s, e0, room, p, by, origin) => seat(s, e0, room.tbl, p, { keys: room.keys, by }, origin);
export const unseatMember = (s, ev, r) => unseat(s, ev, r);
async function unseat(s, ev, r) {
  if (r.tbl.made) { await s.del('rsvps/' + ev + '/' + r.id); if (r.passToken) await s.del('passes/' + r.passToken); if (r.refCode) await s.del('refs/' + r.refCode); if (r.email) await s.del('rsvpEmail/' + ev + '/' + hash(r.email)); } else { delete r.tbl; await s.set('rsvps/' + ev + '/' + r.id, r); }
}

/* ---------- a table is confirmed, cancelled, brought back ---------- */
// The address of the holder's page; '' when the event's tables have no limits. Made before the confirmation goes out, which carries it.
export async function tableUrl(s, e0, key) { return e0 && (await limitsOf(s, e0)).on ? '/table-guests?t=' + (await ensure(s, e0.id, key)).token : ''; }
// Called once the table is confirmed: the holder is its first guest, their details came with the request.
export async function openTable(s, e0, q, origin) {
  if (!e0 || !q.email || !q.phone || !(await limitsOf(s, e0)).on) return;
  const { tables } = await hqTables(e0), tbl = tables.find((t) => t.key === 'q-' + q.id); if (!tbl) return;
  if (at(await rsvps(e0.id), tbl.key).some((r) => r.tbl.host)) return;
  await seat(s, e0, tbl, { name: q.name, email: q.email, phone: q.phone, gender: q.gender || '', birthDate: q.birthDate || '' }, { host: true, keys: tables.map((t) => t.key) }, origin);
}
// What a person's own pass says about their table: its name, and for the holder the way to its guest list.
export async function passTable(s, e0, r) {
  const f = await limitsOf(s, e0), t = f.on ? (await hqTables(e0)).tables.find((x) => x.key === r.tbl.key) : null; if (!t) return null;
  return { label: t.label || '', ...(r.tbl.host ? { url: await tableUrl(s, e0, t.key), count: t.signed || 0, max: t.limit } : {}) };
}
// A cancelled table's people lose the passes they only had because of it; whoever was on the list anyway stays on it.
export async function closeTable(s, ev, key) { for (const r of (await rsvps(ev)).filter((x) => x.tbl && x.tbl.key === key && x.tbl.made && x.status === 'approved' && !x.checkedInAt)) { r.status = 'cancelled'; r.cancelledBy = 'table'; r.decidedAt = now(); await s.set('rsvps/' + ev + '/' + r.id, r); } }
export async function reopenTable(s, ev, key) { for (const r of (await rsvps(ev)).filter((x) => x.tbl && x.tbl.key === key && x.cancelledBy === 'table' && x.status === 'cancelled')) { r.status = 'approved'; delete r.cancelledBy; r.decidedAt = now(); await s.set('rsvps/' + ev + '/' + r.id, r); } }

/* ---------- the door ---------- */
// The event's tables for whoever checks people in. `h` marks the QR the way a guest's pass is marked, for a device without a connection.
export async function doorTables(s, e0) {
  if (!(await limitsOf(s, e0)).on) return [];
  const { tables } = await hqTables(e0), recs = new Map((await all('tguest/' + e0.id + '/')).map((g) => [g.key, g]));
  return tables.filter(ours).map((t) => { const g = recs.get(t.key); return { tk: t.key, label: t.label || '', name: t.name, max: t.limit, people: t.booked, h: g ? hash(g.join).slice(0, 20) : '', h2: g ? hash(g.token).slice(0, 20) : '' }; });
}
// A scanned code that is a table's: the table, or null when the code is not one.
export async function doorTable(s, t, eventId) {
  const f = await find(s, clean(t)); if (!f) return null;
  if (eventId && f.e0.id !== eventId) return { result: 'wrong-event', message: 'Bu masa başka bir etkinliğe ait.' };
  if (!f.tbl) return { result: 'not-approved', message: 'Bu masa iptal edilmiş.' };
  return { result: 'table', message: '', table: (await doorTables(s, f.e0)).find((x) => x.tk === f.tbl.key) };
}

/* ---------- the guests' page: /api/public/table-guests ---------- */
const MSG = {
  gone: ['This table is no longer reserved. Please message us.', 'Bu masa artık ayrılmış değil. Lütfen bize yazın.'], bad: ['This link is not valid.', 'Bu link geçerli değil.'], over: ['This night is over.', 'Bu gece sona erdi.'],
  full: ['This table is full.', 'Bu masa doldu.'], party: ['Your own invitation covers more people than there are places left at this table.', 'Davetin, bu masada kalan yerden daha fazla kişi için.'],
  other: ['This person is already at another table.', 'Bu kişi zaten başka bir masada.'], no: ['We could not add this person. Please message us.', 'Bu kişiyi ekleyemedik. Lütfen bize yazın.'], busy: ['Please try again.', 'Lütfen tekrar deneyin.'],
  many: ['Too many attempts. Please try again later.', 'Çok fazla deneme. Lütfen biraz sonra tekrar deneyin.'], notice: ['Please confirm that you have read the privacy notice.', 'Lütfen aydınlatma metnini okuduğunuzu onaylayın.'], inside: ['This person is already inside.', 'Bu kişi içeri girdi.']
};
const shortName = (n) => { const w = String(n || '').trim().split(/\s+/); return w[0] + (w.length > 1 ? ' ' + w[w.length - 1].slice(0, 1) + '.' : ''); };
export async function tableGuestsPublic(req, s, url, h) { // h: { limited, ip, origin }
  const origin = h.origin;
  if (req.method !== 'GET' && req.method !== 'POST') return fail(405, 'Not allowed');
  const b = req.method === 'POST' ? await body(req) : null, L = b && b.lang === 'tr' ? 1 : 0, say = (k) => MSG[k][L];
  if (await h.limited('tguest/' + hash(h.ip), b ? 60 : 600, 3600)) return fail(429, say('many'));
  const t = clean(b ? b.t : url.searchParams.get('t')), f = await find(s, t); if (!f) return fail(404, say('bad'));
  const { e0, e, ref } = f, tbl = f.tbl; if (!tbl || !ours(tbl) || !(await limitsOf(s, e0)).on || e.eventStatus === 'cancelled') return fail(404, say('gone'));
  const g = await ensure(s, e0.id, tbl.key), over = !!e.date && Date.now() > endMs(e), host = !!ref.host;
  const view = async (extra) => {
    const people = at(await rsvps(e0.id), tbl.key), first = people.find((r) => r.tbl.host);
    return json({
      event: guestEvent(e), line: [dateEn(e.date), e.time].filter(Boolean).join(' · '), age: ageLimitOf(e, false), over, host,
      table: { label: tbl.label || '', holder: String(tbl.name).trim().split(/\s+/)[0], max: tbl.limit, count: heads(people) }, join: '/table-guests?t=' + g.join,
      // the QR's page shows no names; the holder sees everybody and can open their own pass
      ...(host ? { needHost: !first, pass: first && first.passToken ? '/pass?t=' + first.passToken : '', people: people.map((r) => ({ id: r.id, name: r.name, guests: r.guests || 1, ...(r.tbl.host ? { host: true } : {}), ...(r.checkedInAt ? { in: true } : {}), sent: !!((r.mail && r.mail.status === 'sent') || (r.wa && r.wa.status === 'sent')) })) } : {}),
      ...(extra || {})
    }, 200, { 'cache-control': 'no-store' });
  };
  if (!b) { if (host && !g.openedAt && !isBot(req.headers.get('user-agent'))) { g.openedAt = now(); await s.set(recKey(e0.id, g.key), g); } return view(); }
  if (str(b.website)) return json({ ok: true });
  if (over) return fail(409, say('over'));
  const { pushTableGuest } = await import('./push.mjs');
  if (b.action === 'remove') {
    if (!host) return fail(403, say('bad'));
    const r = at(await rsvps(e0.id), tbl.key).find((x) => x.id === str(b.id, 40)); if (!r || r.tbl.host) return fail(404, say('busy'));
    if (r.checkedInAt) return fail(409, say('inside'));
    await unseat(s, e0.id, r); pushTableGuest(e, tbl, r.name, heads(at(await rsvps(e0.id), tbl.key)), true); return view({ removed: true });
  }
  // The holder types in a friend (name, phone, gender: the rest is the friend's to give); everybody else gives all their own details.
  const friend = host && b.friend === true, x = friend ? plusIn([b], 1, { L: L ? 'tr' : 'en' }) : personIn(b, { L: L ? 'tr' : 'en', ev: e });
  if (x.error) return fail(400, x.error);
  if (b.consent !== true) return fail(400, say('notice'));
  const self = host && !friend, keys = (await hqTables(e0)).tables.map((y) => y.key);
  if (self && at(await rsvps(e0.id), tbl.key).some((r) => r.tbl.host)) return fail(409, say('busy'));
  const done = await seat(s, e0, tbl, friend ? x.list[0] : x.p, { host: self, keys, by: friend ? tbl.name : '' }, origin);
  if (done.error) return fail(done.error === 'busy' ? 409 : done.error === 'no' ? 403 : 409, say(done.error), { full: done.error === 'full' });
  if (!friend && b.marketing === true && done.r.contactId) await formConsent(s, done.r.contactId, 'Masa misafiri · ' + e.title, origin, done.r.phone);
  if (!done.already) pushTableGuest(e, tbl, done.r.name, heads(at(await rsvps(e0.id), tbl.key)));
  // a pass is handed out here only to the person who has just been made; one that existed before stays with its e-mail
  return view({ added: shortName(done.r.name), already: !!done.already, ...(!friend && done.fresh ? { myPass: '/pass?t=' + done.r.passToken, passSent: ['mail', 'wa'].filter((k) => done.r[k] && done.r[k].status === 'sent') } : {}) });
}
// The table's QR as a picture (HQ downloads it, the holder's page shows it).
export async function tableQr(s, t, origin) {
  const ref = await s.get('ttok/' + t); if (!ref || ref.host) return null;
  const { default: QR } = await import('qrcode'); return QR.toBuffer(origin + '/table-guests?t=' + t, { type: 'png', width: 900, margin: 3, errorCorrectionLevel: 'M' });
}

/* ---------- HQ: /api/hq/table-guests/<eventId>[/…] ---------- */
// GET → limits and every table with its links and people · PUT { seats } → the limits · DELETE <key>/<guest id> → off the table
export async function tableGuestsAdmin(req, s, url, me, parts) {
  const e0 = await s.get('events/' + clean(parts[1])); if (!e0) return fail(404, 'Etkinlik bulunamadı.');
  const e = live(e0) || e0, m = req.method;
  const view = async (extra) => {
    const lim = await limitsOf(s, e0), plan = await planFor(s, e.venue), { tables } = await hqTables(e0), rs = await rsvps(e0.id), mine = lim.on ? tables.filter(ours) : [];
    const recs = await pool(mine, 16, (t) => ensure(s, e0.id, t.key));
    return json({
      on: lim.on, capacity: e0.capacity || 0, seats: plan ? plan.shapes.filter((x) => x.k === 'table').map((x) => ({ id: x.id, label: x.label, max: lim.seats[x.id] || 0 })) : [],
      tables: mine.map((t, i) => { const people = at(rs, t.key), g = recs[i]; return { key: t.key, label: t.label || '', name: t.name, booked: t.booked, max: t.limit, count: heads(people), url: '/table-guests?t=' + g.token, join: '/table-guests?t=' + g.join, qr: '/api/public/table-qr/' + g.join + '.png', opened: !!g.openedAt,
        people: people.map((r) => ({ id: r.id, name: r.name, guests: r.guests || 1, phone: me.role === 'viewer' ? '' : r.phone || '', email: me.role === 'viewer' ? '' : r.email || '', host: !!r.tbl.host, in: !!r.checkedInAt })) }; }), eventTitle: e0.title, ...(extra || {})
    });
  };
  if (m === 'GET') return view();
  if (m === 'PUT') { const r = await saveLimits(s, e0, (await body(req)).seats, (me && me.name) || ''); return r.error ? fail(409, r.error) : view({ saved: true }); }
  if (m === 'DELETE') {
    const r = at(await rsvps(e0.id), str(parts[2], 60)).find((x) => x.id === str(parts[3], 40)); if (!r) return fail(404, 'Bu masada böyle bir misafir yok.');
    if (r.checkedInAt) return fail(409, r.name + ' içeride; önce girişini geri alın.');
    await unseat(s, e0.id, r); return view({ removed: r.name });
  }
  return fail(405, 'Desteklenmiyor.');
}
