// Venue portal: one private link per venue. Whoever holds it sees, for every published event at that venue that has not
// passed, who is coming and who has a table: names, party size, table and whether they are in. No e-mail, phone, notes,
// prices paid or anything from another venue. Unless HQ switches it off, the venue's door staff can also open the QR
// reader of those events and check guests in. The link is made, renewed and closed in HQ.
import { all, store } from './store.mjs';
import { PLANS } from './plans.mjs';
import { token, hash, id } from './auth.mjs';
import { json, fail, now, str, int, body, istToday, slugify } from './util.mjs';
import { live } from './model.mjs';
import { eventTickets } from './tickets.mjs';

// "Lucca Beach", "lucca beach " and "LUCCA BEACH" are one venue.
export const venueKey = (v) => slugify(str(v, 160));
const linkOf = async (s, key) => { const ref = key && await s.get('vvenue/' + hash(key)), l = ref && await s.get('vlinks/' + ref.token); return l && l.key === key ? l : null; };
// The venue's own invitation link of an event (`events/<id>.venueInvite`, key also in `invites/`). It is a different key
// from More Life's invite link, so guests who ask through it are marked as the venue's; it works only while the venue's
// portal link exists and its invitations are not switched off in HQ.
// Personal links (lib/invites.mjs) belong to one generation of the event's invite key: renewing that key in HQ ends them too.
export const inviteGen = (e0) => hash(e0.inviteToken || '').slice(0, 12);
export async function inviteOk(s, e0, t) {
  if (!t || !e0) return false;
  if (e0.inviteToken === t) return true;
  const v = e0.venueInvite;
  if (!v || v.token !== t) {
    const ref = await s.get('invites/' + t);
    if (ref && ref.reqId) return ref.eventId === e0.id; // a confirmed ticket request's private link (treq.mjs); removed when HQ takes it back
    return !!(ref && (ref.contactId || ref.rsvpId) && ref.eventId === e0.id && ref.g === inviteGen(e0)); // one person's own link
  }
  const l = await linkOf(s, venueKey((e0.live || e0).venue)); return !!l && l.invite !== false;
}
export const venueOfInvite = (e0, t) => (e0 && e0.venueInvite && e0.venueInvite.token === t ? e0.venueInvite.venue : '');
// Shown until two days after the event, like a door link.
const current = (e) => !e.date || istToday() <= new Date(Date.parse(e.endDate || e.date) + 2 * 864e5).toISOString().slice(0, 10);
const eventsAt = async (key) => (await all('events/')).filter((e) => e.status === 'published' && e.live && venueKey(e.live.venue) === key && current(e.live))
  .sort((a, b) => (a.live.date || '9').localeCompare(b.live.date || '9'));

// Everything the venue sees about one event.
// Notes are what More Life writes for the venue about one table (birthday, bottles ordered ahead, VIP). They live in
// `vnotes/<event>/<table key>`; what a guest wrote in a form is never passed on.
const CAP_NEAR = 0.9; // the portal and HQ warn from 90 % of the event's capacity
/* ---------- floor plan and seating ---------- */
// A venue's floor plan: the one saved for it (`vplan/<hash of venue key>`), else a plan that comes with HQ for that venue.
export async function planFor(s, venue) {
  const key = venueKey(venue); if (!key) return null;
  const own = await s.get('vplan/' + hash(key)); if (own && own.shapes) return own;
  const p = PLANS.find((x) => x.match.test(key)); return p ? { name: p.name, w: p.w, h: p.h, shapes: p.shapes, builtin: true } : null;
}
// Which table reservation is at which plan table at one event: `vassign/<eventId>` = { tables: { <plan table id>: [{ type: 'table', id }] } }.
// Only table reservations are seated (bought tables, confirmed table requests, tables added by hand), never single guests;
// an older record may still hold `rsvp` entries, which are ignored. `at` gives the plan table's name for a reservation.
async function seatingOf(s, e0) {
  const plan = await planFor(s, (e0.live || e0).venue), rec = (await s.get('vassign/' + e0.id)) || { tables: {} }, at = new Map(), atId = new Map();
  if (plan) { const lab = new Map(plan.shapes.filter((x) => x.k === 'table').map((x) => [x.id, x.label])); for (const [tid, items] of Object.entries(rec.tables || {})) if (lab.has(tid)) for (const it of items || []) if (it.type === 'table') { at.set(it.type + ':' + it.id, lab.get(tid)); atId.set(it.type + ':' + it.id, tid); } }
  return { plan, rec, at, atId };
}
// How many people each table of the plan takes at one event: what HQ saved for the event (`tlimit/<eventId>`), else the
// numbers that come with the plan. `on`: the event's tables have limits, and with them a QR and a guest list (tableguests.mjs).
export async function limitsOf(s, e0, plan0) {
  const plan = plan0 === undefined ? await planFor(s, (e0.live || e0).venue) : plan0, own = await s.get('tlimit/' + e0.id), seats = {};
  for (const x of plan ? plan.shapes : []) if (x.k === 'table') { const n = own ? own.seats[x.id] : x.max; if (n > 0) seats[x.id] = n; }
  return { on: Object.keys(seats).length > 0, seats };
}
// Why a party does not fit a table, for HQ; '' when it does.
export const overLimit = (lim, tbl, people) => (tbl && lim.seats[tbl.id] && people > lim.seats[tbl.id] ? tbl.label + ' en fazla ' + lim.seats[tbl.id] + ' kişilik; bu rezervasyon ' + people + ' kişi. Kişi sayısını düşürün, başka bir masa seçin ya da masanın kişi limitini artırın.' : '');
export async function saveLimits(s, e0, raw, by) {
  const plan = await planFor(s, (e0.live || e0).venue); if (!plan) return { error: 'Bu etkinliğin mekânı için masa planı yok.' };
  const seats = {}, src = raw && typeof raw === 'object' ? raw : {}, d = (await detail(e0, await all('enquiries/'), true)).tables, holds = holdsOf(await all('enquiries/'), e0.id);
  for (const x of plan.shapes.filter((y) => y.k === 'table')) { const n = int(src[x.id], 0, 200, 0); if (n) seats[x.id] = n; }
  for (const x of plan.shapes) if (seats[x.id]) { // nobody who has the table already is left outside its limit
    const t = d.find((y) => y.planId === x.id && y.people > seats[x.id]), q = holds.find((y) => y.pick === x.id && (y.party || 1) > seats[x.id]), n = t ? t.people : q ? q.party : 0;
    if (n) return { error: x.label + ' için limit ' + seats[x.id] + ' olamaz: ' + (t || q).name + ' bu masada ' + n + ' kişi.' };
  }
  await s.set('tlimit/' + e0.id, { seats, updatedAt: now(), by }); return { seats };
}
// A table a guest picked on the table page (/tables?e=…) is on hold from the moment it is asked for until HQ confirms the
// request (it is then seated there) or closes it (the table is free again): `enquiries/<id>.pick` = plan table id.
const holdsOf = (enquiries, eventId) => enquiries.filter((q) => q.kind === 'table' && q.eventId === eventId && q.pick && !q.table && q.status !== 'done');
// What the table page may know: the plan, and which tables cannot be picked (a reservation sits there, or one is on hold). No names.
export async function pickState(s, e0) {
  const { plan, rec } = await seatingOf(s, e0); if (!plan) return null;
  const lim = await limitsOf(s, e0, plan), enq = await all('enquiries/'), keys = new Set((await detail(e0, enq, true)).tables.map((t) => t.key)), holds = holdsOf(enq, e0.id), taken = new Set(holds.map((q) => q.pick));
  // a table whose deposit is being paid right now is not offered to anybody else
  const pend = (await all('enqPending/')).filter((p) => !p.expired && p.q && p.q.eventId === e0.id && p.q.pick), seated = new Set(); for (const p of pend) taken.add(p.q.pick);
  for (const sh of plan.shapes.filter((x) => x.k === 'table')) if ((rec.tables[sh.id] || []).some((it) => it.type === 'table' && keys.has(it.id))) { taken.add(sh.id); seated.add(sh.id); }
  return { plan, taken, holds, pend, seated, lim };
}
// What the tables of an event are worth, from the prices HQ gave them: all of them (potential), the ones that are
// reserved (expected), the ones still waiting for HQ's answer or a payment (pending), and what has already been paid online for a table. null without prices or a plan.
export async function tableRevenue(s, e0, shop) {
  const prices = (shop && shop.tablePrices) || {}; if (!Object.values(prices).some((v) => v > 0)) return null;
  const st = await pickState(s, e0); if (!st) return null;
  const ts = st.plan.shapes.filter((x) => x.k === 'table'), priced = ts.filter((x) => prices[x.id] > 0), sum = (l) => Math.round(l.reduce((n, x) => n + prices[x.id], 0) * 100) / 100;
  const full = priced.filter((x) => st.seated.has(x.id)), ask = priced.filter((x) => st.taken.has(x.id) && !st.seated.has(x.id));
  const paid = (await all('enquiries/')).filter((q) => q.kind === 'table' && q.eventId === e0.id && q.deposit && ['paid', 'partial'].includes(q.deposit.status)).reduce((n, q) => n + (q.deposit.amount || 0), 0);
  return { currency: shop.currency || 'TRY', tables: ts.length, priced: priced.length, taken: ts.filter((x) => st.taken.has(x.id)).length, approved: ts.filter((x) => st.seated.has(x.id)).length, waiting: ts.filter((x) => !st.seated.has(x.id) && st.holds.some((q) => q.pick === x.id)).length, potential: sum(priced), expected: sum(full), pending: sum(ask), paid: Math.round(paid * 100) / 100 };
}
// Who sits where is one record per event, changed from several places (the plan, approving a request, a cancellation).
// Each change waits for the one before it, so two at the same moment both stay.
export async function seating(s, eventId, fn) {
  const k = 'splitLock/seat-' + eventId;
  for (let n = 0; n < 50; n++) {
    if (await s.create(k, { at: Date.now() })) { try { return await fn(); } finally { await s.del(k); } }
    const was = await s.get(k); if (was && Date.now() - was.at > 15000) await s.del(k); else await new Promise((r) => setTimeout(r, 60 + Math.random() * 120));
  }
  throw new Error('seating lock');
}
// A cancelled table request leaves the plan.
export const unseatRequest = (s, eventId, q, by) => seating(s, eventId, () => unseat1(s, eventId, q, by));
async function unseat1(s, eventId, q, by) {
  const rec = await s.get('vassign/' + eventId); if (!rec || !rec.tables) return;
  for (const k of Object.keys(rec.tables)) { rec.tables[k] = (rec.tables[k] || []).filter((x) => x.id !== 'q-' + q.id); if (!rec.tables[k].length) delete rec.tables[k]; }
  rec.updatedAt = now(); rec.by = by || ''; await s.set('vassign/' + eventId, rec);
}
// A confirmed request goes to the table its guest picked, if that table is still on the plan.
export const seatPick = (s, e0, q, by) => seating(s, e0.id, () => seat1(s, e0, q, by));
async function seat1(s, e0, q, by) {
  const { plan, rec } = await seatingOf(s, e0), tbl = plan && plan.shapes.find((x) => x.k === 'table' && x.id === q.pick); if (!tbl) return false;
  rec.tables = rec.tables || {};
  for (const k of Object.keys(rec.tables)) rec.tables[k] = (rec.tables[k] || []).filter((x) => x.type === 'table' && x.id !== 'q-' + q.id);
  (rec.tables[tbl.id] = rec.tables[tbl.id] || []).push({ type: 'table', id: 'q-' + q.id });
  for (const k of Object.keys(rec.tables)) if (!rec.tables[k].length) delete rec.tables[k];
  rec.updatedAt = now(); rec.by = by || ''; await s.set('vassign/' + e0.id, rec); return true;
}
async function detail(e0, enquiries, hq) {
  const st0 = await store(), seat = await seatingOf(st0, e0), lim = await limitsOf(st0, e0, seat.plan);
  const rsAll = await all('rsvps/' + e0.id + '/'), rs0 = rsAll.filter((r) => r.status === 'approved'), ts = await eventTickets(e0.id);
  // A bought table is one unit of stock: its tickets share an order and a slot. A unit that admits several people
  // (a table sold by number, without a plan) is a table too; everything else is one person with one ticket.
  const notes = new Map((await all('vnotes/' + e0.id + '/')).map((n) => [n.key, n.note]));
  // bottles a table chose ahead (lib/bottles.mjs): what to set up, never the guest's own note or a price
  const drinks = new Map((await all('border/' + e0.id + '/')).filter((o) => o.items && o.items.length).map((o) => [o.key, o]));
  const drinkOf = (key) => { const o = drinks.get(key); return o ? { bottles: o.items.map((i) => ({ name: i.name, qty: i.qty })), ...(o.mixers && o.mixers.length ? { mixers: o.mixers } : {}) } : {}; };
  const groups = new Map(), single = [];
  for (const t of ts.filter((x) => !x.addon)) { if (!t.slot && !t.table) { single.push(t); continue; } const k = t.orderId + '|' + (t.slot || t.table); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); }
  const tables = [];
  for (const g of groups.values()) {
    if (g.length < 2 && !g[0].table) { single.push(g[0]); continue; }
    g.sort((x, y) => (x.seq || 0) - (y.seq || 0));
    const t = g[0], cut = ' · ' + t.table, due = g.reduce((n, x) => n + (x.due || 0), 0);
    tables.push({ key: 't-' + hash(t.orderId + '|' + (t.slot || t.table)).slice(0, 20), label: t.table || '', area: t.table && t.typeName.endsWith(cut) ? t.typeName.slice(0, -cut.length) : t.typeName, name: t.name, people: g.length, in: g.filter((x) => x.checkedInAt).length, ...(due ? { due: Math.round(due * 100) / 100, currency: t.currency || '' } : {}) });
  }
  tables.sort((x, y) => byLabel(x, y) || x.name.localeCompare(y.name, 'tr'));
  // a table asked for on the table page and confirmed in HQ has no ticket; it is held under a name
  const held = enquiries.filter((q) => q.kind === 'table' && q.eventId === e0.id && q.table && q.table.status === 'confirmed')
    .map((q) => ({ key: 'q-' + q.id, label: '', area: q.table.area === 'backstage' ? 'backstage' : 'standard', name: q.name, people: q.table.party || q.party || 1, in: null, request: true }))
    .sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  // tickets of one order in the same name and type are one row ("Deniz Arslan · General · 2 people")
  const rows = new Map();
  for (const t of single) { const k = t.orderId + '|' + t.typeId + '|' + t.name, r = rows.get(k) || { name: t.name, people: 0, in: 0, type: t.typeName }; r.people += 1; r.in += t.checkedInAt ? 1 : 0; rows.set(k, r); }
  // people who gave their details for a table (tableguests.mjs) are listed with the table, not once more among the guests
  const hasTable = new Set(lim.on ? held.map((t) => t.key) : []), manualRecs = await all('vtables/' + e0.id + '/'); if (lim.on) for (const t of manualRecs) hasTable.add('m-' + t.id);
  const atTable = new Map(); for (const r of rs0) if (r.tbl && hasTable.has(r.tbl.key)) atTable.set(r.tbl.key, (atTable.get(r.tbl.key) || []).concat(r));
  const rs = rs0.filter((r) => !(r.tbl && hasTable.has(r.tbl.key)));
  const guests = rs.map((r) => ({ name: r.name, people: r.guests || 1, in: r.checkedInAt ? r.guests || 1 : 0, list: true, ...(r.via === 'venue' ? { yours: true } : {}), ...(seat.at.get('rsvp:' + r.id) ? { table: seat.at.get('rsvp:' + r.id) } : {}) })).concat([...rows.values()])
    .sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  // a table More Life adds by hand in HQ (sold by phone, a friend of the house): `vtables/<event>/<id>`, held under a name
  const manual = manualRecs.map((t) => ({ key: 'm-' + t.id, label: t.label || '', area: t.area === 'backstage' ? 'backstage' : 'standard', name: t.name, people: t.people || 1, in: null, manual: true, ...(hq && t.phone ? { phone: t.phone } : {}) }))
    .sort((a, b) => byLabel(a, b) || a.name.localeCompare(b.name, 'tr'));
  if (lim.on) for (const t of held.concat(manual)) { // limit: the plan table's, else the number booked; never fewer people than have signed up
    const g = (atTable.get(t.key) || []).sort((a, b) => (b.tbl.host ? 1 : 0) - (a.tbl.host ? 1 : 0) || a.tbl.at.localeCompare(b.tbl.at)), n = g.reduce((k, r) => k + (r.guests || 1), 0), tid = seat.atId.get('table:' + t.key);
    t.booked = t.people; t.limit = lim.seats[tid] || t.people; t.people = Math.max(t.people, n); t.signed = n;
    if (n) { t.in = g.reduce((k, r) => k + (r.checkedInAt ? r.guests || 1 : 0), 0); t.guests = g.map((r) => ({ name: r.name, people: r.guests || 1, in: !!r.checkedInAt })); }
  }
  const sum = (xs, f) => xs.reduce((n, x) => n + f(x), 0), all2 = tables.concat(held, manual).map(({ key, ...x }) => ({ ...(hq ? { key } : {}), ...x, ...(seat.at.get('table:' + key) ? { label: seat.at.get('table:' + key), placed: true, ...(hq ? { planId: seat.atId.get('table:' + key) } : {}) } : {}), ...(notes.get(key) ? { note: notes.get(key) } : hq ? { note: '' } : {}), ...drinkOf(key) }));
  // everything the tables chose, added up: what the venue puts on ice
  const prepMap = new Map(); for (const t of all2) for (const b of t.bottles || []) prepMap.set(b.name, (prepMap.get(b.name) || 0) + b.qty);
  const prep = [...prepMap].map(([name, qty]) => ({ name, qty })).sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name, 'tr'));
  const counts = {
    tables: all2.length, tablePeople: sum(all2, (x) => x.people),
    list: sum(guests.filter((g) => g.list), (g) => g.people), tickets: sum(guests.filter((g) => !g.list), (g) => g.people),
    in: sum(all2, (x) => x.in || 0) + sum(guests, (g) => g.in)
  };
  counts.expected = counts.tablePeople + counts.list + counts.tickets;
  // what came through the venue's own invitation link: people approved, and requests More Life has not decided yet
  counts.yours = sum(rs0.filter((r) => r.via === 'venue'), (r) => r.guests || 1); counts.yoursPending = rsAll.filter((r) => r.via === 'venue' && r.status === 'pending').length;
  // capacity is the event's own (HQ → Genel Bilgiler); `level` is what the venue and HQ are warned with
  const cap = e0.capacity > 0 ? e0.capacity : 0;
  if (cap) { counts.capacity = cap; counts.level = counts.in >= cap ? 'full' : counts.in >= cap * CAP_NEAR ? 'near' : ''; }
  return { tables: all2, guests, counts, prep };
}
// The event's table reservations as HQ lists them (with their keys), and the table requests they were read from.
export async function hqTables(e0) { const enquiries = await all('enquiries/'); return { tables: (await detail(e0, enquiries, true)).tables, enquiries }; }
// Everyone expected at an event: guest list, tables' people and tickets, nobody twice. Capacity is held against `expected`.
export async function expectedAt(e0, enquiries) {
  const { list, tables, tablePeople, tickets, expected } = (await detail(e0, enquiries || await all('enquiries/'), true)).counts;
  return { list, tables, tablePeople, tickets, expected };
}
// numbered tables first (B2 before B10), then the ones without a number
function byLabel(a, b) { return (a.label ? 0 : 1) - (b.label ? 0 : 1) || (a.label || '').localeCompare(b.label || '', 'tr', { numeric: true }); }
const head = (e0) => { const e = live(e0); return { id: e0.id, title: e.title, artist: e.artist || '', date: e.date || '', time: e.time || '', doors: e.doors || '', city: e.city || '' }; };

/* ---------- the portal itself: GET /api/public/venue?k=<key>[&e=<event id>] ---------- */
// POST { k, e } opens the QR reader of one of the venue's events: the venue's own door staff scan entry passes and
// tickets of that event only. It hands out the event's door link (made here if HQ has not made one yet), so the reader
// is the same screen More Life's door staff use, and it closes with the event like any door link.
export async function venuePublic(req, s, url, limitedNow) {
  if (req.method !== 'GET' && req.method !== 'POST') return fail(405, 'Method not allowed');
  const b = req.method === 'POST' ? await body(req) : null;
  const k = str(b ? b.k : url.searchParams.get('k'), 60).replace(/[^A-Za-z0-9_-]/g, ''), l = k && await s.get('vlinks/' + k);
  if (await limitedNow()) return fail(429, 'Too many requests. Please try again in a few minutes.');
  if (!l || !l.key) return fail(404, 'This link is not valid.');
  if (b) {
    const e0 = (await eventsAt(l.key)).find((x) => x.id === str(b.e, 40));
    if (!e0) return fail(404, 'This event is not available.');
    if (b.a === 'invite') { // the venue's own invitation link for this event
      if (l.invite === false) return fail(403, 'Invitations are switched off for this venue. Please ask More Life.');
      if ((e0.invite || {}).enabled === false) return fail(409, 'Invitations for this event are closed.');
      if (!(e0.venueInvite && e0.venueInvite.token)) { e0.venueInvite = { token: token(24), venue: l.venue, createdAt: now() }; e0.updatedAt = now(); await s.set('invites/' + e0.venueInvite.token, { eventId: e0.id, venue: true }); await s.set('events/' + e0.id, e0); }
      return json({ url: '/invite?t=' + e0.venueInvite.token });
    }
    if (l.scan === false) return fail(403, 'Scanning is switched off for this venue. Please ask More Life.');
    if (!(e0.door && e0.door.token)) { e0.door = { token: token(24), createdAt: now(), by: 'Mekân portalı' }; e0.updatedAt = now(); await s.set('doors/' + e0.door.token, { eventId: e0.id }); await s.set('events/' + e0.id, e0); }
    return json({ url: '/door?k=' + e0.door.token });
  }
  const evs = await eventsAt(l.key), enquiries = evs.length ? await all('enquiries/') : [], out = [];
  for (const e0 of evs) out.push({ ...head(e0), d: await detail(e0, enquiries) });
  const want = str(url.searchParams.get('e'), 40), pick = out.find((x) => x.id === want) || out.find((x) => !x.date || x.date >= istToday()) || out[out.length - 1] || null;
  return json({ venue: l.venue, scan: l.scan !== false, invite: l.invite !== false, at: now(), events: out.map(({ d, ...x }) => ({ ...x, counts: d.counts })), event: pick ? { id: pick.id, tables: pick.d.tables, guests: pick.d.guests, ...(pick.d.prep.length ? { prep: pick.d.prep } : {}) } : null });
}

/* ---------- HQ: /api/hq/venue-links ---------- */
// GET ?venue=<name> → the link of that venue (or none) · GET → every link · POST { venue, close } → make / renew / close
// POST { venue, scan } or { venue, invite } → QR reading / the venue's invitation links on or off
export async function venueAdmin(req, s, url, me, sub) {
  const m = req.method;
  // Tables for the venue: GET notes?event=<id> → the event's tables with their notes · PUT notes { event, key, note }
  // The floor plan of the event's venue and who sits where: GET plan?event=<id> · PUT plan { event, table, add | remove | clear }
  if (sub === 'plan') {
    const b = m === 'GET' ? null : await body(req), e0 = await s.get('events/' + str(b ? b.event : url.searchParams.get('event'), 40).replace(/[^A-Za-z0-9_-]/g, ''));
    if (!e0) return fail(404, 'Etkinlik bulunamadı.');
    const view = async (extra) => {
      const { plan, rec } = await seatingOf(s, e0); if (!plan) return json({ plan: null, venue: (e0.live || e0).venue || '' });
      const enq = await all('enquiries/'), d = await detail(e0, enq, true), holds = {};
      for (const q of holdsOf(enq, e0.id)) if (plan.shapes.some((x) => x.k === 'table' && x.id === q.pick)) (holds[q.pick] = holds[q.pick] || []).push({ id: q.id, name: q.name, people: q.party || 1 });
      const opts = d.tables.map((t) => ({ type: 'table', id: t.key, name: t.name, people: t.people, ...(t.limit ? { limit: t.limit, signed: t.signed } : {}), src: t.manual ? 'Elle eklenen' : t.request ? 'Onaylı masa talebi' : 'Satın alındı', ...(t.note ? { note: t.note } : {}) }));
      const byKey = new Map(opts.map((o) => [o.type + ':' + o.id, o])), assign = {};
      for (const sh of plan.shapes.filter((x) => x.k === 'table')) assign[sh.id] = (rec.tables[sh.id] || []).map((it) => byKey.get(it.type + ':' + it.id)).filter(Boolean);
      return json({ plan: { name: plan.name, w: plan.w, h: plan.h, shapes: plan.shapes }, venue: (e0.live || e0).venue || '', assign, holds, limits: (await limitsOf(s, e0, plan)).seats, options: opts.sort((x, y) => x.name.localeCompare(y.name, 'tr')), ...(extra || {}) });
    };
    if (m === 'GET') return view();
    if (m !== 'PUT') return fail(405, 'Method not allowed');
    return seating(s, e0.id, async () => {
    const { plan, rec } = await seatingOf(s, e0); if (!plan) return fail(409, 'Bu etkinliğin mekânı için masa planı yok.');
    const tbl = plan.shapes.find((x) => x.k === 'table' && x.id === str(b.table, 60)), it = b.add || b.remove, item = it ? { type: 'table', id: str(it.id, 80) } : null;
    if (it && it.type !== 'table') return fail(400, 'Plana yalnızca masa rezervasyonları oturtulur.');
    if ((b.add || b.clear) && !tbl) return fail(404, 'Planda böyle bir masa yok.');
    rec.tables = rec.tables || {};
    if (tbl && Array.isArray(b.was)) { // the table as this person's screen showed it: somebody seated there meanwhile is told first
      const names = new Map((await detail(e0, await all('enquiries/'), true)).tables.map((t) => [t.key, t.name])), now1 = (rec.tables[tbl.id] || []).filter((x) => names.has(x.id) && !b.was.includes(x.id) && !(it && it.id === x.id));
      if (now1.length) return fail(409, tbl.label + ' siz bakarken değişti: ' + now1.map((x) => names.get(x.id)).join(', ') + ' oturtulmuş. Plan yenilendi; isterseniz tekrar deneyin.', { conflict: true });
    }
    let who = '';
    if (item) {
      if (b.add) { // must be one of the event's table reservations
        const ok = (await detail(e0, await all('enquiries/'), true)).tables.find((t) => t.key === item.id) || null;
        if (!ok) return fail(404, 'Bu masa rezervasyonu bu etkinlikte yok.');
        const no = overLimit(await limitsOf(s, e0, plan), tbl, ok.people); if (no) return fail(409, no);
        who = ok.name || '';
      }
      for (const k of Object.keys(rec.tables)) rec.tables[k] = (rec.tables[k] || []).filter((x) => x.type === 'table' && x.id !== item.id); // one place at a time; old guest entries go
      if (b.add) (rec.tables[tbl.id] = rec.tables[tbl.id] || []).push(item);
    } else if (b.clear) rec.tables[tbl.id] = [];
    else return fail(400, 'Ne yapılacağı belirtilmedi.');
    for (const k of Object.keys(rec.tables)) if (!rec.tables[k].length) delete rec.tables[k];
    rec.updatedAt = now(); rec.by = (me && me.name) || ''; await s.set('vassign/' + e0.id, rec);
    return view({ eventTitle: e0.title, did: b.add ? 'add' : b.clear ? 'clear' : 'remove', tableLabel: tbl ? tbl.label : '', who });
    });
  }
  if (sub === 'notes') {
    const b = m === 'GET' ? null : await body(req), e0 = await s.get('events/' + str(b ? b.event : url.searchParams.get('event'), 40).replace(/[^A-Za-z0-9_-]/g, ''));
    if (!e0) return fail(404, 'Etkinlik bulunamadı.');
    // POST notes { event, name, people, area, label, note } adds a table by hand
    if (m === 'POST') {
      const t = { id: id(), name: str(b.name, 120), people: int(b.people, 1, 200, 0), area: b.area === 'backstage' ? 'backstage' : 'standard', label: str(b.label, 20), ...(str(b.phone, 40) ? { phone: str(b.phone, 40) } : {}), createdAt: now(), by: (me && me.name) || '' }, note = str(b.note, 200);
      if (!t.name) return fail(400, 'Masanın kimin adına olduğunu yazın.');
      if (!t.people) return fail(400, 'Kişi sayısını yazın.');
      await s.set('vtables/' + e0.id + '/' + t.id, t); if (note) await s.set('vnotes/' + e0.id + '/m-' + t.id, { key: 'm-' + t.id, note, at: now(), by: t.by });
      return json({ table: { key: 'm-' + t.id, label: t.label, area: t.area, name: t.name, people: t.people, in: null, manual: true, note }, eventTitle: e0.title, added: true }, 201);
    }
    // DELETE notes { event, key } removes a table that was added by hand (bought tables and confirmed requests are not removed here)
    if (m === 'DELETE') {
      const k = str(b.key, 60), t = /^m-[A-Za-z0-9_-]+$/.test(k) ? await s.get('vtables/' + e0.id + '/' + k.slice(2)) : null;
      if (!t) return fail(404, 'Elle eklenmiş böyle bir masa yok.');
      await (await import('./tableguests.mjs')).closeTable(s, e0.id, k); await s.del('vtables/' + e0.id + '/' + t.id); await s.del('vnotes/' + e0.id + '/' + k);
      return json({ ok: true, table: { name: t.name, label: t.label }, eventTitle: e0.title, removed: true });
    }
    // PUT notes { event, key: m-…, phone } alone sets only the number a hand-added table's holder is reached at (everything else stays)
    if (m === 'PUT' && 'phone' in b && !('name' in b)) {
      const k = str(b.key, 60), t = /^m-[A-Za-z0-9_-]+$/.test(k) ? await s.get('vtables/' + e0.id + '/' + k.slice(2)) : null;
      if (!t) return fail(404, 'Elle eklenmiş böyle bir masa yok.');
      const n = { ...t, updatedAt: now() }; if (str(b.phone, 40)) n.phone = str(b.phone, 40); else delete n.phone;
      await s.set('vtables/' + e0.id + '/' + t.id, n);
      return json({ table: { key: k, label: t.label, area: t.area, name: t.name, people: t.people, in: null, manual: true }, eventTitle: e0.title, edited: true });
    }
    // PUT notes { event, key: m-…, name, people, area, label } changes a table that was added by hand (its note is saved like any note)
    if (m === 'PUT' && 'name' in b) {
      const k = str(b.key, 60), t = /^m-[A-Za-z0-9_-]+$/.test(k) ? await s.get('vtables/' + e0.id + '/' + k.slice(2)) : null;
      if (!t) return fail(404, 'Elle eklenmiş böyle bir masa yok.');
      const n = { ...t, name: str(b.name, 120), people: int(b.people, 1, 200, 0), area: b.area === 'backstage' ? 'backstage' : 'standard', label: str(b.label, 20), ...('phone' in b ? { phone: str(b.phone, 40) } : {}), updatedAt: now() }, note = str(b.note, 200);
      if (!n.name) return fail(400, 'Masanın kimin adına olduğunu yazın.');
      if (!n.people) return fail(400, 'Kişi sayısını yazın.');
      { const { plan, atId } = await seatingOf(s, e0), tb = plan && plan.shapes.find((x) => x.id === atId.get('table:' + k)), no = tb && overLimit(await limitsOf(s, e0, plan), tb, n.people); if (no) return fail(409, no); }
      await s.set('vtables/' + e0.id + '/' + t.id, n);
      if ('note' in b) { if (note) await s.set('vnotes/' + e0.id + '/' + k, { key: k, note, at: now(), by: (me && me.name) || '' }); else await s.del('vnotes/' + e0.id + '/' + k); }
      return json({ table: { key: k, label: n.label, area: n.area, name: n.name, people: n.people, in: null, manual: true }, eventTitle: e0.title, edited: true });
    }
    const d = await detail(e0, await all('enquiries/'), true);
    if (m === 'GET') return json({ tables: d.tables, counts: d.counts });
    if (m !== 'PUT') return fail(405, 'Method not allowed');
    const t = d.tables.find((x) => x.key === str(b.key, 60)), note = str(b.note, 200);
    if (!t) return fail(404, 'Masa bulunamadı.');
    if (note) await s.set('vnotes/' + e0.id + '/' + t.key, { key: t.key, note, at: now(), by: (me && me.name) || '' }); else await s.del('vnotes/' + e0.id + '/' + t.key);
    return json({ table: { ...t, note }, eventTitle: e0.title });
  }
  // GET overview → every venue that has a current published event or a link: its link and its events with their numbers
  if (sub === 'overview' && m === 'GET') {
    const evs = (await all('events/')).filter((e) => e.status === 'published' && e.live && venueKey(e.live.venue) && current(e.live)).sort((a, b) => (a.live.date || '9').localeCompare(b.live.date || '9'));
    const enquiries = evs.length ? await all('enquiries/') : [], by = new Map();
    for (const e0 of evs) { const k = venueKey(e0.live.venue); if (!by.has(k)) by.set(k, { key: k, venue: str(e0.live.venue, 160), city: e0.live.city || '', link: null, events: [], plan: await (async () => { const p = await planFor(s, e0.live.venue); return p ? { name: p.name, tables: p.shapes.filter((x) => x.k === 'table').length } : null; })() }); by.get(k).events.push({ ...head(e0), counts: (await detail(e0, enquiries, true)).counts }); }
    for (const l of await all('vlinks/')) { if (!by.has(l.key)) by.set(l.key, { key: l.key, venue: l.venue, city: '', link: null, events: [] }); by.get(l.key).link = { url: '/venue?k=' + l.token, scan: l.scan !== false, invite: l.invite !== false, createdAt: l.createdAt, by: l.by || '' }; }
    return json({ venues: [...by.values()].sort((a, b) => (b.events.length ? 1 : 0) - (a.events.length ? 1 : 0) || a.venue.localeCompare(b.venue, 'tr')) });
  }
  if (sub) return fail(404, 'Bulunamadı.');
  const view = async (l) => ({ venue: l.venue, scan: l.scan !== false, invite: l.invite !== false, url: '/venue?k=' + l.token, createdAt: l.createdAt, by: l.by || '', events: (await eventsAt(l.key)).length });
  if (m === 'GET') {
    const v = url.searchParams.get('venue');
    if (v != null) { const key = venueKey(v), l = await linkOf(s, key); return json({ venue: str(v, 160), link: l ? await view(l) : null, events: key ? (await eventsAt(key)).length : 0 }); }
    const ls = (await all('vlinks/')).sort((a, b) => a.venue.localeCompare(b.venue, 'tr')), links = []; for (const l of ls) links.push(await view(l));
    return json({ links });
  }
  if (m === 'POST') {
    const b = await body(req), venue = str(b.venue, 160), key = venueKey(venue);
    if (!key) return fail(400, 'Mekân adı gerekli.');
    const old = await linkOf(s, key);
    // QR reading on / off without changing the link
    const sw = ['scan', 'invite'].find((f) => typeof b[f] === 'boolean');
    if (sw && !b.close) { if (!old) return fail(404, 'Bu mekânın linki yok.'); old[sw] = b[sw]; await s.set('vlinks/' + old.token, old); return json({ venue: old.venue, link: await view(old), [sw]: b[sw] }); }
    if (old) await s.del('vlinks/' + old.token); // the old link stops working at once
    if (b.close) { await s.del('vvenue/' + hash(key)); return json({ venue: old ? old.venue : venue, link: null, closed: true }); }
    const l = { token: token(24), venue, key, createdAt: now(), by: (me && me.name) || '', ...(old && old.scan === false ? { scan: false } : {}), ...(old && old.invite === false ? { invite: false } : {}) };
    await s.set('vlinks/' + l.token, l); await s.set('vvenue/' + hash(key), { token: l.token });
    return json({ venue, link: await view(l), renewed: !!old }, 201);
  }
  return fail(405, 'Method not allowed');
}
