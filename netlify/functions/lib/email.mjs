// Outgoing e-mail through Resend. Active only when RESEND_API_KEY and EMAIL_FROM are set; nothing is ever
// recorded as sent unless the provider accepted it.
import { esc, dateEn, noVenue } from './util.mjs';
import { tableOfferText } from './whatsapp.mjs';
const API = () => process.env.EMAIL_API_URL || 'https://api.resend.com/emails';
export const emailStatus = () => ({ connected: !!(process.env.RESEND_API_KEY && process.env.EMAIL_FROM), missing: ['RESEND_API_KEY', 'EMAIL_FROM'].filter((k) => !process.env[k]) });

// EMAIL_FROM may be a bare address (rsvp@morelife.events); the display name is added here.
const fromHeader = () => { const v = String(process.env.EMAIL_FROM || '').trim(); return /</.test(v) ? v : (process.env.EMAIL_FROM_NAME || 'More Life') + ' <' + v + '>'; };
// headers: extra message headers, e.g. List-Unsubscribe on advertising mail, so the mail app shows its own one-click way out.
// attachments: [{ filename, content (base64) }] — only the owner's backup copy carries one.
async function send(to, subject, html, text, replyTo, headers, attachments) {
  if (!emailStatus().connected || !to) return { status: 'off' }; // a guest brought by someone has a phone number and no address
  try {
    const r = await fetch(API(), { method: 'POST', headers: { authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ from: fromHeader(), to: [to], subject, html, text, reply_to: replyTo || undefined, headers: headers || undefined, attachments: attachments || undefined }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { status: 'failed', at: new Date().toISOString(), error: String(j.message || j.error || 'HTTP ' + r.status).slice(0, 200) };
    return { status: 'sent', at: new Date().toISOString(), id: String(j.id || '') };
  } catch (e) { return { status: 'failed', at: new Date().toISOString(), error: 'Bağlantı hatası' }; }
}
const shell = (inner) => '<div style="background:#0E0B0A;padding:32px 16px;font-family:Helvetica,Arial,sans-serif;color:#F3EEE6"><div style="max-width:520px;margin:0 auto;background:#17110F;border:1px solid #3a302c;border-radius:20px;padding:28px">' + inner + '<p style="margin:28px 0 0;font-size:12px;color:#8F867D">More Life · morelife.events</p></div></div>';

// Built separately from sending so HQ can show the exact message for an event before anyone receives it.
export function passMail(e, r, origin) {
  const url = origin + '/pass?t=' + r.passToken, when = [dateEn(e.date), e.time].filter(Boolean).join(' · '), where = [e.venue, e.city].filter(Boolean).join(', ');
  const img = e.imageId ? '<img src="' + esc(origin + '/api/public/image/' + e.imageId) + '" alt="' + esc(e.imageAlt || '') + '" width="520" style="display:block;width:100%;height:auto;border-radius:12px;margin:0 0 22px">' : '';
  const html = shell(img + '<p style="margin:0 0 6px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#C9C0B5">Your attendance is confirmed</p><h1 style="margin:0 0 14px;font-size:30px;line-height:1.1;font-weight:500">' + esc(e.title) + '</h1>' +
    '<p style="margin:0 0 4px;color:#C9C0B5">' + esc(when) + '</p><p style="margin:0 0 22px;color:#C9C0B5">' + esc(where) + '</p><p style="margin:0 0 22px">Hi ' + esc(r.name.split(' ')[0]) + ', your place is confirmed' + (r.guests > 1 ? ' for ' + r.guests + ' guests' : '') + '. Show your entry pass at the door.</p>' +
    '<a href="' + esc(url) + '" style="display:inline-block;background:#F3EEE6;color:#0E0B0A;text-decoration:none;font-weight:600;padding:14px 22px;border-radius:12px">Open your entry pass</a><p style="margin:18px 0 0;font-size:13px;color:#8F867D">The pass is valid for this event only and can be scanned once. Please do not forward it.</p>');
  const text = 'Your attendance is confirmed: ' + e.title + '\n' + when + '\n' + where + '\n\nEntry pass: ' + url + '\n\nThe pass is valid for this event only and can be scanned once.';
  return { subject: 'Your entry pass — ' + e.title, html, text };
}
export function sendPass(e, r, origin) { const m = passMail(e, r, origin); return send(r.email, m.subject, m.html, m.text); }
const btn = (href, label) => '<a href="' + esc(href) + '" style="display:inline-block;background:#F3EEE6;color:#0E0B0A;text-decoration:none;font-weight:600;padding:14px 22px;border-radius:12px">' + label + '</a>';
const head = (kicker, e) => '<p style="margin:0 0 6px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#C9C0B5">' + kicker + '</p><h1 style="margin:0 0 14px;font-size:30px;line-height:1.1;font-weight:500">' + esc(e.title) + '</h1>';
const whenWhere = (e) => ({ when: [dateEn(e.date), e.time].filter(Boolean).join(' · '), where: [e.venue, e.city].filter(Boolean).join(', ') });
const first = (r) => esc(r.name.split(' ')[0]);

// The table page for this event (/tables?e=<event id>), sent from HQ to a guest on the list.
export function tableMail(e, r, origin) {
  const url = origin + '/tables?e=' + encodeURIComponent(e.id), w = whenWhere(e);
  const html = shell(head('Tables', e) + '<p style="margin:0 0 4px;color:#C9C0B5">' + esc(w.when) + '</p><p style="margin:0 0 22px;color:#C9C0B5">' + esc(w.where) + '</p><p style="margin:0 0 22px">Hi ' + first(r) + ', tables for the night are open. Tell us how many you are and we will come back to you.</p>' + btn(url, 'Request a table'));
  const text = 'Tables: ' + e.title + '\n' + w.when + '\n' + w.where + '\n\nTables for the night are open. Tell us how many you are and we will come back to you.\n\nRequest a table: ' + url;
  return { subject: 'Tables — ' + e.title, html, text };
}
export function sendTable(e, r, origin) { const m = tableMail(e, r, origin); return send(r.email, m.subject, m.html, m.text); }

// kind: 'd1' (the day before) or 'h4' (a few hours before doors)
export function reminderMail(e, r, origin, kind) {
  const url = origin + '/pass?t=' + r.passToken, w = whenWhere(e), soon = kind === 'h4';
  const html = shell(head(soon ? 'Tonight' : 'Tomorrow', e) + '<p style="margin:0 0 4px;color:#C9C0B5">' + esc(w.when) + (e.doors ? ' · doors ' + esc(e.doors) : '') + '</p><p style="margin:0 0 22px;color:#C9C0B5">' + esc(w.where) + '</p>' +
    '<p style="margin:0 0 22px">Hi ' + first(r) + ', ' + (soon ? 'see you in a few hours.' : 'see you tomorrow.') + ' Have your entry pass ready at the door' + (e.dressCode ? '. Dress code: ' + esc(e.dressCode) : '') + '.</p>' + btn(url, 'Open your entry pass') +
    '<p style="margin:18px 0 0;font-size:13px;color:#8F867D">Plans changed? Open your pass and tap “Can’t make it” so your place can go to someone on the waitlist.</p>');
  return { subject: (soon ? 'Tonight: ' : 'Tomorrow: ') + e.title, html, text: (soon ? 'Tonight: ' : 'Tomorrow: ') + e.title + '\n' + w.when + '\n' + w.where + '\n\nEntry pass: ' + url };
}
export function offerMail(e, r, origin) {
  const url = origin + '/offer?t=' + r.offer.token, w = whenWhere(e);
  const html = shell(head('A place has opened', e) + '<p style="margin:0 0 4px;color:#C9C0B5">' + esc(w.when) + '</p><p style="margin:0 0 22px;color:#C9C0B5">' + esc(w.where) + '</p>' +
    '<p style="margin:0 0 22px">Hi ' + first(r) + ', a place has opened up and it is yours if you want it. Please confirm within 2 hours; after that it goes to the next person on the waitlist.</p>' + btn(url, 'Confirm my place'));
  return { subject: 'A place has opened — ' + e.title, html, text: 'A place has opened: ' + e.title + '\n' + w.when + '\n' + w.where + '\n\nConfirm within 2 hours: ' + url };
}
export function thanksMail(e, r, origin) {
  const html = shell(head('Thank you', e) + '<p style="margin:0 0 22px">Hi ' + first(r) + ', thank you for being there. It would not have been the same night without you.</p>' +
    (e.galleryUrl ? btn(e.galleryUrl, 'See the photos') : btn(origin + '/#events', 'See what is next')) + '<p style="margin:18px 0 0;font-size:13px;color:#8F867D">You are receiving this because you attended this event.</p>');
  return { subject: 'Thank you — ' + e.title, html, text: 'Thank you for being there: ' + e.title + (e.galleryUrl ? '\n\nPhotos: ' + e.galleryUrl : '\n\nWhat is next: ' + origin + '/#events') };
}
// Invitation to someone in the CRM who has not applied yet. `c` is a contact, `token` the event's invite key.
// optUrl: the person's signed opt-out link (kvkk.mjs). Every invitation carries it, and the mail app's unsubscribe button uses it too.
const unsubHeaders = (optUrl) => (optUrl ? { 'List-Unsubscribe': '<' + optUrl + '>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : undefined);
export function inviteMail(e, c, origin, token, optUrl) {
  const url = origin + '/invite?t=' + token + '&utm_source=email&utm_medium=invite', w = whenWhere(noVenue(e)), n = /@/.test(c.name || '') ? '' : esc(String(c.name || '').trim().split(/\s+/)[0]);
  const img = e.imageId ? '<img src="' + esc(origin + '/api/public/image/' + e.imageId) + '" alt="' + esc(e.imageAlt || '') + '" width="520" style="display:block;width:100%;height:auto;border-radius:12px;margin:0 0 22px">' : '';
  const html = shell(img + head('Private invitation', e) + '<p style="margin:0 0 4px;color:#C9C0B5">' + esc(w.when) + '</p><p style="margin:0 0 22px;color:#C9C0B5">' + esc(w.where) + '</p>' +
    (e.waPromo ? '<p style="margin:0 0 14px">' + esc(e.waPromo) + '</p>' : '') + '<p style="margin:0 0 22px">' + (n ? n + ', you' : 'You') + '’re on the list.</p>' + btn(url, 'Request your place') +
    '<p style="margin:18px 0 0;font-size:13px;color:#8F867D">This invitation is personal; please do not forward it. Would you rather not receive invitations from More Life? <a href="' + esc(optUrl || origin + '/acik-riza') + '" style="color:#C9C0B5">Unsubscribe</a> (free, one click) · <a href="' + esc(origin + '/kvkk') + '" style="color:#C9C0B5">Privacy notice</a></p>');
  return { subject: 'You’re invited — ' + e.title, html, text: 'You’re invited: ' + e.title + '\n' + w.when + '\n' + w.where + (e.waPromo ? '\n\n' + e.waPromo : '') + '\n\nRequest your place: ' + url + '\n\nUnsubscribe from More Life invitations (free): ' + (optUrl || origin + '/acik-riza') + '\nPrivacy notice: ' + origin + '/kvkk' };
}
export async function sendInvite(e, c, origin, token, optUrl) {
  const m = inviteMail(e, c, origin, token, optUrl), h = unsubHeaders(optUrl); let r = await send(c.email, m.subject, m.html, m.text, undefined, h);
  for (let i = 0; i < 2 && r.status === 'failed' && /too many|rate/i.test(r.error || ''); i++) { await new Promise((ok) => setTimeout(ok, 700)); r = await send(c.email, m.subject, m.html, m.text, undefined, h); }
  return r;
}
// Regulation on commercial electronic messages, art. 7/3: a permission given online is confirmed to the person's address within
// 24 hours, with a way to refuse. Sent at once when a box on the site gives (or widens) a permission. Turkish first, then English.
const CH_TR = { email: 'e-posta', whatsapp: 'WhatsApp' }, CH_EN = { email: 'email', whatsapp: 'WhatsApp' };
export function consentMail(c, origin, optUrl) {
  const k = c.consent || {}, ch = (k.channels || []), tr = ch.map((x) => CH_TR[x]).join(' ve '), en = ch.map((x) => CH_EN[x]).join(' and ');
  const n = /@/.test(c.name || '') ? '' : String(c.name || '').trim().split(/\s+/)[0], day = new Date(k.at || Date.now()).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Istanbul' });
  const html = shell('<p style="margin:0 0 6px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#C9C0B5">İzin kaydı · Your permission</p><h1 style="margin:0 0 14px;font-size:26px;line-height:1.15;font-weight:500">More Life duyuruları</h1>' +
    '<p style="margin:0 0 14px">' + (n ? 'Merhaba ' + esc(n) + ', ' : 'Merhaba, ') + 'More Life etkinlik duyurularını ve davetlerini <b>' + esc(tr) + '</b> ile almak için verdiğin izni ' + esc(day) + ' tarihinde kaydettik.</p>' +
    '<p style="margin:0 0 22px">Bu izni dilediğin zaman, ücretsiz olarak geri alabilirsin: aşağıdaki bağlantıyı kullan, WhatsApp mesajlarımıza STOP yaz ya da info@morelife.events adresine yaz.</p>' + btn(optUrl, 'İzni geri al · Unsubscribe') +
    '<p style="margin:22px 0 0;font-size:14px;color:#C9C0B5">You agreed to receive More Life event announcements and invitations by ' + esc(en) + '. You can withdraw at any time, free of charge: use the button above, reply STOP to our WhatsApp messages or write to info@morelife.events.</p>' +
    '<p style="margin:18px 0 0;font-size:13px;color:#8F867D"><a href="' + esc(origin + '/acik-riza') + '" style="color:#C9C0B5">Açık rıza metni</a> · <a href="' + esc(origin + '/kvkk') + '" style="color:#C9C0B5">KVKK aydınlatma metni</a></p>');
  const text = 'More Life etkinlik duyurularını ve davetlerini ' + tr + ' ile almak için verdiğin izni ' + day + ' tarihinde kaydettik.\nİzni geri almak (ücretsiz): ' + optUrl + '\nWhatsApp mesajlarımıza STOP yazarak ya da info@morelife.events adresine yazarak da geri alabilirsin.\n\nYou agreed to receive More Life event announcements and invitations by ' + en + '. Unsubscribe (free): ' + optUrl + '\n\nAçık rıza metni: ' + origin + '/acik-riza\nKVKK aydınlatma metni: ' + origin + '/kvkk';
  return { subject: 'More Life duyuru iznin kaydedildi · Your More Life updates', html, text };
}
export function sendConsentMail(c, origin, optUrl) { const m = consentMail(c, origin, optUrl); return send(c.email, m.subject, m.html, m.text, undefined, unsubHeaders(optUrl)); }
const out = (r, m) => send(r.email, m.subject, m.html, m.text);
export const sendReminder = (e, r, origin, kind) => out(r, reminderMail(e, r, origin, kind));
export const sendOffer = (e, r, origin) => out(r, offerMail(e, r, origin));
export const sendThanks = (e, r, origin) => out(r, thanksMail(e, r, origin));
export function notifyEnquiry(q, origin) {
  const to = process.env.HQ_NOTIFY_EMAIL || process.env.HQ_ADMIN_EMAIL; if (!to) return Promise.resolve({ status: 'off' });
  // a KVKK application says what is asked and by when it must be answered; the ID number stays in HQ and never travels by e-mail
  const rows = [['Tür', q.kindLabel], ['Talep', q.requestLabel], ['Yasal yanıt süresi', q.dueAt ? 'En geç ' + new Date(q.dueAt).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Istanbul' }) + ' (30 gün)' : ''], ['Ad', q.name], ['E-posta', q.email], ['Telefon', q.phone], ['Etkinlik', q.eventTitle], ['Kişi sayısı', q.party], ['Seçtiği masa', q.pickLabel], ['Depozito', q.deposit && ['paid', 'partial'].includes(q.deposit.status) ? (q.split ? 'Bölünmüş ödeme, ' + q.split.paid + '/' + q.split.n + ' pay ödendi: ' : 'Ödendi: ') + q.deposit.amount + ' ' + (q.deposit.currency || '') + ' · sipariş ' + q.deposit.orderNo : ''], ['Alan', q.pick ? '' : q.area ? { backstage: 'Backstage', standard: 'Normal masa', either: 'Fark etmez' }[q.area] : ''], ['Şirket', q.company], ['Konu', q.topic || q.service], ['Şehir', q.city], ['Tarih', q.preferredDates], ['Mekân', q.venue], ['Kapasite', q.capacity], ['Bütçe', q.budget], ['Sanatçı', q.artist], ['Mesaj', q.message]].filter((x) => x[1]);
  const html = shell('<h1 style="margin:0 0 16px;font-size:22px;font-weight:500">Yeni site talebi</h1>' + rows.map((x) => '<p style="margin:0 0 8px"><span style="color:#8F867D">' + x[0] + ':</span> ' + esc(x[1]).replace(/\n/g, '<br>') + '</p>').join('') + '<a href="' + origin + '/hq?view=talepler" style="display:inline-block;margin-top:14px;background:#F3EEE6;color:#0E0B0A;text-decoration:none;font-weight:600;padding:12px 18px;border-radius:12px">HQ’da aç</a>');
  return send(to, 'Yeni talep: ' + q.kindLabel + ' — ' + q.name, html, rows.map((x) => x[0] + ': ' + x[1]).join('\n'), q.email);
}
// Table confirmation to the guest. p: confirmParams() from whatsapp.mjs, so both channels say the same thing.
export function confirmMail(p) {
  const html = shell('<p style="margin:0 0 6px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#C9C0B5">Your table is confirmed</p><h1 style="margin:0 0 14px;font-size:30px;line-height:1.1;font-weight:500">' + esc(p.event || 'More Life') + '</h1>' + (p.line ? '<p style="margin:0 0 22px;color:#C9C0B5">' + esc(p.line) + '</p>' : '') +
    '<p style="margin:0 0 14px">Hi ' + esc(p.name) + ', your table is confirmed.</p><p style="margin:0 0 22px"><b>' + esc(p.table) + '</b>, under ' + esc(p.under) + '.</p><p style="margin:0;font-size:13px;color:#8F867D">Give your name at the door. If your plans change, reply to this email.</p>');
  return { subject: 'Your table is confirmed' + (p.event ? ' — ' + p.event : ''), html, text: 'Hi ' + p.name + ', your table is confirmed.\n\n' + (p.event ? p.event + '\n' + (p.line ? p.line + '\n' : '') + '\n' : '') + p.table + ', under ' + p.under + '.\nGive your name at the door. If your plans change, reply to this email.' };
}
export function sendConfirm(q, p) { const m = confirmMail(p); return send(q.email, m.subject, m.html, m.text, process.env.HQ_NOTIFY_EMAIL || process.env.HQ_ADMIN_EMAIL); }

// A table approved and waiting for its payment, or another table suggested (tableoffer.mjs). The same words as on WhatsApp.
export function tableOfferMail(p, url) {
  const t = tableOfferText(p), kicker = p.asked ? 'Another table for you' : 'Your table is approved';
  const html = shell('<p style="margin:0 0 6px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#C9C0B5">' + kicker + '</p><h1 style="margin:0 0 14px;font-size:30px;line-height:1.1;font-weight:500">' + esc(p.event) + '</h1>' + (p.line ? '<p style="margin:0 0 22px;color:#C9C0B5">' + esc(p.line) + '</p>' : '') +
    '<p style="margin:0 0 14px">Hi ' + esc(p.name) + ', ' + (p.asked ? esc(p.asked) + ' is not available, but we have another table for you.' : 'your table is approved.') + '</p><p style="margin:0 0 14px"><b>' + esc(p.table) + '</b>' + (p.amount ? ' · ' + esc(p.amount) : '') + '</p><p style="margin:0 0 22px">' + (p.asked ? 'See where it is and take it by ' : 'Pay by ') + esc(p.until) + ' (Istanbul time)' + (p.asked ? '.' : ' and it is yours.') + '</p>' +
    btn(url, p.asked ? 'See the table' : 'Pay for my table') + '<p style="margin:18px 0 0;font-size:13px;color:#8F867D">The table is held for you until then. If your plans change, reply to this email.</p>');
  return { subject: kicker + ' — ' + p.event, html, text: t + '\n\n' + url };
}
export function sendTableOffer(q, p, url) { const m = tableOfferMail(p, url); return send(q.email, m.subject, m.html, m.text, process.env.HQ_NOTIFY_EMAIL || process.env.HQ_ADMIN_EMAIL); }

/* ---------- ticket orders ---------- */
// Buyer mails are written in the language the buyer used on the shop page (English or Turkish).
const r2 = (n) => Math.round(n * 100) / 100;
const amount = (n, cur, tr) => { try { return new Intl.NumberFormat(tr ? 'tr-TR' : 'en-GB', { style: 'currency', currency: cur, currencyDisplay: 'narrowSymbol' }).format(n); } catch { return n.toFixed(2) + ' ' + cur; } };
const MONTHS_TR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const ww = (e, tr) => { const w = whenWhere(e); if (tr && e.date) { const [y, m, d] = e.date.split('-'); w.when = [parseInt(d, 10) + ' ' + MONTHS_TR[m - 1] + ' ' + y, e.time].filter(Boolean).join(' · '); } return w; };
// transfer: the mail goes to someone who was handed a ticket, not to the buyer, so it carries no order total or order link.
// legal (the buyer's own order mail): { seller, terms, refundPolicy, vat, acceptedAt, invoice } from tickets.mjs. The mail then
// also carries what was bought and paid with the KDV in it, the seller, and the full texts the buyer accepted before paying:
// an e-mail stays in the buyer's mailbox, which is the durable copy the distance sales rules ask for.
const paras = (t) => String(t || '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
const at = (iso, tr) => { try { return new Date(iso).toLocaleString(tr ? 'tr-TR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' }); } catch { return ''; } };
function orderSummary(o, legal, tr) {
  const m = (n) => amount(n, o.currency, tr), row = (l, r, dim) => '<tr><td style="padding:6px 0;color:' + (dim ? '#8F867D' : '#C9C0B5') + '">' + l + '</td><td style="padding:6px 0;text-align:right;white-space:nowrap;color:' + (dim ? '#8F867D' : '#F3EEE6') + '">' + r + '</td></tr>';
  const lines = o.items.map((i) => row(esc(i.qty + ' × ' + i.name) + (i.unitDue > 0 ? ' · ' + (tr ? 'depozito' : 'deposit') : ''), esc(m(r2((i.unitPay != null ? i.unitPay : i.unitNet) * i.qty))))).join('') +
    (o.fee > 0 ? row(tr ? 'Hizmet bedeli' : 'Service fee', esc(m(o.fee))) : '') + (o.due > 0 ? row(tr ? 'Mekânda ödenecek kalan' : 'Rest, paid at the venue', esc(m(o.due)), true) : '');
  const vat = legal && legal.vat && legal.vat.parts.length ? (tr ? 'Tüm vergiler dâhil · İçindeki ' : 'All taxes included · Includes ') + legal.vat.parts.map((p) => (tr ? 'KDV %' + p.rate + ': ' : 'VAT ' + p.rate + '%: ') + m(p.amount)).join(' · ') : (tr ? 'Tüm vergiler dâhil' : 'All taxes included');
  const keep = (x) => esc(x).replace(/(KDV|VAT) (%?\d+%?): /g, '$1&nbsp;$2:&nbsp;'); // "KDV %20: ₺525" stays on one line
  const html = '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 22px;font-size:14px">' + lines +
    '<tr><td style="padding:10px 0 0;border-top:1px solid #3a302c;font-weight:600;color:#F3EEE6">' + (tr ? 'Ödenen toplam' : 'Total paid') + '</td><td style="padding:10px 0 0;border-top:1px solid #3a302c;text-align:right;font-weight:600;white-space:nowrap;color:#F3EEE6">' + esc(m(o.total)) + '</td></tr>' +
    '<tr><td colspan="2" style="padding:4px 0 0;font-size:12px;color:#8F867D">' + keep(vat) + '</td></tr></table>';
  const text = o.items.map((i) => i.qty + ' × ' + i.name + ': ' + m(r2((i.unitPay != null ? i.unitPay : i.unitNet) * i.qty))).join('\n') + (o.fee > 0 ? '\n' + (tr ? 'Hizmet bedeli: ' : 'Service fee: ') + m(o.fee) : '') + (o.due > 0 ? '\n' + (tr ? 'Mekânda ödenecek kalan: ' : 'Rest, paid at the venue: ') + m(o.due) : '') +
    '\n' + (tr ? 'Ödenen toplam: ' : 'Total paid: ') + m(o.total) + '\n' + vat;
  return { html, text };
}
function orderPapers(o, legal, tr, origin) {
  const h = (t) => '<p style="margin:18px 0 6px;color:#C9C0B5;font-weight:600;font-size:13px">' + t + '</p>', p = (t) => '<p style="margin:0 0 8px">' + esc(t).replace(/\n/g, '<br>') + '</p>';
  const when = legal.acceptedAt ? at(legal.acceptedAt, tr) : '', link = (path, t) => '<a href="' + esc(origin + path) + '" style="color:#C9C0B5">' + t + '</a>';
  const html = '<div style="margin:28px 0 0;padding:18px 0 0;border-top:1px solid #3a302c;font-size:12px;line-height:1.55;color:#8F867D">' +
    h(tr ? 'Satıcı' : 'Seller') + p(legal.seller) +
    (legal.invoice ? '<p style="margin:0 0 8px">' + (tr ? 'Bu satışın e-Arşiv faturası (kurumsal fatura istediysen e-Fatura) ayrıca e-posta adresine gönderilir.' : 'The e-Arşiv invoice for this sale (or an e-Fatura, if you asked for a company invoice) is sent to your email separately.') + '</p>' : '') +
    h(tr ? 'Ön bilgilendirme ve sözleşme' : 'Pre-contract information and agreement') +
    '<p style="margin:0 0 8px">' + (tr ? 'Ödemeden önce ' + link('/on-bilgilendirme', 'Ön Bilgilendirme Formu') + '’nu ve ' + link('/mesafeli-satis', 'Mesafeli Satış Sözleşmesi') + '’ni' + (when ? ' ' + esc(when) + ' tarihinde' : '') + ' elektronik ortamda onayladın. Onayladığın koşullar aşağıdadır; bu e-postayı saklamanı öneririz.'
      : 'Before paying you accepted the ' + link('/on-bilgilendirme', 'pre-information form') + ' and the ' + link('/mesafeli-satis', 'distance sales agreement') + (when ? ' on ' + esc(when) : '') + '. The terms you accepted are below, in Turkish; please keep this email.') + '</p>' +
    '<p style="margin:0 0 8px"><b style="color:#C9C0B5">' + (tr ? 'Cayma hakkı yok.' : 'No right of withdrawal.') + '</b> ' + (tr ? 'Belirli bir tarihte yapılan etkinliğe ait biletlerde, Mesafeli Sözleşmeler Yönetmeliği’nin 15. maddesi uyarınca 14 günlük cayma hakkı bulunmaz.' : 'Tickets for an event on a set date carry no 14-day right of withdrawal (Distance Contracts Regulation, art. 15).') + '</p>' +
    (legal.refundPolicy ? h(tr ? 'İptal ve iade koşulları' : 'Cancellations and refunds (Turkish)') + paras(legal.refundPolicy).map(p).join('') : '') +
    (legal.terms ? h(tr ? 'Mesafeli Satış Sözleşmesi' : 'Distance sales agreement (Turkish)') + paras(legal.terms).map(p).join('') : '') + '</div>';
  const text = '\n\n' + (tr ? 'SATICI' : 'SELLER') + '\n' + legal.seller + '\n\n' + (tr ? 'Ödemeden önce Ön Bilgilendirme Formu’nu ve Mesafeli Satış Sözleşmesi’ni' + (when ? ' ' + when + ' tarihinde' : '') + ' onayladın. Belirli tarihli etkinlik biletlerinde 14 günlük cayma hakkı yoktur.' : 'Before paying you accepted the pre-information form and the distance sales agreement' + (when ? ' on ' + when : '') + '. Tickets for an event on a set date carry no 14-day right of withdrawal.') +
    (legal.refundPolicy ? '\n\n' + (tr ? 'İPTAL VE İADE KOŞULLARI' : 'CANCELLATIONS AND REFUNDS') + '\n' + paras(legal.refundPolicy).join('\n\n') : '') + (legal.terms ? '\n\n' + (tr ? 'MESAFELİ SATIŞ SÖZLEŞMESİ' : 'DISTANCE SALES AGREEMENT') + '\n' + paras(legal.terms).join('\n\n') : '');
  return { html, text };
}
export function orderMail(e, o, tickets, origin, transfer, legal) {
  const tr = o.lang === 'tr', w = ww(e, tr), ok = tickets.filter((t) => t.status === 'valid'), paid = !transfer && o.total > 0;
  const rows = ok.map((t) => '<tr><td style="padding:10px 0;border-top:1px solid #3a302c;color:#F3EEE6"><b>' + esc(t.typeName) + '</b><br><span style="color:#C9C0B5;font-size:13px">' + esc(t.name) + '</span></td><td style="padding:10px 0;border-top:1px solid #3a302c;text-align:right"><a href="' + esc(origin + '/pass?t=' + t.token) + '" style="color:#F3EEE6;font-weight:600">' + (tr ? 'Bileti aç' : 'Open ticket') + '</a></td></tr>').join('');
  const img = e.imageId ? '<img src="' + esc(origin + '/api/public/image/' + e.imageId) + '" alt="' + esc(e.imageAlt || '') + '" width="520" style="display:block;width:100%;height:auto;border-radius:12px;margin:0 0 22px">' : '';
  const hello = tr ? 'Merhaba ' + first(o.buyer) + ', ' + (transfer ? 'adına bir bilet düzenlendi.' : '<b>' + esc(o.no) + '</b> numaralı siparişin için teşekkürler.') + ' Her biletin kendi QR kodu var ve kapıda bir kez okutulur.'
    : 'Hi ' + first(o.buyer) + ', ' + (transfer ? 'a ticket has been put in your name.' : 'thank you for your order <b>' + esc(o.no) + '</b>.') + ' Each ticket has its own QR code and is scanned once at the door.';
  const sum = paid ? orderSummary(o, legal, tr) : null, papers = paid && legal ? orderPapers(o, legal, tr, origin) : null;
  const html = shell(img + head(tr ? (transfer ? 'Senin için bir bilet' : 'Biletlerin') : (transfer ? 'A ticket for you' : 'Your tickets'), e) + '<p style="margin:0 0 4px;color:#C9C0B5">' + esc(w.when) + (e.doors ? ' · ' + (tr ? 'kapı ' : 'doors ') + esc(e.doors) : '') + '</p><p style="margin:0 0 22px;color:#C9C0B5">' + esc(w.where) + '</p>' +
    '<p style="margin:0 0 14px">' + hello + '</p><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 22px">' + rows + '</table>' +
    (transfer ? '' : (sum ? sum.html : '') + btn(origin + '/order?t=' + o.token, tr ? 'Siparişini görüntüle' : 'View your order') +
      '<p style="margin:18px 0 0;font-size:13px;color:#8F867D">' + (tr ? 'Sipariş sayfandan bir bileti arkadaşının adına geçirebilirsin.' : 'From your order page you can put a ticket in a friend’s name.') + '</p>' + (papers ? papers.html : '')));
  const text = (tr ? (transfer ? 'Senin için bir bilet: ' : 'Biletlerin: ') : (transfer ? 'A ticket for you: ' : 'Your tickets: ')) + e.title + '\n' + w.when + '\n' + w.where + '\n\n' + ok.map((t) => t.typeName + ' — ' + t.name + ': ' + origin + '/pass?t=' + t.token).join('\n') +
    (transfer ? '' : (sum ? '\n\n' + sum.text : '') + '\n\n' + (tr ? 'Sipariş ' : 'Order ') + o.no + ': ' + origin + '/order?t=' + o.token + (papers ? papers.text : ''));
  return { subject: (tr ? (transfer ? 'Biletin — ' : 'Biletlerin — ') : (transfer ? 'Your ticket — ' : 'Your tickets — ')) + e.title, html, text };
}
export function sendOrder(e, o, tickets, origin, transfer, legal) { const m = orderMail(e, o, tickets, origin, transfer, legal); return send(o.buyer.email, m.subject, m.html, m.text); }
// resold: the buyer listed the ticket for resale and someone bought it
export function sendRefund(e, o, sum, count, origin, lang, resold) {
  const tr = lang === 'tr', money = esc(amount(sum, o.currency, tr));
  const kept = count === 0; // money back, tickets untouched
  const body = kept ? (tr ? 'Merhaba ' + first(o.buyer) + ', <b>' + esc(o.no) + '</b> numaralı siparişin için <b>' + money + '</b> iade ettik. Biletlerin geçerliliğini koruyor.' : 'Hi ' + first(o.buyer) + ', we have refunded <b>' + money + '</b> on order <b>' + esc(o.no) + '</b>. Your tickets remain valid.') : tr ? 'Merhaba ' + first(o.buyer) + ', ' + (resold ? 'satışa koyduğun bilet satıldı. ' : '') + '<b>' + esc(o.no) + '</b> numaralı siparişindeki ' + count + ' bilet için <b>' + money + '</b> iade ettik. İade edilen biletler artık geçerli değil.'
    : 'Hi ' + first(o.buyer) + ', ' + (resold ? 'the ticket you put on sale has been sold. ' : '') + 'we have refunded <b>' + money + '</b> for ' + count + ' ticket' + (count === 1 ? '' : 's') + ' on order <b>' + esc(o.no) + '</b>. The refunded tickets are no longer valid.';
  const html = shell(head(tr ? 'İade' : 'Refund', e) + '<p style="margin:0 0 14px">' + body + '</p><p style="margin:0 0 22px;color:#C9C0B5">' + (tr ? 'Tutarın hesabına yansıması bankana göre birkaç iş günü sürebilir.' : 'Depending on your bank, the amount can take a few working days to appear on your statement.') + '</p>' + btn(origin + '/order?t=' + o.token, tr ? 'Siparişini görüntüle' : 'View your order'));
  return send(o.buyer.email, (tr ? 'İade — ' : 'Refund — ') + e.title, html, (tr ? count + ' bilet için ' + amount(sum, o.currency, true) + ' iade edildi. Sipariş ' : 'We have refunded ' + amount(sum, o.currency) + ' for ' + count + ' ticket(s) on order ') + o.no + '.\n' + origin + '/order?t=' + o.token);
}
// The invoice of an order, once it has been issued (invoices.mjs). url opens the PDF through the order's private key.
export function sendInvoiceMail(inv, url, lang) {
  const tr = lang === 'tr', who = esc(String(inv.buyer.person || inv.buyer.name || '').trim().split(/\s+/)[0]), money = esc(amount(inv.total, inv.currency, tr)), doc = inv.doc === 'e-fatura' ? 'e-Fatura' : tr ? 'e-Arşiv faturası' : 'e-Arşiv invoice';
  const body = tr ? 'Merhaba ' + who + ', <b>' + esc(inv.orderNo) + '</b> numaralı siparişinin ' + doc + ' kesildi: <b>' + esc(inv.number) + '</b> · ' + money + '.'
    : 'Hi ' + who + ', the ' + doc + ' for your order <b>' + esc(inv.orderNo) + '</b> has been issued: <b>' + esc(inv.number) + '</b> · ' + money + '.';
  const html = shell(head(tr ? 'Faturan' : 'Your invoice', { title: inv.event.title }) + '<p style="margin:0 0 22px">' + body + '</p>' + btn(url, tr ? 'Faturayı indir' : 'Download invoice') + '<p style="margin:18px 0 0;font-size:13px;color:#8F867D">' + (tr ? 'Fatura, sipariş sayfanda da duruyor.' : 'You can also find it on your order page.') + '</p>');
  return send(inv.buyer.email, (tr ? 'Faturan — ' : 'Your invoice — ') + inv.event.title, html, (tr ? 'Fatura ' : 'Invoice ') + inv.number + ': ' + url);
}
// To someone who asked to be told. Nothing is held for them: the mail says so.
export function sendWaitlist(e, w, typeName, url, onsale, lang) {
  const tr = lang === 'tr', x = ww(e, tr), hi = w.name ? (tr ? 'Merhaba ' : 'Hi ') + esc(w.name.split(' ')[0]) + ', ' : '';
  const body = tr ? hi + (onsale ? '<b>' + esc(typeName) + '</b> biletleri satışa çıktı.' : '<b>' + esc(typeName) + '</b> için yer açıldı.') + ' Biletler ilk gelene satılır; bu e-posta senin için bilet ayırmaz.'
    : hi + (onsale ? '<b>' + esc(typeName) + '</b> tickets are now on sale.' : 'a place has opened up for <b>' + esc(typeName) + '</b>.') + ' Tickets go to whoever buys first; this email does not hold one for you.';
  const html = shell(head(tr ? (onsale ? 'Satış açıldı' : 'Bilet açıldı') : (onsale ? 'On sale now' : 'Tickets available'), e) + '<p style="margin:0 0 4px;color:#C9C0B5">' + esc(x.when) + '</p><p style="margin:0 0 22px;color:#C9C0B5">' + esc(x.where) + '</p><p style="margin:0 0 22px">' + body + '</p>' + btn(url, tr ? 'Bilet al' : 'Get tickets') + '<p style="margin:18px 0 0;font-size:13px;color:#8F867D">' + (tr ? 'Bu e-postayı, bu etkinlik için haber verilmesini istediğin için aldın. Başka e-posta gönderilmeyecek.' : 'You are receiving this because you asked to be told about this event. No further emails will follow.') + '</p>');
  return send(w.email, (tr ? (onsale ? 'Satış açıldı — ' : 'Bilet açıldı — ') : (onsale ? 'On sale now — ' : 'Tickets available — ')) + e.title, html, (tr ? 'Bilet al: ' : 'Get tickets: ') + url);
}
// Right after somebody asks to be told: says the request is in, and that nothing is held for them.
export function sendWaitJoined(e, w, typeName, url, onsale, lang) {
  const tr = lang === 'tr', x = ww(e, tr), hi = w.name ? (tr ? 'Merhaba ' : 'Hi ') + esc(w.name.split(' ')[0]) + ', ' : '';
  const body = tr ? hi + (onsale ? '<b>' + esc(typeName) + '</b> biletleri satışa çıktığında sana bir kez e-posta göndereceğiz.' : '<b>' + esc(typeName) + '</b> için bekleme listesindesin. Yer açılırsa sana bir kez e-posta göndereceğiz.') + ' Biletler ilk gelene satılır; bu kayıt senin için bilet ayırmaz.'
    : hi + (onsale ? 'we will email you once when <b>' + esc(typeName) + '</b> tickets go on sale.' : 'you are on the waitlist for <b>' + esc(typeName) + '</b>. We will email you once if a ticket becomes available.') + ' Tickets go to whoever buys first; this does not hold one for you.';
  const html = shell(head(tr ? 'Talebin alındı' : 'You are on the list', e) + '<p style="margin:0 0 4px;color:#C9C0B5">' + esc(x.when) + '</p><p style="margin:0 0 22px;color:#C9C0B5">' + esc(x.where) + '</p><p style="margin:0 0 22px">' + body + '</p>' + btn(url, tr ? 'Etkinliği gör' : 'View the event') + '<p style="margin:18px 0 0;font-size:13px;color:#8F867D">' + (tr ? 'Bu e-postayı, bu etkinlik için haber verilmesini istediğin için aldın.' : 'You are receiving this because you asked to be told about this event.') + '</p>');
  return send(w.email, (tr ? 'Talebin alındı — ' : 'You are on the list — ') + e.title, html, (tr ? 'Etkinlik: ' : 'Event: ') + url);
}
// Tickets sold on request (tshop.request): the note right after somebody asks, and their own link to buy once HQ confirms
// them. r: the request (treq.mjs); e: the event as the public sees it. A hidden venue stays hidden: it is told on the pass.
const untilOf = (iso, tr) => { try { return new Date(iso).toLocaleString(tr ? 'tr-TR' : 'en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' }); } catch { return ''; } };
const asked = (r) => r.items.map((i) => i.qty + ' × ' + esc(i.name)).join(', ');
const dates = (e, tr) => { const x = ww(noVenue(e), tr); return '<p style="margin:0 0 4px;color:#C9C0B5">' + esc(x.when) + '</p><p style="margin:0 0 22px;color:#C9C0B5">' + esc(x.where) + '</p>'; };
export function treqReceivedMail(e, r) {
  const tr = r.lang === 'tr';
  const body = tr ? 'Merhaba ' + first(r) + ', talebini aldık: ' + asked(r) + '. Bu gecenin biletleri talep üzerine satılıyor. Onaylandığında biletlerini alman için sana özel bir link WhatsApp’tan ve e-postayla gelecek.'
    : 'Hi ' + first(r) + ', we have your request: ' + asked(r) + '. Tickets for this night are sold on request. Once you are confirmed, your own link to buy them arrives on WhatsApp and by email.';
  const html = shell(head(tr ? 'Talebin alındı' : 'Request received', e) + dates(e, tr) + '<p style="margin:0 0 22px">' + body + '</p><p style="margin:0;font-size:13px;color:#8F867D">' + (tr ? 'Şu an hiçbir ücret alınmadı.' : 'Nothing has been charged.') + '</p>');
  return { subject: (tr ? 'Talebin alındı — ' : 'Request received — ') + e.title, html, text: (tr ? 'Talebin alındı: ' : 'Request received: ') + e.title + '\n\n' + body.replace(/<[^>]+>/g, '') };
}
export function sendTreqReceived(e, r) { const m = treqReceivedMail(e, r); return send(r.email, m.subject, m.html, m.text); }
// url: the private link (/invite?t=<key>). It opens the event with the shop unlocked for this person, up to r.grant.qty tickets.
export function treqOkMail(e, r, url) {
  const tr = r.lang === 'tr', n = r.grant.qty, until = r.grant.expiresAt ? untilOf(r.grant.expiresAt, tr) : '';
  const body = tr ? 'Merhaba ' + first(r) + ', talebin onaylandı. ' + n + ' bilete kadar alabileceğin, sana özel satın alma linkin aşağıda.' + (until ? ' Link şu saate kadar geçerli: ' + esc(until) + '.' : '')
    : 'Hi ' + first(r) + ', you are confirmed. Below is your own link to buy up to ' + n + (n === 1 ? ' ticket' : ' tickets') + '.' + (until ? ' It works until ' + esc(until) + ' (Istanbul time).' : '');
  const html = shell(head(tr ? 'Onaylandın' : 'You are confirmed', e) + dates(e, tr) + '<p style="margin:0 0 22px">' + body + '</p>' + btn(url, tr ? 'Biletlerimi al' : 'Get my tickets') +
    '<p style="margin:18px 0 0;font-size:13px;color:#8F867D">' + (tr ? 'Bu link yalnızca senin için. Lütfen başkasıyla paylaşma: biletler alındıktan sonra yeniden kullanılamaz.' : 'This link is yours alone. Please do not forward it: once your tickets are bought it cannot be used again.') + '</p>');
  return { subject: (tr ? 'Onaylandın — ' : 'You are confirmed — ') + e.title, html, text: body.replace(/<[^>]+>/g, '') + '\n\n' + (tr ? 'Biletlerimi al: ' : 'Get my tickets: ') + url };
}
export function sendTreqOk(e, r, url) { const m = treqOkMail(e, r, url); return send(r.email, m.subject, m.html, m.text); }

// One note after an unpaid basket ran out. Sent only when the event has this switched on.
export function sendCart(e, o, url, lang) {
  const tr = lang === 'tr', x = ww(e, tr), list = o.items.map((i) => i.qty + ' × ' + esc(i.name)).join(', ');
  const body = tr ? 'Merhaba ' + first(o.buyer) + ', sepetindeki biletlerin (' + list + ') ödemesi tamamlanmadı ve biletler yeniden satışa döndü. Hesabından para çekilmedi. Hâlâ gelmek istersen biletler satışta olduğu sürece yeniden alabilirsin.'
    : 'Hi ' + first(o.buyer) + ', the payment for the tickets in your basket (' + list + ') was not completed and they went back on sale. No money was taken. If you still want to come, you can buy again while tickets last.';
  const html = shell(head(tr ? 'Biletlerin seni bekliyor' : 'Still coming?', e) + '<p style="margin:0 0 4px;color:#C9C0B5">' + esc(x.when) + '</p><p style="margin:0 0 22px;color:#C9C0B5">' + esc(x.where) + '</p><p style="margin:0 0 22px">' + body + '</p>' + btn(url, tr ? 'Etkinliğe dön' : 'Back to the event') + '<p style="margin:18px 0 0;font-size:13px;color:#8F867D">' + (tr ? 'Bu sipariş için başka hatırlatma gönderilmeyecek.' : 'You will not get another reminder about this order.') + '</p>');
  return send(o.buyer.email, (tr ? 'Ödeme tamamlanmadı — ' : 'Payment not completed — ') + e.title, html, (tr ? 'Etkinliğe dön: ' : 'Back to the event: ') + url);
}

// A notice from the organiser to ticket holders about the event they bought for. Plain text in, paragraphs out.
export function sendNotice(e, to, subject, text, origin) {
  const w = whenWhere(e), paras = esc(text).split(/\n{2,}/).map((p) => '<p style="margin:0 0 14px">' + p.replace(/\n/g, '<br>') + '</p>').join('');
  const html = shell(head('Update', e) + '<p style="margin:0 0 4px;color:#C9C0B5">' + esc(w.when) + '</p><p style="margin:0 0 22px;color:#C9C0B5">' + esc(w.where) + '</p>' + paras + '<p style="margin:18px 0 0;font-size:13px;color:#8F867D">You are receiving this because you hold a ticket for this event.</p>');
  return send(to, subject + ' — ' + e.title, html, text);
}
export function sendMyTickets(to, orders, lang) {
  const tr = lang === 'tr', rows = orders.map((o) => '<tr><td style="padding:10px 0;border-top:1px solid #3a302c"><b>' + esc(o.title) + '</b><br><span style="color:#C9C0B5;font-size:13px">' + esc((tr ? 'Sipariş ' : 'Order ') + o.no) + '</span></td><td style="padding:10px 0;border-top:1px solid #3a302c;text-align:right"><a href="' + esc(o.url) + '" style="color:#F3EEE6;font-weight:600">' + (tr ? 'Biletleri aç' : 'Open tickets') + '</a></td></tr>').join('');
  const html = shell('<h1 style="margin:0 0 14px;font-size:30px;line-height:1.1;font-weight:500">' + (tr ? 'Biletlerin' : 'Your tickets') + '</h1><p style="margin:0 0 14px">' + (tr ? 'Yaklaşan etkinlikler için siparişlerin burada. Bu linkleri kimseyle paylaşma: linke sahip olan biletleri açabilir.' : 'Here are your orders for upcoming events. Keep these links to yourself: whoever has a link can open the tickets.') + '</p><table role="presentation" width="100%" cellspacing="0" cellpadding="0">' + rows + '</table><p style="margin:18px 0 0;font-size:13px;color:#8F867D">' + (tr ? 'Bu e-postayı sen istemediysen bir şey yapmana gerek yok.' : 'If you did not ask for this email, you can ignore it.') + '</p>');
  return send(to, tr ? 'Biletlerin — More Life' : 'Your tickets — More Life', html, orders.map((o) => o.title + ': ' + o.url).join('\n'));
}

/* ---------- to the owner: HQ's own health and the weekly backup copy ---------- */
const hqRow = (p) => '<p style="margin:0 0 12px"><b>' + esc(p.title) + '</b>' + (p.sub ? '<br><span style="color:#C9C0B5">' + esc(p.sub) + '</span>' : '') + '</p>';
// problems: what HQ found wrong with itself (see health.mjs); sent at most once a day per problem
export function sendHealthMail(to, problems, origin) {
  const html = shell('<p style="margin:0 0 6px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#C9C0B5">More Life HQ</p><h1 style="margin:0 0 18px;font-size:24px;font-weight:500">Kontrol etmeniz gereken ' + (problems.length > 1 ? problems.length + ' şey' : 'bir şey') + ' var</h1>' +
    problems.map(hqRow).join('') + '<a href="' + esc(origin + '/hq') + '" style="display:inline-block;margin-top:8px;background:#F3EEE6;color:#0E0B0A;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:12px">HQ’yu aç</a>' +
    '<p style="margin:18px 0 0;font-size:12px;color:#8F867D">Aynı uyarı en fazla günde bir kez gelir. Sorun çözülünce Özet ekranından da kalkar.</p>');
  const text = problems.map((p) => '- ' + p.title + (p.sub ? ': ' + p.sub : '')).join('\n') + '\n\n' + origin + '/hq';
  return send(to, 'HQ uyarısı: ' + problems[0].title + (problems.length > 1 ? ' (+' + (problems.length - 1) + ')' : ''), html, text);
}
// The newest backup as a gzip file, so a copy of More Life's data also lives outside Netlify.
export function sendBackupMail(to, meta, b64, filename, origin) {
  const when = new Date(meta.at).toLocaleString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });
  const html = shell('<p style="margin:0 0 6px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#C9C0B5">More Life HQ · haftalık yedek</p><h1 style="margin:0 0 14px;font-size:24px;font-weight:500">Verilerin bir kopyası ekte</h1>' +
    '<p style="margin:0 0 10px">' + esc(when) + ' tarihli yedek: <b>' + meta.total + '</b> kayıt.</p><p style="margin:0 0 10px;color:#C9C0B5">Dosya kişisel veri içerir (CRM, başvurular). Güvenli bir yerde saklayın, kimseyle paylaşmayın. Ekip şifreleri ve giriş anahtarları dosyada yoktur.</p>' +
    '<p style="margin:0;color:#C9C0B5">HQ’ya erişim kaybolursa bu dosyayla veriler geri kurulabilir. Bu e-postayı HQ → Yedekler’den kapatabilirsiniz.</p>');
  return send(to, 'More Life HQ yedeği — ' + when, html, 'More Life HQ haftalık yedeği ekte (' + meta.total + ' kayıt). Dosya kişisel veri içerir; güvenli saklayın.\n\n' + origin + '/hq?view=yedekler', '', undefined, [{ filename, content: b64 }]);
}
