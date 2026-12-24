// The payment step of the ticket and table checkout, /pay/card?o=order-key. Two uses:
// 1. iyzico, when HQ chose "More Life sayfası": the order on one side, iyzico's own card form on the other. The form is iyzico's
//    script (`payForm/<order>`); the card goes straight to iyzico. No other third-party script may be added to this page.
// 2. while the card provider (Tami) is not active yet: /pay/card?o=order-key.
// The buyer has chosen tickets, given their details and accepted the pre-information form and the distance sales agreement;
// this page is step 3 of the same flow. It shows the order and how it will be paid, asks for no card details and moves no
// money: the order stays pending and its tickets go back on sale when the hold runs out (sweep). Once Tami issues the
// merchant keys, the provider sends the buyer to Tami's 3D Secure page instead and this page is no longer reached.
import { esc, str } from './util.mjs';
import { live } from './model.mjs';
import { I18N } from './render.mjs';
import { tixSettings } from './tickets.mjs';
import { invSettings } from './invoices.mjs';
import { orderVat } from './vat.mjs';

const MON = { tr: ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'], en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] };
const DAY = { tr: ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'], en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] };
const when = (d, l) => { if (!/^\d{4}-\d\d-\d\d$/.test(d || '')) return ''; const [y, m, dd] = d.split('-').map(Number), w = new Date(Date.UTC(y, m - 1, dd)).getUTCDay(); return l === 'tr' ? dd + ' ' + MON.tr[m - 1] + ' ' + y + ' ' + DAY.tr[w] : DAY.en[w] + ', ' + dd + ' ' + MON.en[m - 1] + ' ' + y; };
const fmt = (n, cur, l) => { try { return new Intl.NumberFormat(l === 'tr' ? 'tr-TR' : 'en-GB', { style: 'currency', currency: cur || 'TRY', currencyDisplay: 'narrowSymbol', minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(n); } catch (e) { return n + ' ' + cur; } };
// Both languages are in the page; the one shown follows the TR / EN switch (i18n.js), starting from the language of the order.
const L = (tr, en) => '<span data-l="tr">' + tr + '</span><span data-l="en">' + en + '</span>';
const money2 = (n, cur) => L(esc(fmt(n, cur, 'tr')), esc(fmt(n, cur, 'en')));

export async function cardStepPage(s, url) {
  const tok = str(url.searchParams.get('o'), 60), r = tok && await s.get('orderTok/' + tok), o = r && await s.get('orders/' + r.eventId + '/' + r.id), e0 = o && await s.get('events/' + o.eventId);
  if (!o || !e0 || o.token !== tok || !['tami', 'iyzico'].includes(o.provider) || o.status !== 'pending') return null;
  const iyz = o.provider === 'iyzico', pf = iyz ? await s.get('payForm/' + o.id) : null;
  if (iyz && (!pf || (o.payment && (o.payment.lastError || o.payment.review)) || Date.parse(o.expiresAt) <= Date.now())) return null; // this session is over: the order page says what happened
  const e = live(e0) || e0, cur = o.currency || 'TRY', lang = o.lang === 'tr' ? 'tr' : 'en';
  const vat = orderVat(o, await invSettings(s)), seller = String((await tixSettings(s)).seller || '').split('\n').map((x) => x.trim()).filter(Boolean);
  // the KDV inside the total, the way the invoice will show it; nothing is added on top
  const vatLine = vat.parts.length ? '<details class="ps-vat"><summary>' + L('Tüm vergiler dâhil', 'All taxes included') + '</summary><small>' + L('İçindeki ' + vat.parts.map((p) => 'KDV\u00a0%' + p.rate + ':\u00a0' + esc(fmt(p.amount, cur, 'tr'))).join(' · '), 'Includes ' + vat.parts.map((p) => 'VAT\u00a0' + p.rate + '%:\u00a0' + esc(fmt(p.amount, cur, 'en'))).join(' · ')) + '</small></details>' : '<small>' + L('Tüm vergiler dâhil', 'All taxes included') + '</small>';
  const rows = o.items.map((it) => {
    const each = it.unitPay != null ? it.unitPay : it.unitNet, deposit = it.unitDue > 0;
    return '<div class="ps-row"><span class="ps-l">' + esc(it.name) + (it.qty > 1 ? ' <i>× ' + it.qty + '</i>' : '') + (deposit ? '<small>' + L('depozito', 'deposit') + '</small>' : '') + '</span><b>' + money2(r2(each * it.qty), cur) + '</b></div>';
  }).join('') +
    (o.discount > 0 ? '<div class="ps-row ps-dim"><span class="ps-l">' + L('İndirim', 'Discount') + '</span><b>−' + money2(o.discount, cur) + '</b></div>' : '') +
    (o.fee > 0 ? '<div class="ps-row ps-dim"><span class="ps-l">' + L('Hizmet bedeli', 'Service fee') + '</span><b>' + money2(o.fee, cur) + '</b></div>' : '') +
    (o.due > 0 ? '<div class="ps-row ps-dim"><span class="ps-l">' + L('Mekânda ödenecek kalan', 'Rest, paid at the venue') + '</span><b>' + money2(o.due, cur) + '</b></div>' : '');
  const place = [e.venue, e.city].filter(Boolean).map(esc).join(', ');
  const back = e.visibility === 'public' && e.slug ? '/events/' + encodeURIComponent(e.slug) : '/';
  const doc = (href, t) => '<a href="' + href + '" target="_blank" rel="noopener">' + t + '</a>';
  const LOCK = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
  const CARD = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 9.5h19M6 15h4"/></svg>';
  const orderBox = '<section class="ps-box" aria-label="' + (lang === 'tr' ? 'Sipariş özeti' : 'Order summary') + '"><p class="ps-k">' + L('Sipariş özeti', 'Order summary') + ' · ' + esc(o.no) + '</p>' + rows +
      '<div class="ps-row ps-total"><div class="ps-l">' + L('Ödenecek toplam', 'Total to pay') + vatLine + '</div><b>' + money2(o.total, cur) + '</b></div>' +
      // in view with what is bought and the total, before the obligation to pay: no right of withdrawal
      '<p class="ps-note">' + L('Cayma hakkı yok: belirli tarihli etkinlik biletlerinde 14 günlük cayma hakkı bulunmaz (Mesafeli Sözleşmeler Yönetmeliği m. 15).', 'No right of withdrawal: tickets for an event on a set date carry no 14-day right of withdrawal (Distance Contracts Regulation, art. 15).') + '</p></section>' +
    '<p class="ps-who">' + L('Alıcı', 'Buyer') + ': <b>' + esc(o.buyer.name) + '</b> · ' + esc(o.buyer.email) + '<br>' + L('E-biletiniz ödeme onaylanınca bu adrese gönderilir.', 'Your e-ticket is sent to this address once payment is approved.') + '</p>';
  const tamiBox = '<section class="ps-box" aria-label="' + (lang === 'tr' ? 'Ödeme yöntemi' : 'Payment method') + '"><p class="ps-k">' + L('Ödeme yöntemi', 'Payment method') + '</p>' +
      '<div class="ps-opt"><span class="ps-dot" aria-hidden="true"></span>' + CARD + '<span><b>' + L('Banka kartı / kredi kartı', 'Debit / credit card') + '</b><small>' + L('Tami güvenli ödeme sayfası · 3D Secure', 'Tami secure payment page · 3D Secure') + '</small></span></div>' +
      '<img class="ps-cards" src="/img/pay/cards-band-white.svg" width="329" height="32" alt="Visa · Mastercard · American Express · Troy">' +
      '<p class="ps-sec">' + LOCK + '<span>' + L('Kart bilgileriniz bu sitede değil, Tami’nin 3D Secure güvenli ödeme sayfasında girilir. More Life kart bilgilerinizi görmez ve saklamaz.', 'You enter your card details on Tami’s 3D Secure payment page, not on this site. More Life never sees or stores your card details.') + '</span></p>' +
      '<p class="ps-wait" role="status"><b>' + L('Kartla ödeme çok yakında açılıyor.', 'Card payment opens very soon.') + '</b> ' + L('Ödeme altyapımızın (Tami) hesap onayı tamamlandığında “Öde” düğmesi bu adımda çalışacak. Şu an ödeme alınmıyor ve kartınızdan çekim yapılmıyor; siparişiniz kesinleşmedi.', 'Once our payment provider (Tami) activates our account, the Pay button on this step will work. No payment is taken right now and nothing is charged to your card; your order is not confirmed.') + '</p>' +
      '<p class="ps-sec">' + L('“Öde” düğmesine bastığınızda siparişiniz ödeme yükümlülüğü doğurur; ödeme onaylanınca sözleşme kurulur ve e-biletiniz gönderilir.', 'Pressing “Pay” places your order with an obligation to pay; once the payment is approved the contract is made and your e-ticket is sent.') + '</p>' +
      '<button class="btn" type="button" disabled aria-disabled="true">' + L('Öde', 'Pay') + ' · ' + money2(o.total, cur) + '</button></section>';
  const legal = '<p class="ps-legal">' + L('Siparişten önce ' + doc('/on-bilgilendirme', 'Ön Bilgilendirme Formu') + '’nu ve ' + doc('/mesafeli-satis', 'Mesafeli Satış Sözleşmesi') + '’ni onayladınız. İptal ve iade koşulları: ' + doc('/teslimat-iade', 'Teslimat ve İade Şartları') + '.',
      'Before ordering you accepted the ' + doc('/on-bilgilendirme', 'pre-information form') + ' and the ' + doc('/mesafeli-satis', 'distance sales agreement') + '. Cancellations and refunds: ' + doc('/teslimat-iade', 'delivery and returns') + '.') + '</p>' +
    (seller.length ? '<p class="ps-legal">' + L('Satıcı', 'Seller') + ': ' + seller.map(esc).join(' · ') + '</p>' : '') +
    '<p class="ps-foot"><a href="' + esc(back) + '">' + L('← Etkinliğe dön', '← Back to the event') + '</a><a href="/urun-ve-hizmetler">' + L('Ürün ve hizmetler', 'What we sell') + '</a><a href="mailto:info@morelife.events">info@morelife.events</a></p>';
  const iyzBox = !iyz ? '' : '<p class="ps-hold" id="ps-hold" data-until="' + esc(o.expiresAt) + '">' + L('Siparişiniz sizin için tutuluyor: ', 'Your order is held for you: ') + '<b></b></p>' +
    '<p class="ps-sec"><span>' + L('“Öde” düğmesine bastığınızda siparişiniz ödeme yükümlülüğü doğurur; ödeme onaylanınca sözleşme kurulur ve e-biletiniz gönderilir.', 'Pressing “Pay” places your order with an obligation to pay; once the payment is approved the contract is made and your e-ticket is sent.') + '</span></p>' +
    '<div class="ps-paper"><div class="ps-load" id="ps-load">' + L('Kart formu açılıyor…', 'Opening the card form…') + '</div><div id="iyzipay-checkout-form" class="responsive"></div></div>' +
    '<p class="ps-sec">' + LOCK + '<span>' + L('Kart bilgileriniz doğrudan iyzico’ya gider; More Life kart bilgilerinizi görmez ve saklamaz.', 'Your card details go straight to iyzico; More Life never sees or stores them.') +
      (/^https:\/\/[a-z0-9.-]+\.iyzipay\.com\//.test(pf.pageUrl) ? ' <a href="' + esc(pf.pageUrl) + '" style="color:var(--ink)">' + L('Form açılmadı mı? iyzico’nun sayfasında ödeyin.', 'Form not showing? Pay on iyzico’s page.') + '</a>' : '') + '</span></p>' +
    '<script>(function(){var h=document.getElementById("ps-hold"),b=h.querySelector("b"),end=Date.parse(h.getAttribute("data-until")),f=document.getElementById("iyzipay-checkout-form"),l=document.getElementById("ps-load");function tick(){var s=Math.max(0,Math.round((end-Date.now())/1000));b.textContent=Math.floor(s/60)+":"+("0"+s%60).slice(-2);if(!s)location.replace("/order?t=' + encodeURIComponent(tok) + '");else setTimeout(tick,1000)}tick();var o=new MutationObserver(function(){if(f.querySelector("input,iframe,button,form")){l.hidden=true;l.style.display="none";o.disconnect()}});o.observe(f,{childList:true,subtree:true})})();</script>' + pf.form;
  return '<!DOCTYPE html>\n<html lang="' + lang + '" data-ui-lang="' + lang + '" data-default-lang="' + lang + '">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta name="robots" content="noindex">\n<meta name="referrer" content="strict-origin-when-cross-origin">\n' +
    '<title>' + (lang === 'tr' ? 'Ödeme' : 'Payment') + ' — ' + esc(e.title) + ' | More Life</title>\n<link rel="icon" href="/favicon.ico" sizes="48x48">\n<link rel="stylesheet" href="/css/fonts.css">\n<link rel="stylesheet" href="/css/site.css">\n<link rel="stylesheet" href="/css/guest.css">\n' +
    '<style>[data-l]{display:none!important}html[data-ui-lang="tr"] [data-l="tr"],html[data-ui-lang="en"] [data-l="en"]{display:revert!important}' +
    '.ps{width:100%;max-width:560px;gap:22px}.ps .sh-steps{--sh-a:var(--ink)}.ps h1{font-size:clamp(34px,7vw,48px);margin:0}' +
    '.ps-ev{margin:6px 0 0;color:var(--mute)}.ps-ev b{color:var(--ink);font-weight:600}' +
    '.ps-box{border:1px solid var(--line);border-radius:18px;padding:18px 18px 14px;display:flex;flex-direction:column;gap:10px;background:rgba(243,238,230,.03)}' +
    '.ps-k{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--mute);margin:0}' +
    '.ps-row{display:flex;justify-content:space-between;align-items:baseline;gap:14px;font-size:15px}.ps-row i{font-style:normal;color:var(--mute)}.ps-row small{display:block;color:var(--mute);font-size:12px}.ps-row b{font-weight:600;white-space:nowrap}' +
    '.ps-dim{color:var(--mute)}.ps-total{border-top:1px solid var(--line);padding-top:12px;margin-top:2px;font-size:18px}.ps-total small{font-size:12px;color:var(--mute);font-weight:400}' +
    '.ps-vat,.ps-vat:last-of-type{margin-top:3px;border:0}.ps-vat summary{display:inline-flex;justify-content:flex-start;align-items:center;gap:5px;padding:0;font-size:12px;font-weight:400;letter-spacing:0;color:var(--mute);cursor:pointer;list-style:none}.ps-vat summary::-webkit-details-marker{display:none}' +
    '.ps-vat summary::after{content:"";width:6px;height:6px;margin-top:-3px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(45deg)}.ps-vat[open] summary::after{transform:rotate(-135deg);margin-top:3px}.ps-vat small{margin-top:3px}' +
    '.ps-note{margin:0;font-size:13px;color:var(--mute)}' +
    '.ps-who{font-size:14px;color:var(--mute);margin:0}.ps-who b{color:var(--ink);font-weight:500}' +
    '.ps-opt{display:flex;align-items:center;gap:12px;padding:14px 16px;border-radius:14px;border:1.5px solid var(--ink);background:rgba(243,238,230,.06)}.ps-opt b{font-weight:600}.ps-opt small{display:block;color:var(--mute);font-size:13px}' +
    '.ps-dot{flex:none;width:18px;height:18px;border-radius:50%;border:5px solid var(--ink);background:var(--bg)}' +
    '.ps-cards{display:block;height:24px;width:auto;opacity:.92;margin:4px 0 0 2px}' +
    '.ps-sec{display:flex;gap:8px;align-items:flex-start;font-size:13px;color:var(--mute);margin:0}.ps-sec svg{flex:none;margin-top:2px}' +
    '.ps-wait{border-radius:14px;padding:14px 16px;background:rgba(242,196,107,.10);border:1px solid rgba(242,196,107,.35);font-size:14px;line-height:1.55;margin:0}.ps-wait b{color:#F2C46B}' +
    '.ps .btn[disabled]{width:100%;justify-content:center;opacity:.45;cursor:not-allowed}' +
    '.ps-legal{font-size:13px;color:var(--mute);margin:0}.ps-legal a,.ps-foot a{color:var(--ink);text-underline-offset:3px}.ps-foot{display:flex;flex-wrap:wrap;gap:8px 18px;font-size:14px;margin:0}' +
    '.ps-main,.ps-side{display:flex;flex-direction:column;gap:22px;min-width:0}.ps-main{order:1}.ps-side>*{order:2}.ps-side>.ps-box{order:0}@media(max-width:959px){.ps-side{display:contents}}' +
    // iyzico's form is made for a light page: it gets a light sheet of its own
    '.ps-paper{border-radius:22px;background:#fff;color:#17110f;padding:14px;min-height:420px;position:relative;overflow:hidden;color-scheme:light}.ps-paper *{font-family:"Inter Tight","Inter",system-ui,sans-serif}.ps-paper #iyzipay-checkout-form{max-width:100%}' +
    '.ps-load{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#6b6360;font-size:14px}.ps-hold{margin:0;font-size:14px;color:var(--mute)}.ps-hold b{color:var(--ink);font-variant-numeric:tabular-nums}' +
    '@media(min-width:960px){.ps.iyz{max-width:1120px;width:100%;padding:44px 48px}.ps.iyz .ps-cols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,540px);gap:56px;align-items:start}.ps.iyz .ps-side{order:1;position:sticky;top:32px}.ps.iyz .ps-main{order:2}}' +
    '.ps-cols{display:flex;flex-direction:column;gap:26px}' +
    '</style>\n</head>\n<body>\n<div class="g-wrap">\n<a class="g-logo" href="/"><img src="/img/logo.svg" alt="">more life</a>\n' +
    '<main class="g-card ps' + (iyz ? ' iyz' : '') + '" id="pay-step" data-i18n="off">' +
    '<ol class="sh-steps" aria-label="' + (lang === 'tr' ? 'Adımlar' : 'Steps') + '"><li class="done"><i>✓</i>' + L('Biletler', 'Tickets') + '</li><li class="done"><i>✓</i>' + L('Bilgiler', 'Details') + '</li><li class="on" aria-current="step"><i>3</i>' + L('Ödeme', 'Payment') + '</li></ol>' +
    '<div><h1 class="g-title">' + L('Ödeme', 'Payment') + '</h1><p class="ps-ev"><b>' + esc(e.title) + '</b><br>' + L(esc(when(e.date, 'tr')), esc(when(e.date, 'en'))) + (e.time ? ' · ' + esc(e.time) : '') + (place ? '<br>' + place : '') + '</p></div>' +
    (iyz ? '<div class="ps-cols"><div class="ps-main">' + iyzBox + '</div><div class="ps-side">' + orderBox + legal + '</div></div>' : orderBox + tamiBox + legal) +
    '</main>\n</div>\n' + I18N.replace(/\n$/, '') + '\n</body>\n</html>';
}
const r2 = (n) => Math.round(n * 100) / 100;
