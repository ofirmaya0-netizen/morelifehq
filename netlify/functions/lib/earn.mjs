// Getir & kazan: promoters and guests earn for the people who come through their link.
// Only two kinds of record are kept: the event's settings (`earn/<eventId>`) and the payouts More Life made
// (`payouts/<eventId>/<id>`). What anyone has earned is worked out on every read from orders, tickets, place requests and
// check-ins, so a refund, a void ticket or an undone check-in changes the figures at once and nothing has to be kept in step.
// No money moves here: HQ shows who is owed what, the team pays by bank transfer and records it.
import { all, pool } from './store.mjs';
import { id } from './auth.mjs';
import { json, fail, now, str, int, body, normEmail, normPhone, csv } from './util.mjs';
import { live, isListed } from './model.mjs';

const r2 = (n) => Math.round(n * 100) / 100;
const money = (v) => { const n = r2(parseFloat(String(v == null ? '' : v).replace(/\s/g, '').replace(',', '.'))); return Number.isFinite(n) && n >= 0 && n < 1e7 ? n : null; };
const PAID = ['paid', 'partial'];
export const normCode = (c) => str(c, 40).toUpperCase().replace(/[^A-Z0-9_-]/g, '');

// basis: when a ticket counts. 'sale' = once it is paid (and not refunded), as promoter commission always worked;
// 'checkin' = only once its holder is through the door. A place request (RSVP) always counts at the door: it has no price.
// guest: what a ticket holder or guest earns for each friend: a share of that friend's ticket price (pct) and/or a fixed
// amount per person (fixed, the only part for RSVP), at most `max` people per guest (0 = no limit).
export const EARN_DEFAULTS = { basis: 'sale', guest: { on: false, pct: 0, fixed: 0, max: 0 } };
export async function earnOf(s, eventId) {
  const x = (await s.get('earn/' + eventId)) || {};
  return { ...EARN_DEFAULTS, ...x, guest: { ...EARN_DEFAULTS.guest, ...(x.guest || {}) } };
}
const currencyOf = async (s, eventId) => ((await s.get('tshop/' + eventId)) || {}).currency || 'TRY';

// The same person on both ends of a link (same e-mail or phone) earns nothing: buying through your own link is not bringing anyone.
const same = (a, b) => {
  const ea = normEmail((a && a.email) || ''), eb = normEmail((b && b.email) || ''), pa = a && a.phone ? normPhone(a.phone) : '', pb = b && b.phone ? normPhone(b.phone) : '';
  return (!!ea && ea === eb) || (pa.length >= 7 && pa === pb);
};

// Everything one event's figures are read from, indexed once.
export function context(set, orders, tickets, rsvps) {
  const byOrder = {}, plusOf = {};
  for (const t of tickets) (byOrder[t.orderId] = byOrder[t.orderId] || []).push(t);
  for (const r of rsvps) if (r.plusOf) (plusOf[r.plusOf] = plusOf[r.plusOf] || []).push(r);
  return { set, orders, rsvps, byOrder, plusOf };
}
// The people an order let in: its valid tickets that are not add-ons (a table deposit, a parking pass).
const peopleOf = (o, ctx) => (ctx.byOrder[o.id] || []).filter((t) => t.status === 'valid' && !t.addon);
const counted = (units, basis) => (basis === 'checkin' ? units.filter((t) => t.checkedInAt) : units);
const firstIn = (a, b) => (a.checkedInAt || a.createdAt || '').localeCompare(b.checkedInAt || b.createdAt || '');

// People who came through a set of place requests: each approved request's whole party (the host and the guests on their
// request) plus the guests who have passes of their own (`plusOf`). `people` = approved, `in` = checked in.
function headsOf(hosts, ctx) {
  const list = [];
  for (const h of hosts) for (const x of [h, ...(ctx.plusOf[h.id] || [])]) if (x.status === 'approved') list.push({ n: x.guests || 1, at: x.checkedInAt || '' });
  return list;
}
const sumN = (list) => list.reduce((n, x) => n + x.n, 0);

// A promoter's sales the way they were always counted (paid orders, refunds taken off): kept so the figures HQ showed
// before Getir & kazan existed do not move while the event stays on "satışta".
function saleStats(pm, orders) {
  let tickets = 0, revenue = 0;
  for (const o of orders) { const share = o.total > 0 ? Math.max(0, (o.total - (o.refunds || []).reduce((n, r) => n + r.amount, 0)) / o.total) : 1, n = o.items.reduce((a, i) => a + i.qty * i.admits, 0); tickets += Math.round(n * share); revenue += (o.subtotal - o.discount) * share; }
  revenue = r2(revenue);
  return { tickets, revenue, commission: r2(revenue * (pm.pct || 0) / 100 + tickets * (pm.fixed || 0)) };
}

// One promoter: tickets sold through `?p=CODE` (commission on the ticket price after discounts, without the service fee)
// and place requests made through it (the fixed amount for every person who came in).
export function promoterNumbers(pm, ctx) {
  const ords = ctx.orders.filter((o) => o.promoter === pm.code && PAID.includes(o.status)), units = ords.flatMap((o) => peopleOf(o, ctx)), came = units.filter((t) => t.checkedInAt);
  let tickets, revenue, ticketPay;
  if (ctx.set.basis === 'checkin') { tickets = units.length; revenue = r2(came.reduce((n, t) => n + (t.net || 0), 0)); ticketPay = r2(revenue * (pm.pct || 0) / 100 + came.length * (pm.fixed || 0)); }
  else { const st = saleStats(pm, ords); tickets = st.tickets; revenue = st.revenue; ticketPay = st.commission; }
  const heads = headsOf(ctx.rsvps.filter((r) => r.promoter === pm.code && !r.plusOf), ctx), rsvpPeople = sumN(heads), rsvpIn = sumN(heads.filter((x) => x.at));
  return { orders: ords.length, tickets, ticketsIn: came.length, revenue, rsvpPeople, rsvpIn, people: units.length + rsvpPeople, in: came.length + rsvpIn, commission: r2(ticketPay + rsvpIn * (pm.fixed || 0)) };
}

// A ticket buyer's friends: orders made through the buyer's link (`?ref=`), not through a promoter, by somebody else.
export function buyerNumbers(o, ctx) {
  const g = ctx.set.guest, refd = ctx.orders.filter((x) => x.referredBy === o.id && PAID.includes(x.status) && !x.promoter && !same(x.buyer, o.buyer));
  const units = refd.flatMap((x) => peopleOf(x, ctx)), pays = counted(units, ctx.set.basis).slice().sort(firstIn), paid = g.max > 0 ? pays.slice(0, g.max) : pays;
  return { people: units.length, in: units.filter((t) => t.checkedInAt).length, earned: r2(paid.reduce((n, t) => n + (t.net || 0) * (g.pct || 0) / 100 + (g.fixed || 0), 0)) };
}
// A guest's friends: requests made through the guest's own link (event page `?ref=` or their invitation link), not through
// a promoter, by somebody else. A CRM person's invitation link is theirs too (`forwardedBy` + their own `inviteOf`).
export function guestNumbers(r, ctx) {
  const g = ctx.set.guest, mine = (x) => x.referredBy === r.id || (!!x.forwardedBy && r.personal === true && r.inviteOf === x.forwardedBy);
  const refd = ctx.rsvps.filter((x) => !x.plusOf && !x.promoter && x.id !== r.id && mine(x) && !same(x, r)), heads = headsOf(refd, ctx), came = heads.filter((x) => x.at).sort((a, b) => a.at.localeCompare(b.at));
  let n = 0; for (const x of came) n += x.n; const paid = g.max > 0 ? Math.min(n, g.max) : n;
  return { people: sumN(heads), in: n, earned: r2(paid * (g.fixed || 0)) };
}

const linkOf = (e, code) => { const le = live(e) || e; return isListed(e) ? '/events/' + le.slug + '?p=' + code : e.status === 'published' && e.inviteToken ? '/invite?t=' + e.inviteToken + '&p=' + code : ''; };
const ticketsOfOrders = async (s, eventId, orders) => (await pool(orders.flatMap((o) => o.tickets || []), 8, (tid) => s.get('tickets/' + eventId + '/' + tid))).filter(Boolean);
const paidTo = (pays, key) => r2(pays.filter((p) => p.earner === key).reduce((n, p) => n + p.amount, 0));

// Everybody who earns at this event, with what they brought, earned and were paid. For HQ only (names, e-mails, phones).
export async function earnReport(s, e) {
  const [set, currency, orders, tickets, rsvps, pms, pays] = await Promise.all([earnOf(s, e.id), currencyOf(s, e.id), all('orders/' + e.id + '/'), all('tickets/' + e.id + '/'), all('rsvps/' + e.id + '/'), all('tpromo/' + e.id + '/'), all('payouts/' + e.id + '/')]);
  const ctx = context(set, orders, tickets, rsvps), rows = [];
  for (const pm of pms) { const x = promoterNumbers(pm, ctx); rows.push({ key: 'p-' + pm.code, kind: 'promoter', name: pm.name, code: pm.code, active: pm.active !== false, pct: pm.pct || 0, fixed: pm.fixed || 0, link: linkOf(e, pm.code), panelUrl: '/promoter?t=' + pm.token, people: x.people, in: x.in, tickets: x.tickets, rsvpPeople: x.rsvpPeople, earned: x.commission }); }
  if (set.guest.on) {
    for (const o of orders) if (o.refCode && ['paid', 'partial', 'refunded'].includes(o.status)) { const x = buyerNumbers(o, ctx); if (x.people) rows.push({ key: 'o-' + o.id, kind: 'buyer', name: o.buyer.name, email: o.buyer.email, phone: o.buyer.phone || '', orderNo: o.no, people: x.people, in: x.in, earned: x.earned }); }
    for (const r of rsvps) if (!r.plusOf || r.refCode) { const x = guestNumbers(r, ctx); if (x.people) rows.push({ key: 'r-' + r.id, kind: 'guest', name: r.name, email: r.email || '', phone: r.phone || '', people: x.people, in: x.in, earned: x.earned }); }
  }
  // somebody paid earlier who no longer shows (the program switched off, a refund): their payout still shows, with a negative balance
  for (const p of pays) if (!rows.some((x) => x.key === p.earner)) rows.push({ key: p.earner, kind: p.kind || 'guest', name: p.name, people: 0, in: 0, earned: 0, gone: true });
  for (const x of rows) { x.paid = paidTo(pays, x.key); x.balance = r2(x.earned - x.paid); }
  const K = { promoter: 0, buyer: 1, guest: 1 };
  rows.sort((a, b) => K[a.kind] - K[b.kind] || b.earned - a.earned || b.people - a.people || String(a.name).localeCompare(String(b.name), 'tr'));
  const tot = (f) => r2(rows.reduce((n, x) => n + (x[f] || 0), 0));
  return { settings: set, currency, rows, payouts: pays.sort((a, b) => b.at.localeCompare(a.at)), totals: { people: tot('people'), in: tot('in'), earned: tot('earned'), paid: tot('paid'), balance: tot('balance') } };
}

/* ---------- what each person sees of their own figures ---------- */
const view = (x, paid, currency, extra) => ({ ...extra, people: x.people, in: x.in, earned: x.earned, paid, balance: r2(x.earned - paid), currency });
// A promoter's panel: their figures with what was paid to them. `orders` = the event's orders, already read by the caller.
export async function promoterEarn(s, e, pm, orders) {
  const set = await earnOf(s, e.id), mine = orders.filter((o) => o.promoter === pm.code && PAID.includes(o.status));
  const ctx = context(set, mine, await ticketsOfOrders(s, e.id, mine), (await all('rsvps/' + e.id + '/')).filter((r) => r.promoter === pm.code || r.plusOf));
  const x = promoterNumbers(pm, ctx), paid = paidTo(await all('payouts/' + e.id + '/'), 'p-' + pm.code);
  return { basis: set.basis, tickets: x.tickets, ticketsIn: x.ticketsIn, rsvpPeople: x.rsvpPeople, rsvpIn: x.rsvpIn, people: x.people, in: x.in, earned: x.commission, paid, balance: r2(x.commission - paid), link: linkOf(e, pm.code) };
}
// A ticket buyer's order page: what their link brought, when the event pays guests. Null otherwise.
export async function buyerEarn(s, e, o, orders) {
  const set = await earnOf(s, e.id); if (!set.guest.on) return null;
  const refd = orders.filter((x) => x.referredBy === o.id), ctx = context(set, orders, await ticketsOfOrders(s, e.id, refd), []);
  return view(buyerNumbers(o, ctx), paidTo(await all('payouts/' + e.id + '/'), 'o-' + o.id), await currencyOf(s, e.id), { basis: set.basis, pct: set.guest.pct, fixed: set.guest.fixed, max: set.guest.max });
}
// A guest's entry pass: what their link brought, when the event pays guests. Null otherwise.
export async function guestEarn(s, e, r) {
  const set = await earnOf(s, e.id); if (!set.guest.on || !(set.guest.fixed > 0)) return null;
  const ctx = context(set, [], [], await all('rsvps/' + e.id + '/'));
  return view(guestNumbers(r, ctx), paidTo(await all('payouts/' + e.id + '/'), 'r-' + r.id), await currencyOf(s, e.id), { fixed: set.guest.fixed, max: set.guest.max });
}
// What the request form tells a guest about their own link, before anything is earned.
export async function guestOffer(s, eventId) { const set = await earnOf(s, eventId); return set.guest.on && set.guest.fixed > 0 ? { fixed: set.guest.fixed, currency: await currencyOf(s, eventId) } : null; }

/* ---------- HQ: /api/hq/tickets/<event>/earn ---------- */
const METHODS = { bank: 'Banka', cash: 'Nakit', other: 'Diğer' };
const KINDS = { promoter: 'Promoter', buyer: 'Bilet alıcısı', guest: 'Misafir' };
export async function earnAdmin(req, parts, url, s, me, e) {
  const m = req.method, sub = parts[2];
  if (sub === 'earn.csv' && m === 'GET') {
    const r = await earnReport(s, e);
    return csv('getir-kazan-' + (e.slug || e.id) + '.csv', [['Tür', 'Ad', 'Kod / sipariş', 'E-posta', 'Telefon', 'Getirdiği', 'Kapıdan giren', 'Hak ediş', 'Ödenen', 'Kalan', 'Para birimi']].concat(r.rows.map((x) => [KINDS[x.kind] || x.kind, x.name, x.code || x.orderNo || '', x.email || '', x.phone || '', x.people, x.in, x.earned, x.paid, x.balance, r.currency])));
  }
  if (sub !== 'earn') return fail(404, 'Not found');
  if (!parts[3] && m === 'GET') {
    const r = await earnReport(s, e), le = live(e) || e;
    return json({ ...r, event: { id: e.id, title: e.title, listed: isListed(e), published: e.status === 'published', slug: le.slug, sells: (await s.list('ttypes/' + e.id + '/')).length > 0 } });
  }
  if (!parts[3] && m === 'PUT') {
    const b = await body(req), cur = await earnOf(s, e.id), n = { ...cur, guest: { ...cur.guest } };
    if ('basis' in b) n.basis = b.basis === 'checkin' ? 'checkin' : 'sale';
    const g = b.guest && typeof b.guest === 'object' ? b.guest : null;
    if (g) {
      if ('on' in g) n.guest.on = !!g.on;
      if ('pct' in g) { const v = money(g.pct === '' ? 0 : g.pct); if (v == null || v > 50) return fail(400, 'Misafir payı biletin %0–50’si arasında olmalı.'); n.guest.pct = v; }
      if ('fixed' in g) { const v = money(g.fixed === '' ? 0 : g.fixed); if (v == null || v > 100000) return fail(400, 'Kişi başı tutar geçersiz.'); n.guest.fixed = v; }
      if ('max' in g) n.guest.max = int(g.max, 0, 1000, 0);
    }
    if (n.guest.on && !(n.guest.pct > 0) && !(n.guest.fixed > 0)) return fail(400, 'Misafir kazancını açmak için bir yüzde ya da kişi başı tutar girin.');
    n.updatedAt = now(); n.by = me.name || me.email || '';
    await s.set('earn/' + e.id, n); return json({ settings: n, eventTitle: e.title });
  }
  if (parts[3] === 'payouts') {
    if (!parts[4] && m === 'POST') {
      const b = await body(req), key = str(b.earner, 90), amount = money(b.amount);
      if (!amount) return fail(400, 'Ödenen tutarı girin.');
      const r = await earnReport(s, e), row = r.rows.find((x) => x.key === key);
      if (!row) return fail(404, 'Bu kişinin bu etkinlikte hak edişi yok.');
      if (amount > row.balance + 0.005 && b.force !== true) return fail(409, 'Tutar kalan hak edişten fazla (' + row.balance + ' ' + r.currency + ').', { balance: row.balance });
      const p = { id: id(), earner: key, kind: row.kind, name: row.name, amount, currency: r.currency, method: METHODS[b.method] ? b.method : 'bank', note: str(b.note, 200), at: now(), by: me.name || me.email || '' };
      await s.set('payouts/' + e.id + '/' + p.id, p); return json({ payout: p, eventTitle: e.title }, 201);
    }
    if (parts[4] && m === 'DELETE') {
      const k = 'payouts/' + e.id + '/' + str(parts[4], 40).replace(/[^A-Za-z0-9_-]/g, ''), p = await s.get(k);
      if (!p) return fail(404, 'Ödeme kaydı bulunamadı.');
      await s.del(k); return json({ ok: true, payout: p, eventTitle: e.title });
    }
  }
  return fail(404, 'Not found');
}
