// Tables are approved first and paid after. A table request always reaches HQ unpaid; HQ approves the table the guest
// picked, or suggests another one, and the guest gets a link of their own (/table-offer?t=<key>). There they see the table
// on the plan and pay (alone or split with friends), or simply accept when nothing is charged online. The payment, or the
// acceptance, confirms the table by itself: it is seated on the plan and the usual confirmation goes out.
//
// enquiries/<id>.offer = { token, area, amount, currency, kind, suggested, until, at, by, mail, wa, pick, told?, reminded?, orderId?, declined?, accepted?, lapsed? }
// told: a message about this table has reached the guest; sending its link again is then a reminder with words of its own
// (reminded: how many went). Another table, or an offer nobody was told about, goes with the first message.
// enquiries/<id>.asked = { id, label }: the table the guest had picked, once HQ has moved the request to another one.
// tableOffer/<token> → { enquiryId } · offerPaid/<enquiry id>: who took the offer (one payment, one split or one acceptance).
// While an offer is open its table is on hold; when the time runs out it stays so until HQ decides, and HQ is told once.
import { all } from './store.mjs';
import { id, token, hash } from './auth.mjs';
import { json, fail, now, str, int, body, intlPhone, isoIst, emailOk, normEmail } from './util.mjs';
import { fillCard } from './person.mjs';
import { live } from './model.mjs';
import { emailStatus, sendConfirm, tableOfferMail, sendTableOffer } from './email.mjs';
import { waStatus, waSettings, waSend, lineOf, lineReady, tplFor, LINE_OFF, confirmParams, tableOfferText } from './whatsapp.mjs';
import { pickState, seatPick, overLimit } from './venue.mjs';
import { openTable, tableUrl } from './tableguests.mjs';
import { depositInfo, tablePay, startOffer } from './tickets.mjs';
import { identityOf } from './payments.mjs';

const SITE = () => String(process.env.URL || 'https://morelife.events').replace(/\/$/, '');
const HOURS = [24, 48, 0], paidSome = (q) => !!q.deposit && ['paid', 'partial'].includes(q.deposit.status);
const cash = (n, cur) => { const v = new Intl.NumberFormat('en-GB', { maximumFractionDigits: n % 1 ? 2 : 0 }).format(n); return (cur || 'TRY') === 'TRY' ? '₺' + v : cur + ' ' + v; };
const untilText = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });
const startOf = (e) => (e && e.date ? Date.parse(isoIst(e.date, e.time || '23:59')) : Infinity);

// Where an offer stands: open · late (time ran out) · part (some friends have paid) · done · declined · closed
export function offerState(q) {
  const o = q && q.offer; if (!o) return '';
  if (q.table) return 'done';
  if (o.declined) return 'declined';
  if (q.cancelled || q.status === 'done') return 'closed';
  if (paidSome(q)) return 'part';
  return Date.parse(o.until) <= Date.now() ? 'late' : 'open';
}

/* ---------- HQ: approve with a payment link, or suggest another table ---------- */
// Called by the confirm route before anything is confirmed. Answers { res } when it dealt with the request (a preview, an
// offer sent, a refusal), or { pick } when the table can be confirmed straight away: nothing to pay, nothing to ask.
// b: { area, party, pick, pay: 'link' | 'none', hours, dryRun, again }
export async function offerTable(s, q, ev, b, c, me, origin) {
  if (q.table || !q.eventId || !ev) return {};
  const e = live(ev) || ev, want = str(b.pick, 60) || q.pick || '', st = want ? await pickState(s, ev) : null, tbl = st && st.plan.shapes.find((x) => x.k === 'table' && x.id === want);
  if (want && want !== q.pick && !tbl) return { res: fail(400, 'Planda böyle bir masa yok.') };
  const no = st && overLimit(st.lim, tbl, c.party); if (no) return { res: fail(409, no) };
  const asked = q.asked || (q.pick ? { id: q.pick, label: q.pickLabel || q.pick } : null), suggested = !!(tbl && asked && asked.id !== tbl.id);
  const info = paidSome(q) ? null : await depositInfo(s, ev), due = tablePay(info, want), price = due && { ...due, currency: info.currency }, pay = b.pay === 'none' ? null : price;
  const busy = !!tbl && (st.holds.some((h) => h.id !== q.id && h.pick === tbl.id) || st.pend.some((p) => p.q.pick === tbl.id) || st.seated.has(tbl.id));
  if (busy && (pay || want !== q.pick)) return { res: fail(409, tbl.label + ' başka bir rezervasyonda. Boş bir masa seçin.') };
  if (!pay && !suggested) return { pick: tbl || null, price };
  const hours = HOURS.includes(+b.hours) ? +b.hours : 24, until = Math.min(hours ? Date.now() + hours * 36e5 : Infinity, startOf(e));
  if (!Number.isFinite(until)) return { res: fail(400, 'Etkinliğin tarihi girilmemiş; 24 ya da 48 saat seçin.') };
  if (until <= Date.now()) return { res: fail(409, 'Etkinlik başladı; link gönderilemez. Masayı ödemesiz onaylayabilirsiniz.') };
  const open = q.offer && !q.offer.declined ? q.offer : null, tok = open ? open.token : token(18), currency = pay ? pay.currency : 'TRY';
  const sentOk = (o) => [o.mail, o.wa].some((x) => !!x && x.status === 'sent'), told = !!open && (open.told === true || sentOk(open)), remind = told && !q.cancelled && want === (q.pick || '') && (open.pick == null || open.pick === want);
  const cp = confirmParams(q, e, c), p = { remind, name: cp.name, event: cp.event, line: cp.line, asked: suggested ? asked.label : '', table: (tbl ? tbl.label : c.area === 'backstage' ? 'Backstage table' : 'Table') + ' for ' + c.party, amount: pay ? cash(pay.amount, currency) : '', deposit: !!pay && pay.kind === 'deposit', until: untilText(new Date(until).toISOString()), token: tok };
  const wset = await waSettings(s), line = lineOf(ev), tpl = tplFor(wset, remind ? 'tableRemind' : suggested ? 'tableSuggest' : 'tablePay', line), phone = intlPhone(q.phone), url = origin + '/table-offer?t=' + tok;
  const waWhy = !waStatus().connected ? 'WhatsApp bağlı değil.' : !lineReady(wset, line) ? LINE_OFF : remind && !pay ? 'Ödemesiz öneride hatırlatma yalnızca e-postayla gider.' : !(tpl.projectId && tpl.version) ? (remind ? 'Masa hatırlatması' : suggested ? 'Masa önerisi' : 'Masa ödeme linki') + ' şablonu Ayarlar’da tanımlı değil.' : !phone ? 'Telefon numarası uluslararası biçimde değil.' : !p.line ? 'Etkinliğin tarihi ya da mekânı girilmemiş.' : '';
  const mailOn = emailStatus().connected && !!q.email;
  const preview = { ...c, offer: true, suggested, remind, price, pays: !!pay, text: tableOfferText(p), until: new Date(until).toISOString(), mail: { on: mailOn, to: q.email, subject: tableOfferMail(p, url).subject, why: mailOn ? '' : !q.email ? 'E-posta adresi yazılmamış.' : 'E-posta servisi bağlı değil.' }, wa: { on: !waWhy, to: phone || q.phone || '', why: waWhy } };
  if (b.dryRun) return { res: json({ preview, table: null }) };
  if (open && b.again !== true) return { res: fail(409, 'Bu talep için link zaten gönderildi.', { already: true }) };
  // a new offer starts clean: what an earlier, unpaid one left behind no longer counts
  if (!paidSome(q)) { delete q.split; delete q.deposit; await s.del('offerPaid/' + q.id); }
  delete q.cancelled;
  if (tbl) { if (suggested) q.asked = asked; else delete q.asked; q.pick = tbl.id; q.pickLabel = tbl.label; }
  q.party = c.party;
  q.offer = { token: tok, area: c.area, amount: pay ? pay.amount : 0, currency, kind: pay ? pay.kind : '', suggested, until: new Date(until).toISOString(), at: now(), by: (me && me.name) || '', pick: want, ...(remind ? { told: true, reminded: open.reminded || 0 } : {}), ...(open && open.orderId ? { orderId: open.orderId } : {}) };
  q.status = 'open'; q.updatedAt = now();
  await s.set('tableOffer/' + tok, { enquiryId: q.id }); await s.set('enquiries/' + q.id, q); // the link works before anybody can receive it
  const sum = p.amount + (p.amount && p.deposit ? ' deposit' : '');
  const mail = mailOn ? await sendTableOffer(q, p, url, e) : { status: 'off' }, wa = !waWhy ? await waSend(s, phone, tpl, suggested && !remind ? { name: p.name, event: p.event, line: p.line, asked: p.asked, table: p.table + (sum ? ' · ' + sum : ''), until: p.until, token: tok } : { name: p.name, event: p.event, line: p.line, table: p.table, amount: sum, until: p.until, token: tok }, line, { ev: q.eventId, kind: 'tableOffer', qid: q.id }) : { status: 'off' };
  const cur = (await s.get('enquiries/' + q.id)) || q; if (cur.offer && cur.offer.token === tok) { cur.offer.mail = mail; cur.offer.wa = wa; if (remind && sentOk(cur.offer)) cur.offer.reminded += 1; await s.set('enquiries/' + q.id, cur); }
  return { res: json({ enquiry: cur, offered: true, reminded: remind, url, text: tableOfferText(p) + '\n\n' + url }) };
}

/* ---------- the table is taken: paid, or accepted ---------- */
// Confirms the request and tells the guest. The table stands even if no message could be sent; HQ sees what went out.
export async function bookOffer(s, q, origin) {
  if (q.table) return q;
  const ev = q.eventId ? await s.get('events/' + q.eventId) : null, e = ev ? live(ev) || ev : null, c = { area: (q.offer && q.offer.area) || (q.area === 'backstage' ? 'backstage' : 'standard'), party: q.party || 1 };
  const p = confirmParams(q, e, c), wset = await waSettings(s), line = lineOf(ev), tpl = tplFor(wset, 'tableOk', line), phone = intlPhone(q.phone);
  q.table = { status: 'confirmed', ...c, at: now(), by: 'Otomatik', mail: { status: 'off' }, wa: { status: 'off' } }; q.status = 'done'; q.updatedAt = now(); await s.set('enquiries/' + q.id, q);
  if (q.pick && ev && await seatPick(s, ev, q, 'Otomatik')) q.table.seated = q.pickLabel || q.pick;
  let guests = ''; try { guests = await tableUrl(s, ev, 'q-' + q.id); await openTable(s, ev, q, origin || SITE()); } catch (err) { console.error('table guests', err); } // the holder's page for the people they bring; the table stands without it
  if (await s.create('sent/enq/' + q.id + '/confirm', { at: now() })) {
    if (emailStatus().connected) q.table.mail = await sendConfirm(q, { ...p, guests }, e);
    if (waStatus().connected && lineReady(wset, line) && tpl.projectId && tpl.version && phone && p.event && p.line) q.table.wa = await waSend(s, phone, tpl, p, line, { ev: q.eventId, kind: 'tableOk', qid: q.id });
  }
  await s.set('enquiries/' + q.id, q); return q;
}

/* ---------- the guest's page ---------- */
async function find(s, key) {
  const ref = await s.get('tableOffer/' + (str(key, 60).replace(/[^A-Za-z0-9_-]/g, '') || '-')), q = ref && await s.get('enquiries/' + ref.enquiryId), ev = q && q.offer && q.offer.token === key && await s.get('events/' + q.eventId);
  return ev ? { q, ev, e: live(ev) || ev } : null;
}
export async function offerPublic(req, s, url, h) { // h: { limited, ip }
  const gone = (L) => fail(404, L === 'tr' ? 'Bu link artık geçerli değil.' : 'This link is no longer valid.');
  if (req.method === 'GET') {
    const f = await find(s, url.searchParams.get('t') || ''); if (!f) return gone();
    const { q, ev, e } = f, o = q.offer, st = q.pick ? await pickState(s, ev) : null, info = o.amount > 0 ? await depositInfo(s, ev) : null, state = e.eventStatus === 'cancelled' && !q.table ? 'closed' : offerState(q);
    return json({ event: { title: e.title, date: e.date || '', time: e.time || '', venue: e.venue || '' }, name: q.name.split(' ')[0], table: q.pickLabel || '', area: o.area, party: q.party || 1, suggested: !!o.suggested, asked: (q.asked && q.asked.label) || '', amount: o.amount, currency: o.currency, kind: o.kind, until: o.until, state, ready: !(o.amount > 0) || !!info, idNo: !!info && info.idNo, askEmail: o.amount > 0 && !q.email, split: (info && info.split) || 0,
      ...(state === 'done' ? { guestsUrl: await tableUrl(s, ev, 'q-' + q.id) } : {}),
      ...(q.split && state === 'part' ? { splitUrl: '/split?t=' + q.split.key } : {}), ...(st ? { plan: { w: st.plan.w, h: st.plan.h, shapes: st.plan.shapes }, pick: q.pick } : {}) }, 200, { 'cache-control': 'no-store' });
  }
  if (req.method !== 'POST') return fail(405, 'Not allowed');
  const b = await body(req), L = b.lang === 'tr' ? 'tr' : 'en', say = (en, tr) => (L === 'tr' ? tr : en);
  if (await h.limited('toffer/' + hash(h.ip), 30, 3600)) return fail(429, say('Too many attempts. Please try again later.', 'Çok fazla deneme. Lütfen biraz sonra tekrar deneyin.'));
  const f = await find(s, str(b.t, 60)); if (!f) return gone(L);
  const { q, ev, e } = f, o = q.offer, { pushTableOffer } = await import('./push.mjs');
  if (offerState(q) !== 'open' || e.eventStatus === 'cancelled') return fail(409, say('This link is closed. Please write to us.', 'Bu link kapandı. Lütfen bize yazın.'), { stale: true });
  if (b.action === 'decline') { // the table is free again; the request goes back to HQ, which can suggest another one
    if (await s.get('offerPaid/' + q.id)) return fail(409, say('This table is already being confirmed.', 'Bu masa şu an onaylanıyor.'), { stale: true });
    if (q.pick && !q.asked) q.asked = { id: q.pick, label: q.pickLabel || q.pick };
    o.declined = now(); o.table = q.pickLabel || ''; delete q.pick; delete q.pickLabel; q.status = 'new'; q.updatedAt = now();
    await s.set('enquiries/' + q.id, q); pushTableOffer(q, 'declined'); return json({ ok: true, state: 'declined' });
  }
  if (b.action === 'accept') {
    if (o.amount > 0) return fail(400, say('This table is confirmed by payment.', 'Bu masa ödemeyle kesinleşir.'));
    if (!(await s.create('offerPaid/' + q.id, { by: 'accept', at: now() }))) return fail(409, say('This table is already confirmed.', 'Bu masa zaten onaylandı.'), { stale: true });
    o.accepted = now(); await bookOffer(s, q, url.origin); pushTableOffer(q, 'accepted'); return json({ ok: true, state: 'done' });
  }
  if (b.action !== 'pay' || !(o.amount > 0)) return fail(400, 'Bad request');
  if (b.terms !== true) return fail(400, say('Please accept the payment and cancellation terms to continue.', 'Devam etmek için ödeme ve iptal koşullarını kabul edin.'));
  const info = await depositInfo(s, ev); if (!info) return fail(409, say('Payment is not open right now. Please write to us.', 'Ödeme şu an açık değil. Lütfen bize yazın.'));
  const identity = info.idNo ? identityOf(b) : ''; if (info.idNo && !identity) return fail(400, say('Please enter a valid T.C. identity number, or tick that you do not have one.', 'Lütfen geçerli bir T.C. kimlik numarası girin ya da T.C. vatandaşı olmadığınızı işaretleyin.'));
  // a table HQ added by hand may come without an e-mail: the payment provider needs one, and the confirmation goes there
  const email = q.email ? '' : normEmail(b.email); if (!q.email && !emailOk(email)) return fail(400, say('Please enter a valid email.', 'Lütfen geçerli bir e-posta gir.'));
  const people = int(b.split, 0, 99, 0);
  if (people > 1 && (people > info.split || o.amount < people)) return fail(400, say('This payment cannot be split between that many people.', 'Bu ödeme bu kadar kişiye bölünemez.'));
  if (email) { q.email = email; if (q.contactId) await fillCard(s, q.contactId, { email }, { soft: true }); }
  const r = await startOffer(s, ev, q, { origin: url.origin, ip: h.ip, identity, lang: L, split: people });
  if (r.error === 'review') return fail(409, say('Your last payment is still being checked. Please wait a few minutes.', 'Son ödemen hâlâ kontrol ediliyor. Lütfen birkaç dakika bekle.'));
  return r.error ? fail(502, say('The payment page could not be opened. Please try again.', 'Ödeme sayfası açılamadı. Lütfen tekrar deneyin.')) : json({ ok: true, url: r.url });
}
// Scheduled run: HQ hears once about every offer whose time ran out. The table stays on hold until HQ decides.
export async function offerLapse(s) {
  let n = 0; const { pushTableOffer } = await import('./push.mjs');
  for (const q of (await all('enquiries/')).filter((x) => x.offer && !x.offer.lapsed && offerState(x) === 'late')) { q.offer.lapsed = now(); await s.set('enquiries/' + q.id, q); pushTableOffer(q, 'late'); n += 1; }
  return { late: n };
}
