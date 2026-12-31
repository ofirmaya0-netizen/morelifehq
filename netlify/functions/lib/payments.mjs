// Payment providers for ticket sales. One small interface, so the shop does not care who takes the money:
//   start(order, ctx)  → { url }        where the buyer is sent to pay
//   confirm(order, input) → { paid, ref, items?, error? }   called from the provider's callback
//   refund(order, amount, ctx) → { ok, ref?, error? }
//   check(order) → same as confirm, for a basket whose buyer never came back (optional)
// Card details never reach HQ: the buyer types them on the provider's own page.
import crypto from 'node:crypto';
import { storeName } from './store.mjs';

// iyzico's test keys start with "sandbox-", so the keys themselves say which API they belong to; IYZICO_BASE_URL overrides it.
const IYZI = () => { const key = (process.env.IYZICO_API_KEY || '').trim(), secret = (process.env.IYZICO_SECRET_KEY || '').trim();
  return { key, secret, base: (process.env.IYZICO_BASE_URL || '').trim().replace(/\/$/, '') || (/^sandbox-/.test(key) ? 'https://sandbox-api.iyzipay.com' : 'https://api.iyzipay.com') }; };
// Live keys work on the live site only: a preview must never take real money for an order that lives in preview data.
const iyziOffHere = (i) => /\/\/api\.iyzipay\.com/.test(i.base) && storeName() !== 'morelife-hq';
// The test provider moves no money. It exists so the whole flow can be tried on a preview; it is refused on the live store.
export const testAllowed = () => storeName() !== 'morelife-hq' || !!process.env.HQ_LOCAL_STORE || process.env.HQ_PAYMENTS_TEST === '1'; // preview data, a local file store, or an explicit switch
export function providerStatus() {
  const i = IYZI();
  return { test: { ready: testAllowed(), note: testAllowed() ? 'Deneme sağlayıcısı: para hareketi olmaz. Yalnızca önizleme verisinde çalışır.' : 'Canlı sitede kapalı.' },
    iyzico: { ready: !!(i.key && i.secret) && !iyziOffHere(i), sandbox: /sandbox/.test(i.base), previewOff: !!(i.key && i.secret) && iyziOffHere(i), missing: ['IYZICO_API_KEY', 'IYZICO_SECRET_KEY'].filter((k) => !(process.env[k] || '').trim()) },
    tami: { ready: true, active: false, note: 'Tami sanal POS başvurusu inceleniyor. Alıcı bilet seçip bilgilerini girer, sözleşmeleri onaylar ve ödeme adımına gelir; kart bilgisi istenmez, para çekilmez. Tami hesabı onaylanıp anahtarlar gelince kart ödemesi bu adıma bağlanacak.' } };
}

export async function iyziCall(path, payload, method = 'POST') { // a GET is signed over its path alone
  const i = IYZI(), body = method === 'GET' ? '' : JSON.stringify(payload || {}), rnd = Date.now() + crypto.randomBytes(8).toString('hex');
  const sig = crypto.createHmac('sha256', i.secret).update(rnd + path + body).digest('hex');
  const auth = 'IYZWSv2 ' + Buffer.from('apiKey:' + i.key + '&randomKey:' + rnd + '&signature:' + sig).toString('base64');
  const r = await fetch(i.base + path, { method, headers: { authorization: auth, 'x-iyzi-rnd': rnd, 'content-type': 'application/json', accept: 'application/json' }, ...(method === 'GET' ? {} : { body }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.status !== 'success') throw Object.assign(new Error(String(j.errorMessage || 'iyzico isteği başarısız (HTTP ' + r.status + ').').slice(0, 200)), { code: Number(j.errorCode) || 0 });
  return j;
}
// iyzico signs its answers: HMAC-SHA256 of the listed values joined with ":", prices without trailing zeros.
const plain = (v) => { const t = String(v == null ? '' : v); return t.includes('.') ? t.replace(/0+$/, '').replace(/\.$/, '') : t; };
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const signed = (sig, vals) => !sig || same(sig, crypto.createHmac('sha256', IYZI().secret).update(vals.join(':')).digest('hex'));
// Do the keys work? Asks for the instalment table, which moves no money and needs a valid signature.
export async function iyzicoCheck() {
  const st = providerStatus().iyzico; if (!st.ready) return { ok: false, error: st.missing.length ? 'Anahtar tanımlı değil: ' + st.missing.join(', ') : 'Canlı anahtarlar önizlemede kullanılmaz.' };
  try { await iyziCall('/payment/iyzipos/installment', { locale: 'tr', conversationId: 'hq-check', price: '1.00' }); return { ok: true, sandbox: st.sandbox }; }
  catch (e) { return { ok: false, sandbox: st.sandbox, error: String(e.message || e) }; }
}
// A T.C. kimlik no: 11 digits, the last two are check digits of the ones before.
export const tcOk = (v) => { const s = String(v || ''); if (!/^[1-9]\d{10}$/.test(s)) return false; const d = [...s].map(Number), odd = d[0] + d[2] + d[4] + d[6] + d[8], even = d[1] + d[3] + d[5] + d[7];
  return (((odd * 7 - even) % 10) + 10) % 10 === d[9] && d.slice(0, 10).reduce((n, x) => n + x, 0) % 10 === d[10]; };
// What iyzico is told about the buyer: their T.C. kimlik no, or the stand-in for a buyer without one. It travels in the
// payment request only: it is never written to the order, the CRM or a log. '' = missing or mistyped.
export const FOREIGN_ID = '11111111111';
export const identityOf = (b) => (b.foreign === true ? FOREIGN_ID : tcOk(String(b.tckn || '').replace(/\s/g, '')) ? String(b.tckn).replace(/\s/g, '') : '');
const money = (n) => (Math.round(n * 100) / 100).toFixed(2);

const PROVIDERS = {
  test: {
    async start(order, { origin }) { return { url: origin + '/pay/test?o=' + order.token }; },
    async confirm(order, input) { return input.result === 'ok' ? { paid: true, ref: 'TEST-' + order.no } : { paid: false, error: 'Payment was declined.' }; },
    async refund(order, amount) { return { ok: true, ref: 'TEST-REFUND-' + Date.now().toString(36) }; }
  },
  // Tami, while its merchant account is under review: the buyer goes through the whole checkout and lands on the payment step
  // (/pay/card), which shows the order and where the card will be paid; no card is asked for and no money moves. The order
  // stays pending and its tickets go back on sale when the hold runs out. Once Tami issues the merchant keys, start() opens
  // Tami's 3D Secure payment page instead.
  tami: {
    async start(order, { origin }) { return { url: origin + '/pay/card?o=' + order.token }; },
    async confirm() { return { paid: false, error: 'Card payment is not open yet.' }; },
    async refund() { return { ok: false, error: 'Tami hesabı henüz aktif değil; bu siparişte ödeme alınmadı.' }; }
  },
  // iyzico Checkout Form: HQ opens a payment session, the buyer pays on iyzico's page, iyzico posts a token back,
  // and HQ asks iyzico what happened to that token. The amount is never taken from the browser.
  iyzico: {
    async start(order, { origin, ip, installments, identity }) {
      const [first, ...rest] = order.buyer.name.trim().split(/\s+/), lines = [];
      // iyzico wants the basket to add up to the price before fees and the paid price to be the total
      for (const it of order.items) for (let n = 0; n < it.qty; n++) { const pay = it.unitPay != null ? it.unitPay : it.unitNet; if (pay > 0) lines.push({ id: it.typeId + '-' + lines.length, name: it.name.slice(0, 100), category1: order.category || 'Etkinlik bileti', itemType: 'VIRTUAL', price: money(pay) }); } // with a deposit, only the deposit is charged
      if (order.fee > 0) lines.push({ id: 'fee', name: 'Hizmet bedeli', category1: 'Hizmet', itemType: 'VIRTUAL', price: money(order.fee) });
      const addr = { contactName: order.buyer.name, city: order.buyer.city || 'Istanbul', country: order.buyer.country || 'Turkey', address: order.buyer.city || 'Istanbul' };
      const j = await iyziCall('/payment/iyzipos/checkoutform/initialize/auth/ecom', { locale: order.lang === 'tr' ? 'tr' : 'en', conversationId: order.id, price: money(order.total), paidPrice: money(order.total), currency: order.currency, basketId: order.no, paymentGroup: 'PRODUCT',
        callbackUrl: origin + '/api/public/pay/iyzico?o=' + order.token, enabledInstallments: installments ? [1, 2, 3, 6, 9] : [1],
        buyer: { id: order.contactId || order.id, name: first, surname: rest.join(' ') || first, email: order.buyer.email, gsmNumber: order.buyer.phone || undefined, identityNumber: identity || FOREIGN_ID, registrationAddress: addr.address, city: addr.city, country: addr.country, ip },
        billingAddress: addr, shippingAddress: addr, basketItems: lines });
      if (!signed(j.signature, [j.conversationId, j.token])) throw new Error('iyzico yanıtının imzası doğrulanamadı.');
      return { url: j.paymentPageUrl, session: j.token };
    },
    async confirm(order, input) {
      if (!input.token) return { paid: false, error: 'Missing payment token.' };
      let j; try { j = await iyziCall('/payment/iyzipos/checkoutform/auth/ecom/detail', { locale: 'en', conversationId: order.id, token: input.token }); } catch (e) {
        // iyzico's codes from 10000 up are the bank's answer to the card: the payment is over. The buyer reads a plain sentence, HQ keeps the bank's own.
        const said = String(e.message || e), declined = e.code >= 10000; console.error('iyzico', order.no, e.code || '', said);
        return { paid: false, unknown: !declined, error: 'The payment did not go through.', detail: (e.code ? e.code + ' · ' : '') + said };
      }
      if (!signed(j.signature, [j.paymentStatus, j.paymentId, j.currency, j.basketId, j.conversationId, plain(j.paidPrice), plain(j.price), j.token])) { console.error('iyzico signature mismatch', order.no); return { paid: false, unknown: true, error: 'Payment could not be verified.' }; }
      if (j.paymentStatus !== 'SUCCESS' || j.basketId !== order.no) return { paid: false, error: 'Payment was not completed.' };
      if (j.currency && j.currency !== order.currency) return { paid: false, error: 'Paid currency does not match the order.' };
      if (Math.abs(Number(j.paidPrice) - order.total) > 0.01) return { paid: false, error: 'Paid amount does not match the order.' };
      // the card was charged, but iyzico's risk team has the last word: 0 = being checked (tickets wait), -1 = rejected
      if (Number(j.fraudStatus) === 0 && j.fraudStatus != null) return { paid: false, review: true, error: '' };
      if (Number(j.fraudStatus) === -1) return { paid: false, error: 'The payment was not approved.' };
      return { paid: true, ref: String(j.paymentId), items: (j.itemTransactions || []).map((t) => ({ id: t.itemId, tx: String(t.paymentTransactionId), paid: Number(t.paidPrice) })) };
    },
    // asks iyzico about a session HQ opened, without waiting for the buyer's browser to come back
    async check(order) { return this.confirm(order, { token: order.payment && order.payment.session }); },
    // iyzico refunds per basket line; the amount is taken from the lines of this order, largest remaining first
    async refund(order, amount, { ip }) {
      if (order.payment.whole) { // a month of a subscription: iyzico names the payment, not its lines
        try { const j = await iyziCall('/v2/payment/refund', { locale: 'en', conversationId: order.id, paymentId: order.payment.ref, price: money(amount), currency: order.currency, ip }); return { ok: true, ref: String(j.paymentId || order.payment.ref) }; }
        catch (e) { return { ok: false, error: String(e.message || e) }; }
      }
      let left = Math.round(amount * 100); const refs = [];
      for (const t of (order.payment.items || []).slice().sort((a, b) => (b.paid - (b.refunded || 0)) - (a.paid - (a.refunded || 0)))) {
        const can = Math.round((t.paid - (t.refunded || 0)) * 100); if (left <= 0 || can <= 0) continue;
        const take = Math.min(left, can);
        try { const j = await iyziCall('/payment/refund', { locale: 'en', conversationId: order.id, paymentTransactionId: t.tx, price: money(take / 100), currency: order.currency, ip }); refs.push(String(j.paymentId || t.tx)); t.refunded = Math.round(((t.refunded || 0) + take / 100) * 100) / 100; left -= take; }
        catch (e) { return { ok: false, error: String(e.message || e), partial: Math.round(amount * 100 - left) / 100 }; }
      }
      return left <= 0 ? { ok: true, ref: refs.join(',') } : { ok: false, error: 'İade edilebilir tutar yetersiz.', partial: Math.round(amount * 100 - left) / 100 };
    }
  }
};
// The provider chosen in settings, or null with the reason selling cannot start.
export function provider(name) {
  const st = providerStatus();
  if (name === 'test') return st.test.ready ? { name, ...PROVIDERS.test } : { error: 'Deneme sağlayıcısı canlı sitede kullanılamaz.' };
  if (name === 'iyzico') return st.iyzico.ready ? { name, ...PROVIDERS.iyzico } : { error: st.iyzico.previewOff ? 'iyzico canlı anahtarları önizlemede kullanılamaz.' : 'iyzico anahtarları tanımlı değil: ' + st.iyzico.missing.join(', ') };
  if (name === 'tami') return { name, ...PROVIDERS.tami };
  return { error: 'Ödeme sağlayıcısı seçilmedi.' };
}
