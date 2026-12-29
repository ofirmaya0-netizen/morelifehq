// A drink for a friend, on the night: a member who is inside chooses one of HQ's drinks for a connection who is inside too. The friend
// gets a code and shows it at the bar. No money moves here and nothing is sold here (alcohol may not be sold online): it goes on the
// sender's own table, or the sender pays at the bar first and the friend's code opens then. The bar works from a page of its own.
//
// clubBar/<event>          { on, items: [{ id, name, price }], max, currency, token }   HQ → Kulüp → İçkiler
// barTok/<token>           → { eventId }   the bar's page, /bar?t=<token>
// clubRound/<event>/<id>   { id, code, from, to, fromName, toName, item, price, pay: table | bar, table, qid, status, at, paidAt, servedAt, offBy }
//                          status: pay (the sender still has to pay at the bar) → ready → served, or off (offBy: from | to | bar)
import crypto from 'node:crypto';
import { all, pool } from './store.mjs';
import { id, token } from './auth.mjs';
import { json, fail, now, str, int, body, normEmail } from './util.mjs';
import { live } from './model.mjs';
import { placeOf, stateOf, evCfg } from './club.mjs';
import { endsAt, opensAt, hiTag } from './clubnight.mjs';
import { apart, tellPhones } from './clubapp.mjs';
import { metOf } from './clubnear.mjs';

const H = 36e5, key = (x) => str(x, 60).replace(/[^A-Za-z0-9_-]/g, ''), first = (x) => x.firstName || x.name.split(' ')[0], short = (x) => first(x) + (x.lastName ? ' ' + x.lastName[0].toLocaleUpperCase('tr') + '.' : '');
const nowOn = (e) => !!e && !!e.date && Date.now() >= opensAt(e) - H && Date.now() < endsAt(e) + H, rKey = (r) => 'clubRound/' + r.eventId + '/' + r.id, open = (r) => r.status === 'pay' || r.status === 'ready';
const barOf = async (s, eid) => ({ on: false, items: [], max: 5, currency: 'TRY', token: '', ...((await s.get('clubBar/' + eid)) || {}) });
const roundsOf = async (eid) => (await all('clubRound/' + eid + '/')).sort((a, b) => a.at.localeCompare(b.at));
const tableOf = async (s, m, eid) => (await all('enquiries/')).find((q) => q.kind === 'table' && q.eventId === eid && q.table && !q.cancelled && normEmail(q.email || '') === m.email) || null;
async function friendsIn(s, m, eid) { // connections who are inside this night
  const ps = (await s.list('clubHi/')).map((k) => { const [, e, p] = k.split('/'), [a, b] = p.split('~'); return { e, a, b }; }), met = metOf(ps, m.id);
  return (await pool(Object.keys(met), 8, async (k) => { const u = await s.get('clubMember/' + k); if (!u || u.erasedAt || stateOf(u) !== 'active' || apart(m, u)) return null; const y = await placeOf(s, u, eid); return y && y.checkedInAt ? u : null; })).filter(Boolean);
}
const at0 = async (s, m, b) => { const eid = key(b) || '-', e0 = await s.get('events/' + eid), e = e0 && live(e0), set = await barOf(s, eid), y = e && await placeOf(s, m, eid); return { eid, e, set, ok: nowOn(e) && set.on && set.items.length > 0 && !!(y && y.checkedInAt) }; };
const mineView = (r, m) => ({ id: r.id, item: r.item, status: r.status, at: r.at, ...(r.from === m.id ? { to: r.toName, price: r.price, pay: r.pay, table: r.table || '', ...(r.status === 'pay' ? { code: r.code } : {}), ...(r.offBy === 'to' ? { declined: true } : {}) } : { from: r.fromName, ...(r.status === 'ready' ? { code: r.code } : {}) }) });

export async function drinksView(s, m, eid0) {
  const x = await at0(s, m, eid0); if (!x.ok) return json({ on: false }, 200, { 'cache-control': 'no-store' });
  const [rs, fs, q] = await Promise.all([roundsOf(x.eid), friendsIn(s, m, x.eid), tableOf(s, m, x.eid)]), sent = rs.filter((r) => r.from === m.id);
  return json({ on: true, event: x.eid, items: x.set.items, currency: x.set.currency, table: q ? q.pickLabel || 'Masa' : '', left: Math.max(0, x.set.max - sent.filter((r) => r.status !== 'off').length), friends: fs.map((u) => ({ k: hiTag(x.eid, u.id), name: first(u), photo: u.photo ? '/api/public/image/' + u.photo : '', line: (u.about || {}).line || '', waiting: sent.some((r) => r.to === u.id && open(r)) })).sort((a, b) => a.name.localeCompare(b.name, 'tr')),
    got: rs.filter((r) => r.to === m.id && r.status === 'ready').map((r) => mineView(r, m)), sent: sent.filter((r) => r.status !== 'off' || r.offBy !== 'from').slice(-10).reverse().map((r) => mineView(r, m)) }, 200, { 'cache-control': 'no-store' });
}
export const BAR_ACTS = ['drink', 'drinkoff'];
export async function barAct(s, m, b, tr) {
  const t = (en, y) => (tr ? y : en), x = await at0(s, m, b.event), { pushClub } = await import('./push.mjs');
  if (b.action === 'drinkoff') { // the sender takes it back, or the friend says no thank you
    const r = await s.get('clubRound/' + x.eid + '/' + (key(b.id) || '-')); if (!r || (r.from !== m.id && r.to !== m.id) || (r.to === m.id && r.status === 'pay')) return fail(404, t('This drink is gone.', 'Bu içki artık yok.')); if (!open(r)) return fail(409, t('It has already been served.', 'Zaten verildi.')); if (r.from === m.id && r.paidAt) return fail(409, t('It is paid. Ask at the bar.', 'Ödemesi yapıldı. Barda söyle.'));
    r.status = 'off'; r.offBy = r.from === m.id ? 'from' : 'to'; r.offAt = now(); await s.set(rKey(r), r); if (r.offBy === 'to') { const u = await s.get('clubMember/' + r.from); if (u) await tellPhones(s, u.id, { title: x.e ? x.e.title : '', body: u.lang === 'tr' ? r.toName + ' içki istemedi, teşekkür ediyor.' : r.toName + ' says no, thank you.', go: 'nights' }); } return json({ ok: true });
  }
  if (!x.ok) return fail(409, t('This works during the night, once you are in.', 'Bu, gece boyunca ve içerideyken çalışır.'));
  const it = x.set.items.find((i) => i.id === b.item), u = (await friendsIn(s, m, x.eid)).find((z) => hiTag(x.eid, z.id) === b.to); if (!u) return fail(404, t('This person is not here right now.', 'Bu kişi şu an içeride değil.')); if (!it) return fail(400, t('Please choose a drink.', 'Bir içki seç.'));
  const lock = 'splitLock/bar-' + x.eid; for (let n = 0; n < 50; n++) { if (await s.create(lock, { at: Date.now() })) break; const was = await s.get(lock); if (was && Date.now() - was.at > 10000) await s.del(lock); else await new Promise((r) => setTimeout(r, 40 + Math.random() * 80)); }
  try {
    const rs = await roundsOf(x.eid), mine = rs.filter((r) => r.from === m.id && r.status !== 'off'); if (mine.length >= x.set.max) return fail(409, t('That was your last one tonight.', 'Bu gecelik hakkın bitti.')); if (mine.some((r) => r.to === u.id && open(r))) return fail(409, t('Your last drink is still waiting for them.', 'Yolladığın içki hâlâ onu bekliyor.'));
    const q = b.pay === 'table' ? await tableOf(s, m, x.eid) : null; if (b.pay === 'table' && !q) return fail(409, t('You have no table tonight. Pay at the bar.', 'Bu gece masan yok. Barda ödeyebilirsin.'));
    const used = new Set(rs.map((r) => r.code)); let code = ''; do code = String(crypto.randomInt(1000, 10000)); while (used.has(code) && used.size < 8000);
    const r = { id: id(), eventId: x.eid, code, from: m.id, to: u.id, fromName: short(m), toName: short(u), item: it.name, price: it.price, pay: q ? 'table' : 'bar', table: q ? q.pickLabel || 'Masa' : '', qid: q ? q.id : '', status: q ? 'ready' : 'pay', at: now() }; await s.set(rKey(r), r);
    if (q) await tellReady(s, x.e, r); return json({ ok: true, code: q ? '' : code });
  } finally { await s.del(lock); }
}
async function tellReady(s, e, r) { const u = await s.get('clubMember/' + r.to); if (u) await tellPhones(s, u.id, { title: r.fromName, body: u.lang === 'tr' ? 'Sana içki ısmarladı: ' + r.item + '. Kodun: ' + r.code : 'Bought you a drink: ' + r.item + '. Your code: ' + r.code, go: 'nights', e: r.eventId }); }

/* ---------- the bar's page: GET /api/public/bar?t=<key> · POST { t, id, do: paid | served | back | off } ---------- */
const sums = (rs) => { const by = {}; for (const r of rs) if (r.pay === 'table' && r.status === 'served') { const x = by[r.qid] = by[r.qid] || { table: r.table, name: r.fromName, n: 0, total: 0 }; x.n += 1; x.total = Math.round((x.total + r.price) * 100) / 100; } return Object.values(by).sort((a, b) => a.table.localeCompare(b.table, 'tr', { numeric: true })); };
export async function barPublic(req, s, url, h) {
  if (!['GET', 'POST'].includes(req.method)) return fail(405, 'Not allowed'); const b = req.method === 'POST' ? await body(req) : null, t = key(b ? b.t : url.searchParams.get('t')), ref = t && await s.get('barTok/' + t); if (await h.limited('bar/' + h.ipHash, 4000, 3600)) return fail(429, 'Çok fazla istek.');
  const e0 = ref && await s.get('events/' + ref.eventId), e = e0 && (live(e0) || e0), set = ref && await barOf(s, ref.eventId); if (!e || set.token !== t) return fail(404, 'Bu link geçerli değil.');
  if (b) {
    if (Date.now() > endsAt(e) + 12 * H) return fail(409, 'Bu gece kapandı.'); const r = await s.get('clubRound/' + ref.eventId + '/' + (key(b.id) || '-')); if (!r) return fail(404, 'Bu içki bulunamadı.'); const was = r.status, bad = () => fail(409, 'Bu içkinin durumu az önce değişti.');
    if (b.do === 'paid') { if (was !== 'pay') return bad(); r.status = 'ready'; r.paidAt = now(); }
    else if (b.do === 'served') { if (was !== 'ready') return bad(); r.status = 'served'; r.servedAt = now(); }
    else if (b.do === 'back') { if (was !== 'served') return bad(); r.status = 'ready'; delete r.servedAt; }
    else if (b.do === 'off') { if (!open(r)) return bad(); r.status = 'off'; r.offBy = 'bar'; r.offAt = now(); }
    else if (b.do === 'refunded') { if (was !== 'off' || !r.paidAt) return bad(); r.refundedAt = now(); } else return fail(400, 'Bad request');
    await s.set(rKey(r), r); if (b.do === 'paid') await tellReady(s, e, r);
  }
  const rs = await roundsOf(ref.eventId), v = (r) => ({ id: r.id, code: r.code, item: r.item, price: r.price, from: r.fromName, to: r.toName, pay: r.pay, table: r.table, status: r.status, at: r.at, ...(r.status === 'off' && r.paidAt && !r.refundedAt ? { refund: true } : {}) });
  return json({ title: e.title, date: e.date, on: set.on, currency: set.currency, open: rs.filter((r) => open(r) || (r.status === 'off' && r.paidAt && !r.refundedAt)).map(v), done: rs.filter((r) => r.status === 'served').slice(-15).reverse().map(v), tables: sums(rs) }, 200, { 'cache-control': 'no-store' });
}

/* ---------- HQ: /club/bar[/<event>] ---------- */
export async function barAdmin(req, parts, s) {
  const eid = key(parts[2]), m = req.method, list = async (extra) => json({ nights: await pool((await all('events/')).map((e0) => ({ e0, e: live(e0) })).filter((x) => x.e && x.e.date && endsAt(x.e) > Date.now() - 48 * H && x.e.eventStatus !== 'cancelled').sort((a, b) => a.e.date.localeCompare(b.e.date)), 6, async ({ e0, e }) => { const c = await barOf(s, e0.id), rs = await roundsOf(e0.id), sv = rs.filter((r) => r.status === 'served'); return { id: e0.id, title: e.title, date: e.date, members: (await evCfg(s, e0.id, e0)).on, on: c.on, max: c.max, currency: c.currency, menu: c.items.map((i) => i.name + ' | ' + i.price).join('\n'), url: c.token ? '/bar?t=' + c.token : '', served: sv.length, waiting: rs.filter(open).length, tables: sums(rs) }; }), ...extra });
  if (m === 'GET') return list(); const e0 = eid && await s.get('events/' + eid), e = e0 && live(e0); if (!e || m !== 'PUT') return fail(404, 'Etkinlik bulunamadı.'); const b = await body(req), c = await barOf(s, eid);
  if (b.renew === true) { if (c.token) await s.del('barTok/' + c.token); c.token = token(18); await s.set('barTok/' + c.token, { eventId: eid }); await s.set('clubBar/' + eid, c); return list({ name: e.title }); }
  const had = new Map(c.items.map((i) => [i.name, i.id])), items = String(b.menu || '').split('\n').map((l) => { const g = l.split('|'), p = Number(String(g.length > 1 ? g.pop() : '').replace(/[^\d.,]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); return { name: str(g.join('|'), 60).trim(), price: p > 0 ? Math.round(p * 100) / 100 : 0 }; }).filter((i, n, l) => i.name && l.findIndex((z) => z.name === i.name) === n).slice(0, 30);
  if (b.on === true && !items.length) return fail(400, 'Önce içki listesini yazın.'); const free = items.find((i) => !i.price); if (free) return fail(400, free.name + ' için fiyat yazın: ' + free.name + ' | 450');
  if (!c.token) { c.token = token(18); await s.set('barTok/' + c.token, { eventId: eid }); }
  Object.assign(c, { on: b.on === true, max: int(b.max, 1, 30, 5), items: items.map((i) => ({ id: had.get(i.name) || id(), ...i })) }); await s.set('clubBar/' + eid, c); return list({ name: e.title });
}
const mineR = async (s, mid) => (await all('clubRound/')).filter((r) => r.from === mid || r.to === mid);
export const barExport = async (s, mid) => ({ drinks: (await mineR(s, mid)).map((r) => ({ at: r.at, item: r.item, price: r.price, [r.from === mid ? 'sent' : 'received']: true, status: r.status })) });
export const barErase = async (s, mid, gone) => { for (const r of await mineR(s, mid)) { if (r.from === mid) { r.from = ''; r.fromName = gone; } if (r.to === mid) { r.to = ''; r.toName = gone; } if (open(r)) { r.status = 'off'; r.offBy = 'bar'; } await s.set(rKey(r), r); } };
