// What a venue pays the platform for HQ: a monthly subscription with a trial, kept on the venue's workspace record.
// The platform owner sets the price and the trial; the venue's owner subscribes from HQ with a card (iyzico's
// subscription product, on the PLATFORM's iyzico account, never the venue's own) or pays by transfer and is marked
// paid by hand. A venue that has not paid keeps working for a grace period, then its panel shows only the
// subscription screen. Guest pages, entry passes and the door link are never switched off by billing.
import crypto from 'node:crypto';
import { tenantRec, isLive } from './store.mjs';
import { json, fail, now, str, emailOk, normEmail, body, page, esc } from './util.mjs';
import { token } from './auth.mjs';
import { brand, PRODUCT } from './tenant.mjs';

export const DEFAULT_PRICE = () => Math.max(0, parseFloat(process.env.BILLING_PRICE || '40') || 0);
export const DEFAULT_CURRENCY = () => (['USD', 'EUR', 'TRY'].includes(process.env.BILLING_CURRENCY) ? process.env.BILLING_CURRENCY : 'USD');
export const DEFAULT_TRIAL_DAYS = 14, GRACE_DAYS = 7;
const DAY = 864e5, addMonths = (iso, n) => { const d = new Date(iso); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString(); };
const daysTo = (iso) => (iso ? Math.ceil((Date.parse(iso) - Date.now()) / DAY) : null);

export function newBilling(b = {}) {
  const days = Number.isFinite(parseInt(b.trialDays, 10)) ? Math.max(0, Math.min(365, parseInt(b.trialDays, 10))) : DEFAULT_TRIAL_DAYS;
  const price = b.price === '' || b.price == null ? DEFAULT_PRICE() : Math.max(0, Math.min(100000, parseFloat(b.price) || 0));
  return { status: price ? 'trial' : 'free', price, currency: ['USD', 'EUR', 'TRY'].includes(b.currency) ? b.currency : DEFAULT_CURRENCY(), trialDays: days, trialEndsAt: '', paidUntil: '', method: '', sub: null, pending: null, history: [] };
}
// A workspace made before billing existed is treated as free until the platform owner gives it a price.
const of = (rec) => rec.billing || { status: 'free', price: 0, currency: DEFAULT_CURRENCY(), trialDays: 0, trialEndsAt: '', paidUntil: '', method: '', sub: null, pending: null, history: [] };
// The trial clock starts when the owner makes the account, not when the platform owner creates the venue.
export function startTrial(rec) { const b = of(rec); if (b.status === 'trial' && !b.trialEndsAt) { b.trialEndsAt = new Date(Date.now() + b.trialDays * DAY).toISOString(); rec.billing = b; } }

// Where the venue stands today. `locked` is the only thing that closes anything.
export function billingState(rec) {
  const b = of(rec), base = { price: b.price, currency: b.currency, method: b.method, trialEndsAt: b.trialEndsAt, paidUntil: b.paidUntil, card: !!(b.sub && b.sub.ref) };
  if (b.status === 'free' || !b.price) return { ...base, state: 'free', locked: false, label: 'Ücretsiz' };
  const until = b.status === 'trial' ? b.trialEndsAt : b.paidUntil, left = daysTo(until);
  if (b.status === 'trial' && !b.trialEndsAt) return { ...base, state: 'trial', locked: false, daysLeft: b.trialDays, label: 'Deneme' };
  if (left != null && left > 0 && b.status !== 'cancelled') return { ...base, state: b.status === 'trial' ? 'trial' : 'active', locked: false, daysLeft: left, label: b.status === 'trial' ? 'Deneme' : 'Aktif' };
  if (left != null && left > 0) return { ...base, state: 'ending', locked: false, daysLeft: left, label: 'İptal edildi' };
  const graceLeft = until ? GRACE_DAYS + (left || 0) : 0; // left is zero or negative here
  if (graceLeft > 0) return { ...base, state: 'past_due', locked: false, graceLeft, label: b.status === 'trial' ? 'Deneme bitti' : 'Ödeme bekliyor' };
  return { ...base, state: 'locked', locked: true, label: 'Kapalı · ödeme bekliyor' };
}
// The parts of /api/hq a locked venue still reaches: enough to sign in, see why, and pay.
export const openWhenLocked = (first) => ['session', 'me', 'workspace', 'billing', 'logout', 'login'].includes(first);
const note = (b, kind, text, by, amount) => { b.history = [{ at: now(), kind, text: str(text, 200), by: str(by, 80), amount: amount == null ? null : amount, currency: b.currency }, ...(b.history || [])].slice(0, 60); };

/* ---------- the platform's own iyzico account (subscription product) ---------- */
const IYZI = () => ({ key: process.env.BILLING_IYZICO_API_KEY || process.env.IYZICO_API_KEY || '', secret: process.env.BILLING_IYZICO_SECRET_KEY || process.env.IYZICO_SECRET_KEY || '', base: (process.env.BILLING_IYZICO_BASE_URL || process.env.IYZICO_BASE_URL || 'https://sandbox-api.iyzipay.com').replace(/\/$/, ''), plan: process.env.BILLING_IYZICO_PLAN || '' });
export function billingProvider() { const i = IYZI(); return i.key && i.secret && i.plan ? 'iyzico' : !isLive() || process.env.HQ_LOCAL_STORE ? 'test' : ''; }
async function iyzi(method, path, payload) {
  const i = IYZI(), text = payload ? JSON.stringify(payload) : '', rnd = Date.now() + crypto.randomBytes(8).toString('hex');
  const sig = crypto.createHmac('sha256', i.secret).update(rnd + path.split('?')[0] + text).digest('hex');
  const r = await fetch(i.base + path, { method, headers: { authorization: 'IYZWSv2 ' + Buffer.from('apiKey:' + i.key + '&randomKey:' + rnd + '&signature:' + sig).toString('base64'), 'x-iyzi-rnd': rnd, 'content-type': 'application/json', accept: 'application/json' }, body: text || undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.status !== 'success') throw new Error(String(j.errorMessage || 'iyzico isteği başarısız (HTTP ' + r.status + ').').slice(0, 200));
  return j;
}
const subStatus = (j) => String((j.data && (j.data.subscriptionStatus || j.data.status)) || '').toUpperCase();
// What iyzico says about the card subscription becomes the venue's standing. Called after checkout and by the schedule.
function applySub(b, status, by) {
  b.sub = { ...(b.sub || {}), status, checkedAt: now() };
  if (status === 'ACTIVE') { const due = !b.paidUntil || Date.parse(b.paidUntil) < Date.now() + DAY; if (b.status !== 'active' || due) { b.paidUntil = addMonths(due ? now() : b.paidUntil, 1); note(b, 'paid', 'Kartla aylık ödeme alındı', by || 'iyzico', b.price); } b.status = 'active'; b.method = 'iyzico'; }
  else if (status === 'UNPAID') { if (b.status === 'active' && Date.parse(b.paidUntil) > Date.now()) b.paidUntil = now(); if (!b.sub.unpaidAt) { b.sub.unpaidAt = now(); note(b, 'failed', 'Karttan ödeme alınamadı', 'iyzico'); } }
  else if (['CANCELED', 'CANCELLED', 'EXPIRED'].includes(status)) { if (b.status !== 'cancelled') note(b, 'cancelled', 'Kart aboneliği sona erdi', by || 'iyzico'); b.status = 'cancelled'; }
  if (status !== 'UNPAID' && b.sub) delete b.sub.unpaidAt;
}
// Scheduled: ask iyzico about every card subscription a few times a day. Returns true when the record changed.
export async function syncBilling(rec) {
  const b = of(rec);
  if (!b.sub || !b.sub.ref || billingProvider() !== 'iyzico' || (b.sub.checkedAt && Date.now() - Date.parse(b.sub.checkedAt) < 6 * 3600 * 1000)) return false;
  try { applySub(b, subStatus(await iyzi('GET', '/v2/subscription/subscriptions/' + encodeURIComponent(b.sub.ref)))); } catch (err) { b.sub.checkedAt = now(); b.sub.error = String(err.message || err).slice(0, 160); }
  rec.billing = b; return true;
}

/* ---------- /api/hq/billing: the venue's side ---------- */
const view = (rec) => { const b = of(rec); return { ...billingState(rec), provider: billingProvider(), product: PRODUCT(), graceDays: GRACE_DAYS, payer: b.payer || null, history: (b.history || []).slice(0, 12), contact: process.env.HQ_NOTIFY_EMAIL || process.env.HQ_ADMIN_EMAIL || '', transfer: str(process.env.BILLING_TRANSFER_NOTE, 600) }; };
export async function billingRoute(req, parts, url, me, save) {
  const rec = tenantRec(), m = req.method;
  if (!rec) return fail(404, 'Bulunamadı.');
  if (!parts[1] && m === 'GET') return json(view(rec));
  if (me.role !== 'owner') return fail(403, 'Aboneliği yalnızca hesap sahibi yönetir.');
  const b = of(rec);
  if (parts[1] === 'subscribe' && m === 'POST') {
    const d = await body(req), prov = billingProvider(), p = { name: str(d.name, 60), surname: str(d.surname, 60), email: normEmail(d.email), phone: str(d.phone, 20).replace(/[^\d+]/g, ''), company: str(d.company, 120), address: str(d.address, 200), city: str(d.city, 60), country: str(d.country, 60) || 'Turkey' };
    if (!b.price) return fail(400, 'Bu hesap için ücret tanımlı değil.');
    if (!prov) return fail(409, 'Kartla ödeme henüz açılmadı. Ödeme için ' + PRODUCT() + ' ekibiyle iletişime geçin.');
    if (!p.name || !p.surname || !emailOk(p.email) || !/^\+?\d{10,15}$/.test(p.phone) || !p.address || !p.city) return fail(400, 'Ad, soyad, e-posta, telefon, fatura adresi ve şehir gerekli.');
    const idNo = str(d.identityNumber, 11).replace(/\D/g, ''); // sent to the payment provider for the invoice, never stored
    if (prov === 'iyzico' && !/^\d{10,11}$/.test(idNo)) return fail(400, 'T.C. kimlik ya da vergi numarası 10-11 haneli olmalı.');
    b.payer = p;
    if (prov === 'test') { // previews and local runs: no money moves, the whole flow can be tried
      b.status = 'active'; b.method = 'test'; b.paidUntil = addMonths(now(), 1); b.sub = { ref: 'TEST-' + token(6), status: 'ACTIVE', startedAt: now(), checkedAt: now() }; note(b, 'paid', 'Deneme ödemesi (önizleme, para hareketi yok)', me.name, b.price);
      rec.billing = b; await save(rec); return json({ ok: true, done: true, billing: view(rec) });
    }
    const nonce = token(18);
    let j;
    try {
      j = await iyzi('POST', '/v2/subscription/checkoutform/initialize', { locale: 'tr', conversationId: rec.id, callbackUrl: url.origin + '/api/public/billing/iyzico?n=' + nonce, pricingPlanReferenceCode: b.planCode || IYZI().plan, subscriptionInitialStatus: 'ACTIVE',
        customer: { name: p.name, surname: p.surname, email: p.email, gsmNumber: p.phone.startsWith('+') ? p.phone : '+' + p.phone, identityNumber: idNo, billingAddress: { contactName: p.company || p.name + ' ' + p.surname, address: p.address, city: p.city, country: p.country }, shippingAddress: { contactName: p.company || p.name + ' ' + p.surname, address: p.address, city: p.city, country: p.country } } });
    } catch (err) { return fail(502, 'Ödeme formu açılamadı: ' + String(err.message || err)); }
    b.pending = { nonce, token: j.token, content: j.checkoutFormContent, at: now() };
    rec.billing = b; await save(rec);
    return json({ ok: true, form: '/api/hq/billing/form?n=' + nonce });
  }
  // The provider's card form, on a page of its own (the card never touches HQ).
  if (parts[1] === 'form' && m === 'GET') {
    const p = b.pending;
    if (!p || p.nonce !== url.searchParams.get('n') || Date.now() - Date.parse(p.at) > 30 * 60000) return page('<meta charset="utf-8"><body style="font-family:system-ui;background:#0E0B0A;color:#F3EEE6;padding:40px"><p>Bu ödeme formunun süresi doldu.</p><p><a style="color:#F3EEE6" href="/hq?view=ayarlar&sec=billing">Geri dön</a></p></body>', 410, { 'cache-control': 'no-store' });
    return page('<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>' + esc(brand().name) + ' HQ — Abonelik</title></head><body style="margin:0;background:#0E0B0A;color:#F3EEE6;font-family:system-ui,sans-serif"><div style="max-width:560px;margin:0 auto;padding:28px 16px"><p style="margin:0 0 18px"><a style="color:#B9B0A6" href="/hq?view=ayarlar&sec=billing">← Vazgeç</a></p><h1 style="font-weight:500;font-size:26px;margin:0 0 6px">' + esc(PRODUCT()) + ' aboneliği</h1><p style="color:#B9B0A6;margin:0 0 20px">Aylık ' + b.price + ' ' + b.currency + '. Kart bilgileri iyzico’nun güvenli formuna yazılır.</p><div id="iyzipay-checkout-form" class="responsive"></div></div>' + p.content + '</body></html>', 200, { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' });
  }
  if (parts[1] === 'cancel' && m === 'POST') {
    if (!b.sub || !b.sub.ref || b.status === 'cancelled') return fail(400, 'İptal edilecek bir kart aboneliği yok.');
    if (b.method === 'iyzico') { try { await iyzi('POST', '/v2/subscription/subscriptions/' + encodeURIComponent(b.sub.ref) + '/cancel', {}); } catch (err) { return fail(502, 'İptal edilemedi: ' + String(err.message || err)); } }
    b.status = 'cancelled'; b.sub = { ...b.sub, status: 'CANCELED', checkedAt: now() }; note(b, 'cancelled', 'Abonelik iptal edildi; dönem sonuna kadar açık', me.name);
    rec.billing = b; await save(rec); return json({ ok: true, billing: view(rec) });
  }
  return fail(404, 'Bulunamadı.');
}
// iyzico sends the buyer back here with a token; what happened is always asked from iyzico, never taken from the browser.
export async function billingCallback(req, url, save) {
  const rec = tenantRec(), b = rec && of(rec), back = (q) => new Response(null, { status: 303, headers: { location: '/hq?view=ayarlar&sec=billing' + q, 'cache-control': 'no-store' } });
  if (!rec || !b.pending || b.pending.nonce !== url.searchParams.get('n')) return back('&pay=expired');
  let sent = ''; try { sent = String((await req.formData()).get('token') || ''); } catch { /* a GET return carries nothing */ }
  const tok = b.pending.token; if (sent && sent !== tok) return back('&pay=failed');
  try {
    const j = await iyzi('GET', '/v2/subscription/checkoutform/' + encodeURIComponent(tok)), d = j.data || {};
    if (!d.referenceCode) throw new Error('Abonelik oluşmadı.');
    b.sub = { ref: d.referenceCode, customerRef: d.customerReferenceCode || '', startedAt: now() }; b.pending = null; applySub(b, subStatus(j) || 'ACTIVE', 'iyzico');
    rec.billing = b; await save(rec); return back('&pay=ok');
  } catch (err) { b.pending = null; note(b, 'failed', 'Ödeme tamamlanmadı: ' + String(err.message || err).slice(0, 120), 'iyzico'); rec.billing = b; await save(rec); return back('&pay=failed'); }
}

/* ---------- the platform owner's side ---------- */
export function billingAdminView(rec) { const b = of(rec); return { ...billingState(rec), status: b.status, trialDays: b.trialDays, planCode: b.planCode || '', sub: b.sub ? { status: b.sub.status || '', error: b.sub.error || '' } : null, payer: b.payer ? { name: b.payer.name + ' ' + b.payer.surname, company: b.payer.company, email: b.payer.email } : null, history: (b.history || []).slice(0, 20) }; }
export function billingAdminPatch(rec, d, by) {
  const b = of(rec);
  if ('price' in d) { const p = Math.max(0, Math.min(100000, parseFloat(d.price) || 0)); if (p !== b.price) note(b, 'price', 'Ücret ' + b.price + ' → ' + p + ' ' + b.currency, by); b.price = p; if (!p) b.status = 'free'; else if (b.status === 'free') { b.status = 'trial'; b.trialEndsAt = b.trialEndsAt || new Date(Date.now() + (b.trialDays || DEFAULT_TRIAL_DAYS) * DAY).toISOString(); } }
  if ('currency' in d && ['USD', 'EUR', 'TRY'].includes(d.currency)) b.currency = d.currency;
  if ('planCode' in d) b.planCode = str(d.planCode, 80);
  if ('trialEndsAt' in d) { if (!/^\d{4}-\d{2}-\d{2}$/.test(d.trialEndsAt)) return 'Deneme bitiş tarihi YYYY-AA-GG olmalı.'; b.trialEndsAt = d.trialEndsAt + 'T20:59:59.000Z'; if (b.status !== 'active') b.status = b.price ? 'trial' : 'free'; note(b, 'trial', 'Deneme ' + d.trialEndsAt + ' tarihine kadar', by); }
  if (d.markPaid) { // a transfer or cash payment: one or more months from the later of today and the current paid-until date
    const n = Math.max(1, Math.min(24, parseInt(d.markPaid, 10) || 1)), from = b.paidUntil && Date.parse(b.paidUntil) > Date.now() ? b.paidUntil : now();
    b.paidUntil = addMonths(from, n); b.status = 'active'; if (!b.sub || !b.sub.ref) b.method = 'manual'; note(b, 'paid', n + ' ay ödendi olarak işaretlendi' + (d.note ? ' · ' + str(d.note, 100) : ''), by, b.price * n);
  }
  if (d.free === true) { b.status = 'free'; note(b, 'free', 'Ücretsiz yapıldı', by); }
  rec.billing = b; return '';
}
// Money expected every month from venues in good standing, per currency.
export function mrr(recs) { const out = {}; for (const r of recs) { const s = billingState(r); if (s.state === 'active' && r.status !== 'suspended') out[s.currency] = (out[s.currency] || 0) + s.price; } return out; }
