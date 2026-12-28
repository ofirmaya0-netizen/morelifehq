// Invoices for ticket sales (e-Arşiv / e-Fatura). Every order paid online gets one invoice record; door sales, the rest of
// a deposit taken at the venue and table payments only when they are switched on. Nothing here changes an order or a
// payment, and an invoice problem never stops a sale.
// Three ways to issue, chosen in Muhasebe → Faturalar:
//   'manual'   — the records wait in HQ and in a CSV for the accountant, who issues them in their own program and writes the
//                invoice number (and, if they like, the PDF link) back;
//   'parasut'  — HQ issues them through Paraşüt, which signs them and reports them to GİB; the buyer gets a link to the PDF;
//   'uyumsoft' — HQ issues them through the company's own Uyumsoft e-Fatura / e-Arşiv account (uyumsoft.mjs), the same
//                account and series the accountant uses; the buyer gets a link to the PDF, which HQ keeps a copy of.
// Prices on the site include KDV: each line's KDV is taken out of what the buyer paid, so an invoice adds up to the payment.
import crypto from 'node:crypto';
import { all, pool } from './store.mjs';
import { json, fail, now, str, body, istToday, csv } from './util.mjs';
import { SITE_URL, live } from './model.mjs';
import { sendInvoiceMail, emailStatus } from './email.mjs';
import * as U from './uyumsoft.mjs';

const r2 = (n) => Math.round(n * 100) / 100, r4 = (n) => Math.round(n * 10000) / 10000;
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const sha = (v) => crypto.createHash('sha256').update(String(v)).digest('hex').slice(0, 32);
const b64u = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const VAT_RATES = [20, 10, 1, 0];
export const PAY_TYPES = [['ODEMEARACISI', 'Ödeme aracısı (iyzico)'], ['KREDIKARTI/BANKAKARTI', 'Kredi / banka kartı'], ['EFT/HAVALE', 'EFT / havale'], ['DIGER', 'Diğer']];
const DEFAULTS = { mode: 'off', ticketVat: 20, feeVat: 20, door: false, tables: false, payType: 'ODEMEARACISI', payPlatform: 'iyzico', companyId: '', accountId: '', city: 'İstanbul', district: 'Merkez', series: '', since: '' };
export const invSettings = async (s) => ({ ...DEFAULTS, ...((await s.get('settings/invoicing')) || {}) });
// An e-Arşiv invoice can be cancelled for a few days after it is issued; after that a refund needs a return document.
const CANCEL_DAYS = 7;
const AUTO = ['parasut', 'uyumsoft']; // methods where HQ issues the invoice itself
const NAMES = { parasut: 'Paraşüt', uyumsoft: 'Uyumsoft' };
const pdfKey = (inv) => 'invpdf/' + tagOf(inv); // HQ's copy of a Uyumsoft PDF (left out of backups: Uyumsoft holds the original)
const OPEN = ['manual', 'queued', 'failed', 'check']; // not issued yet
const LIVE = OPEN.concat(['working', 'issued']); // neither cancelled nor void
const tagOf = (inv) => inv.orderId + '~' + inv.kind;
const keyOf = (inv) => 'invoices/' + tagOf(inv);
// a membership order has no event: the club stands in its place
const evOf = async (s, eid) => (eid === 'club' ? (await import('./club.mjs')).clubEvent(s) : s.get('events/' + eid));
const refundedOf = (o) => r2((o.refunds || []).reduce((n, x) => n + (x.amount || 0), 0));
const dayOf = (iso) => new Date(Date.parse(iso || now()) + 3 * 3600 * 1000).toISOString().slice(0, 10); // the Istanbul date
const total = (lines) => r2(lines.reduce((n, l) => n + r2(l.gross * l.qty), 0));
export const invoicesOf = async (orderId) => (await all('invoices/' + orderId + '~')).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
const ticketsOfOrder = async (s, o) => (await pool(o.tickets || [], 8, (tid) => s.get('tickets/' + o.eventId + '/' + tid))).filter(Boolean);

/* ---------- what is invoiced ---------- */
// Money a buyer paid More Life: an online ticket order always; a door sale, the rest of a deposit collected at the venue and
// a table payment only when switched on (a table may be the venue's sale, which the venue invoices). Free and comp never.
function wanted(set, o, kind) {
  if (set.mode === 'off') return false;
  if (kind === 'rest') return !!set.door && !!o.collected && o.collected.amount > 0;
  if (!(o.total > 0) || o.provider === 'free' || o.channel === 'comp') return false;
  if (o.channel === 'boxoffice') return !!set.door;
  if (o.enquiryId) return !!set.tables;
  return o.channel === 'online';
}
// The buyer as the invoice names them: the company when the buyer asked for a company invoice, otherwise the person.
// A person without an address is invoiced at the default city in the settings (the accountant decides which).
function buyerOf(o) {
  const a = {}; for (const x of o.answers || []) a[x.id] = x.value;
  const reach = { email: o.buyer.email || '', phone: o.buyer.phone || '', person: o.buyer.name };
  if (a['inv-company'] && a['inv-no']) return { kind: 'company', name: a['inv-company'], taxNo: a['inv-no'], taxOffice: a['inv-office'] || '', address: a['inv-address'] || '', city: a['inv-city'] || '', country: 'Türkiye', abroad: false, ...reach };
  const country = String(o.buyer.country || '').trim(), abroad = !!country && !/^(tr|tur|turkey|türkiye|turkiye)$/i.test(country);
  return { kind: 'person', name: o.buyer.name, taxNo: '', taxOffice: '', address: '', city: o.buyer.city || '', country, abroad, ...reach };
}
// The lines: what the buyer paid, line by line, less what went back before the invoice was issued. A refunded ticket drops
// out with its share of the service fee; a resold ticket drops out but its fee stays (its holder got the ticket price back).
// → { lines: [{ name, qty, gross (unit price with KDV), vat, fee? }], total, kept (money kept on the order) }
function linesOf(o, ts, kind, set, title) {
  const name = (n) => ((title ? title + ' · ' : '') + n).slice(0, 150);
  if (kind === 'rest') { const lines = o.items.filter((i) => i.unitDue > 0).map((i) => ({ name: name(i.name + ' · kalan ödeme'), qty: i.qty, gross: i.unitDue, vat: set.ticketVat })), t = total(lines); return { lines, total: t, kept: t }; }
  const lines = []; let fee = 0;
  for (const it of o.items) {
    const per = it.admits || 1, units = it.qty * per, pay = it.unitPay != null ? it.unitPay : it.unitNet;
    const mine = ts.filter((t) => t.typeId === it.typeId && (t.table || '') === (it.table || ''));
    const valid = mine.length ? mine.filter((t) => t.status === 'valid').length : units, feeKept = mine.length ? mine.filter((t) => t.status === 'valid' || t.resoldTo).length : units;
    if (pay > 0 && valid > 0) {
      const n = name(it.name + (pay < it.unitNet ? ' · ön ödeme' : ''));
      if (valid === units) lines.push({ name: n, qty: it.qty, gross: pay, vat: set.ticketVat });
      else if (valid % per === 0) lines.push({ name: n, qty: valid / per, gross: pay, vat: set.ticketVat });
      else lines.push({ name: n + ' (' + valid + '/' + units + ' kişi)', qty: 1, gross: r2(pay * it.qty * valid / units), vat: set.ticketVat });
    }
    fee += (it.unitFee || 0) * it.qty * (units ? feeKept / units : 0);
  }
  fee = r2(fee); if (fee > 0) lines.push({ name: 'Hizmet bedeli', qty: 1, gross: fee, vat: set.feeVat, fee: true });
  let t = total(lines); const kept = r2(o.total - refundedOf(o)), diff = r2(kept - t);
  if (diff && Math.abs(diff) <= 0.05 && lines.length) { // kuruş lost to per-ticket rounding goes on a single-quantity line
    const one = lines.find((l) => l.qty === 1) || lines[lines.length - 1];
    if (one.qty !== 1) { one.name = one.qty + ' × ' + one.name; one.gross = r2(one.gross * one.qty); one.qty = 1; }
    one.gross = r2(one.gross + diff); t = total(lines);
  }
  return { lines, total: t, kept };
}
// KDV taken out of each line: the unit price without KDV to four decimals (Paraşüt works from it), line sums to the kuruş.
function withTax(lines) {
  let net = 0, vat = 0, gross = 0;
  const out = lines.map((l) => { const g = r2(l.gross * l.qty), n = r2(g / (1 + l.vat / 100)), v = r2(g - n); net += n; vat += v; gross += g; return { ...l, unitNet: r4(l.gross / (1 + l.vat / 100)), lineGross: g, lineNet: n, lineVat: v }; });
  return { lines: out, net: r2(net), vat: r2(vat), gross: r2(gross) };
}
// Puts the lines on a record and says what happens to it next.
function shape(inv, L, provider) {
  const tx = withTax(L.lines);
  Object.assign(inv, { lines: tx.lines, net: tx.net, vat: tx.vat, total: tx.gross, kept: L.kept, note: '' });
  if (!tx.lines.length || L.kept <= 0) { inv.status = 'void'; inv.note = 'Fatura kesilmeden önce iade edildi; fatura gerekmiyor.'; }
  else if (Math.abs(L.kept - tx.gross) > 0.05) { inv.status = 'check'; inv.note = 'Fatura satırları (' + tx.gross.toFixed(2) + ') siparişte kalan tutarla (' + L.kept.toFixed(2) + ') tutmuyor; büyük ihtimalle bilet iptal edilmeden para iadesi yapıldı. Tutarı kontrol edip faturayı elle kesin.'; }
  else inv.status = AUTO.includes(provider) ? 'queued' : 'manual';
  return inv;
}
// The TCMB buying rate for an order in a foreign currency (the invoice states the TRY value). null when it cannot be read.
async function fxRate(cur) {
  if (!cur || cur === 'TRY') return 1;
  if (process.env.HQ_FX_TEST) { const m = new RegExp(cur + ':([\\d.]+)').exec(process.env.HQ_FX_TEST); return m ? +m[1] : null; }
  try {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 4000), r = await fetch('https://www.tcmb.gov.tr/kurlar/today.xml', { signal: ctl.signal }), x = await r.text(); clearTimeout(t);
    const m = new RegExp('CurrencyCode="' + cur + '"[\\s\\S]*?<ForexBuying>([\\d.]+)</ForexBuying>').exec(x); return m ? +m[1] : null;
  } catch { return null; }
}

/* ---------- when money comes in or goes back ---------- */
// A paid order (kind 'sale'), a deposit order's rest taken at the venue ('rest'), or a sale invoiced again after a cancel
// ('sale2', 'sale3'…). One record per order and kind, created atomically: a payment reported twice is invoiced once.
export async function invoiceQueue(s, e, o, kind = 'sale', opt = {}) {
  try {
    const set = await invSettings(s), base = kind.startsWith('sale') ? 'sale' : 'rest';
    if (set.mode === 'off' || !(opt.force || wanted(set, o, base))) return null;
    if (base === 'rest' && !(o.collected && o.collected.amount > 0)) return null;
    const k = 'invoices/' + o.id + '~' + kind; if (await s.get(k)) return null;
    const ev = live(e) || e || {}, at = base === 'rest' ? o.collected.at : o.paidAt || o.createdAt, provider = AUTO.includes(set.mode) ? set.mode : 'manual';
    const how = base === 'rest' ? o.collected.method : o.channel === 'boxoffice' ? o.method : '';
    const inv = shape({ orderId: o.id, eventId: o.eventId, orderNo: o.no, orderToken: o.token, kind, status: '', provider, lang: o.lang === 'tr' ? 'tr' : 'en',
      buyer: buyerOf(o), currency: o.currency || 'TRY', rate: null, paidAt: at, payDate: dayOf(at), online: base === 'sale' && o.channel === 'online',
      method: how ? (how === 'card' ? 'Kapıda kart' : 'Kapıda nakit') : 'Online · ' + (o.provider === 'iyzico' ? 'iyzico' : o.provider), payRef: (o.payment && o.payment.ref) || '',
      event: { title: ev.title || '', date: ev.date || '' }, number: '', doc: '', pdf: '', p: {}, attempts: 0, error: '', returns: [], createdAt: now(), updatedAt: now(), ...(opt.by ? { addedBy: opt.by } : {}), ...(opt.replaces ? { replaces: opt.replaces } : {}) },
    linesOf(o, base === 'sale' ? await ticketsOfOrder(s, o) : [], base, set, ev.title), provider);
    if (inv.currency !== 'TRY') inv.rate = await fxRate(inv.currency);
    if (!(await s.create(k, inv))) return null;
    await marks(s, inv);
    return inv;
  } catch (err) { console.error('invoice queue', err); return null; }
}
// Small markers beside the records: the work queue (invq/), problems for the health check (invFail/) and refunds that
// still need a return document (invRet/). Listing them is cheap; reading every invoice is not.
async function marks(s, inv) {
  const t = tagOf(inv);
  if (inv.status === 'queued' || inv.status === 'working') await s.set('invq/' + t, { at: now() }); else await s.del('invq/' + t);
  if (inv.status === 'failed' || inv.status === 'check') await s.set('invFail/' + t, { at: now() }); else await s.del('invFail/' + t);
  if ((inv.returns || []).some((x) => !x.done) && inv.status === 'issued') await s.set('invRet/' + t, { at: now() }); else await s.del('invRet/' + t);
}
async function save(s, inv) { inv.updatedAt = now(); await s.set(keyOf(inv), inv); await marks(s, inv); }
const nextKind = (list) => 'sale' + (list.filter((x) => x.kind.startsWith('sale')).length + 1);

// After money went back to the buyer. An invoice not issued yet follows the order. An issued Paraşüt invoice, or an
// e-Arşiv invoice issued through Uyumsoft, is cancelled within the cancel window and issued again for what was kept;
// otherwise the refund is listed for the accountant, who documents the return (or cancels and re-issues in their own program).
export async function invoiceRefunded(s, e, o) {
  try {
    const set = await invSettings(s), list = await invoicesOf(o.id), cur = list.filter((x) => x.kind.startsWith('sale') && LIVE.includes(x.status)).pop();
    if (!cur) return;
    // Uyumsoft did not answer the last send: whether the invoice exists is found out first (see uyStep)
    if (cur.status === 'working' || (cur.provider === 'uyumsoft' && cur.p && cur.p.sending)) { cur.refundAfter = true; return save(s, cur); } // decided once the method has finished
    const ev = live(e) || e || {}, L = linesOf(o, await ticketsOfOrder(s, o), 'sale', set, ev.title);
    if (OPEN.includes(cur.status)) {
      const before = JSON.stringify(cur.lines); shape(cur, L, cur.provider);
      if (cur.p && cur.p.invoice && JSON.stringify(cur.lines) !== before) cur.p.stale = true; // the draft in Paraşüt still has the old lines
      return save(s, cur);
    }
    const back = r2(cur.total - L.kept - (cur.returns || []).reduce((n, x) => n + x.amount, 0));
    if (back <= 0.004) return;
    const fresh = Date.now() - Date.parse(cur.issuedAt) < CANCEL_DAYS * 864e5;
    if (cur.provider === 'parasut' && fresh && cur.p && cur.p.invoice && set.mode === 'parasut' && await connected(s, set)) {
      try {
        await papi(s, set, 'DELETE', '/sales_invoices/' + cur.p.invoice + '/cancel');
        cur.status = 'cancelled'; cur.cancelledAt = now(); cur.note = 'İade sonrası Paraşüt’te iptal edildi.'; await save(s, cur);
        if (L.kept > 0) await invoiceQueue(s, e, o, nextKind(list), { force: true, replaces: cur.kind });
        return;
      } catch (err) { cur.error = 'Paraşüt’te iptal edilemedi: ' + String(err.message || err).slice(0, 200); }
    }
    // an e-Fatura is not cancelled from here: the buyer's company documents the return with its own return invoice
    if (cur.provider === 'uyumsoft' && fresh && cur.doc === 'e-arsiv' && cur.p && cur.p.id && set.mode === 'uyumsoft' && U.uyEnv().ready) {
      try {
        await U.cancelEArchive(uyConn(await uyState(s)), cur.p.id);
        cur.status = 'cancelled'; cur.cancelledAt = now(); cur.note = 'İade sonrası Uyumsoft’ta iptal edildi.'; await save(s, cur); await s.delBin(pdfKey(cur));
        if (L.kept > 0) await invoiceQueue(s, e, o, nextKind(list), { force: true, replaces: cur.kind });
        return;
      } catch (err) { cur.error = 'Uyumsoft’ta iptal edilemedi: ' + String(err.message || err).slice(0, 200); }
    }
    cur.returns = (cur.returns || []).concat({ at: now(), amount: back, fresh, done: false });
    await save(s, cur);
  } catch (err) { console.error('invoice refund', err); }
}
// The record made again from the order as it is now (after a refund that came while its outcome was open). → false when
// nothing is left to send this way (it became void, or needs checking).
async function reshapeFromOrder(s, set, inv) {
  inv.refundAfter = false;
  const o = await s.get('orders/' + inv.eventId + '/' + inv.orderId), e = await evOf(s, inv.eventId), base = inv.kind.startsWith('sale') ? 'sale' : 'rest';
  if (o && e) shape(inv, linesOf(o, base === 'sale' ? await ticketsOfOrder(s, o) : [], base, set, (live(e) || e).title), inv.provider);
  if (inv.status !== 'queued') { await save(s, inv); return false; }
  return true;
}
// The end of issuing by either method: the buyer gets the invoice, and a refund that came meanwhile is dealt with.
async function done(s, inv) {
  inv.status = 'issued'; inv.issuedAt = now(); inv.error = '';
  await save(s, inv); await mailBuyer(s, inv);
  if (inv.refundAfter) {
    inv.refundAfter = false; await save(s, inv);
    const o = await s.get('orders/' + inv.eventId + '/' + inv.orderId), e = await evOf(s, inv.eventId);
    if (o && e) await invoiceRefunded(s, e, o);
  }
}

/* ---------- Paraşüt ---------- */
// Paraşüt signs in with OAuth (authorization code + PKCE) on id.parasut.com. The app's client id and secret are Netlify
// environment variables; the tokens it hands back live in config/ (left out of backups). Refresh tokens rotate and lapse
// after 30 days without use, so the scheduled run refreshes a quiet connection now and then.
const PAPI = () => (process.env.PARASUT_API_URL || 'https://api.parasut.com').replace(/\/$/, '');
const PID = () => (process.env.PARASUT_ID_URL || 'https://id.parasut.com/realms/parasut/protocol/openid-connect').replace(/\/$/, '');
export const parasutEnv = () => ({ ready: !!(process.env.PARASUT_CLIENT_ID && process.env.PARASUT_CLIENT_SECRET), missing: ['PARASUT_CLIENT_ID', 'PARASUT_CLIENT_SECRET'].filter((k) => !process.env[k]) });
const callbackUrl = (origin) => origin + '/api/hq/invoices/parasut/callback';
const CUR = { TRY: 'TRL', EUR: 'EUR', USD: 'USD', GBP: 'GBP' };
async function connected(s, set) { const t = await s.get('config/parasut'); return !!(t && t.refresh && !t.broken && set.companyId && parasutEnv().ready); }
async function tokenCall(params) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(PID() + '/token', { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams({ client_id: process.env.PARASUT_CLIENT_ID || '', client_secret: process.env.PARASUT_CLIENT_SECRET || '', ...params }).toString() });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) { const err = new Error('Paraşüt girişi reddedildi' + (j.error ? ' (' + j.error + ')' : ' (HTTP ' + r.status + ')') + '.'); err.code = j.error || 'http_' + r.status; throw err; }
    return { access: j.access_token, accessExp: Date.now() + Math.max(30, +j.expires_in || 300) * 1000, refresh: j.refresh_token || '' };
  } finally { clearTimeout(timer); }
}
// A valid access token. One refresh at a time: refresh tokens rotate, so two refreshes at once would lock each other out.
async function accessToken(s, force) {
  let t = await s.get('config/parasut');
  if (!t || !t.refresh) throw Object.assign(new Error('Paraşüt bağlı değil.'), { offline: true });
  if (!force && t.access && t.accessExp - Date.now() > 30000) return t.access;
  for (let i = 0; i < 12; i++) {
    if (await s.create('config/parasutLock', { at: now() })) break;
    const l = await s.get('config/parasutLock'); if (l && Date.now() - Date.parse(l.at) > 20000) { await s.del('config/parasutLock'); continue; }
    await sleep(500); t = await s.get('config/parasut');
    if (t && t.access && t.accessExp - Date.now() > 30000 && !force) return t.access;
    if (i === 11) throw Object.assign(new Error('Paraşüt oturumu yenilenemedi, birazdan tekrar denenecek.'), { offline: true });
  }
  try {
    t = await s.get('config/parasut');
    const n = await tokenCall({ grant_type: 'refresh_token', refresh_token: t.refresh });
    t = { ...t, access: n.access, accessExp: n.accessExp, refresh: n.refresh || t.refresh, refreshedAt: now(), broken: null };
    await s.set('config/parasut', t); return t.access;
  } catch (err) {
    if (err.code === 'invalid_grant') { t.broken = { at: now(), error: 'Paraşüt bağlantısı sona erdi; yeniden bağlanın.' }; t.access = ''; await s.set('config/parasut', t); }
    throw Object.assign(err, { offline: true });
  } finally { await s.del('config/parasutLock'); }
}
async function papi(s, set, method, path, payload) {
  const tok = await accessToken(s), ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 9000);
  try {
    const r = await fetch(PAPI() + '/v4/' + encodeURIComponent(set.companyId) + path, { method, signal: ctl.signal, headers: { authorization: 'Bearer ' + tok, accept: 'application/json', ...(payload ? { 'content-type': 'application/json' } : {}) }, body: payload ? JSON.stringify(payload) : undefined });
    const j = r.status === 204 ? {} : await r.json().catch(() => ({}));
    if (!r.ok) { const msg = (j.errors || []).map((x) => [x.title, x.detail].filter(Boolean).join(': ')).filter(Boolean).join(' · ') || 'HTTP ' + r.status; throw Object.assign(new Error('Paraşüt: ' + msg), { status: r.status, offline: r.status === 401 || r.status >= 500 }); }
    return j;
  } catch (err) { if (err.name === 'AbortError') throw Object.assign(new Error('Paraşüt yanıt vermedi.'), { offline: true }); throw err; }
  finally { clearTimeout(timer); }
}
// The two products the lines point to, made once per Paraşüt company.
async function products(s, set) {
  const c = (await s.get('config/parasutProducts')) || {};
  if (c.companyId === set.companyId && c.ticket && c.fee) return c;
  const mk = async (name, vat) => (await papi(s, set, 'POST', '/products', { data: { type: 'products', attributes: { name, vat_rate: vat, unit: 'Adet', currency: 'TRL', inventory_tracking: false } } })).data.id;
  const out = { companyId: set.companyId, ticket: await mk('Etkinlik bileti', set.ticketVat) }; out.fee = await mk('Hizmet bedeli', set.feeVat);
  await s.set('config/parasutProducts', out); return out;
}
// The customer card in Paraşüt: a company is found by its tax number, a person by the e-mail HQ last used for them.
async function contactFor(s, set, inv) {
  const b = inv.buyer, ck = 'config/parasutContact/' + sha(set.companyId + '|' + (b.kind === 'company' ? 'v' + b.taxNo : 'e' + (b.email || b.name) + '|' + b.name));
  const c = await s.get(ck); if (c && c.id) return c.id;
  if (b.kind === 'company') { const j = await papi(s, set, 'GET', '/contacts?filter[tax_number]=' + encodeURIComponent(b.taxNo) + '&page[size]=1'); if (j.data && j.data[0]) { await s.set(ck, { id: j.data[0].id }); return j.data[0].id; } }
  const j = await papi(s, set, 'POST', '/contacts', { data: { type: 'contacts', attributes: { name: b.name, email: b.email || undefined, phone: b.phone || undefined, contact_type: b.kind === 'company' ? 'company' : 'person', account_type: 'customer',
    tax_number: b.taxNo || undefined, tax_office: b.taxOffice || undefined, address: b.address || undefined, city: b.city || set.city, district: set.district, is_abroad: !!b.abroad } } });
  await s.set(ck, { id: j.data.id }); return j.data.id;
}
function salesInvoice(inv, set, prod) {
  const b = inv.buyer, today = istToday();
  return { data: { type: 'sales_invoices', attributes: { item_type: 'invoice', description: (inv.orderNo + ' · ' + inv.event.title).slice(0, 250), issue_date: today, due_date: today, currency: CUR[inv.currency] || 'TRL', exchange_rate: inv.currency === 'TRY' ? 1 : inv.rate,
    order_no: inv.orderNo, order_date: inv.payDate, billing_address: b.address || undefined, billing_phone: b.phone || undefined, tax_office: b.taxOffice || undefined, tax_number: b.taxNo || undefined, city: b.city || set.city, district: set.district, is_abroad: !!b.abroad },
    relationships: { contact: { data: { type: 'contacts', id: inv.p.contact } }, details: { data: inv.lines.map((l) => ({ type: 'sales_invoice_details', attributes: { quantity: l.qty, unit_price: l.unitNet, vat_rate: l.vat, description: l.name },
      relationships: { product: { data: { type: 'products', id: l.fee ? prod.fee : prod.ticket } } } })) } } } };
}
// One step of issuing through Paraşüt. Every id is saved as soon as Paraşüt returns it, so a step that stops halfway
// continues where it was instead of making the customer or the invoice twice.
async function step(s, set, inv) {
  const P = (m, p, b) => papi(s, set, m, p, b);
  try {
    if (inv.status === 'queued') {
      inv.attempts = (inv.attempts || 0) + 1; inv.error = '';
      if (inv.currency !== 'TRY' && !inv.rate) { inv.rate = await fxRate(inv.currency); if (!inv.rate) throw Object.assign(new Error('TCMB kuru alınamadı (' + inv.currency + '); birazdan tekrar denenecek.'), { offline: true }); }
      if (inv.p.invoice && inv.p.stale) { try { await P('DELETE', '/sales_invoices/' + inv.p.invoice); } catch (err) { inv.note = 'Paraşüt’te eski taslak fatura silinemedi (' + inv.p.invoice + '); elle silin.'; } inv.p.invoice = ''; inv.p.stale = false; await save(s, inv); }
      const prod = await products(s, set);
      if (!inv.p.contact) { inv.p.contact = await contactFor(s, set, inv); await save(s, inv); }
      if (!inv.p.invoice) { inv.p.invoice = (await P('POST', '/sales_invoices', salesInvoice(inv, set, prod))).data.id; await save(s, inv); }
      // e-Fatura to a buyer registered in GİB's e-Fatura system, e-Arşiv to everyone else
      let to = '';
      if (inv.buyer.kind === 'company' && /^\d{10,11}$/.test(inv.buyer.taxNo)) { const j = await P('GET', '/e_invoice_inboxes?filter[vkn]=' + inv.buyer.taxNo); const box = (j.data || [])[0]; to = (box && box.attributes && box.attributes.e_invoice_address) || ''; }
      const j = to ? await P('POST', '/e_invoices', { data: { type: 'e_invoices', attributes: { scenario: 'basic', to }, relationships: { invoice: { data: { id: inv.p.invoice, type: 'sales_invoices' } } } } })
        : await P('POST', '/e_archives', { data: { type: 'e_archives', attributes: inv.online ? { internet_sale: { url: SITE_URL(), payment_type: set.payType, payment_platform: set.payPlatform || 'iyzico', payment_date: inv.payDate } } : {}, relationships: { sales_invoice: { data: { id: inv.p.invoice, type: 'sales_invoices' } } } } });
      inv.doc = to ? 'e-fatura' : 'e-arsiv'; inv.p.job = j.data.id; inv.status = 'working'; await save(s, inv);
    }
    if (inv.status === 'working') {
      for (let i = 0; i < 4; i++) {
        const j = await P('GET', '/trackable_jobs/' + inv.p.job), st = j.data && j.data.attributes && j.data.attributes.status;
        if (st === 'done') return finish(s, set, inv);
        if (st === 'error') { inv.status = 'failed'; inv.error = 'Paraşüt belgeyi oluşturamadı: ' + ((j.data.attributes.errors || []).join(' · ') || 'bilinmeyen hata'); inv.p.job = ''; return save(s, inv); }
        await sleep(1200);
      }
      return save(s, inv); // still running: the next run asks again
    }
  } catch (err) {
    inv.error = String(err.message || err).slice(0, 300);
    if (!err.offline && inv.status === 'queued' && inv.attempts >= 3) inv.status = 'failed'; // a connection problem waits; a refusal stops after three tries
    await save(s, inv);
  }
}
async function finish(s, set, inv) {
  const j = await papi(s, set, 'GET', '/sales_invoices/' + inv.p.invoice + '?include=active_e_document'), a = j.data.attributes || {};
  const rel = j.data.relationships && j.data.relationships.active_e_document && j.data.relationships.active_e_document.data, doc = rel && (j.included || []).find((x) => x.id === rel.id && x.type === rel.type);
  inv.p.edoc = rel ? rel.id : ''; inv.p.edocType = rel ? rel.type : inv.doc === 'e-fatura' ? 'e_invoices' : 'e_archives';
  inv.number = String((doc && doc.attributes && (doc.attributes.invoice_number || doc.attributes.invoice_no)) || a.invoice_no || ((a.invoice_series || '') + (a.invoice_id || '')) || '');
  if (set.accountId && !inv.p.paid) { // the payment recorded on the invoice, into the account the accountant chose
    try { await papi(s, set, 'POST', '/sales_invoices/' + inv.p.invoice + '/payments', { data: { type: 'payments', attributes: { description: inv.method + ' · ' + inv.orderNo, account_id: set.accountId, date: inv.payDate, amount: inv.total, exchange_rate: inv.currency === 'TRY' ? 1 : inv.rate } } }); inv.p.paid = true; }
    catch (err) { inv.note = 'Tahsilat Paraşüt’e işlenemedi: ' + String(err.message || err).slice(0, 160); }
  }
  return done(s, inv);
}

/* ---------- Uyumsoft ---------- */
// config/uyumsoft (left out of backups): the seller as the Uyumsoft account knows it, the credits left, whether the
// security header carries a timestamp, and the last time Uyumsoft refused the user name and password.
const uyState = async (s) => (await s.get('config/uyumsoft')) || {};
async function uyPatch(s, patch) { const c = { ...(await uyState(s)), ...patch }; await s.set('config/uyumsoft', c); return c; }
const uyConn = (c) => U.liveConn(c.ts);
const sellerOnly = ({ services, user, ...seller }) => seller; // eslint-disable-line no-unused-vars
// The seller on every invoice, read from the Uyumsoft account (again once a week).
async function uySeller(s, conn, c) {
  if (c.seller && c.seller.id && c.sellerAt && Date.now() - Date.parse(c.sellerAt) < 7 * 864e5) return c.seller;
  const w = await U.whoAmI(conn);
  if (!/^\d{10,11}$/.test(w.id)) throw Object.assign(new Error('Uyumsoft hesabında firmanın vergi numarası okunamadı; Uyumsoft’taki firma bilgilerini tamamlayın.'), { refused: true });
  Object.assign(c, await uyPatch(s, { seller: sellerOnly(w), services: w.services, sellerAt: now() }));
  return c.seller;
}
async function uyCredits(s, c) { const cr = await U.credits(uyConn(c)); Object.assign(c, await uyPatch(s, { credits: cr, creditsAt: now() })); return cr; }
// e-Fatura to a company registered in GİB's e-Fatura system (at its receiving mailbox), e-Arşiv to everyone else.
async function uyRoute(conn, inv) {
  const bu = inv.buyer;
  if (bu.kind === 'company' && /^\d{10,11}$/.test(bu.taxNo) && await U.isEInvoiceUser(conn, bu.taxNo)) return { scenario: 'eInvoice', alias: await U.receiverAlias(conn, bu.taxNo) };
  return { scenario: 'eArchive', alias: '' };
}
const noteOf = (inv) => ['Sipariş ' + inv.orderNo, inv.event.title, inv.event.date ? String(inv.event.date).slice(0, 10) : ''].filter(Boolean).join(' · ');
const uyDoc = (inv, set, seller, route, series) => U.invoiceInfo({ uuid: inv.p.uuid, series: series == null ? set.series : series, scenario: route.scenario, alias: route.alias, seller, buyer: inv.buyer, lines: inv.lines, net: inv.net, vat: inv.vat, total: inv.total,
  currency: inv.currency, rate: inv.rate, orderNo: inv.orderNo, payDate: inv.payDate, notes: [noteOf(inv), inv.currency !== 'TRY' && inv.rate ? '1 ' + inv.currency + ' = ' + inv.rate + ' TL (TCMB döviz alış kuru)' : ''],
  internet: inv.online ? { url: SITE_URL(), platform: set.payPlatform || 'iyzico', type: set.payType, paidAt: inv.paidAt } : null, localId: tagOf(inv), city: set.city, district: set.district });
// One step of issuing through Uyumsoft. 'queued': the invoice is sent and Uyumsoft gives it its number. 'working': once
// Uyumsoft reports it signed and on its way to GİB, HQ keeps a copy of the PDF and the buyer gets it.
// The ETTN is chosen and saved before the invoice is sent. After a send that ended without an answer HQ asks Uyumsoft for
// that ETTN before sending again, and Uyumsoft refuses a second invoice with the same ETTN: a sale is never invoiced twice.
async function uyStep(s, set, inv, c, deadline) {
  const conn = uyConn(c);
  try {
    if (inv.status === 'queued') {
      inv.p = inv.p || {};
      if (inv.p.sending) {
        const f = await U.findInvoice(conn, inv.p.uuid);
        if (f) { Object.assign(inv.p, { id: inv.p.uuid, sending: '' }); inv.number = f.number || inv.number; inv.status = 'working'; inv.error = ''; return save(s, inv); }
        inv.p.sending = '';
        if (inv.refundAfter && !(await reshapeFromOrder(s, set, inv))) return;
      }
      inv.attempts = (inv.attempts || 0) + 1; inv.error = '';
      if (inv.currency !== 'TRY' && !inv.rate) { inv.rate = await fxRate(inv.currency); if (!inv.rate) throw Object.assign(new Error('TCMB kuru alınamadı (' + inv.currency + '); birazdan tekrar denenecek.'), { offline: true }); }
      const seller = await uySeller(s, conn, c), route = await uyRoute(conn, inv);
      if (!inv.p.uuid) inv.p.uuid = crypto.randomUUID();
      inv.p.sending = now(); await save(s, inv);
      let r;
      try { r = await U.sendInvoice(conn, uyDoc(inv, set, seller, route)); }
      catch (err) {
        const f = err.dup ? await U.findInvoice(conn, inv.p.uuid).catch(() => null) : null; // refused as a repeat: the first send went through after all
        if (!f) { if (!err.unknown) inv.p.sending = ''; throw err; }
        r = { id: inv.p.uuid, number: f.number, scenario: route.scenario };
      }
      Object.assign(inv.p, { sending: '', id: r.id || inv.p.uuid, sentAt: now() });
      inv.number = r.number || inv.number; inv.doc = (r.scenario || route.scenario) === 'eInvoice' ? 'e-fatura' : 'e-arsiv'; inv.status = 'working';
      await save(s, inv);
      if (c.broken || conn.switched) Object.assign(c, await uyPatch(s, { broken: null, ...(conn.switched ? { ts: conn.ts } : {}) }));
      if (creditsView(c.credits).some((x) => x.invoice && x.left < 25)) await uyCredits(s, c).catch(() => {}); // running low: the count shown stays exact
      return;
    }
    if (inv.status === 'working') {
      const st = await U.invoiceStatus(conn, inv.p.id); inv.p.state = st.status; inv.error = '';
      if (U.STATE.bad.includes(st.status)) { inv.status = 'failed'; inv.error = 'Uyumsoft faturayı kesemedi (' + st.status + (st.message ? ': ' + st.message : '') + '). Uyumsoft’taki kaydı muhasebeciyle kontrol edin.'; return save(s, inv); }
      if (U.STATE.gone.includes(st.status)) { inv.status = 'cancelled'; inv.cancelledAt = now(); inv.note = 'Uyumsoft’ta iptal edilmiş.'; return save(s, inv); }
      if (U.STATE.ok.includes(st.status) && deadline - Date.now() > 1500) {
        if (!inv.number) { const f = await U.findInvoice(conn, inv.p.id).catch(() => null); if (f && f.number) inv.number = f.number; }
        const pdf = await U.invoicePdf(conn, inv.p.id);
        if (pdf) { await s.setBin(pdfKey(inv), pdf, 'application/pdf'); return done(s, inv); }
      }
      return save(s, inv); // still on its way: asked again on the next run
    }
  } catch (err) {
    inv.error = String(err.message || err).slice(0, 300);
    if (err.auth) Object.assign(c, await uyPatch(s, { broken: { at: now(), error: inv.error } }));
    if (err.credit) await uyCredits(s, c).catch(() => {});
    if (!err.offline && !err.credit && inv.status === 'queued' && inv.attempts >= 3) inv.status = 'failed'; // a refusal stops after three tries
    await save(s, inv);
  }
}
// The PDF of an invoice issued through Uyumsoft: HQ's copy, fetched again from Uyumsoft when it is missing.
async function uyPdf(s, inv) {
  const have = await s.getBin(pdfKey(inv)); if (have) return have.buf;
  if (!inv.p || !inv.p.id || !U.uyEnv().ready) return null;
  try { const pdf = await U.invoicePdf(uyConn(await uyState(s)), inv.p.id); if (pdf) await s.setBin(pdfKey(inv), pdf, 'application/pdf'); return pdf; } catch { return null; }
}
const pdfResponse = (buf, inv) => new Response(buf, { status: 200, headers: { 'content-type': 'application/pdf', 'content-disposition': 'inline; filename="' + (inv.number || 'fatura') + '.pdf"', 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex' } });
// Credits per product of the Uyumsoft contract; only the invoice ones are counted down by HQ (storage is in GB).
const CREDIT_NAMES = { eInvoice: 'e-Fatura', eArchive: 'e-Arşiv', gibArchiveInvoice: 'Arşiv alanı', eLedger: 'e-Defter', eDespatch: 'e-İrsaliye', eSmm: 'e-SMM', eVoucher: 'e-SMM' };
const forInvoices = (x) => /invoice|archive|fatura|ar[sş]iv/i.test(x.product) && !/^gib/i.test(x.product) && !/^(gb|mb|kb)$/i.test(x.unit || '');
const creditsView = (list) => (list || []).map((x) => ({ ...x, name: CREDIT_NAMES[x.product] || x.product, invoice: forInvoices(x) }));
const uyView = (c) => ({ ...U.uyEnv(), seller: c.seller ? { name: U.sellerName(c.seller), id: c.seller.id, taxOffice: c.seller.taxOffice, city: [c.seller.address && c.seller.address.district, c.seller.address && c.seller.address.city].filter(Boolean).join(' / ') } : null,
  services: c.services || null, credits: creditsView(c.credits), creditsAt: c.creditsAt || '', broken: c.broken || null, checkedAt: c.checkedAt || '', checkedBy: c.checkedBy || '' });

// The scheduled invoice run and the "Şimdi kes" button: works through the queue until the time budget is spent. Sends come
// first and status checks after, so Uyumsoft has a moment between the two. A record waits for whichever method made it:
// one still being issued is finished by it, and a queued one goes to the method chosen now only through "move".
export async function processInvoices(s, opt = {}) {
  const set = await invSettings(s), t0 = Date.now(), budget = opt.budget || 10000, keys = await s.list('invq/');
  if (!AUTO.includes(set.mode) && !keys.length) return { skipped: 'mode' };
  const ready = { parasut: await connected(s, set), uyumsoft: U.uyEnv().ready }, c = ready.uyumsoft ? await uyState(s) : {};
  if (AUTO.includes(set.mode) && !ready[set.mode]) return { skipped: 'not connected', waiting: keys.length };
  if (set.mode === 'parasut') { const t = await s.get('config/parasut'); if (!t.refreshedAt || Date.now() - Date.parse(t.refreshedAt) > 5 * 864e5) await accessToken(s, true).catch(() => {}); } // an unused refresh token lapses after 30 days
  if (set.mode === 'uyumsoft' && (!c.creditsAt || Date.now() - Date.parse(c.creditsAt) > 6 * 3600e3)) await uyCredits(s, c).catch(() => {});
  const seen = new Map();
  for (const phase of ['queued', 'working']) for (const qk of keys) {
    if (Date.now() - t0 > budget) break;
    const tag = qk.slice(5), inv = await s.get('invoices/' + tag);
    if (!inv || !['queued', 'working'].includes(inv.status) || !AUTO.includes(inv.provider)) { await s.del(qk); continue; }
    if (inv.status !== phase || (inv.provider === 'parasut' && seen.has(tag)) || (inv.status === 'queued' && inv.provider !== set.mode) || !ready[inv.provider]) continue;
    if (!(await s.create('invlock/' + tag, { at: now() }))) { const l = await s.get('invlock/' + tag); if (l && Date.now() - Date.parse(l.at) > 120000) await s.del('invlock/' + tag); continue; }
    try { if (inv.provider === 'parasut') await step(s, set, inv); else await uyStep(s, set, inv, c, t0 + budget); } finally { await s.del('invlock/' + tag); }
    seen.set(tag, inv.status);
  }
  const out = { issued: 0, failed: 0, waiting: (await s.list('invq/')).length };
  for (const st of seen.values()) if (st === 'issued') out.issued += 1; else if (st === 'failed') out.failed += 1;
  await s.set('health/invoiceRun', { at: now(), ...out });
  return out;
}

/* ---------- the buyer ---------- */
const invoiceUrl = (inv, origin) => (origin || SITE_URL()) + '/api/public/invoice?t=' + encodeURIComponent(inv.orderToken) + '&k=' + inv.kind;
async function mailBuyer(s, inv) {
  if (!inv.buyer.email || (inv.mail && inv.mail.status === 'sent') || !emailStatus().connected) return;
  if (inv.provider === 'manual' && !inv.pdf) return; // the accountant's own program sends it
  inv.mail = await sendInvoiceMail(inv, invoiceUrl(inv), inv.lang); await s.set(keyOf(inv), inv);
}
// Where the PDF is now: the accountant's link, or a fresh, short-lived link from Paraşüt.
async function pdfUrl(s, inv) {
  if (inv.pdf) return inv.pdf;
  if (inv.provider !== 'parasut' || !inv.p || !inv.p.edoc) return '';
  try { const j = await papi(s, await invSettings(s), 'GET', '/' + (inv.p.edocType || 'e_archives') + '/' + inv.p.edoc + '/pdf'); return (j.data && j.data.attributes && j.data.attributes.url) || ''; } catch { return ''; }
}
// Whether the buyer can open the invoice: the accountant's link, or a document HQ issued itself.
const hasPdf = (x) => !!(x.pdf || (x.p && (x.p.edoc || (x.provider === 'uyumsoft' && x.p.id))));
// For the order page: the invoices the buyer can open.
export async function invoiceLinks(s, o) {
  return (await invoicesOf(o.id)).filter((x) => x.status === 'issued' && hasPdf(x)).map((x) => ({ no: x.number, url: '/api/public/invoice?t=' + encodeURIComponent(o.token) + '&k=' + x.kind }));
}
// GET /api/public/invoice?t=<order key>&k=<kind>: the order's private key opens its invoice, like its tickets.
export async function invoicePublic(url, s) {
  const t = str(url.searchParams.get('t'), 60), r = t && await s.get('orderTok/' + t), o = r && await s.get('orders/' + r.eventId + '/' + r.id);
  if (!o || o.token !== t) return fail(404, 'Not found');
  const k = str(url.searchParams.get('k'), 12), inv = (await invoicesOf(o.id)).filter((x) => x.status === 'issued' && (!k || x.kind === k)).pop();
  if (inv && inv.provider === 'uyumsoft' && !inv.pdf) { const pdf = await uyPdf(s, inv); return pdf ? pdfResponse(pdf, inv) : fail(404, 'The invoice is not ready yet. It is e-mailed to you once it is issued.'); }
  const to = inv && await pdfUrl(s, inv);
  if (!to) return fail(404, 'The invoice is not ready yet. It is e-mailed to you once it is issued.');
  return new Response(null, { status: 302, headers: { location: to, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex' } });
}

/* ---------- HQ ---------- */
const STATUS_TR = { manual: 'Muhasebecide', queued: 'Sırada', working: 'Kesiliyor', issued: 'Kesildi', failed: 'Hata', check: 'Kontrol gerekli', cancelled: 'İptal edildi', void: 'Gerek yok' };
const view = (x) => ({ ...x, key: tagOf(x), orderToken: undefined, p: x.p ? { invoice: x.p.invoice || '', edoc: x.p.edoc || '', id: x.p.id || '', state: x.p.state || '', sending: !!x.p.sending } : {}, hasPdf: hasPdf(x), open: (x.returns || []).filter((r) => !r.done).reduce((n, r) => n + r.amount, 0) });
// A record going back to the queue (or to the accountant) after Uyumsoft refused the invoice it had made: that one stays in
// Uyumsoft as an invoice in error, and the next try is a new invoice with an ETTN of its own.
function uyLeftover(inv) {
  if (inv.provider !== 'uyumsoft' || !inv.p || !inv.p.id) return;
  inv.note = 'Uyumsoft’ta hatalı fatura kaldı (' + (inv.number || inv.p.id) + '); muhasebeciyle kontrol edin.'; inv.p = {}; inv.number = ''; inv.doc = '';
}
const NUMBER = /^[A-Z0-9]{3}20\d{2}\d{9}$/; // GİB invoice number: three-character series, year, nine-digit sequence
export async function invoicesAdmin(req, parts, url, s, me) {
  const m = req.method, set = await invSettings(s);
  if (parts[1] === 'parasut') {
    if (parts[2] === 'connect' && m === 'POST') {
      const env = parasutEnv(); if (!env.ready) return fail(409, 'Önce Netlify’da ' + env.missing.join(' ve ') + ' tanımlayın.');
      if (!set.companyId) return fail(400, 'Önce Paraşüt firma numarasını girip kaydedin.');
      const state = b64u(crypto.randomBytes(18)), verifier = b64u(crypto.randomBytes(32)), challenge = b64u(crypto.createHash('sha256').update(verifier).digest());
      await s.set('config/parasutAuth/' + state, { verifier, by: me.email, exp: Date.now() + 15 * 60000, redirect: callbackUrl(url.origin) });
      const q = new URLSearchParams({ client_id: process.env.PARASUT_CLIENT_ID, redirect_uri: callbackUrl(url.origin), response_type: 'code', scope: 'openid offline_access', state, code_challenge: challenge, code_challenge_method: 'S256', kc_idp_hint: 'parasut' });
      return json({ url: PID() + '/auth?' + q.toString() });
    }
    // Paraşüt sends the browser back here after the sign-in; HQ's own session cookie comes along with it.
    if (parts[2] === 'callback' && m === 'GET') {
      const back = (r) => new Response(null, { status: 302, headers: { location: '/hq?view=muhasebe&tab=faturalar&parasut=' + r, 'cache-control': 'no-store' } });
      const st = str(url.searchParams.get('state'), 80), a = st && await s.get('config/parasutAuth/' + st); if (st) await s.del('config/parasutAuth/' + st);
      if (!a || a.exp < Date.now() || a.by !== me.email) return back('expired');
      const code = str(url.searchParams.get('code'), 4000); if (url.searchParams.get('error') || !code) return back('denied');
      try { const t = await tokenCall({ grant_type: 'authorization_code', code, redirect_uri: a.redirect, code_verifier: a.verifier }); await s.set('config/parasut', { ...t, refreshedAt: now(), connectedAt: now(), by: me.name, broken: null }); }
      catch (err) { console.error('parasut connect', err); return back('failed'); }
      return back('ok');
    }
    if (parts[2] === 'disconnect' && m === 'POST') { await s.del('config/parasut'); return json({ ok: true }); }
  }
  if (parts[1] === 'uyumsoft') {
    // A read-only look at the live account: whom it belongs to (the seller on every invoice) and the credits left.
    if (parts[2] === 'check' && m === 'POST') {
      const env = U.uyEnv(); if (!env.ready) return fail(409, 'Önce Netlify’da ' + env.missing.join(' ve ') + ' tanımlayın.');
      const conn = uyConn(await uyState(s));
      try {
        const w = await U.whoAmI(conn); let cr = [];
        try { cr = await U.credits(conn); } catch {}
        const n = await uyPatch(s, { seller: sellerOnly(w), services: w.services, sellerAt: now(), credits: cr, creditsAt: now(), broken: null, checkedAt: now(), checkedBy: me.name, ...(conn.switched ? { ts: conn.ts } : {}) });
        return json({ uyumsoft: uyView(n) });
      } catch (err) { if (err.auth) await uyPatch(s, { broken: { at: now(), error: String(err.message || err) } }); return fail(502, String(err.message || err)); }
    }
    // An example invoice on Uyumsoft's public test system, from the settings here and an invented buyer: Uyumsoft checks it
    // the way it checks a real one and draws its PDF. Nothing in HQ changes, and the test account's company is the seller.
    if (parts[2] === 'sample' && m === 'POST') {
      const conn = U.testConn(), ev = (await all('events/')).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0], title = ((ev && (live(ev) || ev).title) || 'Örnek etkinlik').slice(0, 80);
      const tx = withTax([{ name: title + ' · Genel giriş', qty: 2, gross: 1500, vat: set.ticketVat }, { name: 'Hizmet bedeli', qty: 1, gross: 180, vat: set.feeVat, fee: true }]);
      const inv = { orderId: 'ornek', kind: 'sale', orderNo: 'ORNEK-' + Date.now().toString(36).toUpperCase(), event: { title, date: '' }, buyer: { kind: 'person', name: 'Örnek Alıcı', person: 'Örnek Alıcı', email: '', phone: '', taxNo: '', city: set.city, country: 'Türkiye', abroad: false },
        lines: tx.lines, net: tx.net, vat: tx.vat, total: tx.gross, currency: 'TRY', rate: null, online: true, paidAt: now(), payDate: istToday(), p: { uuid: crypto.randomUUID() } };
      try {
        const seller = sellerOnly(await U.whoAmI(conn)), r = await U.sendInvoice(conn, uyDoc(inv, set, seller, { scenario: 'eArchive', alias: '' }, '')), id = r.id || inv.p.uuid;
        let pdf = null; for (let i = 0; i < 3 && !pdf; i++) { await sleep(1200); pdf = await U.invoicePdf(conn, id, 4000).catch(() => null); } // a request has about ten seconds
        return json({ number: r.number, id, scenario: r.scenario || 'eArchive', seller: U.sellerName(seller), total: tx.gross, pdf: pdf ? pdf.toString('base64') : '' });
      } catch (err) { return fail(502, String(err.message || err)); }
    }
  }
  if (!parts[1] && m === 'GET') {
    const st = url.searchParams.get('status') || '', q = (url.searchParams.get('q') || '').toLocaleLowerCase('tr');
    const list = (await all('invoices/')).sort((a, b) => String(b.paidAt || b.createdAt).localeCompare(String(a.paidAt || a.createdAt))), counts = {};
    for (const x of list) { counts[x.status] = (counts[x.status] || 0) + 1; if (x.status === 'issued' && (x.returns || []).some((r) => !r.done)) counts.returns = (counts.returns || 0) + 1; }
    const pick = list.filter((x) => (st === 'returns' ? x.status === 'issued' && (x.returns || []).some((r) => !r.done) : st === 'open' ? OPEN.includes(x.status) || x.status === 'working' : !st || x.status === st) && (!q || [x.orderNo, x.buyer.name, x.buyer.person, x.buyer.taxNo, x.buyer.email, x.number, x.event.title].join(' ').toLocaleLowerCase('tr').includes(q)));
    const pc = await s.get('config/parasut');
    return json({ settings: set, counts, total: pick.length, invoices: pick.slice(0, 300).map(view), seriesGap: seriesGap(set, list), statusLabels: STATUS_TR, vatRates: VAT_RATES, payTypes: PAY_TYPES, cancelDays: CANCEL_DAYS, email: emailStatus(),
      parasut: { ...parasutEnv(), connected: !!(pc && pc.refresh), broken: (pc && pc.broken) || null, connectedAt: (pc && pc.connectedAt) || '', by: (pc && pc.by) || '', callback: callbackUrl(SITE_URL()) }, uyumsoft: uyView(await uyState(s)) });
  }
  if (parts[1] === 'settings' && m === 'PUT') {
    const b = await body(req), n = { ...set };
    if ('mode' in b) { n.mode = ['manual', 'parasut', 'uyumsoft'].includes(b.mode) ? b.mode : 'off'; if (n.mode !== 'off' && !n.since) n.since = now(); }
    if ('series' in b) { n.series = str(b.series, 6).toUpperCase().replace(/\s/g, ''); if (n.series && !/^[A-Z0-9]{3}$/.test(n.series)) return fail(400, 'Fatura serisi üç harf ya da rakam olmalı (ör. OFR; Türkçe karakter olmaz) ya da boş kalmalı.'); }
    for (const k of ['ticketVat', 'feeVat']) if (k in b) { const v = Number(b[k]); if (!VAT_RATES.includes(v)) return fail(400, 'KDV oranı %20, %10, %1 ya da %0 olabilir.'); n[k] = v; }
    for (const k of ['door', 'tables']) if (k in b) n[k] = !!b[k];
    if ('payType' in b) n.payType = PAY_TYPES.some((x) => x[0] === b.payType) ? b.payType : DEFAULTS.payType;
    if ('payPlatform' in b) n.payPlatform = str(b.payPlatform, 60);
    if ('companyId' in b) { n.companyId = str(b.companyId, 20).replace(/\D/g, ''); if (n.companyId !== set.companyId) await s.del('config/parasutProducts'); }
    if ('accountId' in b) n.accountId = str(b.accountId, 20).replace(/\D/g, '');
    if ('city' in b) n.city = str(b.city, 60) || DEFAULTS.city;
    if ('district' in b) n.district = str(b.district, 60) || DEFAULTS.district;
    await s.set('settings/invoicing', n); return json({ settings: n });
  }
  if (parts[1] === 'run' && m === 'POST') return json(await processInvoices(s, { budget: 8000 }));
  // Open records follow the method chosen now: to Paraşüt's or Uyumsoft's queue, or back to the accountant. A record whose
  // last send to Uyumsoft has no answer yet stays until Uyumsoft has answered.
  if (parts[1] === 'move' && m === 'POST') {
    if (set.mode === 'off') return fail(409, 'Önce bir fatura yöntemi seçin.');
    let moved = 0;
    for (const inv of (await all('invoices/')).filter((x) => ['manual', 'queued', 'failed'].includes(x.status))) {
      const to = set.mode; if ((inv.provider === to && inv.status !== 'failed') || (inv.provider === 'uyumsoft' && inv.p && inv.p.sending)) continue;
      if (inv.provider === 'parasut' && to !== 'parasut') { if (inv.p && inv.p.invoice) inv.note = 'Paraşüt’te taslak fatura kaldı (' + inv.p.invoice + '); elle silin.'; inv.p = {}; }
      uyLeftover(inv);
      inv.provider = to; inv.status = AUTO.includes(to) ? 'queued' : 'manual'; inv.attempts = 0; inv.error = ''; await save(s, inv); moved += 1;
    }
    return json({ moved });
  }
  // Orders paid before invoicing was switched on (or while it was off), from a given day.
  if (parts[1] === 'backfill' && m === 'POST') {
    if (set.mode === 'off') return fail(409, 'Önce bir fatura yöntemi seçin.');
    const b = await body(req), from = /^\d{4}-\d{2}-\d{2}$/.test(b.from || '') ? b.from : ''; if (!from) return fail(400, 'Başlangıç tarihi seçin.');
    let added = 0, seen = 0;
    for (const e of (await all('events/')).concat(await evOf(s, 'club'))) for (const o of await all('orders/' + e.id + '/')) {
      if (!['paid', 'partial'].includes(o.status) || dayOf(o.paidAt || o.createdAt) < from) continue; seen += 1;
      if (await invoiceQueue(s, e, o, 'sale', { by: me.name })) added += 1;
      if (o.collected && dayOf(o.collected.at) >= from && await invoiceQueue(s, e, o, 'rest', { by: me.name })) added += 1;
      if (added >= 400) return json({ added, seen, more: true });
    }
    return json({ added, seen });
  }
  if (parts[1] === 'export.csv' && m === 'GET') {
    const from = url.searchParams.get('from') || '', to = url.searchParams.get('to') || '9999';
    const list = (await all('invoices/')).filter((x) => x.status !== 'void' && x.payDate >= from && x.payDate <= to).sort((a, b) => a.paidAt.localeCompare(b.paidAt)), rows = [];
    for (const x of list) for (const l of x.lines) rows.push([STATUS_TR[x.status] || x.status, x.number, x.doc === 'e-fatura' ? 'e-Fatura' : x.doc === 'e-arsiv' ? 'e-Arşiv' : '', x.orderNo, x.payDate, x.event.title, x.buyer.kind === 'company' ? 'Kurumsal' : 'Bireysel', x.buyer.name, U.buyerId(x.buyer), x.buyer.taxOffice, [x.buyer.address, x.buyer.city].filter(Boolean).join(', '), x.buyer.email, x.buyer.phone, l.name, l.qty, l.gross, l.vat, l.unitNet, l.lineNet, l.lineVat, l.lineGross, x.currency, x.rate || '', x.method, x.payRef, (x.returns || []).filter((r) => !r.done).reduce((n, r) => n + r.amount, 0) || '', x.note || x.error || '', (x.provider === 'uyumsoft' && x.p && x.p.id) || '']);
    return csv('faturalar-' + (from || 'tum') + '.csv', [['Durum', 'Fatura no', 'Belge', 'Sipariş', 'Ödeme tarihi', 'Etkinlik', 'Alıcı türü', 'Ad soyad / unvan', 'VKN / TCKN', 'Vergi dairesi', 'Adres', 'E-posta', 'Telefon', 'Kalem', 'Adet', 'Birim fiyat (KDV dahil)', 'KDV %', 'Birim fiyat (KDV hariç)', 'Tutar (KDV hariç)', 'KDV tutarı', 'Toplam (KDV dahil)', 'Para birimi', 'TCMB kuru', 'Ödeme şekli', 'Ödeme ref.', 'Belgelenecek iade', 'Not', 'ETTN']].concat(rows));
  }
  const inv = parts[1] && /^[A-Za-z0-9_-]+~[a-z0-9]+$/.test(parts[1]) ? await s.get('invoices/' + parts[1]) : null;
  if (!inv) return fail(404, 'Fatura bulunamadı.');
  if (!parts[2] && m === 'GET') return json({ invoice: view(inv), statusLabels: STATUS_TR, cancelDays: CANCEL_DAYS });
  if (parts[2] === 'pdf' && m === 'GET') {
    if (inv.provider === 'uyumsoft' && !inv.pdf) { const pdf = await uyPdf(s, inv); return pdf ? pdfResponse(pdf, inv) : fail(404, 'PDF yok.'); }
    const to = await pdfUrl(s, inv); return to ? new Response(null, { status: 302, headers: { location: to, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } }) : fail(404, 'PDF yok.');
  }
  if (parts[2] === 'retry' && m === 'POST') {
    if (!['failed', 'check'].includes(inv.status) || !AUTO.includes(inv.provider)) return fail(409, 'Bu fatura yeniden denenemez.');
    if (inv.status === 'check') { const o = await s.get('orders/' + inv.eventId + '/' + inv.orderId), e = await evOf(s, inv.eventId); if (o && e) { shape(inv, linesOf(o, await ticketsOfOrder(s, o), 'sale', set, (live(e) || e).title), inv.provider); if (inv.status === 'check') return fail(409, 'Tutar hâlâ tutmuyor; faturayı elle kesip numarasını girin.'); } }
    if (inv.p && inv.p.invoice && !inv.p.edoc) inv.p.stale = true; // made again from the current details
    uyLeftover(inv);
    inv.status = 'queued'; inv.attempts = 0; inv.error = ''; await save(s, inv); return json({ invoice: view(inv) });
  }
  // The accountant issued it in their own program: the number (and, if they like, a link to the PDF for the buyer).
  if (parts[2] === 'mark' && m === 'POST') {
    if (inv.status === 'issued' || inv.status === 'void' || inv.status === 'cancelled') return fail(409, 'Bu fatura zaten kapalı.');
    if (inv.status === 'working') return fail(409, (NAMES[inv.provider] || 'Fatura programı') + ' bu faturayı şu an kesiyor; biraz bekleyin.');
    if (inv.provider === 'uyumsoft' && inv.p && inv.p.sending) return fail(409, 'Bu fatura Uyumsoft’a gönderildi ve yanıt bekleniyor; birkaç dakika sonra tekrar bakın.');
    const b = await body(req), number = str(b.number, 20).toUpperCase().replace(/\s/g, ''), pdf = str(b.pdf, 600);
    if (!NUMBER.test(number)) return fail(400, 'Fatura numarası 16 karakter olmalı: üç karakterlik seri, yıl ve 9 haneli sıra (ör. OFR2026000000012).');
    if (pdf && !/^https:\/\/[^\s]+$/.test(pdf)) return fail(400, 'PDF linki https:// ile başlamalı.');
    if (inv.provider === 'parasut' && inv.p && inv.p.invoice) inv.note = 'Paraşüt’te taslak fatura kaldı (' + inv.p.invoice + '); elle silin.';
    uyLeftover(inv);
    Object.assign(inv, { provider: 'manual', number, pdf, doc: b.doc === 'e-fatura' ? 'e-fatura' : 'e-arsiv', status: 'issued', issuedAt: now(), issuedBy: me.name, error: '', p: {} });
    await save(s, inv); if (b.send && pdf) await mailBuyer(s, inv);
    return json({ invoice: view(inv) });
  }
  // The return of a refunded amount has been documented (iade faturası / gider pusulası).
  if (parts[2] === 'returned' && m === 'POST') { for (const r of inv.returns || []) if (!r.done) Object.assign(r, { done: true, doneAt: now(), by: me.name }); await save(s, inv); return json({ invoice: view(inv) }); }
  // Cancelled in the accountant's program within the window: a new record takes what was kept.
  if (parts[2] === 'reissue' && m === 'POST') {
    if (inv.status !== 'issued' || inv.provider !== 'manual') return fail(409, 'Yalnızca elle kesilmiş bir fatura bu yolla yeniden kesilir.');
    const o = await s.get('orders/' + inv.eventId + '/' + inv.orderId), e = await evOf(s, inv.eventId); if (!o || !e) return fail(404, 'Sipariş bulunamadı.');
    inv.status = 'cancelled'; inv.cancelledAt = now(); inv.note = 'Muhasebe programında iptal edildi (' + me.name + ').'; for (const r of inv.returns || []) if (!r.done) Object.assign(r, { done: true, doneAt: now(), by: me.name }); await save(s, inv);
    const n = r2(o.total - refundedOf(o)) > 0 ? await invoiceQueue(s, e, o, nextKind(await invoicesOf(o.id)), { force: true, replaces: inv.kind, by: me.name }) : null;
    return json({ invoice: view(inv), next: n ? view(n) : null });
  }
  if (parts[2] === 'send' && m === 'POST') {
    if (inv.status !== 'issued') return fail(409, 'Fatura henüz kesilmedi.');
    if (!emailStatus().connected) return fail(409, 'E-posta servisi bağlı değil.');
    if (!hasPdf(inv)) return fail(409, 'Bu faturanın PDF linki yok.');
    inv.mail = null; await mailBuyer(s, inv); return inv.mail && inv.mail.status === 'sent' ? json({ invoice: view(inv) }) : fail(502, 'E-posta gönderilemedi.');
  }
  return fail(404, 'Bulunamadı.');
}
// The series HQ asks for and the one Uyumsoft really gave to the newest invoice made after it was set, when they differ.
const seriesGap = (set, invs) => {
  if (set.mode !== 'uyumsoft' || !set.series) return null;
  const x = invs.filter((i) => i.provider === 'uyumsoft' && i.number && i.status !== 'void').sort((a, b) => String((b.p && b.p.sentAt) || b.paidAt || '').localeCompare(String((a.p && a.p.sentAt) || a.paidAt || '')))[0];
  return x && !x.number.startsWith(set.series) ? { want: set.series, got: x.number.slice(0, 3), number: x.number } : null;
};
// For health.mjs: what needs a person.
export async function invoiceProblems(s) {
  const out = [], pc = await s.get('config/parasut'), set = await invSettings(s), fails = (await s.list('invFail/')).length, rets = (await s.list('invRet/')).length;
  const nav = { icon: 'coin', nav: 'view=muhasebe&tab=faturalar', go: 'Faturalar' };
  if (set.mode === 'parasut' && pc && pc.broken) out.push({ code: 'parasut', tone: 'bad', icon: 'coin', title: 'Paraşüt bağlantısı koptu', sub: 'Faturalar kesilmiyor. Muhasebe → Faturalar’dan yeniden bağlanın.', nav: 'view=muhasebe&tab=faturalar', go: 'Faturalar' });
  if (set.mode === 'uyumsoft') {
    const c = await uyState(s), env = U.uyEnv(), low = creditsView(c.credits).filter((x) => x.invoice && x.left < 25);
    if (!env.ready) out.push({ code: 'uyumsoft', tone: 'bad', ...nav, title: 'Uyumsoft bilgileri eksik', sub: 'Faturalar Uyumsoft ile kesilecek ama Netlify’da ' + env.missing.join(' ve ') + ' tanımlı değil; faturalar sırada bekliyor.' });
    else if (c.broken) out.push({ code: 'uyumsoft', tone: 'bad', ...nav, title: 'Uyumsoft girişi reddedildi', sub: c.broken.error + ' Faturalar sırada bekliyor.' });
    if (low.length) out.push({ code: 'uyumsoft-credit', tone: low.some((x) => x.left <= 0) ? 'bad' : 'warn', ...nav, title: 'Uyumsoft kontörü azaldı', sub: low.map((x) => x.name + ': ' + x.left).join(' · ') + ' fatura hakkı kaldı. Uyumsoft’tan yeni paket alın.' });
  }
  if (AUTO.includes(set.mode)) { // the scheduled invoice run stopped, or cannot get through the queue
    const q = await s.list('invq/'), r = await s.get('health/invoiceRun');
    if (q.length && (!r || Date.now() - Date.parse(r.at) > 45 * 60000)) out.push({ code: 'invoice-run', tone: 'warn', ...nav, title: q.length + ' fatura sırada bekliyor', sub: 'Fatura sırası ' + (r ? 'son ' + Math.round((Date.now() - Date.parse(r.at)) / 60000) + ' dakikadır' : 'hiç') + ' işlenmedi. Faturalar’dan “Şimdi kes” ile deneyin.' });
  }
  if (fails) out.push({ code: 'invoice', tone: 'warn', icon: 'coin', title: fails + ' faturada sorun var', sub: 'Kesilemeyen ya da tutarı kontrol edilmesi gereken faturalar var.', nav: 'view=muhasebe&tab=faturalar', go: 'Faturalar' });
  if (rets) out.push({ code: 'invoice-return', tone: 'info', icon: 'coin', title: rets + ' iade için belge gerekiyor', sub: 'Faturası kesilmiş siparişlerde iade yapıldı; muhasebeci iadeyi belgelemeli.', nav: 'view=muhasebe&tab=faturalar', go: 'Faturalar' });
  return out;
}
