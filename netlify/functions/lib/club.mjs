// The paid members club: invitation or application → HQ approves → the member pays three or twelve months in advance →
// a member card (QR), included entries, early tickets and members' nights. Or the year in twelve monthly charges (m.sub).
// Nothing renews by itself: every period is a
// payment the member makes. Separate from the loyalty programme (loyalty.mjs), which is free and earned by nights attended.
//
// clubMember/<id>  the person, their state and their paid periods [{ from, to, plan, orderId, entries, refunded? }] (days, both included)
// clubEmail/<hash> one application per e-mail · clubTok/<token> the member's private page · passes/<card> → { club } the card's QR
// clubInv/<token>  a personal invitation link · clubNo/<n> member numbers, each given once
// clubEvent/<event id> { on, quota, note, area, guests, perk, program } · clubGuest/<token> one member's invitation for one person to one night · clubSlot/<event id>/<n> places of the event's member quota, taken atomically
// orders/club/<id> payments, shaped like ticket orders so the providers and invoicing work on them unchanged.
import { venueArea } from './club-guide.mjs';
import { all, pool, deployCtx } from './store.mjs';
import { id, token, hash } from './auth.mjs';
import { json, fail, now, str, int, body, emailOk, normEmail, istToday, esc, csv, noVenue } from './util.mjs';
import { live, isListed } from './model.mjs';
import { personIn, ageOn, ageLimitOf, birthIn, upsertContactFromRsvp } from './person.mjs';
import { provider, identityOf } from './payments.mjs';
import { subPlan, subStart, subOpened, subState, subCheck, subCancel, subRetry, subCard } from './subscription.mjs';
import { invoiceQueue, invoiceRefunded, invoiceLinks } from './invoices.mjs';
import { emailStatus, sendClub } from './email.mjs';
import { NOTICE_VERSION, formConsent } from './kvkk.mjs';
import { guideView, deskView, deskAct, deskUnread, planOf, deskAdmin, deskExport, deskErase, deskRun, places } from './clubdesk.mjs';
import { nightView, nightAct, nightAdmin, nightRun, nightExport, nightErase, yearView, endsAt, opensAt, hiTag, NIGHT_ACTS } from './clubnight.mjs';
import { clubSignIn, clubDevice, clubAppErase, apart } from './clubapp.mjs';
import { newsBrief, newsRead, newsSwitch, newsRun, newsAdmin, newsErase } from './clubnews.mjs';
import { plusView, plusAct, plusAdmin, plusExport, plusErase, canMove, PLUS_ACTS } from './clubplus.mjs';
import { peopleView, nearAct, nearSweep, nearExport, nearErase, NEAR_ACTS } from './clubnear.mjs';
import { walletReady, walletCard, walletAdmin, lookOf } from './clubwallet.mjs';
import { letterArt } from './walletart.mjs';
import { CLUB_TERMS } from './club-terms.mjs';
import { orderVat } from './vat.mjs';
import crypto from 'node:crypto';

export const CLUB = 'club'; // stands where an event id stands on an order
const PLANS = { m3: 3, m12: 12 }, AGE = 25, ADULT = 18, PAY_MIN = 20, GRACE_MIN = 10, RENEW_DAYS = 30, REMIND_DAYS = 14;
const TIMES = 12, LATE_DAYS = 5, GIVEUP_DAYS = 14, RETRY_DAYS = 2, RETRIES = 3; // the monthly plan: charges, days a member stays in after a failed one, when we stop asking
const DEFAULTS = { enabled: false, open: true, name: 'More Life Club', prices: { u25: { m3: 7500, m12: 20000 }, std: { m3: 10000, m12: 26000 } }, entries: { m3: 2, m12: 6 }, founding: 100, auto: true, monthly: false, terms: '', desk: { on: true, name: 'The Keys', person: '', hours: '' } };
const r2 = (n) => Math.round(n * 100) / 100;
export async function clubSettings(s) {
  const x = (await s.get('settings/club')) || {}, p = x.prices || {};
  // anyone may apply since 30 December 2026; only a choice made in HQ after that (openSet) closes it again
  return { ...DEFAULTS, ...x, open: x.openSet ? x.open === true : true, prices: { u25: { ...DEFAULTS.prices.u25, ...p.u25 }, std: { ...DEFAULTS.prices.std, ...p.std } }, entries: { ...DEFAULTS.entries, ...x.entries }, desk: { ...DEFAULTS.desk, ...x.desk } };
}
// the club in the place of an event, for the invoice and the test payment page
export const clubEvent = async (s) => ({ id: CLUB, title: (await clubSettings(s)).name, date: '' });

/* ---------- the cities of the concierge, shown on /members-club ---------- */
// When a concierge is really there, move the city from PLAN to CITIES. The departures board of the page shows them all, but
// the months are our own plan and never leave the server: the first one is "next", the others are "soon".
const CITIES = [['Istanbul', 'İstanbul', 'Europe/Istanbul'], ['Bodrum', 'Bodrum', 'Europe/Istanbul'], ['Çeşme', 'Çeşme', 'Europe/Istanbul'], ['Athens', 'Atina', 'Europe/Athens'], ['Mykonos', 'Mykonos', 'Europe/Athens']];
const PLAN = [['2027-01', 'Dubai', 'Dubai'], ['2027-02', 'Courchevel', 'Courchevel'], ['2027-03', 'Miami', 'Miami'], ['2027-04', 'Milan', 'Milano'], ['2027-05', 'Ibiza', 'Ibiza'], ['2027-06', 'Monaco', 'Monako'],
  ['2027-07', 'St. Tropez', 'St. Tropez'], ['2027-08', 'Sardinia', 'Sardinya'], ['2027-09', 'London', 'Londra'], ['2027-10', 'Amsterdam', 'Amsterdam'], ['2027-11', 'Paris', 'Paris'], ['2027-12', 'Tulum', 'Tulum']];
export function nextCity(cities = CITIES) { const c = PLAN.find((x) => !cities.some((y) => y[0] === x[1])); return c ? { en: c[1], tr: c[2] } : null; }

/* ---------- days ---------- */
const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
export function addMonths(d, n) { // 31 January + 1 month = the last day of February
  const [y, m, day] = d.split('-').map(Number), last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(day, last))).toISOString().slice(0, 10);
}

/* ---------- a member's state ---------- */
const mKey = (id0) => 'clubMember/' + id0, save = (s, m) => { m.updatedAt = now(); return s.set(mKey(m.id), m); };
const valid = (m) => (m.periods || []).filter((p) => !p.refunded);
const lastDay = (m) => valid(m).reduce((x, p) => (p.to > x ? p.to : x), '');
const periodOn = (m, day) => valid(m).find((p) => p.from <= day && day <= p.to) || null;
export const bandOf = (m, day) => (ageOn(m.birthDate, day || istToday()) < AGE ? 'u25' : 'std');
// The year in monthly charges: m.sub = { ref, customer, price, entries, status: active | late | cancelled | done, … }
const subLive = (m) => !!m.sub && ['active', 'late'].includes(m.sub.status);
const perOf = (m, oid) => (m.periods || []).find((p) => p.orderId === oid || (p.months || []).some((x) => x.oid === oid));
// applied | rejected | approved (may pay) | active | paused | ended
export function stateOf(m) {
  if (m.status !== 'approved') return m.status;
  if (!valid(m).length) return (m.periods || []).length ? 'ended' : 'approved';
  if (m.pausedAt) return 'paused';
  if (subLive(m) && dayDiff(lastDay(m), istToday()) <= LATE_DAYS) return 'active'; // the next charge is on its way
  return lastDay(m) >= istToday() ? 'active' : 'ended';
}
const memberByEmail = async (s, email) => { const r = normEmail(email) && await s.get('clubEmail/' + hash(normEmail(email))); return r ? s.get(mKey(r.id)) : null; };
const memberByToken = async (s, t) => { const k = str(t, 60).replace(/[^A-Za-z0-9_-]/g, ''), r = k && await s.get('clubTok/' + k), m = r && await s.get(mKey(r.id)); return m && m.token === k ? m : null; };
// Early tickets: is this e-mail a member today?
export async function clubActive(s, email) { if (!(await clubSettings(s)).enabled) return false; const m = await memberByEmail(s, email); return !!m && stateOf(m) === 'active'; }
const monthOf = (set, m) => Math.ceil(priceOf(set, m, 'm12') / TIMES);
const priceOf = (set, m, plan) => ((m.lock && m.lock.prices) || set.prices)[bandOf(m)][plan];
// One change to a member at a time (a payment, a reservation and HQ can meet); a lock left behind lapses in 20 seconds.
async function locked(s, mid, fn) {
  const k = 'clubLock/' + mid;
  for (let n = 0; n < 60; n++) {
    if (await s.create(k, { at: Date.now() })) { try { return await fn(); } finally { await s.del(k); } }
    const was = await s.get(k); if (was && Date.now() - was.at > 20000) await s.del(k); else await new Promise((r) => setTimeout(r, 80 + Math.random() * 120));
  }
  throw new Error('club lock');
}
// Why nobody can pay yet, or ''. Real money needs a membership agreement: the ticket texts say "no right of withdrawal",
// which is true of a dated event and not of a membership, so they are never used in its place.
async function payBlock(s, set) {
  const { tixSettings } = await import('./tickets.mjs'), t = await tixSettings(s), p = provider(t.provider);
  if (!set.enabled) return { why: 'Kulüp kapalı.' };
  if (p.error) return { why: p.error };
  if (t.provider === 'tami') return { why: 'Tami ile ödeme henüz açık değil.' };
  if (t.provider !== 'test' && !set.terms.trim()) return { why: 'Üyelik sözleşmesi girilmeden ödeme alınmaz.' };
  return { p, t };
}

/* ---------- payment ---------- */
const oKey = (o) => 'orders/' + CLUB + '/' + o.id;
async function startPay(s, m, plan, set, blk, { origin, ip, identity, lang }) {
  const unit = priceOf(set, m, plan), o = { id: id(), no: 'ML-' + crypto.randomBytes(4).toString('hex').toUpperCase(), token: token(24), eventId: CLUB, memberId: m.id, contactId: m.contactId || '', plan, entries: set.entries[plan], band: bandOf(m), status: 'pending', channel: 'online', provider: blk.p.name, currency: 'TRY',
    category: 'Üyelik', items: [{ typeId: 'club-' + plan, name: set.name + ' · ' + PLANS[plan] + ' ay üyelik', qty: 1, unit, unitNet: unit, unitPay: unit, unitDue: 0, unitFee: 0, admits: 1 }], subtotal: unit, discount: 0, fee: 0, due: 0, total: unit,
    buyer: { name: m.name, email: m.email, phone: m.phone, city: '', country: '' }, answers: [], lang, tickets: [], refunds: [], terms: { at: now(), hash: hash(set.terms) }, createdAt: now(), expiresAt: new Date(Date.now() + PAY_MIN * 60000).toISOString() };
  if (set.terms) await s.set('clubTerms/' + o.terms.hash, { text: set.terms }); // the words this member accepted, for their copy
  await s.set(oKey(o), o); await s.set('orderTok/' + o.token, { eventId: CLUB, id: o.id }); await s.set('clubPending/' + o.id, { exp: o.expiresAt });
  try {
    const st = await blk.p.start(o, { origin, ip, installments: !!blk.t.installments, identity });
    o.payment = { provider: o.provider, session: st.session || '' }; await s.set(oKey(o), o);
    if (st.session) await s.set('paySession/' + hash(st.session), { eventId: CLUB, id: o.id });
    return st.url;
  } catch (err) { o.status = 'cancelled'; o.payment = { lastError: String(err.message || err) }; await s.set(oKey(o), o); await s.del('clubPending/' + o.id); console.error('club pay', err); return ''; }
}
async function giveNumber(s, mid) { for (let n = 1; ; n++) if (await s.create('clubNo/' + n, { id: mid })) return n; }
// The first period of a member, paid or given: their number and their card.
async function seated(s, m, set) {
  if (!m.no) { m.no = await giveNumber(s, m.id); m.founding = m.no <= set.founding; if (m.founding) m.lock = { prices: set.prices, at: now() }; } // a founding member keeps today's price list, for either age group
  if (!m.card) { m.card = token(18); await s.set('passes/' + m.card, { club: m.id }); }
  delete m.reminded;
}
// A period without payment, inside the member's lock. 'life' has no end and no limit of nights.
const LIFE_END = '2099-12-31', LIFE_NIGHTS = 9999, onLife = (m) => valid(m).some((p) => p.plan === 'life' && p.to >= istToday());
async function give(s, x, plan, set) {
  const td = istToday(), life = plan === 'life'; if (!life && !Object.hasOwn(PLANS, plan)) return { err: 'Süreyi seçin.' };
  if (x.status !== 'approved') return { err: 'Önce başvuruyu onaylayın.' };
  if (subLive(x) || x.pausedAt || lastDay(x) >= td) return { err: 'Üyeliği zaten sürüyor.' };
  const first = !valid(x).length; x.periods = (x.periods || []).concat({ from: td, to: life ? LIFE_END : addDays(addMonths(td, PLANS[plan]), -1), plan, orderId: 'gift-' + id(), entries: life ? LIFE_NIGHTS : set.entries[plan], paid: 0, gift: true, at: now() });
  await seated(s, x, set); await save(s, x); return { x, first };
}
// The provider's answer, whoever brings it (the buyer's return, iyzico's notice, the scheduled run). A payment counts once.
export async function clubSettle(s, o0, res, origin) {
  const r = await locked(s, o0.memberId, async () => {
    const o = await s.get(oKey(o0)); if (!o || ['paid', 'refunded'].includes(o.status)) return null;
    if (!res.paid) { o.payment = { ...(o.payment || {}), lastError: res.error || '', detail: res.detail || '', review: res.unknown ? !!(o.payment || {}).review : !!res.review }; await s.set(oKey(o), o); return null; }
    const m = await s.get(mKey(o.memberId)), set = await clubSettings(s); if (!m) return null;
    const first = !valid(m).length, end = lastDay(m), td = istToday(), from = end >= td ? addDays(end, 1) : td;
    // the member is written before the order: if this stops half way and runs again, the period is already there
    if (!(m.periods || []).some((p) => p.orderId === o.id)) m.periods = (m.periods || []).concat({ from, to: addDays(addMonths(from, PLANS[o.plan]), -1), plan: o.plan, orderId: o.id, entries: o.entries, paid: o.total, at: now() });
    await seated(s, m, set);
    await save(s, m);
    o.status = 'paid'; o.paidAt = now(); o.payment = { ...(o.payment || {}), ref: res.ref, items: res.items || [], at: now(), lastError: '', detail: '', review: false };
    await s.set(oKey(o), o); await s.del('clubPending/' + o.id);
    return { o, m, set, first };
  });
  if (!r) return;
  const { o, m, set, first } = r;
  await invoiceQueue(s, await clubEvent(s), o);
  const { pushClub } = await import('./push.mjs'); pushClub((first ? 'Yeni üye' : 'Üyelik uzatıldı') + ' · ' + set.name, m.name + ' · № ' + m.no + ' · ' + o.total.toLocaleString('tr-TR') + ' ₺');
  // the member's own copy of what was accepted and paid (Subscription Contracts Regulation, art. 5)
  const { tixSettings } = await import('./tickets.mjs'), { invSettings } = await import('./invoices.mjs'), tx = await s.get('clubTerms/' + o.terms.hash), per = m.periods.find((p) => p.orderId === o.id);
  await sendClub('welcome', m, { origin, name: set.name, set, cities: CITIES, until: lastDay(m), first, paper: { o, terms: tx ? tx.text : '', seller: (await tixSettings(s)).seller, vat: orderVat(o, await invSettings(s)), acceptedAt: o.terms.at, from: per.from, to: per.to } });
}
export const clubOrder = async (s, ref) => (ref && ref.eventId === CLUB ? s.get('orders/' + CLUB + '/' + ref.id) : null);
export const clubBack = async (s, o) => { const m = await s.get(mKey(o.memberId)); return '/member?t=' + (m ? m.token : '') + '&o=' + o.id; };
/* ---------- the year, charged monthly by iyzico ---------- */
// clubSub/<key> one opened card form { memberId, session, form, … } · clubSubRef/<hash> { id } the member of a subscription · clubSubStop/<hash> { ref } still to be cancelled at iyzico
// One period grows month by month: to = the end of the last paid month; its nights open with the months (6 a year: the 1st, 3rd, 5th … month).
const subKey = (ref) => 'clubSubRef/' + hash(ref), pidOf = (ref) => 'sub-' + hash(ref).slice(0, 20);
export const subPage = async (s, k) => { const r = await s.get('clubSub/' + str(k, 60).replace(/[^A-Za-z0-9_-]/g, '')); return r && !r.done && r.exp > Date.now() ? r : null; };
export const clubMonthlyPage = (r) => { const S = (en, t) => (r.lang === 'tr' ? t : en), tl = (n) => n.toLocaleString('tr-TR') + ' ₺';
  return '<!DOCTYPE html><html lang="' + r.lang + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>' + S('Card', 'Kart') + ' | More Life</title><link rel="stylesheet" href="/css/fonts.css"><link rel="stylesheet" href="/css/site.css"><link rel="stylesheet" href="/css/guest.css"></head><body><div class="g-wrap"><a class="g-logo" href="/"><img src="/img/logo.svg" alt="">more life</a><main class="g-card"><h1 class="g-title">' + (r.kind === 'card' ? S('Your new card', 'Yeni kartın') : S(tl(r.price) + ' a month', 'Ayda ' + tl(r.price))) + '</h1><p style="color:var(--mute)">' +
    (r.kind === 'card' ? S('iyzico takes 1 ₺ to check the card and gives it back.', 'iyzico kartı doğrulamak için 1 ₺ çeker ve iade eder.') : S('Charged today and then every month, ' + TIMES + ' times: ' + tl(r.price * TIMES) + ' in all, VAT included. It ends by itself after that. You can stop it any time on your member page. Credit cards only.', 'Bugün ve sonra her ay, toplam ' + TIMES + ' kez çekilir: KDV dahil ' + tl(r.price * TIMES) + '. Sonra kendiliğinden biter. İstediğin zaman üye sayfandan durdurabilirsin. Yalnızca kredi kartı.')) +
    '</p><div id="iyzipay-checkout-form" class="responsive"></div>' + r.form + '</main></div></body></html>'; };
async function openForm(s, m, x, st) { const k = x.k; await s.set('clubSub/' + k, { ...x, memberId: m.id, session: st.session, form: st.form, at: now(), exp: Date.now() + 30 * 60000 }); return '/pay/monthly?k=' + k; }
async function startSub(s, m, set, { origin, identity, lang }) {
  const price = monthOf(set, m), k = token(24), terms = { at: now(), hash: hash(set.terms) };
  try {
    const plan = await subPlan(s, { name: set.name + ' 12 ay', price, times: TIMES }), st = await subStart({ plan, id: k, person: m, identity, callbackUrl: origin + '/api/public/pay/iyzico-sub?k=' + k, lang });
    await s.set('clubTerms/' + terms.hash, { text: set.terms }); return await openForm(s, m, { k, kind: 'start', price, entries: set.entries.m12, band: bandOf(m), terms, lang }, st);
  } catch (err) { console.error('club monthly', err); return ''; }
}
async function startCard(s, m, { origin, lang }) {
  const k = token(24); try { return await openForm(s, m, { k, kind: 'card', lang }, await subCard({ sub: m.sub.ref, customer: m.sub.customer, callbackUrl: origin + '/api/public/pay/iyzico-sub?k=' + k, lang })); } catch (err) { console.error('club card', err); return ''; }
}
// Cancels at iyzico now, or leaves a note so that the scheduled run keeps trying: nobody is charged after they have gone.
async function stopSub(s, ref) { const k = 'clubSubStop/' + hash(ref); await s.set(k, { ref, at: now() }); try { if (!['CANCELED', 'CANCELLED', 'EXPIRED'].includes((await subState(ref)).status)) await subCancel(ref); await s.del(k); return true; } catch (err) { console.error('club stop', err); return false; } }
// Back from the card form, or the scheduled run when the browser was closed. The form's own words are not used: iyzico is asked.
export async function clubSubBack(s, k0, origin) {
  const k = str(k0, 60).replace(/[^A-Za-z0-9_-]/g, ''), r = k && await s.get('clubSub/' + k); if (!r) return '/member';
  const m0 = await s.get(mKey(r.memberId)), to = '/member?t=' + ((m0 && m0.token) || ''); if (r.done || !m0) return to;
  if (r.kind === 'card') { await s.set('clubSub/' + k, { ...r, form: '', done: now() }); if (subLive(m0)) { await locked(s, m0.id, async () => { const m = await s.get(mKey(m0.id)); if (m.sub) { m.sub.tries = 0; delete m.sub.retryAt; await save(s, m); } }); await subSync(s, m0.id, origin); } return to; }
  const op = await subOpened(r.session).catch(() => ({ sub: '' })); if (!op.sub) return to;
  const extra = await locked(s, m0.id, async () => {
    const m = await s.get(mKey(m0.id)); if (!m || m.erasedAt || (subLive(m) && m.sub.ref !== op.sub)) return true; // gone, or a second form was finished too
    if (!m.sub || m.sub.ref !== op.sub) { m.sub = { ref: op.sub, customer: op.customer, price: r.price, entries: r.entries, band: r.band, terms: r.terms, lang: r.lang, status: 'active', at: now() }; await save(s, m); }
    await s.set(subKey(op.sub), { id: m.id }); return false;
  });
  await s.set('clubSub/' + k, { ...r, form: '', done: now() }); if (extra) await stopSub(s, op.sub); else await subSync(s, m0.id, origin); return to;
}
export async function clubSubNotice(s, ref, origin) { const r = await s.get(subKey(str(ref, 100))); if (r) await subSync(s, r.id, origin); }
// Brings a member in line with what iyzico has really charged. Safe to run at any time and twice at once.
async function subSync(s, mid, origin) {
  const m0 = await s.get(mKey(mid)); if (!m0 || !m0.sub) return; const ref = m0.sub.ref, st = await subState(ref), set = await clubSettings(s), pid = pidOf(ref);
  const r = await locked(s, mid, async () => {
    const m = await s.get(mKey(mid)); if (!m || !m.sub || m.sub.ref !== ref) return null; const sub = m.sub, td = istToday(), was = sub.status, first = !valid(m).length;
    let p = (m.periods || []).find((x) => x.orderId === pid); const fresh = [];
    st.months.forEach((x, i) => {
      if (!x.paid || x.currency !== 'TRY' || (p && p.months.some((y) => y.order === x.order))) return;
      if (!p) { const end = lastDay(m), from = end >= td ? addDays(end, 1) : td; p = { from, to: from, plan: 'm12', orderId: pid, months: [], entries: 0, paid: 0, at: now() }; m.periods = (m.periods || []).concat(p); }
      const y = { order: x.order, n: i + 1, oid: pid + '-' + (i + 1), pay: x.payment, price: x.price, at: now() }; p.months.push(y); fresh.push(y); p.paid = r2(p.paid + x.price);
      const to = addDays(addMonths(p.from, i + 1), -1); if (to > p.to) p.to = to; p.entries = Math.ceil((sub.entries * p.months.length) / TIMES);
    });
    const done = p ? Math.max(0, ...p.months.map((y) => y.n)) : 0, bad = st.months.find((x, i) => i >= done && x.failed);
    sub.checkedAt = now(); sub.error = bad ? bad.error : ''; sub.due = bad ? bad.order : '';
    if (['CANCELED', 'CANCELLED'].includes(st.status)) { if (subLive(m)) sub.status = 'cancelled'; } else if (done >= TIMES || st.status === 'EXPIRED') sub.status = 'done'; else if (subLive(m)) { sub.status = bad ? 'late' : 'active'; if (!bad) { delete sub.lateAt; delete sub.tries; delete sub.retryAt; } else if (!sub.lateAt) sub.lateAt = td; }
    const never = !p && !!bad; if (never) delete m.sub; // the first charge failed: nothing began, they may start again
    if (fresh.length) await seated(s, m, set);
    await save(s, m); return { m, p, fresh, first, sub, never, late: !never && sub.status === 'late' && was !== 'late' };
  }); if (!r) return;
  const { m, p, sub } = r; if (r.never) { await stopSub(s, ref); return; }
  // every charge is an order of its own, for the invoice, the accounts and a refund; one that a stopped run left out is written now
  for (const y of p ? p.months : []) {
    if (await s.get('orders/' + CLUB + '/' + y.oid)) continue;
    const o = { id: y.oid, no: 'ML-' + hash(y.oid).slice(0, 8).toUpperCase(), token: token(24), eventId: CLUB, memberId: m.id, contactId: m.contactId || '', plan: 'm12', month: y.n, entries: 0, band: sub.band, status: 'paid', channel: 'online', provider: 'iyzico', currency: 'TRY',
      category: 'Üyelik', items: [{ typeId: 'club-m12', name: set.name + ' · 12 ay üyelik, ' + y.n + '. ay', qty: 1, unit: y.price, unitNet: y.price, unitPay: y.price, unitDue: 0, unitFee: 0, admits: 1 }], subtotal: y.price, discount: 0, fee: 0, due: 0, total: y.price,
      buyer: { name: m.name, email: m.email, phone: m.phone, city: '', country: '' }, answers: [], lang: sub.lang, tickets: [], refunds: [], terms: sub.terms, createdAt: y.at, paidAt: y.at, expiresAt: y.at, payment: { provider: 'iyzico', ref: y.pay, whole: true, items: [], at: y.at } };
    await s.set(oKey(o), o); await s.set('orderTok/' + o.token, { eventId: CLUB, id: o.id }); await invoiceQueue(s, await clubEvent(s), o);
    const { pushClub } = await import('./push.mjs'); pushClub((y.n === 1 ? 'Yeni aylık üyelik' : 'Aylık ödeme alındı') + ' · ' + set.name, m.name + ' · ' + y.n + ' / ' + TIMES + ' · ' + y.price.toLocaleString('tr-TR') + ' ₺');
    if (y.n === 1) { const { tixSettings } = await import('./tickets.mjs'), { invSettings } = await import('./invoices.mjs'), tx = await s.get('clubTerms/' + sub.terms.hash);
      await sendClub('welcome', m, { origin, name: set.name, set, cities: CITIES, until: p.to, first: r.first, paper: { o, terms: tx ? tx.text : '', seller: (await tixSettings(s)).seller, vat: orderVat(o, await invSettings(s)), acceptedAt: o.terms.at, from: p.from, to: addDays(addMonths(p.from, TIMES), -1) } }); }
  }
  if (r.late) { await sendClub('cardfail', m, { origin, name: set.name, until: addDays(lastDay(m), LATE_DAYS) }); const { pushClub } = await import('./push.mjs'); pushClub('Aylık ödeme alınamadı', m.name + (sub.error ? ' · ' + sub.error : '')); }
}
// The member or HQ stops it: no more charges, the paid month stays.
async function subEnd(s, mid, origin, { mail = true } = {}) {
  const m0 = await s.get(mKey(mid)); if (!m0 || !subLive(m0)) return false; if (!(await stopSub(s, m0.sub.ref))) { await s.del('clubSubStop/' + hash(m0.sub.ref)); return false; }
  const m = await locked(s, mid, async () => { const x = await s.get(mKey(mid)); x.sub.status = 'cancelled'; x.sub.endedAt = now(); await save(s, x); return x; });
  if (mail) await sendClub('subend', m, { origin, name: (await clubSettings(s)).name, until: lastDay(m) }); return true;
}
async function subRun(s, origin) {
  const out = { synced: 0, retried: 0, ended: 0 }, H = 36e5;
  for (const k of await s.list('clubSubStop/')) { const x = await s.get(k); if (x) await stopSub(s, x.ref); }
  for (const k of await s.list('clubSub/')) { const r = await s.get(k); if (!r || r.exp + 24 * H < Date.now()) { await s.del(k); continue; } if (!r.done && Date.parse(r.at) + 3 * 60000 < Date.now()) await clubSubBack(s, k.split('/')[1], origin).catch((e) => console.error('club form', e)); }
  for (const m of (await all('clubMember/')).filter(subLive)) {
    try {
      const td = istToday(), due = m.sub.status === 'late' || lastDay(m) <= td; if (m.sub.checkedAt && Date.now() - Date.parse(m.sub.checkedAt) < (due ? 1 : 24) * H) continue;
      await subSync(s, m.id, origin); out.synced += 1; const x = await s.get(mKey(m.id)); if (!x.sub || x.sub.status !== 'late') continue;
      if (dayDiff(x.sub.lateAt, td) >= GIVEUP_DAYS) { if (await subEnd(s, x.id, origin)) out.ended += 1; continue; }
      if (x.sub.due && (x.sub.tries || 0) < RETRIES && dayDiff(x.sub.retryAt || x.sub.lateAt, td) >= (x.sub.tries === 0 ? 0 : RETRY_DAYS)) {
        await locked(s, x.id, async () => { const c = await s.get(mKey(x.id)); c.sub.tries = (c.sub.tries || 0) + 1; c.sub.retryAt = td; await save(s, c); }); await subRetry(x.sub.due).catch((e) => console.error('club retry', e.message)); await subSync(s, x.id, origin); out.retried += 1;
      }
    } catch (err) { console.error('club sub', m.id, err); }
  }
  return out;
}
// Scheduled run: unpaid payments are asked about once more and closed; members hear before their time runs out.
export async function clubRun(s, origin) {
  const out = { paid: 0, closed: 0, reminded: 0 };
  for (const k of await s.list('clubPending/')) {
    const o = await s.get('orders/' + CLUB + '/' + k.split('/')[1]); if (!o || o.status !== 'pending') { await s.del(k); continue; }
    const p = provider(o.provider), res = !p.error && p.check && o.payment && o.payment.session ? await p.check(o).catch(() => null) : null;
    if (res && (res.paid || !res.unknown)) { await clubSettle(s, o, res, origin); if (res.paid) { out.paid += 1; continue; } }
    if ((res && res.review) || (o.payment && o.payment.review) || Date.parse(o.expiresAt) + GRACE_MIN * 60000 > Date.now()) continue;
    const cur = await s.get(oKey(o)); if (cur && cur.status === 'pending') { cur.status = 'expired'; await s.set(oKey(cur), cur); out.closed += 1; } await s.del(k);
  }
  out.monthly = await subRun(s, origin);
  await nearSweep(s); const set = await clubSettings(s); if (!set.enabled) return out;
  out.desk = await deskRun(s, set, origin); out.nights = await nightRun(s, set, origin); out.news = await newsRun(s, set, origin);
  for (const m of await all('clubMember/')) {
    if (subLive(m) || stateOf(m) !== 'active' || m.reminded === lastDay(m) || dayDiff(istToday(), lastDay(m)) > REMIND_DAYS) continue;
    const x = await sendClub('ending', m, { origin, name: set.name, until: lastDay(m) }); if (x.status !== 'sent') continue;
    await locked(s, m.id, async () => { const c = await s.get(mKey(m.id)); if (c) { c.reminded = lastDay(c); await save(s, c); } }); out.reminded += 1;
  }
  return out;
}

/* ---------- entries ---------- */
// What HQ said about a night for members. Nothing said yet: a night published to everybody shows by itself (announced, with its
// tickets, no member places); a private one never does until HQ opens it.
export const evCfg = async (s, eid, e0) => { const x = await s.get('clubEvent/' + eid), d = { on: false, quota: 0, note: '', area: '', guests: true, perk: '', program: '' }; if (x) return { ...d, ...x }; const e = e0 || await s.get('events/' + eid); return { ...d, on: !!e && isListed(e) && (await clubSettings(s)).auto !== false, auto: true }; };
export const rsvpOf = (s, x) => s.get('rsvps/' + x.eventId + '/' + x.rsvpId);
// The entries that count: a place given back (by the guest or by HQ) is the member's again.
export const usedOf = async (s, m) => (await pool(m.entries || [], 8, async (x) => { const r = await rsvpOf(s, x); return r && r.status === 'approved' ? { ...x, r } : null; })).filter(Boolean);
// A night can also be held with a bought ticket: the valid ones in the member's own e-mail. The nights they were seen in are
// kept on the member (tix), so a night long past is found without reading every ticket there is.
const tixIn = async (m, eid) => (m.email ? (await all('tickets/' + eid + '/')).filter((t) => t.status === 'valid' && !t.addon && normEmail(t.email || '') === m.email) : []);
const asPlace = (ts) => { const t = ts.find((x) => x.checkedInAt) || ts[0]; return t ? { status: 'approved', checkedInAt: t.checkedInAt || '', passToken: t.token, ticket: true } : null; };
export async function placeOf(s, m, eid) { const y = ownOf(await usedOf(s, m), eid), t = (y && y.r.checkedInAt && y.r) || asPlace(await tixIn(m, eid)) || (y ? y.r : null); if (t && t.checkedInAt) return t; const l = await listedAt(s, m, eid); return l && (!t || l.checkedInAt) ? l : t; }
// Or as somebody at a table (their own, or one they joined): the guest list holds them by their e-mail.
export async function listedAt(s, m, eid) { const k = m.email && await s.get('rsvpEmail/' + eid + '/' + hash(m.email)), r = k && await s.get('rsvps/' + eid + '/' + k.id); return r && r.tbl && r.status === 'approved' && r.passToken ? { ...r, ticket: true } : null; }
export async function noteTix(s, m, eids) { const add = eids.filter((x) => !(m.tix || []).includes(x)); if (!add.length) return; m.tix = (m.tix || []).concat(add).slice(-200); await locked(s, m.id, async () => { const c = await s.get(mKey(m.id)); if (c) { c.tix = [...new Set((c.tix || []).concat(add))].slice(-200); await save(s, c); } }); }
// Every night the member was let in to, by either way: [{ eventId, day, r }]
export async function nightsOf(s, m) { const out = (await usedOf(s, m)).filter((x) => !x.guest && x.r.checkedInAt), has = new Set(out.map((x) => x.eventId)); for (const k of m.tix || []) if (!has.has(k)) { const a0 = asPlace(await tixIn(m, k)), r = a0 && a0.checkedInAt ? a0 : await listedAt(s, m, k); if (r && r.checkedInAt) out.push({ eventId: k, day: '', r }); } return out; }
export const ownOf = (used, eid) => used.find((x) => x.eventId === eid && !x.guest);
const guestOf = (used, eid) => used.find((x) => x.eventId === eid && x.guest); // a member's own place, and the one their guest took
const leftIn = (m, p, used) => Math.max(0, p.entries - used.filter((x) => x.orderId === p.orderId).length);
async function slotLive(s, eid, n) { const x = await s.get('clubSlot/' + eid + '/' + n); if (!x) return false; if (Date.now() - x.at < 60000) return true; const r = await s.get('rsvps/' + eid + '/' + x.rsvpId); return !!r && r.status === 'approved' && r.via === 'club'; }
async function quotaLeft(s, eid, quota) { const ks = await s.list('clubSlot/' + eid + '/'), on = await pool(ks, 8, (k) => slotLive(s, eid, k.split('/')[2])); return Math.max(0, quota - on.filter(Boolean).length); }
async function takeSlot(s, eid, quota, rid) {
  for (let n = 1; n <= quota; n++) { const k = 'clubSlot/' + eid + '/' + n; if (await s.create(k, { rsvpId: rid, at: Date.now() })) return k; if (!(await slotLive(s, eid, n))) { await s.del(k); if (await s.create(k, { rsvpId: rid, at: Date.now() })) return k; } }
  return '';
}
const started = (e) => !!e.date && Date.now() >= Date.parse(e.date + 'T' + (/^\d\d:\d\d$/.test(e.doors || e.time || '') ? e.doors || e.time : '23:59') + ':00+03:00');
const tonight = (e) => { const n = dayDiff(e.date, istToday()); return n === 0 || (n === 1 && new Date(Date.now() + 3 * 36e5).getUTCHours() < 12) || (n > 0 && !!e.endDate && istToday() <= e.endDate); }; // the small hours belong to the day before
async function reserve(s, mid, eid, origin, say, atDoor) { // atDoor: their card was read at the entrance, so a night that has begun is still open
  const err = (st, en, tr) => ({ error: fail(st, say(en, tr)) });
  return locked(s, mid, async () => {
    const m = await s.get(mKey(mid)), e0 = await s.get('events/' + eid), e = e0 && live(e0), cfg = await evCfg(s, eid);
    if (!m || stateOf(m) !== 'active') return err(403, 'Your membership is not active.', 'Üyeliğin şu an aktif değil.');
    if (!e || !cfg.on || !(cfg.quota > 0) || !e.date || e.eventStatus === 'cancelled') return err(404, 'This night is not open to members.', 'Bu gece üyelere açık değil.');
    if (atDoor ? !tonight(e) : started(e)) return err(409, 'This night has already started.', atDoor ? 'Bu gece bugün değil.' : 'Bu gece başladı.');
    const p = periodOn(m, e.date), used = await usedOf(s, m);
    if (ownOf(used, eid)) return err(409, 'You already have a place for this night.', 'Bu gece için yerin zaten var.');
    if (!p) return err(409, 'Your membership ends before this night. Extend it to reserve.', 'Üyeliğin bu geceden önce bitiyor. Ayırmak için üyeliğini uzat.');
    if (!leftIn(m, p, used)) return err(409, 'You have used all the entries included in this period.', 'Bu dönemin dahil girişlerini kullandın.');
    return seat(s, m, p, e0, e, cfg, m, origin, err);
  });
}
// Gives one person a place out of the member places of a night and writes it on the member's period. Runs inside the member's lock.
async function seat(s, m, p, e0, e, cfg, who, origin, err, guest) {
  const eid = e0.id, lim = ageLimitOf(e, true); if (ageOn(who.birthDate, e.date) < lim) return err(403, 'This event is for guests aged ' + lim + ' and over.', 'Bu etkinlik ' + lim + ' yaş ve üzeri için.');
  // a request this person already made for the night becomes this entry; a guest list decision is never overturned
  const ek = 'rsvpEmail/' + eid + '/' + hash(who.email), had = await s.get(ek), old = had && await s.get('rsvps/' + eid + '/' + had.id);
  if (old && old.status === 'approved') return err(409, 'You are already on the guest list for this night.', 'Bu gecenin listesinde zaten varsın.');
  if (old && old.status === 'rejected') return err(409, 'Please write to us about this night.', 'Bu gece için lütfen bize yaz.');
  if (e0.capacity) { const { expectedAt } = await import('./venue.mjs'), c = await expectedAt(e0); if (c.expected + 1 > e0.capacity) return err(409, 'This night is full.', 'Bu gece doldu.'); }
  const rid = old ? old.id : id(), slot = await takeSlot(s, eid, cfg.quota, rid);
  if (!slot) return err(409, 'The member places for this night are taken.', 'Bu gecenin üye yerleri doldu.');
  if (!old && !(await s.create(ek, { id: rid }))) await s.set(ek, { id: rid });
  const r = { ...(old || { id: rid, eventId: eid, note: '', createdAt: now(), passToken: '', checkedInAt: '', scanCount: 0, showName: false, referredBy: '', utm: {}, notice: NOTICE_VERSION, marketing: false }), name: who.name, firstName: who.firstName, lastName: who.lastName, email: who.email, phone: who.phone, birthDate: who.birthDate, gender: who.gender, contactId: who.contactId || '', guests: 1, via: 'club', ...(guest ? { note: 'Kulüp misafiri: ' + m.name + ' (№ ' + m.no + ')' } : {}) };
  delete r.mail; delete r.wa; delete r.cancelledBy;
  m.entries = (m.entries || []).filter((x) => x.rsvpId !== rid).concat({ eventId: eid, rsvpId: rid, orderId: p.orderId, day: e.date, at: now(), ...(guest ? { guest } : {}) }); await save(s, m);
  const { approve } = await import('./guestflow.mjs'); await approve(s, e0, r, origin);
  return { ok: true, pass: '/pass?t=' + r.passToken };
}
/* ---------- one guest a night ---------- */
// The member shares a link; it holds nothing until the guest registers. Then the guest has a pass of their own and it costs
// the member one of their nights. A place given back returns the night.
const gKey = (t) => 'clubGuest/' + str(t, 60).replace(/[^A-Za-z0-9_-]/g, '');
async function guestAt(s, t) { // → { g, m, e0, e, cfg, open }
  const g = t && await s.get(gKey(t)), m = g && await s.get(mKey(g.by)), e0 = g && await s.get('events/' + g.eventId), e = e0 && live(e0); if (!m || !e || (m.guestLinks || {})[g.eventId] !== g.token) return null;
  const cfg = await evCfg(s, e0.id, e0), used = await usedOf(s, m), p = periodOn(m, e.date), taken = !!guestOf(used, e0.id);
  return { g, m, e0, e, cfg, used, p, taken, open: stateOf(m) === 'active' && cfg.on && cfg.guests && cfg.quota > 0 && !taken && !!ownOf(used, e0.id) && !!p && leftIn(m, p, used) > 0 && !started(e) && e.eventStatus !== 'cancelled' && (await quotaLeft(s, e0.id, cfg.quota)) > 0 };
}
async function guestJoin(s, t, b, L, origin, say) {
  const err = (st, en, tr) => ({ error: fail(st, say(en, tr)) }), at = await guestAt(s, t); if (!at) return err(404, 'This link is not valid.', 'Bu link geçerli değil.');
  const who = personIn(b, { L }); if (who.error) return { error: fail(400, who.error) }; if (b.consent !== true) return err(400, 'Please confirm that you have read the privacy notice.', 'Lütfen aydınlatma metnini okuduğunu onayla.');
  return locked(s, at.m.id, async () => {
    const x = await guestAt(s, t); if (!x || !x.open) return err(409, 'This invitation is no longer open.', 'Bu davet artık açık değil.');
    if (who.p.email === x.m.email) return err(400, 'This invitation is for your guest, with their own email.', 'Bu davet misafirin için. Kendi e-postasıyla kaydolmalı.');
    const r = await seat(s, x.m, x.p, x.e0, x.e, x.cfg, who.p, origin, err, t); if (r.error) return r;
    const y = guestOf(await usedOf(s, await s.get(mKey(x.m.id))), x.e0.id); if (y) { y.r.contactId = await upsertContactFromRsvp(s, y.r); await s.set('rsvps/' + x.e0.id + '/' + y.r.id, y.r); }
    const { pushClub } = await import('./push.mjs'); pushClub('Üye misafiri · ' + x.e.title, who.p.name + ' · davet eden: ' + x.m.name); return r;
  });
}
// Who is coming: only members who chose to be seen, and only to members who are seen themselves. Everyone gets the number.
async function comingTo(s, me, eids, tix = {}) { // tix: the night's ticket holders by e-mail
  const out = Object.fromEntries(eids.map((x) => [x, { n: 0, hidden: 0, people: [] }]));
  await pool((await all('clubMember/')).filter((x) => !x.erasedAt && stateOf(x) === 'active'), 24, async (x) => {
    const held = new Set(eids.filter((k) => x.email && tix[k] && tix[k].has(x.email))); await Promise.all((x.entries || []).filter((z) => !z.guest && out[z.eventId]).map(async (y) => { const r = await rsvpOf(s, y); if (r && r.status === 'approved') held.add(y.eventId); }));
    for (const eventId of held) {
      const y = { eventId }, o = out[eventId]; o.n += 1;
      if (x.id === me.id) o.people.unshift({ me: true, name: x.firstName || x.name, photo: x.photo ? '/api/public/image/' + x.photo : '' });
      else if (x.seen && me.seen && !apart(me, x)) o.people.push({ k: hiTag(y.eventId, x.id), name: (x.firstName || x.name.split(' ')[0]) + (x.lastName ? ' ' + x.lastName[0].toLocaleUpperCase('tr') + '.' : ''), photo: x.photo ? '/api/public/image/' + x.photo : '', line: (x.about || {}).line || '' }); else o.hidden += 1;
    }
  });
  for (const k of eids) out[k].people = out[k].people.sort((a, b) => !!b.me - !!a.me || !!b.photo - !!a.photo || a.name.localeCompare(b.name, 'tr')).slice(0, 60); // oneself, then the faces
  return out;
}
// The member card at the door of an event: opens the place the member reserved for that night. → { r } or { out }
// A member who reserved is let in. One who did not (Ofir, 31 December 2026) is given a place there and then, out of their
// included nights and the member places; when that cannot be, the screen says why. look: only find them, spend nothing.
export async function clubDoor(s, ref, eventId, look) {
  const m = await s.get(mKey(ref.club)), no = (message) => ({ out: { result: 'not-approved', message } });
  if (!m) return { out: { result: 'invalid', message: 'Geçersiz kart.' } };
  const who = m.name + ' (№ ' + m.no + ')';
  if (stateOf(m) === 'paused') return no('Üye kartı: ' + who + '. Üyelik dondurulmuş.');
  if (stateOf(m) !== 'active') return no('Üye kartı: ' + who + '. Üyelik süresi dolmuş.');
  if (!eventId) return no('Üye kartı geçerli: ' + who + '. Giriş için önce etkinliği seçin.');
  const x = ownOf(await usedOf(s, m), eventId);
  if (x) return { r: x.r };
  const but = (t) => no('Üye kartı geçerli: ' + who + '. ' + t); if (look) return but('Bu gece için yeri yok.');
  // a ticket or a table is already paid for: no included night is spent on top of it
  if ((await tixIn(m, eventId)).length) return but('Bu gece için bileti var, biletini okutun.');
  if (await listedAt(s, m, eventId)) return but('Bir masanın listesinde, masa kartını okutun.');
  const { SITE_URL } = await import('./model.mjs'), z = await reserve(s, m.id, eventId, SITE_URL(), (en, tr) => tr, true);
  if (z.error) { const again = await s.get(mKey(m.id)), y = ownOf(await usedOf(s, again), eventId); return y ? { r: y.r } : but((await z.error.json()).error); } // read twice at the same moment
  const c = await s.get(mKey(m.id)), used = await usedOf(s, c), p = used.length && (c.periods || []).find((q) => q.orderId === ownOf(used, eventId).orderId);
  return { r: ownOf(used, eventId).r, note: onLife(c) ? 'Üye hakkıyla girdi.' : 'Dahil gecelerinden 1 düştü, ' + leftIn(c, p, used) + ' kaldı.' };
}

/* ---------- the guest's side: /club and /member ---------- */
const https = (v) => { try { return new URL(String(v || '')).protocol === 'https:' ? String(v) : ''; } catch { return ''; } };
// "23:00 Name" on each line → the evening in steps
const programOf = (x) => String(x || '').split('\n').map((l) => /^\s*(\d{1,2}[:.]\d{2})\s*[-–]?\s*(.+)$/.exec(l)).filter(Boolean).map((g) => ({ at: g[1].replace('.', ':').padStart(5, '0'), what: g[2].trim() })).slice(0, 12);
async function memberView(s, m, set) {
  const st = stateOf(m), td = istToday(), [used, blk, allEvs] = await Promise.all([usedOf(s, m), payBlock(s, set), st === 'active' ? all('events/').then((l) => (m.preview ? l.filter((e) => e.mirror) : l)) : []]), cur = periodOn(m, td), end = lastDay(m);
  const canPay = !subLive(m) && (['approved', 'ended'].includes(st) || (st === 'active' && dayDiff(td, end) <= RENEW_DAYS));
  const events = [], tixAt = {}, noted = [];
  if (st === 'active') {
    const { saleBrief } = await import('./tickets.mjs');
    const evs = allEvs.map((e0) => ({ e0, e: live(e0) })).filter((x) => x.e && x.e.date && endsAt(x.e) > Date.now() && x.e.eventStatus !== 'cancelled').sort((a, b) => a.e.date.localeCompare(b.e.date));
    // the nights are looked up side by side: one after another, a full season takes seconds
    events.push(...(await pool(evs, 12, async ({ e0, e }) => {
      const [cfg, tks, seated] = await Promise.all([evCfg(s, e0.id, e0), all('tickets/' + e0.id + '/'), all('rsvps/' + e0.id + '/').then((l) => l.filter((x) => x.tbl && x.status === 'approved' && x.email && x.passToken))]), own0 = seated.find((x) => normEmail(x.email) === m.email), lst = own0 ? { ...own0, ticket: true } : null, sold = tks.filter((x) => x.status === 'valid' && x.email), tk = sold.filter((x) => normEmail(x.email) === m.email).sort((p, q) => p.createdAt.localeCompare(q.createdAt) || (p.seq || 0) - (q.seq || 0)); if (!cfg.on && !tk.length && !lst) return null; if (tk.length || lst) noted.push(e0.id); tixAt[e0.id] = new Set(sold.filter((x) => !x.addon).concat(seated).map((x) => normEmail(x.email)));
      const at0 = asPlace(tk.filter((x) => !x.addon)), at = (at0 && at0.checkedInAt) || !lst ? at0 : lst.checkedInAt || !at0 ? lst : at0, mine = ownOf(used, e0.id), gst = guestOf(used, e0.id), pub = isListed(e0), [free, sale] = await Promise.all([cfg.quota > 0 ? quotaLeft(s, e0.id, cfg.quota) : 0, pub && !started(e) ? (e0.mirror ? e0.mirror.sale : saleBrief(s, e0)) : null]), p = periodOn(m, e.date), shown = mine || at ? e : noVenue(e);
      const why = mine || !(cfg.quota > 0) ? '' : started(e) ? 'started' : !p ? 'ends' : !leftIn(m, p, used) ? 'used' : !free ? 'full' : '';
      return { id: e0.id, title: e.title, date: e.date, time: e.time || '', venue: shown.venue || '', city: shown.city || '', image: e.imageId ? '/api/public/image/' + e.imageId : '', note: cfg.note, about: str(e.description, 2500), support: e.support || '', end: e.endTime || '', age: ageLimitOf(e, true) || 0, listen: https(e.listenUrl), free, perk: cfg.perk, guests: cfg.guests, program: programOf(cfg.program),
        guest: mine && cfg.guests && cfg.quota > 0 && !started(e) ? { name: gst ? gst.r.name : '', in: !!(gst && gst.r.checkedInAt), url: !gst && (m.guestLinks || {})[e0.id] ? '/guest?g=' + m.guestLinks[e0.id] : '', can: !!gst || (!!p && leftIn(m, p, used) > 0 && free > 0) } : null, doors: e.doors || '', dress: e.dressCode || '', artist: e.artist || '', now: Date.now() >= opensAt(e) - 36e5, members: !pub, entry: cfg.quota > 0, why, url: e0.mirror ? e0.mirror.url : pub ? '/events/' + e.slug : '',
        sale, tix: await pool(tk, 4, async (x) => { const o = await s.get('orders/' + e0.id + '/' + x.orderId); const bought = !!(o && o.buyer && normEmail(o.buyer.email || '') === m.email); return { id: x.id, move: await canMove(s, e0, e, x, bought), type: x.typeName, name: x.name, table: x.table || '', addon: !!x.addon, in: !!x.checkedInAt, url: '/pass?t=' + x.token, order: bought ? '/order?t=' + o.token : '' }; }),
        pass: mine ? '/pass?t=' + mine.r.passToken : at ? '/pass?t=' + at.passToken : '', in: !!((mine && mine.r.checkedInAt) || (at && at.checkedInAt)), canCancel: !!mine && !mine.r.checkedInAt && !started(e), area: cfg.area || venueArea(shown.venue) };
    })).filter(Boolean));
  }
  const [who, letter, unread, plan] = await Promise.all([events.length ? comingTo(s, m, events.map((x) => x.id), tixAt) : {}, st === 'active' ? newsBrief(s, m) : null, st === 'active' && set.desk.on ? deskUnread(s, m.id) : false, st === 'active' && set.desk.on ? planOf(m.id) : [], noteTix(s, m, noted)]); for (const x of events) x.coming = who[x.id];
  const archive = st === 'active' ? allEvs.filter((e0) => isListed(e0) && live(e0).date && endsAt(live(e0)) <= Date.now() && live(e0).eventStatus !== 'cancelled').map((e0) => live(e0)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12).map((e) => ({ title: e.title, date: e.date, image: e.imageId ? '/api/public/image/' + e.imageId : '' })) : [];
  // the nights they came to, for their profile
  const past = []; for (const x of await nightsOf(s, m)) { const e0 = allEvs.find((y) => y.id === x.eventId) || await s.get('events/' + x.eventId), e = e0 && (live(e0) || e0); if (e) past.push({ id: x.eventId, over: !!e.date && endsAt(e) <= Date.now(), title: e.title, venue: e.venue || '', date: e.date || x.day, image: e.imageId ? '/api/public/image/' + e.imageId : '' }); }
  past.sort((a, b) => b.date.localeCompare(a.date));
  // tickets of nights that are over: the order page still has the invoice
  const oldTix = (await pool(m.tix || [], 8, async (k) => { const e0 = allEvs.find((y) => y.id === k), e = e0 && (live(e0) || e0); if (!e || !e.date || endsAt(e) > Date.now()) return null; const ts = await tixIn(m, k); if (!ts.length) return null; const o = await s.get('orders/' + k + '/' + ts[0].orderId); return { title: e.title, date: e.date, n: ts.length, order: o && o.buyer && normEmail(o.buyer.email || '') === m.email ? '/order?t=' + o.token : '' }; })).filter(Boolean).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);
  const paid = [];
  for (const p of (m.periods || []).slice().reverse()) { for (const y of (p.months || []).slice().reverse()) { const o = await s.get('orders/' + CLUB + '/' + y.oid); if (o) paid.push({ from: addMonths(p.from, y.n - 1), to: addDays(addMonths(p.from, y.n), -1), plan: p.plan, total: o.total, refunded: o.status === 'refunded', no: o.no, invoices: await invoiceLinks(s, o) }); }
    const o = await s.get('orders/' + CLUB + '/' + p.orderId); if (o) paid.push({ from: p.from, to: p.to, plan: p.plan, total: o.total, refunded: !!p.refunded, no: o.no, invoices: await invoiceLinks(s, o) }); }
  const inv = m.friend && await s.get('clubInv/' + m.friend);
  return { club: set.name, state: st, name: m.name, first: m.firstName || m.name.split(' ')[0], no: m.no || 0, founding: !!m.founding, life: onLife(m), band: bandOf(m), since: valid(m).length ? valid(m)[0].from : '', until: end, card: st === 'active' ? m.card : '', lang: m.lang || 'en',
    entries: cur ? { left: leftIn(m, cur, used), total: cur.entries, to: cur.to } : null, events, archive, past, oldTix, paid, photo: m.photo ? '/api/public/image/' + m.photo : '', me: { firstName: m.firstName || '', lastName: m.lastName || '', email: m.email || '' }, about: m.about || {}, seen: !!m.seen, blocked: (m.blocked || []).length, news: letter,
    desk: st === 'active' && set.desk.on ? { name: set.desk.name, unread, saved: m.saved || [], plan } : null,
    offer: canPay ? { ready: !blk.why, test: !blk.why && blk.p.name === 'test', idNo: !blk.why && blk.p.name === 'iyzico', plans: Object.keys(PLANS).map((k) => ({ id: k, months: PLANS[k], price: priceOf(set, m, k), entries: set.entries[k] })), monthly: !blk.why && set.monthly && blk.p.name === 'iyzico' ? { price: monthOf(set, m), times: TIMES, total: monthOf(set, m) * TIMES, entries: set.entries.m12 } : null, terms: set.terms, seller: blk.t ? blk.t.seller : '' } : null,
    sub: subLive(m) ? { price: m.sub.price, paid: ((perOf(m, pidOf(m.sub.ref)) || {}).months || []).length, times: TIMES, next: end ? addDays(end, 1) : '', late: m.sub.status === 'late', holdsUntil: m.sub.status === 'late' && end ? addDays(end, LATE_DAYS) : '' } : null,
    friend: m.founding && st === 'active' ? { url: m.friend ? '/club?i=' + m.friend : '', used: !!(inv && inv.memberId) } : null };
}
// The form of /club#apply (site/js/club-apply.js). Only HQ reads the answers; the same keys are named in src/hq/38b-kulup.js.
function answersIn(x) {
  const b = x && typeof x === 'object' ? x : {}, out = {};
  for (const [k, n] of [['work', 160], ['company', 160], ['city', 100], ['field', 120], ['likes', 300], ['member', 160]]) out[k] = str(b[k], n);
  out.reason = ['concierge', 'events', 'both'].includes(b.reason) ? b.reason : ''; out.ig = igOf(b.ig); out.link = linkOf(b.link);
  return out;
}
// a web address the team may open from HQ: http(s) with a real host, or nothing
function linkOf(v) { const t = str(v, 200); if (!t || /\s/.test(t)) return ''; try { const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) ? t : 'https://' + t); return /^https?:$/.test(u.protocol) && u.hostname.includes('.') && !u.username ? u.href : ''; } catch { return ''; } }
const igOf = (v) => str(v, 80).replace(/^.*instagram\.com\//i, '').replace(/^@/, '').replace(/[/?].*$/, '').replace(/[^A-Za-z0-9._]/g, '').slice(0, 30);
async function reviewOpen(s, set, was, code) { // makes the reviewers' account, or makes it anew
  const got = was.memberId && await s.get(mKey(was.memberId)), old = got && !got.erasedAt ? got : null, email = 'app-review@morelife.events';
  const x = { ...(old || { id: id(), entries: [], at: now() }), name: 'App Review', firstName: 'App', lastName: 'Review', email, phone: '', birthDate: '1990-01-01', gender: 'female', status: 'approved', review: true, seen: false, news: false, lang: 'en', why: '', answers: null, token: token(24), card: '', no: 999, founding: false, periods: [], contactId: '', updatedAt: now() };
  if (!old && !(await s.create('clubEmail/' + hash(email), { id: x.id }))) return { err: email + ' zaten üyeler listesinde.' };
  await s.set(mKey(x.id), x); await s.set('clubTok/' + x.token, { id: x.id });
  const g = await locked(s, x.id, async () => give(s, await s.get(mKey(x.id)), 'life', set)); if (g.err) return g;
  const r = { on: true, email, code: code || String(crypto.randomInt(0, 1000000)).padStart(6, '0'), memberId: x.id, at: now() }; await s.set('clubReview', r); return r;
}
export async function clubPublic(req, s, parts, url, h) { // h: { limited, ip }
  const m = req.method, set = await clubSettings(s), what = parts[1] || '';
  if (what === 'demo' && m === 'GET') { // a sample member, on a pull request's preview and nowhere else
    if (deployCtx() !== 'deploy-preview') return fail(404, 'Not found'); if (await h.limited('clubdemo/' + hash(h.ip), 30, 3600)) return fail(429, 'Too many requests.');
    const { clubDemo } = await import('./club-demo.mjs'); return new Response(null, { status: 303, headers: { location: await clubDemo(s, set), 'cache-control': 'no-store' } });
  }
  if (what === 'art' && m === 'GET') { // the engraving at the top of the club's two letters: by number for a member, by shape alone for an accepted applicant
    const no = int(url.searchParams.get('n'), 0, 99999), png = letterArt(no || int(url.searchParams.get('s'), 0, 692), lookOf({ founding: !!no && url.searchParams.get('f') === '1' }), !!no);
    return new Response(png, { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=31536000, immutable', 'x-robots-tag': 'noindex' } });
  }
  if (what === 'info' && m === 'GET') {
    const i = str(url.searchParams.get('i'), 60).replace(/[^A-Za-z0-9_-]/g, ''), inv = i && await s.get('clubInv/' + i);
    if (inv && !inv.openedAt) { inv.openedAt = now(); await s.set('clubInv/' + i, inv); }
    return json({ name: set.name, on: set.enabled, can: set.enabled && (set.open || !!(inv && !inv.memberId)), usedInvite: !!(inv && inv.memberId), first: inv && !inv.memberId ? inv.name.split(' ')[0] : '', prices: set.prices, monthly: set.monthly ? { u25: Math.ceil(set.prices.u25.m12 / TIMES), std: Math.ceil(set.prices.std.m12 / TIMES) } : null, entries: set.entries, founding: set.founding, age: AGE, desk: set.desk.on ? set.desk.name : '', cities: CITIES, next: nextCity(), soon: PLAN.filter((x) => !CITIES.some((y) => y[0] === x[1])).map((x) => ({ en: x[1], tr: x[2] })) });
  }
  // the member page installed on a phone opens as that member's own app
  if (what === 'manifest' && m === 'GET') {
    const x = await memberByToken(s, url.searchParams.get('t')); if (!x) return fail(404, 'Not found');
    return new Response(JSON.stringify({ id: '/member', name: set.name, short_name: 'More Life', start_url: '/member?t=' + x.token, scope: '/', display: 'standalone', orientation: 'portrait', background_color: '#0E0B0A', theme_color: '#0E0B0A', icons: [192, 512].map((n) => ({ src: '/img/icon-' + n + '.png', sizes: n + 'x' + n, type: 'image/png', purpose: 'any' })) }), { headers: { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
  }
  if (what === 'me' && m === 'GET') {
    const x = await memberByToken(s, url.searchParams.get('t')); if (!x || !set.enabled) return fail(404, 'This link is not valid.');
    let last = null; const oid = str(url.searchParams.get('o'), 40).replace(/[^A-Za-z0-9_-]/g, '');
    if (oid) { // just back from the payment page
      let o = await s.get('orders/' + CLUB + '/' + oid);
      if (o && o.memberId === x.id) {
        if (o.status === 'pending' && o.payment && o.payment.session) { const p = provider(o.provider), res = !p.error && p.check ? await p.check(o).catch(() => null) : null; if (res && res.paid) { await clubSettle(s, o, res, url.origin); o = await s.get(oKey(o)); } }
        last = { status: o.status === 'pending' && o.payment && o.payment.review ? 'review' : o.status, failed: o.status !== 'paid' && !!(o.payment && o.payment.lastError) };
      }
    }
    const v = await memberView(s, (await s.get(mKey(x.id))) || x, set); return json({ ...v, wallet: !!v.card && await walletReady(s), last });
  }
  if (what === 'wallet' && m === 'GET') { // the card as a file for Apple Wallet
    const x = await memberByToken(s, url.searchParams.get('t')); if (!x || !set.enabled || !x.card || stateOf(x) !== 'active') return fail(404, 'Not found');
    if (await h.limited('clubwallet/' + hash(x.id), 20, 3600)) return fail(429, 'Too many requests.');
    return walletCard(s, { no: x.no, name: x.name, card: x.card, founding: !!x.founding, of: set.founding, life: onLife(x), since: valid(x)[0].from }, { club: set.name, origin: url.origin, tr: url.searchParams.get('lang') === 'tr' });
  }
  // the guide and the member's own desk; both are for active members
  if ((what === 'guide' || what === 'desk' || what === 'place') && m === 'GET') {
    const x = await memberByToken(s, url.searchParams.get('t')); if (!x || !set.enabled || !set.desk.on || stateOf(x) !== 'active') return fail(404, 'Not found');
    if (what === 'place') { const { placeInfo } = await import('./clubgoogle.mjs'); return placeInfo(s, x, (await places(s)).find((p) => p.id === url.searchParams.get('id')), url.searchParams.get('lang'), h); }
    return json(what === 'guide' ? await guideView(s, x) : await deskView(s, x, set, url.searchParams.get('read') === '1'));
  }
  if (what === 'guest' && m === 'GET') { // what the guest sees before registering; the venue as the public page would show it
    const x = set.enabled ? await guestAt(s, url.searchParams.get('g')) : null; if (!x) return fail(404, 'This link is not valid.'); const v = isListed(x.e0) ? x.e : noVenue(x.e);
    return json({ by: x.m.firstName || x.m.name.split(' ')[0], open: x.open, taken: x.taken, title: x.e.title, date: x.e.date, time: x.e.time || '', doors: x.e.doors || '', venue: v.venue || '', city: v.city || '', image: x.e.imageId ? '/api/public/image/' + x.e.imageId : '', age: ageLimitOf(x.e, true) || 0, dress: x.e.dressCode || '' });
  }
  if (what === 'people' && m === 'GET') { const x = await memberByToken(s, url.searchParams.get('t')); return !x || !set.enabled || stateOf(x) !== 'active' ? fail(404, 'Not found') : peopleView(s, x); }
  if (what === 'plus' && m === 'GET') { const x = await memberByToken(s, url.searchParams.get('t')); return !x || !set.enabled || stateOf(x) !== 'active' ? fail(404, 'Not found') : plusView(s, x); }
  if (what === 'news' && m === 'GET') { const x = await memberByToken(s, url.searchParams.get('t')); return !x || !set.enabled || stateOf(x) !== 'active' ? fail(404, 'Not found') : newsRead(s, x, url.searchParams.get('m'), url.searchParams.get('lang') === 'tr' ? 'tr' : 'en', locked, save); }
  if ((what === 'night' || what === 'year') && m === 'GET') { const x = await memberByToken(s, url.searchParams.get('t')); if (!x || !set.enabled || stateOf(x) !== 'active') return fail(404, 'Not found'); return what === 'year' ? yearView(s, x) : nightView(s, x, url.searchParams.get('e')); }
  if (m !== 'POST') return fail(404, 'Not found');
  const b = await body(req), L = b.lang === 'tr' ? 'tr' : 'en', say = (en, tr) => (L === 'tr' ? tr : en), many = () => fail(429, say('Too many attempts. Please try again later.', 'Çok fazla deneme. Lütfen biraz sonra tekrar dene.'));
  if (str(b.website)) return json({ ok: true }); // honeypot
  if (!set.enabled) return fail(409, say('The club is not open yet.', 'Kulüp henüz açık değil.'));
  if (what === 'apply') {
    if (await h.limited('club/' + hash(h.ip), 12, 3600)) return many();
    const i = str(b.i, 60).replace(/[^A-Za-z0-9_-]/g, ''), inv = i ? await s.get('clubInv/' + i) : null;
    if (inv ? inv.memberId : !set.open) return fail(403, inv ? say('This invitation has already been used.', 'Bu davet daha önce kullanılmış.') : say('The club is by invitation only.', 'Kulübe şu an yalnızca davetle giriliyor.'));
    const me = personIn(b, { L }); if (me.error) return fail(400, me.error);
    if (ageOn(me.p.birthDate, istToday()) < ADULT) return fail(400, say('Membership is for people aged 18 and over.', 'Üyelik 18 yaş ve üzeri içindir.'));
    if (b.consent !== true) return fail(400, say('Please confirm that you have read the privacy notice.', 'Lütfen aydınlatma metnini okuduğunu onayla.'));
    const x = { id: id(), ...me.p, status: 'applied', why: str(b.why, 600), answers: answersIn(b.answers), lang: L, token: token(24), card: '', no: 0, periods: [], entries: [], notice: NOTICE_VERSION, inv: inv ? i : '', invitedBy: inv ? inv.byName || 'HQ' : '', at: now(), updatedAt: now() };
    // the answer is the same for an address that is already here, so the form never tells who is a member
    if (!(await s.create('clubEmail/' + hash(x.email), { id: x.id }))) return json({ ok: true });
    x.contactId = await upsertContactFromRsvp(s, x);
    await s.set(mKey(x.id), x); await s.set('clubTok/' + x.token, { id: x.id });
    if (b.news === true) await formConsent(s, x.contactId, 'Kulüp başvurusu', url.origin, ''); // the separate, optional box: e-mail only
    if (inv) { inv.memberId = x.id; inv.usedAt = now(); await s.set('clubInv/' + i, inv); }
    const { pushClub } = await import('./push.mjs'); pushClub('Kulüp başvurusu', x.name + ' · ' + ageOn(x.birthDate, istToday()) + ' yaş' + (x.invitedBy ? ' · davetli' : ''));
    return json({ ok: true });
  }
  if (what === 'guest') { if (await h.limited('clubguest/' + hash(h.ip), 20, 3600)) return many(); if (!set.enabled) return fail(404, 'Not found'); const r = await guestJoin(s, str(b.g, 60), b, L, url.origin, say); return r.error || json(r); }
  if (what === 'link') { // a lost page: the link goes to the address on record, the screen says the same either way
    const email = normEmail(b.email); if (!emailOk(email)) return fail(400, say('Please enter a valid email.', 'Lütfen geçerli bir e-posta gir.'));
    if (await h.limited('clublink/' + hash(h.ip), 6, 3600) || await h.limited('clublink-to/' + hash(email), 3, 3600)) return many();
    const x = await memberByEmail(s, email); if (x && x.status === 'approved') await sendClub('link', x, { origin: url.origin, name: set.name });
    return json({ ok: true });
  }
  if (what === 'code' || what === 'login') return clubSignIn(what, b, s, set, h, say, memberByEmail, url.origin); // the app
  if (what !== 'me') return fail(404, 'Not found');
  const x = await memberByToken(s, b.t); if (!x || x.status !== 'approved') return fail(404, say('This link is not valid.', 'Bu link geçerli değil.'));
  if (await h.limited('clubme/' + hash(h.ip), 240, 3600)) return many();
  if (['ask', 'request', 'book', 'watch', 'change', 'choose', 'drop', 'save', 'about', 'photo'].includes(b.action)) {
    if (stateOf(x) !== 'active') return fail(403, say('Your membership is not active.', 'Üyeliğin şu an aktif değil.'));
    if (b.action === 'about') { const a = {}; for (const k of ['line', 'city', 'music', 'drink', 'table']) a[k] = str(b[k], k === 'line' ? 120 : 160); a.ig = igOf(b.ig); await locked(s, x.id, async () => { const c = await s.get(mKey(x.id)); c.about = a; await save(s, c); }); return json({ ok: true }); }
    if (b.action === 'photo') { // their own picture: a small JPEG made on the phone, or none
      let key = ''; if (b.dataUrl) { const g = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(b.dataUrl).slice(0, 1500000)), buf = g && Buffer.from(g[1], 'base64'); if (!buf || buf.length < 100 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf.length > 1000000) return fail(400, say('This picture could not be used.', 'Bu fotoğraf kullanılamadı.')); key = 'm' + token(18); await s.setBin('images/' + key, buf, 'image/jpeg'); }
      const old = await locked(s, x.id, async () => { const c = await s.get(mKey(x.id)), o = c.photo; c.photo = key; await save(s, c); return o; }); if (old) await s.delBin('images/' + old); return json({ ok: true });
    }
    if (!set.desk.on) return fail(404, 'Not found');
    if (b.action === 'save') { if (!(await places(s)).some((p) => p.id === b.place)) return fail(404, 'Not found'); const on = await locked(s, x.id, async () => { const c = await s.get(mKey(x.id)), had = (c.saved || []).includes(b.place); c.saved = had ? c.saved.filter((p) => p !== b.place) : (c.saved || []).concat(b.place).slice(-300); await save(s, c); return !had; }); return json({ ok: true, on }); }
    return deskAct(s, x, b, set, L === 'tr', url.origin);
  }
  if (b.action === 'news') return newsSwitch(s, x, b.on === true, url.origin, locked, save);
  if (NEAR_ACTS.includes(b.action)) return stateOf(x) !== 'active' ? fail(403, say('Your membership is not active.', 'Üyeliğin şu an aktif değil.')) : nearAct(s, x, b, L === 'tr');
  if (PLUS_ACTS.includes(b.action)) return stateOf(x) !== 'active' ? fail(403, say('Your membership is not active.', 'Üyeliğin şu an aktif değil.')) : plusAct(s, x, b, L === 'tr', h.again, url.origin, set);
  if (NIGHT_ACTS.includes(b.action)) return stateOf(x) !== 'active' ? fail(403, say('Your membership is not active.', 'Üyeliğin şu an aktif değil.')) : nightAct(s, x, b, set, L === 'tr');
  if (b.action === 'reserve') { const r = await reserve(s, x.id, str(b.event, 40).replace(/[^A-Za-z0-9_-]/g, '') || '-', url.origin, say); return r.error || json(r); }
  if (b.action === 'cancel') {
    const all0 = await usedOf(s, x), y = b.guest ? guestOf(all0, b.event) : ownOf(all0, b.event), plus = b.guest ? null : guestOf(all0, b.event), e0 = y && await s.get('events/' + y.eventId); if (!y || !e0) return fail(404, say('No place to give back.', 'Geri verilecek yer yok.'));
    if (y.r.checkedInAt || started(live(e0) || e0)) return fail(409, say('This night has already started.', 'Bu gece başladı.'));
    const { cancelByGuest } = await import('./guestflow.mjs'); if (plus && plus.r.checkedInAt) return fail(409, say('Your guest is already inside.', 'Misafirin içeride.'));
    if (plus) await cancelByGuest(s, e0, plus.r, url.origin); await cancelByGuest(s, e0, y.r, url.origin); return json({ ok: true }); // the guest comes with the member
  }
  if (b.action === 'device') return clubDevice(s, x, b);
  if (b.action === 'unblock') { await locked(s, x.id, async () => { const c = await s.get(mKey(x.id)); c.blocked = []; await save(s, c); }); return json({ ok: true }); }
  if (b.action === 'block') { // from the guest list (who: their key on that night) or from a photograph (shot)
    const eid = str(b.event, 40).replace(/[^A-Za-z0-9_-]/g, '') || '-', q = b.shot ? await s.get('clubShot/' + eid + '/' + (str(b.shot, 40).replace(/[^A-Za-z0-9_-]/g, '') || '-')) : null;
    const who = q ? q.memberId : b.who ? ((await all('clubMember/')).find((y) => !y.erasedAt && hiTag(eid, y.id) === b.who) || {}).id : ''; if (!who || who === x.id) return fail(404, 'Not found');
    await locked(s, x.id, async () => { const c = await s.get(mKey(x.id)); if (!(c.blocked || []).includes(who)) c.blocked = (c.blocked || []).concat(who).slice(-500); await save(s, c); });
    for (const [f, t] of [[x.id, who], [who, x.id]]) await s.del('clubHi/' + eid + '/' + f + '~' + t);
    const { pushClub } = await import('./push.mjs'); pushClub('Bir üye engellendi', x.name + ' bir üyeyi engelledi' + (q ? ' (fotoğraftan)' : '') + '.'); return json({ ok: true });
  }
  if (b.action === 'leave') { // the account goes at once, whatever is left of the membership with it; payments stay as the law asks
    if (b.sure !== true) return fail(400, 'Bad request');
    if ((await all('orders/' + CLUB + '/')).some((o) => o.memberId === x.id && o.status === 'pending' && o.payment && (o.payment.review || Date.parse(o.expiresAt) > Date.now()))) return fail(409, say('A payment is still being checked. Please try again in half an hour.', 'Bir ödeme hâlâ kontrol ediliyor. Yarım saat sonra tekrar dene.'));
    const { cancelByGuest } = await import('./guestflow.mjs'); // places ahead go back to the others
    for (const y of await usedOf(s, x)) { const e0 = await s.get('events/' + y.eventId); if (e0 && !y.r.checkedInAt && !started(live(e0) || e0)) await cancelByGuest(s, e0, y.r, url.origin); }
    await clubErase(s, { id: '', email: x.email }, 'Silinen üye');
    if (x.review) { const was = await s.get('clubReview'); if (was && was.on) await reviewOpen(s, set, was, was.code); return json({ ok: true }); } // the next reviewer must still get in
    const { pushClub } = await import('./push.mjs'); pushClub('Bir üye hesabını sildi', '№ ' + (x.no || '-') + (stateOf(x) === 'active' ? ' · üyeliği ' + lastDay(x) + ' gününe kadar sürüyordu' : '')); return json({ ok: true });
  }
  if (b.action === 'seen') { await locked(s, x.id, async () => { const c = await s.get(mKey(x.id)); c.seen = b.on === true; await save(s, c); }); return json({ ok: true }); }
  if (b.action === 'guest') { // a link for one person to one night
    const eid = str(b.event, 40).replace(/[^A-Za-z0-9_-]/g, ''), y = eid && ownOf(await usedOf(s, x), eid), cfg = await evCfg(s, eid || '-'); if (!y || !cfg.guests || !cfg.on || stateOf(x) !== 'active') return fail(409, say('Reserve your own place first.', 'Önce kendi yerini ayır.'));
    const k = await locked(s, x.id, async () => { const c = await s.get(mKey(x.id)); c.guestLinks = c.guestLinks || {}; if (!c.guestLinks[eid]) { const k0 = token(18); c.guestLinks[eid] = k0; await s.set(gKey(k0), { token: k0, by: c.id, eventId: eid, at: now() }); await save(s, c); } return c.guestLinks[eid]; });
    const g = await guestAt(s, k); if (!g || !g.open) return fail(409, g && g.taken ? say('Your guest already has a place.', 'Misafirinin yeri zaten var.') : say('You have no night left for a guest, or the member places are taken.', 'Misafir için gece hakkın kalmadı ya da üye yerleri doldu.'));
    return json({ ok: true, url: '/guest?g=' + k });
  }
  if (b.action === 'friend') { // a founding member proposes one person; HQ still decides
    if (!x.founding || stateOf(x) !== 'active') return fail(403, say('Only founding members can propose someone.', 'Yalnızca kurucu üyeler birini önerebilir.'));
    const t = await locked(s, x.id, async () => { const c = await s.get(mKey(x.id)); if (!c.friend) { c.friend = token(12); await s.set('clubInv/' + c.friend, { token: c.friend, name: '', email: '', phone: '', by: c.id, byName: c.name, at: now() }); await save(s, c); } return c.friend; });
    return json({ ok: true, url: '/club?i=' + t });
  }
  if (b.action === 'substop') { // as easy to leave as to join
    if (b.sure !== true || !subLive(x)) return fail(400, 'Bad request');
    return (await subEnd(s, x.id, url.origin)) ? json({ ok: true, until: lastDay(x) }) : fail(502, say('We could not stop it just now. Please try again, or write to info@morelife.events.', 'Şu an durduramadık. Tekrar dene ya da info@morelife.events adresine yaz.'));
  }
  if (b.action === 'subcard') { if (!subLive(x)) return fail(400, 'Bad request'); const to = await startCard(s, x, { origin: url.origin, lang: L }); return to ? json({ ok: true, url: to }) : fail(502, say('The card page could not be opened. Please try again.', 'Kart sayfası açılamadı. Lütfen tekrar dene.')); }
  if (b.action === 'pay') {
    if (!PLANS[b.plan]) return fail(400, 'Bad request');
    if (subLive(x)) return fail(409, say('You already pay monthly.', 'Zaten aylık ödüyorsun.'));
    const st = stateOf(x), blk = await payBlock(s, set), monthly = b.monthly === true; if (monthly && !(b.plan === 'm12' && set.monthly && blk.p && blk.p.name === 'iyzico')) return fail(409, say('Monthly payment is not open.', 'Aylık ödeme açık değil.'));
    if (blk.why) return fail(409, say('Payment is not open yet.', 'Ödeme henüz açık değil.'));
    if (st === 'paused' || (st === 'active' && dayDiff(istToday(), lastDay(x)) > RENEW_DAYS)) return fail(409, say('You can extend in the last 30 days of your membership.', 'Üyeliğini son 30 gün içinde uzatabilirsin.'));
    if (b.terms !== true) return fail(400, say('Please accept the membership agreement to continue.', 'Devam etmek için üyelik sözleşmesini onayla.'));
    const identity = blk.p.name === 'iyzico' ? identityOf(b) : ''; if (blk.p.name === 'iyzico' && !identity) return fail(400, say('Please enter a valid T.C. identity number, or tick that you do not have one.', 'Lütfen geçerli bir T.C. kimlik numarası gir ya da T.C. vatandaşı olmadığını işaretle.'));
    const pend = (await all('orders/' + CLUB + '/')).filter((o) => o.memberId === x.id && o.status === 'pending');
    if (pend.some((o) => o.payment && o.payment.review)) return fail(409, say('Your last payment is still being checked. Please wait a few minutes.', 'Son ödemen hâlâ kontrol ediliyor. Lütfen birkaç dakika bekle.'));
    const to = monthly ? await startSub(s, x, set, { origin: url.origin, identity, lang: L }) : await startPay(s, x, b.plan, set, blk, { origin: url.origin, ip: h.ip, identity, lang: L });
    return to ? json({ ok: true, url: to }) : fail(502, say('The payment page could not be opened. Please try again.', 'Ödeme sayfası açılamadı. Lütfen tekrar dene.'));
  }
  return fail(400, 'Bad request');
}
export const clubTestPage = async (s, o) => '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Test payment | More Life</title><link rel="stylesheet" href="/css/fonts.css"><link rel="stylesheet" href="/css/site.css"><link rel="stylesheet" href="/css/guest.css"></head><body><div class="g-wrap"><a class="g-logo" href="/"><img src="/img/logo.svg" alt="">more life</a><main class="g-card"><span class="g-pill hot">Test payment · no money moves</span><h1 class="g-title">' + o.total.toFixed(2) + ' ' + esc(o.currency) + '</h1><p style="color:var(--mute)">' + esc(o.items[0].name) + ' · ' + esc(o.no) + '. This page stands in for the card page of the payment provider on preview data.</p><form method="post" action="/api/public/pay/test?o=' + esc(o.token) + '" style="display:flex;flex-direction:column;gap:10px"><button class="btn" name="result" value="ok" id="pay-ok" type="submit">Approve payment</button><button class="btn quiet" name="result" value="fail" id="pay-fail" type="submit">Decline</button></form></main></div></body></html>';

/* ---------- HQ ---------- */
const refundedOf = (o) => r2((o.refunds || []).reduce((n, x) => n + (x.amount || 0), 0));
async function adminView(s, m, orders) {
  const used = await usedOf(s, m), cur = periodOn(m, istToday());
  return { id: m.id, name: m.name, email: m.email, phone: m.phone, birthDate: m.birthDate, age: ageOn(m.birthDate, istToday()), gender: m.gender, band: bandOf(m), state: stateOf(m), no: m.no, founding: !!m.founding, why: m.why || '', answers: m.answers || null, invitedBy: m.invitedBy || '', at: m.at, until: lastDay(m), url: '/member?t=' + m.token, mail: m.mail || null, contactId: m.contactId || '',
    life: onLife(m), review: !!m.review, added: !!m.added, gift: valid(m).some((p) => p.gift && p.to >= istToday()), entries: cur ? { left: leftIn(m, cur, used), total: cur.entries } : null, nights: used.filter((x) => !x.guest).map((x) => ({ eventId: x.eventId, day: x.day, in: !!x.r.checkedInAt })), orders: orders.filter((o) => o.memberId === m.id && ['paid', 'refunded'].includes(o.status)).map((o) => ({ id: o.id, no: o.no, total: o.total, paidAt: o.paidAt, plan: o.plan, month: o.month || 0, refunded: refundedOf(o), ended: o.status === 'refunded' || !!(perOf(m, o.id) || {}).refunded })).sort((p, q) => p.paidAt.localeCompare(q.paidAt) || p.month - q.month),
    sub: m.sub ? { status: m.sub.status, price: m.sub.price, paid: ((perOf(m, pidOf(m.sub.ref)) || {}).months || []).length, times: TIMES, error: m.sub.error || '' } : null };
}
export async function clubAdmin(req, parts, url, s, me) {
  const m = req.method, set = await clubSettings(s), [, a, b1, c1] = parts;
  if (!a && m === 'GET') {
    const [ms, invs, evs, os, blk] = await Promise.all([all('clubMember/'), all('clubInv/'), all('events/'), all('orders/' + CLUB + '/'), payBlock(s, set)]), td = istToday();
    const members = await pool(ms.filter((x) => !x.erasedAt), 8, (x) => adminView(s, x, os)), up = evs.filter((e) => e.status === 'published' && e.live && e.date && (e.endDate || e.date) >= td).sort((x, y) => x.date.localeCompare(y.date));
    const { audiencesBrief } = await import('./admin2.mjs');
    const viaApp = (await all('orders/')).filter((o) => o.utm && o.utm.source === 'club' && ['paid', 'partial'].includes(o.status)), sales = {}; for (const o of viaApp) { const x = (sales[o.currency] = sales[o.currency] || { currency: o.currency, orders: 0, tickets: 0, total: 0 }); x.orders += 1; x.tickets += o.items.reduce((n, i) => n + i.qty * (i.admits || 1), 0); x.total = r2(x.total + o.total - refundedOf(o)); }
    return json({ settings: set, draftTerms: CLUB_TERMS, appSales: Object.values(sales), pay: { ready: !blk.why, why: blk.why || '', test: !blk.why && blk.p.name === 'test' }, members: members.sort((x, y) => y.at.localeCompare(x.at)), invites: invs.sort((x, y) => y.at.localeCompare(x.at)).map((i) => ({ token: i.token, name: i.name, email: i.email, by: i.byName || '', at: i.at, opened: !!i.openedAt, used: !!i.memberId, url: '/club?i=' + i.token })),
      events: await pool(up, 6, async (e) => { const c = await evCfg(s, e.id, e); return { id: e.id, title: e.title, date: e.date, visibility: e.visibility, ...c, left: c.on && c.quota ? await quotaLeft(s, e.id, c.quota) : 0 }; }),
      collected: r2(os.filter((o) => ['paid', 'refunded'].includes(o.status)).reduce((n, o) => n + o.total - refundedOf(o), 0)), audiences: await audiencesBrief(), mail: emailStatus().connected });
  }
  if (a === 'wallet') return me.id === 'owner' && !me.viaKey ? walletAdmin(req, s, b1) : fail(403, 'Wallet sertifikasını yalnızca hesap sahibi yönetir.');
  if (a === 'review') { // the account Apple's reviewers sign in to the app with: a fixed code, no mail, hidden from the members. Only the owner sees or opens it
    if (me.id !== 'owner' || me.viaKey) return fail(403, 'Apple inceleme hesabını yalnızca hesap sahibi yönetir.');
    const was = (await s.get('clubReview')) || {}, show = (r) => json(r.on ? { on: true, email: r.email, code: r.code, at: r.at } : { on: false }, 200, { 'cache-control': 'no-store' });
    if (m === 'GET') return show(was);
    if (m !== 'POST') return fail(404, 'Bulunamadı.');
    const on = (await body(req)).on === true; if (on === !!was.on) return show(was);
    if (!on) { // a new token shuts the phones that are still signed in
      await locked(s, was.memberId, async () => { const x = await s.get(mKey(was.memberId)); if (!x) return; await s.del('clubTok/' + x.token); if (x.card) await s.del('passes/' + x.card); Object.assign(x, { status: 'rejected', periods: [], card: '', token: token(24) }); await save(s, x); });
      await s.set('clubReview', { on: false, memberId: was.memberId }); return show({});
    }
    const r = await reviewOpen(s, set, was); return r.err ? fail(409, r.err) : show(r);
  }
  if (a === 'polls' || a === 'sets') return plusAdmin(req, parts, s);
  if (a === 'news') return newsAdmin(req, parts, url, s, set, me);
  if (a === 'nights') return nightAdmin(req, parts, url, s, set, me, async (x) => { const u = await s.get(mKey(str(x, 40))); return u && !u.erasedAt ? u : null; });
  if (a === 'desk' || a === 'places' || a === 'tables') return deskAdmin(req, parts, url, s, set, me, async (x) => { const u = await s.get(mKey(str(x, 40))); return u && !u.erasedAt ? u : null; });
  if (a === 'settings' && m === 'PUT') {
    const b = await body(req), n = { ...set, prices: { u25: {}, std: {} }, entries: {} }, num = (v) => { const x = Math.round(+v); return Number.isFinite(x) && x > 0 && x < 1e7 ? x : 0; };
    n.name = str(b.name, 40); n.enabled = b.enabled === true; n.open = b.open === true; n.openSet = true; n.terms = str(b.terms, 40000); n.founding = int(b.founding, 0, 10000, set.founding);
    for (const g of ['u25', 'std']) for (const k of Object.keys(PLANS)) if (!(n.prices[g][k] = num(b.prices && b.prices[g] && b.prices[g][k]))) return fail(400, 'Dört fiyatın da sıfırdan büyük olması gerekir.');
    for (const k of Object.keys(PLANS)) n.entries[k] = int(b.entries && b.entries[k], 0, 60, set.entries[k]);
    const dk = b.desk || {}; n.auto = b.auto === true; n.desk = { on: dk.on === true, name: str(dk.name, 30) || 'The Keys', person: str(dk.person, 60), hours: str(dk.hours, 80) };
    if (!n.name) return fail(400, 'Kulübe bir ad verin.');
    n.monthly = 'monthly' in b ? b.monthly === true : !!set.monthly;
    if (n.monthly && !set.monthly) { // opened only when it can really work
      const blk = await payBlock(s, { ...n, enabled: true }); if (!blk.p || blk.p.name !== 'iyzico') return fail(409, 'Aylık ödeme yalnızca iyzico ile çalışır.' + (blk.why ? ' ' + blk.why : ''));
      if (!/aylık ödeme/i.test(n.terms)) return fail(409, 'Üyelik sözleşmesinde aylık ödeme maddesi yok. Önce sözleşmeyi güncelleyin.');
      const c = await subCheck(); if (!c.ok) return fail(409, 'iyzico aboneliğe izin vermedi. iyzico panelinde Eklentiler > Abonelik açık olmalı. iyzico’nun yanıtı: ' + c.error);
    }
    await s.set('settings/club', n); return json({ settings: n });
  }
  if (a === 'invites') {
    if (!b1 && m === 'POST') {
      const b = await body(req), made = []; let people = [], skipped = 0;
      if (b.audienceId) { const { audienceMembers } = await import('./admin2.mjs'), au = await s.get('audiences/' + str(b.audienceId, 40)); if (!au) return fail(404, 'Kitle bulunamadı.'); people = (await audienceMembers(au)).map((c) => ({ name: c.name, email: normEmail(c.email || ''), phone: c.phone || '' })); if (people.length > 500) return fail(400, 'Bir seferde en fazla 500 kişi davet edilebilir.'); }
      else { const p = { name: str(b.name, 120), email: normEmail(b.email), phone: str(b.phone, 40) }; if (!p.name) return fail(400, 'Davet edilecek kişinin adını yazın.'); if (p.email && !emailOk(p.email)) return fail(400, 'E-posta geçersiz.'); people = [p]; }
      const have = new Set((await all('clubInv/')).flatMap((i) => [i.email, i.phone]).filter(Boolean)); // nobody gets two links
      for (const p of people) {
        if ((p.email && have.has(p.email)) || (p.phone && have.has(p.phone)) || (p.email && await s.get('clubEmail/' + hash(p.email)))) { skipped += 1; continue; }
        const i = { token: token(12), ...p, by: '', byName: '', at: now() }; await s.set('clubInv/' + i.token, i); [p.email, p.phone].filter(Boolean).forEach((v) => have.add(v)); made.push(i);
      }
      if (!made.length) return fail(409, 'Bu kişi zaten davet edilmiş ya da başvurmuş.');
      return json({ added: made.length, skipped, url: made.length === 1 ? '/club?i=' + made[0].token : '' }, 201);
    }
    if (b1 && m === 'DELETE') { const i = await s.get('clubInv/' + b1); if (!i) return fail(404, 'Davet bulunamadı.'); if (i.memberId) return fail(409, 'Kullanılmış davet silinmez.'); await s.del('clubInv/' + b1); return json({ ok: true, name: i.name }); }
  }
  if (a === 'invites.csv' && m === 'GET') return csv('kulup-davetleri-' + istToday() + '.csv', [['Ad', 'Telefon', 'E-posta', 'Link', 'Açıldı', 'Başvurdu']].concat((await all('clubInv/')).map((i) => [i.name, i.phone, i.email, url.origin + '/club?i=' + i.token, i.openedAt ? 'Evet' : '', i.memberId ? 'Evet' : ''])));
  if (a === 'events' && b1 && m === 'PUT') {
    const e = await s.get('events/' + str(b1, 40)); if (!e) return fail(404, 'Etkinlik bulunamadı.');
    const b = await body(req), c = { on: b.on === true, quota: int(b.quota, 0, 5000), note: str(b.note, 160), area: str(b.area, 80), guests: b.guests !== false, perk: str(b.perk, 160), program: str(b.program, 1200) }; await s.set('clubEvent/' + e.id, c); return json({ event: { id: e.id, title: e.title, ...c } });
  }
  if (a === 'members' && !b1 && m === 'POST') { // a member without an application or a payment; what the form leaves out comes from their CRM card
    const b = await body(req), mail = normEmail(b.email), hit = mail && await s.get('contactEmail/' + hash(mail)), c = (hit && await s.get('contacts/' + hit.id)) || {};
    if (b.plan !== 'life' && !Object.hasOwn(PLANS, b.plan)) return fail(400, 'Süreyi seçin.');
    const me2 = personIn({ ...(str(b.firstName) || str(b.lastName) ? { firstName: b.firstName, lastName: b.lastName } : { name: c.name }), email: mail, phone: str(b.phone) || c.phone, birthDate: str(b.birthDate) || c.birthDate, gender: str(b.gender) || c.gender }, { L: 'tr' }); if (me2.error) return fail(400, me2.error);
    if (ageOn(me2.p.birthDate, istToday()) < ADULT) return fail(400, 'Üyelik 18 yaş ve üzeri içindir.');
    const x = { id: id(), ...me2.p, status: 'approved', decidedAt: now(), added: true, why: '', answers: null, lang: 'tr', token: token(24), card: '', no: 0, periods: [], entries: [], notice: '', inv: '', invitedBy: '', at: now(), updatedAt: now() };
    if (!(await s.create('clubEmail/' + hash(x.email), { id: x.id }))) return fail(409, 'Bu e-posta zaten üyeler listesinde.');
    x.contactId = await upsertContactFromRsvp(s, x); await s.set(mKey(x.id), x); await s.set('clubTok/' + x.token, { id: x.id });
    const g = await locked(s, x.id, async () => give(s, await s.get(mKey(x.id)), b.plan, set)); if (g.err) return fail(409, g.err);
    await sendClub('welcome', g.x, { origin: url.origin, name: set.name, set, cities: CITIES, until: lastDay(g.x), first: true });
    return json({ member: await adminView(s, g.x, []) }, 201);
  }
  if (a === 'members' && b1) {
    const mid = str(b1, 40), x0 = await s.get(mKey(mid)); if (!x0) return fail(404, 'Üye bulunamadı.');
    const b = m === 'GET' ? {} : await body(req), out = async (extra) => json({ member: await adminView(s, await s.get(mKey(mid)), await all('orders/' + CLUB + '/')), ...extra });
    if (c1 === 'decision' && m === 'POST') {
      if (!['approved', 'rejected'].includes(b.decision)) return fail(400, 'Geçersiz karar.');
      const err = await locked(s, mid, async () => { const x = await s.get(mKey(mid)); if ((x.periods || []).length) return 'Ödeme yapmış üyenin kararı değişmez; üyeliği bitirmek için iade edin ya da dondurun.'; x.status = b.decision; x.decidedAt = now(); await save(s, x); return ''; }); if (err) return fail(409, err);
      if (b.decision === 'approved') { const x = await s.get(mKey(mid)), r = await sendClub('approved', x, { origin: url.origin, name: set.name, set, cities: CITIES }); if (r.status !== 'off') await locked(s, mid, async () => { const c = await s.get(mKey(mid)); c.mail = r; await save(s, c); }); }
      return out();
    }
    if (c1 === 'mail' && m === 'POST') {
      if (x0.status !== 'approved') return fail(409, 'Üye sayfasının linki onaylanan kişiye gönderilir.');
      if (!emailStatus().connected) return fail(409, 'E-posta servisi bağlı değil.');
      const r = await sendClub(valid(x0).length ? 'link' : 'approved', x0, { origin: url.origin, name: set.name, set, cities: CITIES }); return r.status === 'sent' ? out() : fail(502, 'E-posta gönderilemedi: ' + (r.error || ''));
    }
    if (c1 === 'pause' && m === 'POST') { // the days on hold are added to the end
      const err = await locked(s, mid, async () => {
        const x = await s.get(mKey(mid)), td = istToday();
        if (b.on === true) { if (subLive(x)) return 'Aylık ödeyen üye dondurulamaz, çünkü karttan çekim sürer. Önce aylık ödemeyi durdurun.'; if (stateOf(x) !== 'active') return 'Yalnızca aktif üyelik dondurulur.'; x.pausedAt = td; }
        else { if (!x.pausedAt) return 'Üyelik dondurulmuş değil.'; const n = dayDiff(x.pausedAt, td); for (const p of x.periods) if (!p.refunded && p.to >= x.pausedAt) { if (p.from > x.pausedAt) p.from = addDays(p.from, n); p.to = addDays(p.to, n); } delete x.pausedAt; }
        await save(s, x); return '';
      }); return err ? fail(409, err) : out();
    }
    if (c1 === 'details' && m === 'PUT') { // the date of birth decides the price, so only HQ corrects it
      const d = birthIn(b.birthDate); if (!d || ageOn(d, istToday()) < ADULT) return fail(400, 'Geçerli bir doğum tarihi girin (18 yaş ve üzeri).');
      await locked(s, mid, async () => { const x = await s.get(mKey(mid)); x.birthDate = d; await save(s, x); }); return out();
    }
    if (c1 === 'gift' && m === 'POST') { // a membership without payment: no order, no invoice. { plan } gives it, { end: true } takes it back
      const td = istToday(), res = await locked(s, mid, async () => {
        const x = await s.get(mKey(mid));
        if (b.end === true) { const ps = valid(x).filter((p) => p.gift && p.to >= td); if (!ps.length) return { err: 'Süren bir ücretsiz üyelik yok.' }; for (const p of ps) p.refunded = now(); await save(s, x); return { ended: ps.map((p) => p.orderId) }; }
        return give(s, x, b.plan, set);
      }); if (res.err) return fail(409, res.err);
      if (res.ended) await freeNights(s, mid, res.ended, url.origin); else await sendClub('welcome', res.x, { origin: url.origin, name: set.name, set, cities: CITIES, until: lastDay(res.x), first: res.first });
      return out();
    }
    if (c1 === 'substop' && m === 'POST') return (await subEnd(s, mid, url.origin)) ? out() : fail(502, 'Aylık ödeme durdurulamadı. iyzico panelinden de durdurabilirsiniz.');
    if (c1 === 'refund' && m === 'POST') { // money back ends the period it paid for and gives back the nights ahead
      if (perOf(x0, str(b.orderId, 40)) && subLive(x0) && (perOf(x0, str(b.orderId, 40)).months || []).length && !(await subEnd(s, mid, url.origin, { mail: false }))) return fail(502, 'Önce aylık çekim durdurulmalı, ama iyzico yanıt vermedi. Tekrar deneyin.');
      const res = await locked(s, mid, async () => {
        const x = await s.get(mKey(mid)), o = await s.get('orders/' + CLUB + '/' + str(b.orderId, 40)), p = o && perOf(x, o.id);
        if (!o || !p || o.memberId !== mid || o.status !== 'paid') return { err: fail(409, 'Bu ödeme iade edilemez.') };
        const amount = r2(+b.amount); if (!(amount > 0) || amount > r2(o.total - refundedOf(o))) return { err: fail(400, 'İade tutarı 0 ile ' + r2(o.total - refundedOf(o)) + ' ₺ arasında olmalı.') };
        const pr = provider(o.provider), rf = pr.error ? { ok: false, error: pr.error } : await pr.refund(o, amount, { ip: '' });
        if (!rf.ok && !rf.partial) { await s.set(oKey(o), o); return { err: fail(502, 'İade yapılamadı: ' + (rf.error || '')) }; }
        o.refunds = (o.refunds || []).concat({ at: now(), amount: rf.ok ? amount : rf.partial, ok: rf.ok, ref: rf.ref || '', error: rf.error || '' });
        if (!rf.ok) { await s.set(oKey(o), o); return { err: fail(502, 'İadenin yalnızca ' + rf.partial + ' ₺’si yapılabildi: ' + (rf.error || '') + ' Üyelik bitirilmedi; kalanı tekrar deneyin.') }; }
        o.status = 'refunded'; await s.set(oKey(o), o); const mo = (p.months || []).find((y) => y.oid === o.id);
        if (mo && mo.n > 1) { const to = addDays(addMonths(p.from, mo.n - 1), -1); if (to < p.to) p.to = to; mo.refunded = now(); } else p.refunded = now(); // a month given back takes only that month
        await save(s, x); return { o, pid: p.orderId };
      }); if (res.err) return res.err;
      await freeNights(s, mid, [res.pid], url.origin);
      await invoiceRefunded(s, await clubEvent(s), res.o); return out();
    }
  }
  return fail(404, 'Bulunamadı.');
}

// The places a member had reserved with periods that have just ended.
async function freeNights(s, mid, orderIds, origin) {
  const { cancelByGuest } = await import('./guestflow.mjs');
  for (const y of (await usedOf(s, await s.get(mKey(mid)))).filter((z) => orderIds.includes(z.orderId) && !z.r.checkedInAt)) { const e = await s.get('events/' + y.eventId); if (e && !started(live(e) || e)) await cancelByGuest(s, e, y.r, origin); }
}

/* ---------- KVKK ---------- */
const mineOf = async (s, c) => (await all('clubMember/')).filter((m) => !m.erasedAt && ((m.contactId && m.contactId === c.id) || (c.email && m.email === normEmail(c.email))));
export const clubExport = async (s, c) => Promise.all((await mineOf(s, c)).map(async (m) => ({ about: m.about || {}, visibleToMembers: !!m.seen, monthlyLetter: m.news !== false, savedPlaces: m.saved || [], ...(await deskExport(s, m.id)), ...(await nightExport(s, m.id)), ...(await plusExport(s, m.id)), ...(await nearExport(s, m.id)), state: stateOf(m), memberNo: m.no, name: m.name, email: m.email, phone: m.phone, birthDate: m.birthDate, gender: m.gender, application: m.why, applicationAnswers: m.answers || {}, appliedAt: m.at, periods: (m.periods || []).map((p) => ({ from: p.from, to: p.to, paid: p.paid, refunded: !!p.refunded })) })));
// The person goes; the payments stay as the law asks, the way ticket orders do.
export async function clubErase(s, c, gone) {
  let n = 0; const mail = normEmail(c.email || '');
  for (const m of await mineOf(s, c)) {
    if (subLive(m)) await stopSub(s, m.sub.ref); // the card is not charged again; if iyzico is away the scheduled run keeps trying
    if (m.sub) await s.del(subKey(m.sub.ref));
    for (const k of Object.values(m.guestLinks || {})) await s.del(gKey(k)); await deskErase(s, m.id); await nightErase(s, m.id); await plusErase(s, m.id); await nearErase(s, m.id); await newsErase(s, m.id); await clubAppErase(s, m); if (m.photo) await s.delBin('images/' + m.photo);
    await s.del('clubEmail/' + hash(m.email)); await s.del('clubTok/' + m.token); if (m.card) await s.del('passes/' + m.card); if (m.friend) { const f = await s.get('clubInv/' + m.friend); if (f && !f.memberId) await s.del('clubInv/' + m.friend); }
    await s.set(mKey(m.id), { id: m.id, name: gone, email: '', phone: '', birthDate: '', gender: '', status: 'rejected', no: m.no, periods: m.periods, entries: [], token: '', card: '', at: m.at, erasedAt: now() }); n += 1;
  }
  for (const i of await all('clubInv/')) if ((mail && i.email === mail) || (c.phone && i.phone === c.phone)) await s.del('clubInv/' + i.token);
  return n;
}
