// iyzico's subscription API: the card is kept by iyzico and charged once a month. Needs the "Abonelik" add-on in the iyzico
// panel; credit cards only. Nothing iyzico sends is believed as such: a notice only names a subscription, and subState asks
// iyzico what was really charged.
// The club's side of it (periods, orders, reminders) is in club.mjs.
// https://docs.iyzico.com/en/products/subscription/subscription-implementation
import { iyziCall, providerStatus, FOREIGN_ID } from './payments.mjs';
import { hash } from './auth.mjs';

const V2 = '/v2/subscription/', amount = (n) => (Math.round(n * 100) / 100).toFixed(2), ref = (x) => encodeURIComponent(String(x));
const splitName = (n) => { const w = String(n || '').trim().split(/\s+/); return w.length > 1 ? [w.slice(0, -1).join(' '), w[w.length - 1]] : [w[0], w[0]]; };

// A plan at iyzico has one fixed price, so each price gets its own; a member who joined earlier keeps the plan they joined with.
// times = 0: charged until cancelled.
export async function subPlan(s, { name, price, times = 0 }) {
  const k = 'subPlan/' + hash([providerStatus().iyzico.sandbox ? 'sandbox' : 'live', name, amount(price), times].join('|')), had = await s.get(k); if (had) return had.ref;
  const label = name + ' · ' + amount(price) + ' TRY' + (times ? ' x' + times : '') + ' · ' + Date.now().toString(36);
  const product = (await iyziCall(V2 + 'products', { locale: 'tr', name: label })).data.referenceCode;
  const plan = (await iyziCall(V2 + 'products/' + ref(product) + '/pricing-plans', { locale: 'tr', name: label, price: amount(price), currencyCode: 'TRY', paymentInterval: 'MONTHLY', paymentIntervalCount: 1, planPaymentType: 'RECURRING', ...(times ? { recurrenceCount: times } : {}) })).data.referenceCode;
  await s.set(k, { ref: plan, product, name, price, times, at: new Date().toISOString() }); return plan;
}
// Opens iyzico's card form. The answer is markup for our own page, not an address. identity travels in this request only.
export async function subStart({ plan, id, person, identity, callbackUrl, lang }) {
  const [name, surname] = splitName(person.name), address = { contactName: person.name, city: 'Istanbul', country: 'Turkey', address: 'Istanbul' };
  const j = await iyziCall(V2 + 'checkoutform/initialize', { locale: lang === 'tr' ? 'tr' : 'en', conversationId: id, callbackUrl, pricingPlanReferenceCode: plan, subscriptionInitialStatus: 'ACTIVE',
    customer: { name, surname, email: person.email, gsmNumber: person.phone, identityNumber: identity || FOREIGN_ID, billingAddress: address, shippingAddress: address } });
  return { session: j.token, form: j.checkoutFormContent, seconds: Number(j.tokenExpireTime) || 0 };
}
// What came of a card form: the subscription's own reference, or '' while nothing was opened.
export async function subOpened(session) {
  const d = (await iyziCall(V2 + 'checkoutform/' + ref(session), null, 'GET')).data || {};
  return { sub: d.referenceCode || '', customer: d.customerReferenceCode || '', plan: d.pricingPlanReferenceCode || '', status: d.subscriptionStatus || '' };
}
// The truth about one subscription: its state and each month, oldest first. paid = a payment iyzico says succeeded.
export async function subState(sub) {
  const d = (await iyziCall(V2 + 'subscriptions/' + ref(sub), null, 'GET')).data || {}, x = (d.items || []).find((i) => i.referenceCode === sub);
  if (!x) throw new Error('iyzico bu aboneliği bulamadı.');
  return { status: x.subscriptionStatus, customer: x.customerReferenceCode || '', months: (x.orders || []).map((o) => {
    const tries = o.paymentAttempts || [], won = tries.find((t) => t.paymentStatus === 'SUCCESS'), lost = tries.filter((t) => t.paymentStatus === 'FAILED').sort((a, b) => b.createdDate - a.createdDate)[0];
    return { order: o.referenceCode, price: Number(o.price), currency: o.currencyCode, from: o.startPeriod, to: o.endPeriod, paid: o.orderStatus === 'SUCCESS' && !!won, failed: o.orderStatus === 'FAILED', payment: won ? String(won.paymentId || '') : '', error: !won && lost ? String(lost.errorMessage || '').slice(0, 200) : '' };
  }).sort((a, b) => a.from - b.from) };
}
// Is the add-on on? Reads the list of products, which changes nothing.
export async function subCheck() {
  const st = providerStatus().iyzico; if (!st.ready) return { ok: false, error: 'iyzico anahtarları burada kullanılamıyor.' };
  try { await iyziCall(V2 + 'products', null, 'GET'); return { ok: true }; } catch (e) { return { ok: false, error: String(e.message || e) }; }
}
export const subCancel = (sub) => iyziCall(V2 + 'subscriptions/' + ref(sub) + '/cancel', { subscriptionReferenceCode: sub });
// Asks for a failed month again. The answer says only that it was accepted: read subState afterwards.
export const subRetry = (order) => iyziCall(V2 + 'operation/retry', { referenceCode: order });
// A new card for the same subscription; iyzico takes 1 ₺ to check it and gives it back.
export async function subCard({ sub, customer, callbackUrl, lang }) {
  const j = await iyziCall(V2 + 'card-update/checkoutform/initialize', { locale: lang === 'tr' ? 'tr' : 'en', callbackUrl, customerReferenceCode: customer, subscriptionReferenceCode: sub });
  return { session: j.token, form: j.checkoutFormContent };
}
