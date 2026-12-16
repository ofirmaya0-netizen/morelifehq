// Invoices for ticket sales (e-Arşiv / e-Fatura). Every order paid online gets one invoice record; door sales, the rest of
// a deposit taken at the venue and table payments only when they are switched on. Nothing here changes an order or a
// payment, and an invoice problem never stops a sale.
// Two ways to issue, chosen in Satışlar → Faturalar:
//   'manual'  — the records wait in HQ and in a CSV for the accountant, who issues them in their own program and writes the
//               invoice number (and, if they like, the PDF link) back;
//   'parasut' — HQ issues them through Paraşüt, which signs them and reports them to GİB; the buyer gets a link to the PDF.
// Prices on the site include KDV: each line's KDV is taken out of what the buyer paid, so an invoice adds up to the payment.
import crypto from 'node:crypto';
import { all, pool } from './store.mjs';
import { json, fail, now, str, body, istToday, csv } from './util.mjs';
import { SITE_URL, live } from './model.mjs';
import { sendInvoiceMail, emailStatus } from './email.mjs';

const r2 = (n) => Math.round(n * 100) / 100, r4 = (n) => Math.round(n * 10000) / 10000;
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const sha = (v) => crypto.createHash('sha256').update(String(v)).digest('hex').slice(0, 32);
const b64u = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const VAT_RATES = [20, 10, 1, 0];
export const PAY_TYPES = [['ODEMEARACISI', 'Ödeme aracısı (iyzico)'], ['KREDIKARTI/BANKAKARTI', 'Kredi / banka kartı'], ['EFT/HAVALE', 'EFT / havale'], ['DIGER', 'Diğer']];
const DEFAULTS = { mode: 'off', ticketVat: 20, feeVat: 20, door: false, tables: false, payType: 'ODEMEARACISI', payPlatform: 'iyzico', companyId: '', accountId: '', city: 'İstanbul', district: 'Merkez', since: '' };
export const invSettings = async (s) => ({ ...DEFAULTS, ...((await s.get('settings/invoicing')) || {}) });
// An e-Arşiv invoice can be cancelled for a few days after it is issued; after that a refund needs a return document.
const CANCEL_DAYS = 7;
const OPEN = ['manual', 'queued', 'failed', 'check']; // not issued yet
const LIVE = OPEN.concat(['working', 'issued']); // neither cancelled nor void
const tagOf = (inv) => inv.orderId + '~' + inv.kind;
const keyOf = (inv) => 'invoices/' + tagOf(inv);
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
  else inv.status = provider === 'parasut' ? 'queued' : 'manual';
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
    const ev = live(e) || e || {}, at = base === 'rest' ? o.collected.at : o.paidAt || o.createdAt, provider = set.mode === 'parasut' ? 'parasut' : 'manual';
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

// After money went back to the buyer. An invoice not issued yet follows the order. An issued Paraşüt invoice is cancelled
// within the cancel window and issued again for what was kept; otherwise the refund is listed for the accountant, who
// documents the return (or cancels and re-issues in their own program).
export async function invoiceRefunded(s, e, o) {
  try {
    const set = await invSettings(s), list = await invoicesOf(o.id), cur = list.filter((x) => x.kind.startsWith('sale') && LIVE.includes(x.status)).pop();
    if (!cur) return;
    const ev = live(e) || e || {}, L = linesOf(o, await ticketsOfOrder(s, o), 'sale', set, ev.title);
    if (OPEN.includes(cur.status)) {
      const before = JSON.stringify(cur.lines); shape(cur, L, cur.provider);
      if (cur.p && cur.p.invoice && JSON.stringify(cur.lines) !== before) cur.p.stale = true; // the draft in Paraşüt still has the old lines
      return save(s, cur);
    }
    if (cur.status === 'working') { cur.refundAfter = true; return save(s, cur); } // decided once Paraşüt has finished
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
    cur.returns = (cur.returns || []).concat({ at: now(), amount: back, fresh, done: false });
    await save(s, cur);
  } catch (err) { console.error('invoice refund', err); }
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
  inv.status = 'issued'; inv.issuedAt = now(); inv.error = '';
  if (set.accountId && !inv.p.paid) { // the payment recorded on the invoice, into the account the accountant chose
    try { await papi(s, set, 'POST', '/sales_invoices/' + inv.p.invoice + '/payments', { data: { type: 'payments', attributes: { description: inv.method + ' · ' + inv.orderNo, account_id: set.accountId, date: inv.payDate, amount: inv.total, exchange_rate: inv.currency === 'TRY' ? 1 : inv.rate } } }); inv.p.paid = true; }
    catch (err) { inv.note = 'Tahsilat Paraşüt’e işlenemedi: ' + String(err.message || err).slice(0, 160); }
  }
  await save(s, inv); await mailBuyer(s, inv);
  if (inv.refundAfter) { // money went back while Paraşüt was working
    inv.refundAfter = false; await save(s, inv);
    const o = await s.get('orders/' + inv.eventId + '/' + inv.orderId), e = await s.get('events/' + inv.eventId);
    if (o && e) await invoiceRefunded(s, e, o);
  }
}
// The scheduled run and the "Şimdi kes" button: works through the queue until the time budget is spent.
export async function processInvoices(s, opt = {}) {
  const set = await invSettings(s), t0 = Date.now(), budget = opt.budget || 10000, out = { issued: 0, failed: 0, waiting: 0 };
  if (set.mode !== 'parasut') return { skipped: 'mode' };
  if (!(await connected(s, set))) return { skipped: 'not connected', waiting: (await s.list('invq/')).length };
  const t = await s.get('config/parasut'); // keep a quiet connection alive: an unused refresh token lapses after 30 days
  if (!t.refreshedAt || Date.now() - Date.parse(t.refreshedAt) > 5 * 864e5) await accessToken(s, true).catch(() => {});
  const keys = await s.list('invq/');
  for (const qk of keys) {
    if (Date.now() - t0 > budget) { out.waiting += 1; continue; }
    const tag = qk.slice(5), inv = await s.get('invoices/' + tag);
    if (!inv || !['queued', 'working'].includes(inv.status) || inv.provider !== 'parasut') { await s.del(qk); continue; }
    if (!(await s.create('invlock/' + tag, { at: now() }))) { const l = await s.get('invlock/' + tag); if (l && Date.now() - Date.parse(l.at) > 120000) await s.del('invlock/' + tag); out.waiting += 1; continue; }
    try { await step(s, set, inv); } finally { await s.del('invlock/' + tag); }
    if (inv.status === 'issued') out.issued += 1; else if (inv.status === 'failed') out.failed += 1; else out.waiting += 1;
  }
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
// For the order page: the invoices the buyer can open.
export async function invoiceLinks(s, o) {
  return (await invoicesOf(o.id)).filter((x) => x.status === 'issued' && (x.pdf || (x.p && x.p.edoc))).map((x) => ({ no: x.number, url: '/api/public/invoice?t=' + encodeURIComponent(o.token) + '&k=' + x.kind }));
}
// GET /api/public/invoice?t=<order key>&k=<kind>: the order's private key opens its invoice, like its tickets.
export async function invoicePublic(url, s) {
  const t = str(url.searchParams.get('t'), 60), r = t && await s.get('orderTok/' + t), o = r && await s.get('orders/' + r.eventId + '/' + r.id);
  if (!o || o.token !== t) return fail(404, 'Not found');
  const k = str(url.searchParams.get('k'), 12), inv = (await invoicesOf(o.id)).filter((x) => x.status === 'issued' && (!k || x.kind === k)).pop();
  const to = inv && await pdfUrl(s, inv);
  if (!to) return fail(404, 'The invoice is not ready yet. It is e-mailed to you once it is issued.');
  return new Response(null, { status: 302, headers: { location: to, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex' } });
}

/* ---------- HQ ---------- */
const STATUS_TR = { manual: 'Muhasebecide', queued: 'Sırada', working: 'Kesiliyor', issued: 'Kesildi', failed: 'Hata', check: 'Kontrol gerekli', cancelled: 'İptal edildi', void: 'Gerek yok' };
const view = (x) => ({ ...x, key: tagOf(x), orderToken: undefined, p: x.p ? { invoice: x.p.invoice || '', edoc: x.p.edoc || '' } : {}, open: (x.returns || []).filter((r) => !r.done).reduce((n, r) => n + r.amount, 0) });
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
      const back = (r) => new Response(null, { status: 302, headers: { location: '/hq?view=satislar&tab=faturalar&parasut=' + r, 'cache-control': 'no-store' } });
      const st = str(url.searchParams.get('state'), 80), a = st && await s.get('config/parasutAuth/' + st); if (st) await s.del('config/parasutAuth/' + st);
      if (!a || a.exp < Date.now() || a.by !== me.email) return back('expired');
      const code = str(url.searchParams.get('code'), 4000); if (url.searchParams.get('error') || !code) return back('denied');
      try { const t = await tokenCall({ grant_type: 'authorization_code', code, redirect_uri: a.redirect, code_verifier: a.verifier }); await s.set('config/parasut', { ...t, refreshedAt: now(), connectedAt: now(), by: me.name, broken: null }); }
      catch (err) { console.error('parasut connect', err); return back('failed'); }
      return back('ok');
    }
    if (parts[2] === 'disconnect' && m === 'POST') { await s.del('config/parasut'); return json({ ok: true }); }
  }
  if (!parts[1] && m === 'GET') {
    const st = url.searchParams.get('status') || '', q = (url.searchParams.get('q') || '').toLocaleLowerCase('tr');
    const list = (await all('invoices/')).sort((a, b) => String(b.paidAt || b.createdAt).localeCompare(String(a.paidAt || a.createdAt))), counts = {};
    for (const x of list) { counts[x.status] = (counts[x.status] || 0) + 1; if (x.status === 'issued' && (x.returns || []).some((r) => !r.done)) counts.returns = (counts.returns || 0) + 1; }
    const pick = list.filter((x) => (st === 'returns' ? x.status === 'issued' && (x.returns || []).some((r) => !r.done) : st === 'open' ? OPEN.includes(x.status) || x.status === 'working' : !st || x.status === st) && (!q || [x.orderNo, x.buyer.name, x.buyer.person, x.buyer.taxNo, x.buyer.email, x.number, x.event.title].join(' ').toLocaleLowerCase('tr').includes(q)));
    const pc = await s.get('config/parasut');
    return json({ settings: set, counts, total: pick.length, invoices: pick.slice(0, 300).map(view), statusLabels: STATUS_TR, vatRates: VAT_RATES, payTypes: PAY_TYPES, cancelDays: CANCEL_DAYS, email: emailStatus(),
      parasut: { ...parasutEnv(), connected: !!(pc && pc.refresh), broken: (pc && pc.broken) || null, connectedAt: (pc && pc.connectedAt) || '', by: (pc && pc.by) || '', callback: callbackUrl(SITE_URL()) } });
  }
  if (parts[1] === 'settings' && m === 'PUT') {
    const b = await body(req), n = { ...set };
    if ('mode' in b) { n.mode = ['manual', 'parasut'].includes(b.mode) ? b.mode : 'off'; if (n.mode !== 'off' && !n.since) n.since = now(); }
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
  // Open records follow the method chosen now: to Paraşüt's queue, or back to the accountant.
  if (parts[1] === 'move' && m === 'POST') {
    if (set.mode === 'off') return fail(409, 'Önce bir fatura yöntemi seçin.');
    let moved = 0;
    for (const inv of (await all('invoices/')).filter((x) => ['manual', 'queued', 'failed'].includes(x.status))) { const to = set.mode; if (inv.provider === to && inv.status !== 'failed') continue; inv.provider = to; inv.status = to === 'parasut' ? 'queued' : 'manual'; inv.attempts = 0; inv.error = ''; await save(s, inv); moved += 1; }
    return json({ moved });
  }
  // Orders paid before invoicing was switched on (or while it was off), from a given day.
  if (parts[1] === 'backfill' && m === 'POST') {
    if (set.mode === 'off') return fail(409, 'Önce bir fatura yöntemi seçin.');
    const b = await body(req), from = /^\d{4}-\d{2}-\d{2}$/.test(b.from || '') ? b.from : ''; if (!from) return fail(400, 'Başlangıç tarihi seçin.');
    let added = 0, seen = 0;
    for (const e of await all('events/')) for (const o of await all('orders/' + e.id + '/')) {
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
    for (const x of list) for (const l of x.lines) rows.push([STATUS_TR[x.status] || x.status, x.number, x.doc === 'e-fatura' ? 'e-Fatura' : x.doc === 'e-arsiv' ? 'e-Arşiv' : '', x.orderNo, x.payDate, x.event.title, x.buyer.kind === 'company' ? 'Kurumsal' : 'Bireysel', x.buyer.name, x.buyer.taxNo || (x.buyer.abroad ? '' : '11111111111'), x.buyer.taxOffice, [x.buyer.address, x.buyer.city].filter(Boolean).join(', '), x.buyer.email, x.buyer.phone, l.name, l.qty, l.gross, l.vat, l.unitNet, l.lineNet, l.lineVat, l.lineGross, x.currency, x.rate || '', x.method, x.payRef, (x.returns || []).filter((r) => !r.done).reduce((n, r) => n + r.amount, 0) || '', x.note || x.error || '']);
    return csv('faturalar-' + (from || 'tum') + '.csv', [['Durum', 'Fatura no', 'Belge', 'Sipariş', 'Ödeme tarihi', 'Etkinlik', 'Alıcı türü', 'Ad soyad / unvan', 'VKN / TCKN', 'Vergi dairesi', 'Adres', 'E-posta', 'Telefon', 'Kalem', 'Adet', 'Birim fiyat (KDV dahil)', 'KDV %', 'Birim fiyat (KDV hariç)', 'Tutar (KDV hariç)', 'KDV tutarı', 'Toplam (KDV dahil)', 'Para birimi', 'TCMB kuru', 'Ödeme şekli', 'Ödeme ref.', 'Belgelenecek iade', 'Not']].concat(rows));
  }
  const inv = parts[1] && /^[A-Za-z0-9_-]+~[a-z0-9]+$/.test(parts[1]) ? await s.get('invoices/' + parts[1]) : null;
  if (!inv) return fail(404, 'Fatura bulunamadı.');
  if (!parts[2] && m === 'GET') return json({ invoice: view(inv), statusLabels: STATUS_TR, cancelDays: CANCEL_DAYS });
  if (parts[2] === 'pdf' && m === 'GET') { const to = await pdfUrl(s, inv); return to ? new Response(null, { status: 302, headers: { location: to, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } }) : fail(404, 'PDF yok.'); }
  if (parts[2] === 'retry' && m === 'POST') {
    if (!['failed', 'check'].includes(inv.status) || inv.provider !== 'parasut') return fail(409, 'Bu fatura yeniden denenemez.');
    if (inv.status === 'check') { const o = await s.get('orders/' + inv.eventId + '/' + inv.orderId), e = await s.get('events/' + inv.eventId); if (o && e) { shape(inv, linesOf(o, await ticketsOfOrder(s, o), 'sale', set, (live(e) || e).title), 'parasut'); if (inv.status === 'check') return fail(409, 'Tutar hâlâ tutmuyor; faturayı elle kesip numarasını girin.'); } }
    if (inv.p && inv.p.invoice && !inv.p.edoc) inv.p.stale = true; // made again from the current details
    inv.status = 'queued'; inv.attempts = 0; inv.error = ''; await save(s, inv); return json({ invoice: view(inv) });
  }
  // The accountant issued it in their own program: the number (and, if they like, a link to the PDF for the buyer).
  if (parts[2] === 'mark' && m === 'POST') {
    if (inv.status === 'issued' || inv.status === 'void' || inv.status === 'cancelled') return fail(409, 'Bu fatura zaten kapalı.');
    if (inv.status === 'working') return fail(409, 'Paraşüt bu faturayı şu an kesiyor; biraz bekleyin.');
    const b = await body(req), number = str(b.number, 20).toUpperCase().replace(/\s/g, ''), pdf = str(b.pdf, 600);
    if (!NUMBER.test(number)) return fail(400, 'Fatura numarası 16 karakter olmalı: üç karakterlik seri, yıl ve 9 haneli sıra (ör. OFR2026000000012).');
    if (pdf && !/^https:\/\/[^\s]+$/.test(pdf)) return fail(400, 'PDF linki https:// ile başlamalı.');
    if (inv.provider === 'parasut' && inv.p && inv.p.invoice) inv.note = 'Paraşüt’te taslak fatura kaldı (' + inv.p.invoice + '); elle silin.';
    Object.assign(inv, { provider: 'manual', number, pdf, doc: b.doc === 'e-fatura' ? 'e-fatura' : 'e-arsiv', status: 'issued', issuedAt: now(), issuedBy: me.name, error: '', p: {} });
    await save(s, inv); if (b.send && pdf) await mailBuyer(s, inv);
    return json({ invoice: view(inv) });
  }
  // The return of a refunded amount has been documented (iade faturası / gider pusulası).
  if (parts[2] === 'returned' && m === 'POST') { for (const r of inv.returns || []) if (!r.done) Object.assign(r, { done: true, doneAt: now(), by: me.name }); await save(s, inv); return json({ invoice: view(inv) }); }
  // Cancelled in the accountant's program within the window: a new record takes what was kept.
  if (parts[2] === 'reissue' && m === 'POST') {
    if (inv.status !== 'issued' || inv.provider !== 'manual') return fail(409, 'Yalnızca elle kesilmiş bir fatura bu yolla yeniden kesilir.');
    const o = await s.get('orders/' + inv.eventId + '/' + inv.orderId), e = await s.get('events/' + inv.eventId); if (!o || !e) return fail(404, 'Sipariş bulunamadı.');
    inv.status = 'cancelled'; inv.cancelledAt = now(); inv.note = 'Muhasebe programında iptal edildi (' + me.name + ').'; for (const r of inv.returns || []) if (!r.done) Object.assign(r, { done: true, doneAt: now(), by: me.name }); await save(s, inv);
    const n = r2(o.total - refundedOf(o)) > 0 ? await invoiceQueue(s, e, o, nextKind(await invoicesOf(o.id)), { force: true, replaces: inv.kind, by: me.name }) : null;
    return json({ invoice: view(inv), next: n ? view(n) : null });
  }
  if (parts[2] === 'send' && m === 'POST') {
    if (inv.status !== 'issued') return fail(409, 'Fatura henüz kesilmedi.');
    if (!emailStatus().connected) return fail(409, 'E-posta servisi bağlı değil.');
    if (!(inv.pdf || (inv.p && inv.p.edoc))) return fail(409, 'Bu faturanın PDF linki yok.');
    inv.mail = null; await mailBuyer(s, inv); return inv.mail && inv.mail.status === 'sent' ? json({ invoice: view(inv) }) : fail(502, 'E-posta gönderilemedi.');
  }
  return fail(404, 'Bulunamadı.');
}
// For health.mjs: what needs a person.
export async function invoiceProblems(s) {
  const out = [], pc = await s.get('config/parasut'), set = await invSettings(s), fails = (await s.list('invFail/')).length, rets = (await s.list('invRet/')).length;
  if (set.mode === 'parasut' && pc && pc.broken) out.push({ code: 'parasut', tone: 'bad', icon: 'coin', title: 'Paraşüt bağlantısı koptu', sub: 'Faturalar kesilmiyor. Satışlar → Faturalar’dan yeniden bağlanın.', nav: 'view=satislar&tab=faturalar', go: 'Faturalar' });
  if (fails) out.push({ code: 'invoice', tone: 'warn', icon: 'coin', title: fails + ' faturada sorun var', sub: 'Kesilemeyen ya da tutarı kontrol edilmesi gereken faturalar var.', nav: 'view=satislar&tab=faturalar', go: 'Faturalar' });
  if (rets) out.push({ code: 'invoice-return', tone: 'info', icon: 'coin', title: rets + ' iade için belge gerekiyor', sub: 'Faturası kesilmiş siparişlerde iade yapıldı; muhasebeci iadeyi belgelemeli.', nav: 'view=satislar&tab=faturalar', go: 'Faturalar' });
  return out;
}
