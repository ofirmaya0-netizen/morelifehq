// Bottles ahead: whoever holds a table at an event tells More Life what they will drink before the night, so the bottles
// are on the table when they arrive. HQ keeps a bottle menu per event and a minimum per area, per table of the floor plan
// where one starts elsewhere, and per reservation. The minimum is a spend (`unit: 'spend'`, the default: backstage
// 100,000, every other table 50,000) or a number of bottles (`unit: 'bottles'`: 5 and 2); only bottles that count (hard
// liquor; champagne and liqueurs are `extra`) fill it; every table gets a private link (/bottles?t=<key>) that goes out by WhatsApp. The guest picks bottles,
// cannot confirm below the table's minimum, and may change the choice until the lock (24 hours before the event unless
// changed). Nothing is paid here: the bottles go on the bill at the venue. The venue portal shows each table's bottles and
// the whole night added up.
//
// bset/<eventId>            settings: on, unit ('spend' | 'bottles'), min { backstage, standard }, planMins { <plan table id>: n }, planBack [plan table ids that are backstage], lockHours, currency, showPrices, items[] (extra: does not count), mixers[], mins { <table key>: n }
// border/<eventId>/<key>    one table's link and choice: token, items[] { id, name, cat, price, qty, extra? }, bottles, counted, spend (what counts, in money), total, mixers[], note, at, updatedAt, by, wa
// btok/<token>              link key → { eventId, key }
import { all, pool } from './store.mjs';
import { token, hash, id } from './auth.mjs';
import { json, fail, now, str, int, body, intlPhone, dateEn, isoIst, csv, isBot } from './util.mjs';
import { live } from './model.mjs';
import { eventTickets } from './tickets.mjs';
import { hqTables, venueKey, planFor } from './venue.mjs';
import { MENUS } from './bottle-menus.mjs';
import { waSend, waStatus, waSettings, lineOf, lineReady, lineName, tplFor, LINE_OFF, deliveries, reasonTr, bottlesParams, bottlesText } from './whatsapp.mjs';

const MAX_ITEMS = 150, MAX_PER_ITEM = 30, MAX_BOTTLES = 60;
const DEFMIN = { spend: { backstage: 100000, standard: 50000 }, bottles: { backstage: 5, standard: 2 } }, CAP = { spend: 10000000, bottles: 40 };
const DEF = { on: false, unit: 'spend', min: DEFMIN.spend, planMins: {}, lockHours: 24, currency: 'TRY', showPrices: true, items: [], mixers: [], mins: {} };
export async function bottleSet(s, eventId) {
  const v = (await s.get('bset/' + eventId)) || {};
  // an event saved before the minimum could be a spend counted bottles
  const unit = v.unit === 'spend' || v.unit === 'bottles' ? v.unit : v.min ? 'bottles' : 'spend';
  return { ...DEF, ...v, unit, min: { ...DEFMIN[unit], ...(v.min || {}) }, items: v.items || [], mixers: v.mixers || [], mins: v.mins || {}, planMins: v.planMins || {} };
}
const zoneOf = (area) => (/backstage/i.test(area || '') ? 'backstage' : 'standard');
const ZONE_TR = { backstage: 'Backstage', standard: 'Normal masa' };
const money = (n) => Math.round((Number(n) || 0) * 100) / 100;
// A minimum as a guest reads it: ₺100,000, or 5.
const minText = (set, n) => { if (set.unit !== 'spend') return String(n); try { return new Intl.NumberFormat('en-GB', { style: 'currency', currency: set.currency, currencyDisplay: 'narrowSymbol', maximumFractionDigits: 0 }).format(n); } catch { return n + ' ' + set.currency; } };
const chosen = (o) => !!(o && o.items && o.items.length);
// Plan tables that are backstage: what HQ saved for the event, else what comes with the venue's menu.
const planBackOf = (e0, set) => (Array.isArray(set.planBack) ? set.planBack : (presetFor(e0) || {}).planBack || []);
const presetFor = (e0) => { const k = venueKey((e0.live || e0).venue); return (k && MENUS.find((m) => m.match.test(k))) || null; };
// The choice closes `lockHours` before the event starts (Istanbul time). An event without a date never closes.
function lockOf(e, set) {
  if (!e || !e.date) return { lockAt: '', locked: false };
  const t = Date.parse(isoIst(e.date, e.doors || e.time || '00:00')) - set.lockHours * 3600 * 1000;
  return { lockAt: new Date(t).toISOString(), locked: Date.now() >= t };
}
const lockEn = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Europe/Istanbul', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '');

// The menu as typed in HQ, cleaned: a bottle needs a name; ids are kept so earlier choices still point at their bottle.
function cleanItems(list) {
  const out = [], seen = new Set();
  for (const x of (Array.isArray(list) ? list : []).slice(0, MAX_ITEMS)) {
    const name = str(x && x.name, 80); if (!name) continue;
    let k = /^[A-Za-z0-9_-]{4,24}$/.test(String((x && x.id) || '')) ? String(x.id) : id(); while (seen.has(k)) k = id(); seen.add(k);
    const price = Number(String(x.price == null ? '' : x.price).replace(/\s/g, '').replace(',', '.'));
    out.push({ id: k, name, cat: str(x.cat, 40) || 'Other', price: Number.isFinite(price) && price > 0 ? money(price) : 0, ...(x.off ? { off: true } : {}), ...(x.extra ? { extra: true } : {}) });
  }
  return out;
}
const cleanMixers = (list) => [...new Set((Array.isArray(list) ? list : String(list || '').split(/[,\n]/)).map((x) => str(x, 40)).filter(Boolean))].slice(0, 24);

// Every table reservation of the event with what bottles-ahead needs to know about it: its area's minimum and where a
// message can reach its holder. A bought table is reached through its order's buyer, a confirmed request through the
// request, a table added by hand through the number typed with it (if any).
async function tablesOf(s, e0, set) {
  const { tables, enquiries } = await hqTables(e0), enq = new Map(enquiries.map((q) => [q.id, q]));
  const orderOf = new Map(); for (const t of await eventTickets(e0.id)) if (!t.addon && (t.slot || t.table)) orderOf.set('t-' + hash(t.orderId + '|' + (t.slot || t.table)).slice(0, 20), t.orderId);
  const out = [], back = new Set(planBackOf(e0, set));
  for (const t of tables) {
    let phone = '';
    if (t.key.startsWith('q-')) phone = (enq.get(t.key.slice(2)) || {}).phone || '';
    else if (t.key.startsWith('m-')) phone = t.phone || '';
    else { const o = orderOf.get(t.key) && await s.get('orders/' + e0.id + '/' + orderOf.get(t.key)); phone = (o && o.buyer && o.buyer.phone) || ''; }
    // the minimum: this reservation's own, else the plan table it sits at, else its area's
    const zone = t.planId != null && back.has(t.planId) ? 'backstage' : zoneOf(t.area), own = set.mins[t.key], atPlan = t.planId != null ? set.planMins[t.planId] : null;
    out.push({ key: t.key, label: t.label || '', area: t.area || '', zone, name: t.name, people: t.people, src: t.manual ? 'manual' : t.request ? 'request' : 'bought', min: own != null ? own : atPlan != null ? atPlan : set.min[zone], minText: minText(set, own != null ? own : atPlan != null ? atPlan : set.min[zone]), ...(own != null ? { minOwn: true } : atPlan != null ? { minPlan: true } : {}), phone: intlPhone(phone) });
  }
  return out;
}
const recKey = (eventId, key) => 'border/' + eventId + '/' + key;
// A table's record, made with its link the first time it is needed.
async function ensure(s, eventId, key) {
  let o = await s.get(recKey(eventId, key));
  if (!o) { o = { key, token: token(18), createdAt: now() }; if (await s.create(recKey(eventId, key), o)) await s.set('btok/' + o.token, { eventId, key }); else o = await s.get(recKey(eventId, key)); }
  return o;
}
// The link of one table's choice for its holder, '' while bottles are not open for the night.
export async function bottleLink(s, e0, key) { return (await bottleSet(s, e0.id)).on ? (await ensure(s, e0.id, key)).token : ''; }
// Reads a choice against the menu. `prev` is what the table chose before: a bottle taken off the menu since stays in it.
function readItems(set, prev, raw) {
  const menu = new Map(set.items.filter((i) => !i.off).map((i) => [i.id, i])), old = new Map(((prev && prev.items) || []).map((i) => [i.id, i])), got = new Map();
  for (const x of (Array.isArray(raw) ? raw : []).slice(0, MAX_ITEMS)) {
    const k = str(x && x.id, 24), q = int(x && x.qty, 0, MAX_PER_ITEM, 0); if (!q) continue;
    const it = menu.get(k) || old.get(k); if (!it) return { error: 'gone' };
    got.set(k, { id: it.id, name: it.name, cat: it.cat, price: it.price || 0, qty: Math.min(MAX_PER_ITEM, ((got.get(k) || {}).qty || 0) + q), ...(it.extra ? { extra: true } : {}) });
  }
  // `counted` is what fills the table's minimum: everything except the bottles marked extra
  const items = [...got.values()], bottles = items.reduce((n, i) => n + i.qty, 0), counted = items.reduce((n, i) => n + (i.extra ? 0 : i.qty), 0);
  const spend = money(items.reduce((n, i) => n + (i.extra ? 0 : i.qty * i.price), 0));
  return { items, bottles, counted, spend, total: money(items.reduce((n, i) => n + i.qty * i.price, 0)) };
}
const countedOf = (o) => (o.counted != null ? o.counted : o.bottles);
const spendOf = (o) => (o.spend != null ? o.spend : money((o.items || []).reduce((n, i) => n + (i.extra ? 0 : i.qty * (i.price || 0)), 0)));
// How far a choice fills its table's minimum, in the unit the event counts in.
const filled = (set, o) => (set.unit === 'spend' ? spendOf(o) : countedOf(o));
const brief = (o) => ({ items: o.items, bottles: o.bottles, counted: countedOf(o), spend: spendOf(o), total: o.total || 0, mixers: o.mixers || [], note: o.note || '', at: o.at, updatedAt: o.updatedAt, by: o.by || '' });

/* ---------- the guest's page: GET /api/public/bottles?t=<key> · POST { t, items: [{ id, qty }], mixers, note } ---------- */
export async function bottlesPublic(req, s, url, limitedNow) {
  if (req.method !== 'GET' && req.method !== 'POST') return fail(405, 'Method not allowed');
  const b = req.method === 'POST' ? await body(req) : null, t = str(b ? b.t : url.searchParams.get('t'), 60).replace(/[^A-Za-z0-9_-]/g, ''), ref = t && await s.get('btok/' + t);
  if (await limitedNow()) return fail(429, 'Too many requests. Please try again in a few minutes.');
  const e0 = ref && await s.get('events/' + ref.eventId), e = e0 && live(e0);
  if (!e) return fail(404, 'This link is not valid.');
  const set = await bottleSet(s, e0.id), tbl = (await tablesOf(s, e0, set)).find((x) => x.key === ref.key);
  if (!tbl) return fail(404, 'This table is no longer reserved. Please message us.');
  const o = await ensure(s, e0.id, tbl.key), { lockAt, locked } = lockOf(e, set), prices = set.showPrices || set.unit === 'spend'; // a spend minimum cannot be met blind
  const view = (rec, extra) => json({
    event: { title: e.title, line: [dateEn(e.date), e.doors ? 'doors ' + e.doors : e.time].filter(Boolean).join(' · ') },
    table: { name: String(tbl.name || '').trim().split(/\s+/)[0], label: tbl.label, zone: tbl.zone, people: tbl.people },
    open: set.on, unit: set.unit, min: tbl.min, minText: tbl.minText, currency: set.currency, locked, lockAt, until: lockEn(lockAt),
    items: set.items.filter((i) => !i.off).map((i) => ({ id: i.id, name: i.name, cat: i.cat, ...(i.extra ? { extra: true } : {}), ...(prices && i.price ? { price: i.price } : {}) })),
    mixers: set.mixers,
    order: chosen(rec) ? { items: rec.items.map((i) => ({ id: i.id, name: i.name, cat: i.cat, qty: i.qty, ...(i.extra ? { extra: true } : {}), ...(prices && i.price ? { price: i.price } : {}) })), bottles: rec.bottles, counted: countedOf(rec), spend: spendOf(rec), mixers: rec.mixers || [], note: rec.note || '', ...(prices && rec.total ? { total: rec.total } : {}) } : null,
    ...(extra || {})
  });
  if (!b) {
    if (!o.openedAt && !isBot(req.headers.get('user-agent'))) { o.openedAt = now(); await s.set(recKey(e0.id, tbl.key), o); }
    return view(o);
  }
  if (!set.on) return fail(409, 'Bottle requests are not open for this night yet.');
  if (locked) return fail(409, 'Changes are closed for this night. Message us and we will take care of it.');
  const r = readItems(set, o, b.items);
  if (r.error) return fail(400, 'One of these bottles is no longer on the menu. Please check your selection.', { reload: true });
  if (!r.bottles) return fail(400, 'Please choose at least one bottle.');
  if (set.unit === 'spend' && r.spend < tbl.min) return fail(400, 'Your table has a minimum spend of ' + tbl.minText + (r.total > r.spend ? ' on spirits; champagne and liqueurs come on top' : '') + '. Please add ' + minText(set, tbl.min - r.spend) + ' more.');
  if (set.unit !== 'spend' && r.counted < tbl.min) return fail(400, 'Your table starts at ' + tbl.min + (tbl.min === 1 ? ' bottle' : ' bottles') + (r.bottles > r.counted ? ' of spirits; champagne and liqueurs come on top' : '') + '. Please add ' + (tbl.min - r.counted) + ' more.');
  if (r.bottles > MAX_BOTTLES) return fail(400, 'That is a lot of bottles. For more than ' + MAX_BOTTLES + ', please message us.');
  const firstChoice = !chosen(o);
  Object.assign(o, r, { mixers: (Array.isArray(b.mixers) ? b.mixers : []).map((x) => str(x, 40)).filter((x) => set.mixers.includes(x)), note: str(b.note, 300), at: o.at || now(), updatedAt: now(), by: 'guest' });
  await s.set(recKey(e0.id, tbl.key), o);
  (await import('./push.mjs')).pushBottles({ id: e0.id, title: e.title }, tbl, o, firstChoice);
  return view(o, { saved: true });
}

/* ---------- HQ: /api/hq/bottles/<eventId>[/…] ---------- */
// GET → settings, tables with their links and choices, what to prepare · PUT → settings and menu
// POST preset → loads the menu that comes with HQ for this venue · PUT tables/<key> { min } → that table's own minimum
// PUT orders/<key> { items, mixers, note } → the team writes a table's choice · DELETE orders/<key> → clears it
// POST send { keys | all: 'new' | 'remind', dryRun } → the WhatsApp message with the table's link · GET prep.csv
async function overview(s, e0, set) {
  const e = live(e0) || e0, tabs = await tablesOf(s, e0, set), dl = await deliveries(s, e0.id), rows = [];
  const withDlv = (x) => { const v = x && x.id && dl.m[x.id]; return v ? { ...x, dlv: v.s, dlvAt: v.t, ...(v.s === 'failed' ? { dlvWhy: reasonTr(v.e) } : {}) } : x; };
  const recs = await pool(tabs, 16, (t) => (set.on ? ensure(s, e0.id, t.key) : s.get(recKey(e0.id, t.key))));
  tabs.forEach((t, i) => { const o = recs[i]; rows.push({ ...t, url: o ? '/bottles?t=' + o.token : '', order: chosen(o) ? brief(o) : null, ...(chosen(o) && filled(set, o) < t.min ? { under: true } : {}), ...(o && o.wa ? { wa: withDlv(o.wa) } : {}), ...(o && o.openedAt ? { openedAt: o.openedAt } : {}) }); });
  const prep = new Map(), mix = new Map(); let bottles = 0, total = 0;
  for (const r of rows) if (r.order) { bottles += r.order.bottles; total += r.order.total || 0; for (const i of r.order.items) { const p = prep.get(i.id) || { name: i.name, cat: i.cat, qty: 0 }; p.qty += i.qty; prep.set(i.id, p); } for (const m of r.order.mixers) mix.set(m, (mix.get(m) || 0) + 1); }
  const wset = await waSettings(s), line = lineOf(e0), tpl = tplFor(wset, 'bottles', line), pre = presetFor(e0), plan = await planFor(s, e.venue);
  const waWhy = !waStatus().connected ? 'WhatsApp bağlı değil.' : !lineReady(wset, line) ? LINE_OFF : !(tpl.projectId && tpl.version) ? 'Şişe ön siparişi şablonu Ayarlar → WhatsApp’ta tanımlı değil.' : '';
  return {
    event: { id: e0.id, title: e.title, date: e.date || '', venue: e.venue || '' }, settings: set, ...lockOf(e, set), tables: rows,
    totals: { tables: rows.length, chosen: rows.filter((r) => r.order).length, waiting: rows.filter((r) => !r.order).length, bottles, total: money(total), prep: [...prep.values()].sort((a, b) => a.cat.localeCompare(b.cat, 'tr') || a.name.localeCompare(b.name, 'tr')), mixers: [...mix].map(([name, n]) => ({ name, tables: n })).sort((a, b) => b.tables - a.tables) },
    wa: { ready: !waWhy, why: waWhy, line: lineName(wset, line), sample: bottlesText({ name: 'Deniz', event: e.title, min: minText(set, set.min.backstage) }) },
    // the tables of the venue's floor plan, for the ones that start higher (or lower) than their area
    planTables: plan ? plan.shapes.filter((x) => x.k === 'table').map((x) => ({ id: x.id, label: x.label, ...(planBackOf(e0, set).includes(x.id) ? { back: true } : {}), min: set.planMins[x.id] != null ? set.planMins[x.id] : null })) : [],
    preset: pre ? { name: pre.name, count: pre.items.length } : null
  };
}
export async function bottlesAdmin(req, s, url, me, parts) {
  const m = req.method, e0 = await s.get('events/' + str(parts[1], 40).replace(/[^A-Za-z0-9_-]/g, '')), by = (me && me.name) || '';
  if (!e0) return fail(404, 'Etkinlik bulunamadı.');
  const set = await bottleSet(s, e0.id), sub = parts[2] || '', key = str(parts[3], 60).replace(/[^A-Za-z0-9_-]/g, '');
  const save = async (next) => { await s.set('bset/' + e0.id, { ...next, updatedAt: now(), by }); return next; };
  if (!sub && m === 'GET') return json(await overview(s, e0, set));
  if (!sub && m === 'PUT') {
    const b = await body(req), n = { ...set };
    if ('on' in b) n.on = b.on === true;
    // Changing how the minimum is counted starts every minimum over: 5 bottles is not 5 lira. The areas get that unit's
    // defaults, the plan tables what comes with the venue, and reservations lose their own, unless the call gives them.
    if ((b.unit === 'spend' || b.unit === 'bottles') && b.unit !== set.unit) { n.unit = b.unit; n.min = { ...DEFMIN[b.unit] }; n.planMins = { ...(((presetFor(e0) || {}).planMins || {})[b.unit] || {}) }; n.mins = {}; }
    const cap = CAP[n.unit];
    if (b.min) n.min = { backstage: int(b.min.backstage, 0, cap, n.min.backstage), standard: int(b.min.standard, 0, cap, n.min.standard) };
    if (b.planMins && typeof b.planMins === 'object') { // only tables that are on the venue's plan; an empty value goes back to the area's minimum
      const plan = await planFor(s, (live(e0) || e0).venue), ok = new Set(plan ? plan.shapes.filter((x) => x.k === 'table').map((x) => x.id) : []); n.planMins = {};
      for (const [k, v] of Object.entries(b.planMins)) if (ok.has(k) && v !== '' && v != null && Number.isFinite(parseInt(v, 10))) n.planMins[k] = int(v, 0, cap, 0);
    }
    if (Array.isArray(b.planBack)) { const plan = await planFor(s, (live(e0) || e0).venue), ok = new Set(plan ? plan.shapes.filter((x) => x.k === 'table').map((x) => x.id) : []); n.planBack = [...new Set(b.planBack.map(String).filter((k) => ok.has(k)))]; }
    if ('lockHours' in b) n.lockHours = int(b.lockHours, 0, 240, set.lockHours);
    if ('currency' in b) n.currency = /^[A-Z]{3}$/.test(String(b.currency)) ? b.currency : set.currency;
    if ('showPrices' in b) n.showPrices = b.showPrices !== false;
    if ('items' in b) { n.items = cleanItems(b.items); n.v = 2; }
    if ('mixers' in b) n.mixers = cleanMixers(b.mixers);
    if (n.on && !n.items.some((i) => !i.off)) return fail(400, 'Açmadan önce menüye en az bir şişe ekleyin.');
    return json({ ...(await overview(s, e0, await save(n))), eventTitle: e0.title, saved: true });
  }
  if (sub === 'preset' && m === 'POST') {
    const pre = presetFor(e0); if (!pre) return fail(404, 'Bu mekân için hazır bir şişe menüsü yok.');
    const have = new Map(set.items.map((i) => [i.id, i])), items = pre.items.map((i) => { const h = have.get(i.id); return h ? { ...i, extra: set.v >= 2 ? !!h.extra : !!i.extra, off: !!h.off } : i; }); // what was switched by hand stays (a menu saved before bottles could be extras takes the list's)
    const extra = set.items.filter((i) => !pre.items.some((p) => p.id === i.id)); // bottles typed in by hand stay
    const n = await save({ ...set, items: cleanItems(items.concat(extra)), mixers: set.mixers.length ? set.mixers : pre.mixers, currency: pre.currency, planMins: Object.keys(set.planMins).length ? set.planMins : { ...((pre.planMins || {})[set.unit] || {}) }, v: 2 });
    return json({ ...(await overview(s, e0, n)), eventTitle: e0.title, preset: { name: pre.name, count: pre.items.length }, loaded: true });
  }
  if (sub === 'prep.csv' && m === 'GET') {
    const o = await overview(s, e0, set), rows = [['Masa', 'İsim', 'Alan', 'Kişi', 'Şişe', 'Adet', 'Mikser', 'Not']];
    for (const r of o.tables) { if (!r.order) { rows.push([r.label, r.name, ZONE_TR[r.zone], r.people, 'Seçim yok', '', '', '']); continue; } r.order.items.forEach((i, k) => rows.push([r.label, r.name, ZONE_TR[r.zone], r.people, i.name, i.qty, k ? '' : r.order.mixers.join(', '), k ? '' : r.order.note])); }
    rows.push([]); rows.push(['Toplam', '', '', '', '', o.totals.bottles]); for (const p of o.totals.prep) rows.push(['', '', '', '', p.name, p.qty]);
    return csv('sise-on-siparisi.csv', rows);
  }
  // GET tables.csv → the event's whole table list as a file: who, where, how many, the number they are reached at, the
  // minimum, the note for the venue and what they chose. For the team only; the venue has its own portal.
  if (sub === 'tables.csv' && m === 'GET') {
    const o = await overview(s, e0, set), more = new Map((await hqTables(e0)).tables.map((t) => [t.key, t])), SRC = { manual: 'Elle eklendi', request: 'Onaylı masa talebi', bought: 'Satın alındı' };
    const rows = [['Masa', 'İsim', 'Kişi', 'Alan', set.unit === 'spend' ? 'Minimum harcama' : 'Minimum şişe', 'Telefon', 'Kaynak', 'Mekâna not', 'İçeride', 'Şişe seçimi', 'Mikser', 'Misafir notu']];
    const sorted = o.tables.slice().sort((a, b) => (a.label ? 0 : 1) - (b.label ? 0 : 1) || a.label.localeCompare(b.label, 'tr', { numeric: true }) || a.name.localeCompare(b.name, 'tr'));
    for (const r of sorted) { const x = more.get(r.key) || {}; rows.push([r.label, r.name, r.people, ZONE_TR[r.zone], set.unit === 'spend' ? r.min + ' ' + set.currency : r.min, r.phone, SRC[r.src], x.note || '', x.in == null ? '' : x.in + ' / ' + r.people, r.order ? r.order.items.map((i) => i.qty + '× ' + i.name).join(', ') : '', r.order ? r.order.mixers.join(', ') : '', r.order ? r.order.note : '']); }
    rows.push([]); rows.push(['Toplam', o.tables.length + ' masa', o.tables.reduce((n, r) => n + r.people, 0)]);
    return csv('masalar-' + (e0.slug || e0.id) + '.csv', rows);
  }
  if (!['tables', 'orders', 'send'].includes(sub)) return fail(404, 'Bulunamadı.');
  const tabs = await tablesOf(s, e0, set);
  if (sub === 'send' && m === 'POST') {
    const b = await body(req), e = live(e0) || e0, wset = await waSettings(s), line = lineOf(e0), tpl = tplFor(wset, 'bottles', line);
    if (!set.on) return fail(409, 'Önce şişe ön siparişini açın.');
    if (lockOf(e, set).locked) return fail(409, 'Seçim süresi doldu; misafirler artık değişiklik yapamıyor. Süreyi uzatmak için “Seçim kapanışı”nı düşürün.');
    if (!waStatus().connected) return fail(409, 'WhatsApp bağlı değil.');
    if (!lineReady(wset, line)) return fail(409, LINE_OFF);
    if (!(tpl.projectId && tpl.version)) return fail(409, 'Şişe ön siparişi şablonu Ayarlar → WhatsApp’ta tanımlı değil.');
    const keys = Array.isArray(b.keys) ? b.keys.map(String) : null, mode = b.all === 'remind' ? 'remind' : 'new', todo = [], skipped = [];
    for (const t of tabs) {
      if (keys ? !keys.includes(t.key) : false) continue;
      const o = await ensure(s, e0.id, t.key), sent = !!(o.wa && o.wa.status === 'sent');
      if (!keys && (chosen(o) || (mode === 'new' ? sent : !sent))) continue; // new: nobody twice · remind: only who got it and has not chosen
      if (!t.phone) { skipped.push({ key: t.key, name: t.name, why: 'Telefon numarası yok' }); continue; }
      todo.push({ t, o });
    }
    if (todo.length > 80) return fail(400, 'Tek seferde en fazla 80 masaya gönderilir.');
    if (b.dryRun) return json({ dryRun: true, to: todo.map((x) => ({ key: x.t.key, name: x.t.name, zone: x.t.zone, min: x.t.min, minText: x.t.minText })), skipped, text: todo.length ? bottlesText(bottlesParams(e, todo[0].t, todo[0].o)) : '', line: lineName(wset, line) });
    const results = await pool(todo, 4, async ({ t, o }) => {
      const x = await waSend(s, t.phone, tpl, bottlesParams(e, t, o), line, { ev: e0.id, kind: 'bottles' });
      const cur = (await s.get(recKey(e0.id, t.key))) || o; cur.wa = { ...x, n: ((cur.wa && cur.wa.n) || 0) + (x.status === 'sent' ? 1 : 0) }; await s.set(recKey(e0.id, t.key), cur);
      return { key: t.key, name: t.name, status: x.status, ...(x.error ? { error: x.error } : {}) };
    });
    const sent = results.filter((r) => r.status === 'sent').length;
    return json({ sent, failed: results.length - sent, skipped, results, eventTitle: e0.title, ...(await overview(s, e0, set)) });
  }
  const tbl = tabs.find((t) => t.key === key); if (!tbl) return fail(404, 'Bu masa bu etkinlikte yok.');
  if (sub === 'tables' && m === 'PUT') {
    const b = await body(req), mins = { ...set.mins };
    if (b.min === '' || b.min == null) delete mins[key]; else mins[key] = int(b.min, 0, CAP[set.unit], tbl.min);
    for (const k of Object.keys(mins)) if (!tabs.some((t) => t.key === k)) delete mins[k]; // tables that are gone
    return json({ ...(await overview(s, e0, await save({ ...set, mins }))), eventTitle: e0.title, table: { name: tbl.name, label: tbl.label }, min: mins[key] != null ? mins[key] : null });
  }
  if (sub === 'orders' && m === 'PUT') { // the team writes what a table told them; no lock, and the minimum only warns
    const b = await body(req), o = await ensure(s, e0.id, key), r = readItems(set, o, b.items);
    if (r.error) return fail(400, 'Seçilen şişelerden biri menüde yok.');
    if (!r.bottles) return fail(400, 'En az bir şişe seçin ya da siparişi silin.');
    Object.assign(o, r, { mixers: (Array.isArray(b.mixers) ? b.mixers : []).map((x) => str(x, 40)).filter((x) => set.mixers.includes(x)), note: str(b.note, 300), at: o.at || now(), updatedAt: now(), by: by || 'HQ' });
    await s.set(recKey(e0.id, key), o);
    return json({ ...(await overview(s, e0, set)), eventTitle: e0.title, table: { name: tbl.name, label: tbl.label }, bottles: r.bottles, edited: true });
  }
  if (sub === 'orders' && m === 'DELETE') {
    const o = await s.get(recKey(e0.id, key)); if (!chosen(o)) return fail(404, 'Bu masanın seçimi yok.');
    for (const k of ['items', 'bottles', 'total', 'mixers', 'note', 'at', 'updatedAt', 'by']) delete o[k];
    await s.set(recKey(e0.id, key), o);
    return json({ ...(await overview(s, e0, set)), eventTitle: e0.title, table: { name: tbl.name, label: tbl.label }, cleared: true });
  }
  return fail(405, 'Method not allowed');
}
