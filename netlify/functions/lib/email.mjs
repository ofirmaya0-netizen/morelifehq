// Outgoing e-mail through Resend. Active only when RESEND_API_KEY and EMAIL_FROM are set; nothing is ever
// recorded as sent unless the provider accepted it.
import { esc, dateEn, dateTr, noVenue } from './util.mjs';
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

/* ---------- the look, in one place ----------
   Every mail is: header (glow + wordmark, one picture), a short headline, who and what in one or two sentences, a panel with
   the facts, one button, small print. Tables and inline styles only, because Outlook and Gmail drop the rest. */
const C = { bg: '#0E0B0A', panel: '#1A1412', line: '#332A26', ink: '#F3EEE6', soft: '#C9C0B5', mute: '#9A9086', amber: '#E9954A' };
const FONT = "'Inter Tight','Helvetica Neue',Helvetica,Arial,sans-serif";
// pictures and fonts are loaded from the live site: a mailbox can only open public addresses
const SITE = () => String(process.env.URL || 'https://morelife.events').replace(/\/$/, '');
const face = (w) => [['latin-ext', 'U+0100-02BA,U+1E00-1E9F,U+20A0-20AB,U+20AD-20C0'], ['latin', 'U+0000-00FF,U+0131,U+0152-0153,U+2000-206F,U+20AC']].map(([k, r]) => "@font-face{font-family:'Inter Tight';font-weight:" + w + ';src:url(' + SITE() + '/fonts/inter-tight-' + k + '-' + w + "-normal.woff2) format('woff2');unicode-range:" + r + '}').join('');
const SOCIAL = [['Instagram', 'https://www.instagram.com/themorelifecommunity/'], ['TikTok', 'https://www.tiktok.com/@themorelifecommunity'], ['Spotify', 'https://open.spotify.com/playlist/41r6iGbQ2qOjOlNV2Qvqqg']];
// o.pre: the line a mailbox shows next to the subject · o.lang · o.left: long text reads from the left · o.hq: to the team, no social links
function shell(inner, o = {}) {
  const foot = o.hq ? 'More Life HQ' : SOCIAL.map(([t, u]) => '<a href="' + u + '" style="color:' + C.mute + ';text-decoration:none">' + t + '</a>').join(' &nbsp;&nbsp; ') + ' &nbsp;&nbsp; <a href="' + SITE() + '" style="color:' + C.mute + ';text-decoration:none">morelife.events</a>';
  return '<!DOCTYPE html><html lang="' + (o.lang === 'tr' ? 'tr' : 'en') + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>More Life</title>' +
    '<!--[if !mso]><!--><style>:root{color-scheme:dark}' + face(400) + face(500) + face(600) + '@media (max-width:480px){.h1{font-size:36px!important}.px{padding-left:20px!important;padding-right:20px!important}}</style><!--<![endif]--></head>' +
    '<body style="margin:0;padding:0;background:' + C.bg + '">' + (o.pre ? '<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:' + C.bg + '">' + esc(o.pre) + '&#847;&zwnj;&nbsp;'.repeat(30) + '</div>' : '') +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="' + C.bg + '" style="background:' + C.bg + '"><tr><td align="center">' +
    '<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px"><tr><td style="font-size:0;line-height:0"><a href="' + SITE() + '"><img src="' + SITE() + '/img/mail/header.jpg" alt="more life" width="600" style="display:block;width:100%;height:auto;border:0;font:500 22px ' + FONT + ';color:' + C.ink + '"></a></td></tr>' +
    '<tr><td class="px" align="' + (o.left ? 'left' : 'center') + '" style="padding:12px 40px 0;font-family:' + FONT + ';font-size:17px;line-height:1.5;color:' + C.ink + ';text-align:' + (o.left ? 'left' : 'center') + '">' + inner + '</td></tr>' +
    '<tr><td class="px" align="center" style="padding:48px 40px 44px;font-family:' + FONT + ';font-size:13px;line-height:1.6;color:' + C.mute + ';text-align:center">' + foot + '</td></tr></table></td></tr></table></body></html>';
}
const h1 = (t) => '<h1 class="h1" style="margin:0 0 14px;font-size:44px;line-height:1.04;font-weight:500;letter-spacing:-.035em;color:' + C.ink + '">' + t + '</h1>';
const say = (t) => '<p style="margin:0 0 26px;font-size:17px;line-height:1.5;color:' + C.soft + '">' + t + '</p>';
const fine = (t) => '<p style="margin:20px 0 0;font-size:13px;line-height:1.55;color:' + C.mute + '">' + t + '</p>';
const btn = (href, label) => '<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" bgcolor="' + C.ink + '" style="background:' + C.ink + ';border-radius:16px"><a href="' + esc(href) + '" style="display:block;padding:18px 20px;font-family:' + FONT + ';font-size:17px;line-height:20px;font-weight:600;letter-spacing:-.01em;color:' + C.bg + ';text-decoration:none">' + label + '</a></td></tr></table>';
const panel = (inner, gap = 26) => '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 ' + gap + 'px;border-collapse:separate;background:' + C.panel + ';border:1px solid ' + C.line + ';border-radius:20px" bgcolor="' + C.panel + '"><tr><td style="padding:18px 20px;text-align:left;font-family:' + FONT + ';color:' + C.ink + '">' + inner + '</td></tr></table>';
const imgUrl = (e) => (e && e.imageId ? SITE() + '/api/public/image/' + e.imageId : '');
// the flyer, the way the invite page shows it: whole, centred, never cropped
const poster = (e) => (imgUrl(e) ? '<img src="' + esc(imgUrl(e)) + '" alt="' + esc(e.imageAlt || e.title) + '" width="280" style="display:block;width:280px;max-width:100%;height:auto;margin:0 auto 32px;border-radius:20px">' : '');
const MON = { en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], tr: ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'] };
const tile = (e, tr) => { const [, m, d] = String((e && e.date) || '').split('-'); return d ? '<table role="presentation" cellspacing="0" cellpadding="0" style="border-collapse:separate;border:1px solid ' + C.line + ';border-radius:14px"><tr><td align="center" width="56" style="width:56px;padding:9px 0;font-family:' + FONT + ';text-align:center"><span style="font-size:13px;line-height:15px;font-weight:600;color:' + C.amber + '">' + MON[tr ? 'tr' : 'en'][m - 1] + '</span><br><span style="font-size:24px;line-height:26px;font-weight:600;color:' + C.ink + '">' + parseInt(d, 10) + '</span></td></tr></table>' : ''; };
// which night this is about: the flyer small (or the date) on the left, name, time and place on the right
function night(e, lines, o = {}) {
  const pic = o.thumb && imgUrl(e) ? '<img src="' + esc(imgUrl(e)) + '" alt="" width="64" style="display:block;width:64px;height:auto;border-radius:10px">' : tile(e, o.tr);
  return '<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>' + (pic ? '<td width="76" valign="middle" style="width:76px">' + pic + '</td>' : '') + '<td valign="middle" style="font-family:' + FONT + ';text-align:left"><span style="font-size:18px;line-height:1.3;font-weight:600;letter-spacing:-.02em;color:' + C.ink + '">' + esc(e.title) + '</span>' +
    lines.filter(Boolean).map((x) => '<br><span style="font-size:15px;line-height:1.5;color:' + C.soft + '">' + esc(x) + '</span>').join('') + '</td></tr></table>';
}
const rule = '<div style="height:1px;line-height:1px;font-size:0;margin:16px 0;background:' + C.line + '">&nbsp;</div>';
// a fact with its figure on the right, e.g. the table and what it costs
const fact = (l, r) => '<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td valign="top" style="font-family:' + FONT + ';font-size:21px;line-height:1.25;font-weight:600;letter-spacing:-.02em;color:' + C.ink + ';text-align:left">' + l + '</td>' + (r ? '<td valign="top" align="right" style="padding-left:12px;font-family:' + FONT + ';font-size:21px;line-height:1.25;font-weight:600;letter-spacing:-.02em;white-space:nowrap;color:' + C.ink + ';text-align:right">' + r + '</td>' : '') + '</tr></table>';
const under = (t, hot) => '<p style="margin:6px 0 0;font-size:15px;line-height:1.45;color:' + (hot ? C.amber : C.soft) + '">' + t + '</p>';
// lines that each open something: a ticket, an order
const opens = (rows, label) => panel(rows.map((x, i) => (i ? rule : '') + '<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td style="font-family:' + FONT + ';font-size:16px;line-height:1.4;color:' + C.ink + ';text-align:left"><b style="font-weight:600">' + esc(x[0]) + '</b><br><span style="font-size:14px;color:' + C.soft + '">' + esc(x[1]) + '</span></td><td align="right" style="padding-left:12px;white-space:nowrap"><a href="' + esc(x[2]) + '" style="display:inline-block;padding:9px 15px;border:1px solid #5A4C45;border-radius:12px;font-family:' + FONT + ';font-size:14px;font-weight:600;color:' + C.ink + ';text-decoration:none">' + label + '</a></td></tr></table>').join(''));
const whenWhere = (e) => ({ when: [dateEn(e.date), e.time].filter(Boolean).join(' · '), where: [e.venue, e.city].filter(Boolean).join(', ') });
const first = (r) => esc(r.name.split(' ')[0]);

// Built separately from sending so HQ can show the exact message for an event before anyone receives it.
export function passMail(e, r, origin) {
  const url = origin + '/pass?t=' + r.passToken, w = whenWhere(e);
  const html = shell(poster(e) + h1('You’re confirmed') + say('Hi ' + first(r) + ', your place is confirmed' + (r.guests > 1 ? ' for ' + r.guests + ' guests' : '') + '. Show your entry pass at the door.') + panel(night(e, [w.when, w.where])) + btn(url, 'Open your entry pass') +
    fine('The pass is valid for this event only and can be scanned once. Please do not forward it.'), { pre: [w.when, w.where].filter(Boolean).join(', ') });
  const text = 'Your attendance is confirmed: ' + e.title + '\n' + w.when + '\n' + w.where + '\n\nEntry pass: ' + url + '\n\nThe pass is valid for this event only and can be scanned once.';
  return { subject: 'Your entry pass — ' + e.title, html, text };
}
export function sendPass(e, r, origin) { const m = passMail(e, r, origin); return send(r.email, m.subject, m.html, m.text); }
// The table page for this event (/tables?e=<event id>), sent from HQ to a guest on the list.
export function tableMail(e, r, origin) {
  const url = origin + '/tables?e=' + encodeURIComponent(e.id), w = whenWhere(e);
  const html = shell(poster(e) + h1('Tables are open') + say('Hi ' + first(r) + ', tables for the night are open. Tell us how many you are and we will come back to you.') + panel(night(e, [w.when, w.where])) + btn(url, 'Request a table'), { pre: 'Tell us how many you are and we will come back to you.' });
  const text = 'Tables: ' + e.title + '\n' + w.when + '\n' + w.where + '\n\nTables for the night are open. Tell us how many you are and we will come back to you.\n\nRequest a table: ' + url;
  return { subject: 'Tables — ' + e.title, html, text };
}
export function sendTable(e, r, origin) { const m = tableMail(e, r, origin); return send(r.email, m.subject, m.html, m.text); }

// The members club, in the language the member applied in. kind: approved (may pay now) | welcome (paid) | ending | link
export function clubMail(kind, m, { origin, name, until, first: isNew, desk, night, shots, code, paper }) {
  const tr = m.lang === 'tr', S = (en, t) => (tr ? t : en), url = origin + '/member?t=' + m.token + (kind === 'desk' ? '&go=desk' : kind === 'night' ? '&go=night&e=' + night : ''), hi = String(m.firstName || m.name).split(' ')[0], day = until ? (tr ? dateTr(until) : dateEn(until)) : '';
  if (kind === 'code') { // signing in to the app: no link and no name of the page key, only the number
    const h0 = S('Your code', 'Giriş kodun'), t0 = S('Enter it in the app. It works for ten minutes.', 'App’e bu kodu gir. On dakika geçerli.'), f0 = S('If you did not ask for it, you can ignore this email.', 'Sen istemediysen bu e-postayı dikkate alma.');
    return { subject: code + ' · ' + name, html: shell(h1(esc(h0)) + say(esc(t0)) + '<p style="margin:22px 0;font-size:38px;font-weight:600;letter-spacing:.18em">' + code + '</p>' + fine(f0), { pre: t0, lang: m.lang }), text: h0 + ': ' + code + '\n\n' + t0 + '\n' + f0 };
  }
  const T = {
    approved: [S('Your place is ready', 'Yerin hazır'), S('Your application to ' + name + ' is approved. Choose three or twelve months to start your membership.', name + ' başvurun onaylandı. Üyeliğini başlatmak için üç ya da on iki ay seç.'), S('Start my membership', 'Üyeliğimi başlat')],
    welcome: isNew ? [S('Welcome in', 'Aramıza hoş geldin'), S('You are member № ' + m.no + '. Your card, your nights and your early tickets are all on your page.', '№ ' + m.no + ' numaralı üyesin. Kartın, gecelerin ve erken biletlerin sayfanda.'), S('Open my card', 'Kartımı aç')] : [S('Your membership is extended', 'Üyeliğin uzadı'), S('You are with us until ' + day + '.', day + ' tarihine kadar bizimlesin.'), S('Open my card', 'Kartımı aç')],
    ending: [S('Your membership ends soon', 'Üyeliğin bitiyor'), S('It ends on ' + day + '. Nothing renews by itself; if you want to stay, extend it on your page.', day + ' tarihinde bitiyor. Hiçbir şey kendiliğinden yenilenmez; devam etmek istersen sayfandan uzatabilirsin.'), S('Extend', 'Uzat')],
    cardfail: [S('Your card was not charged', 'Kartından çekim yapılamadı'), S('This month’s payment did not go through. We will try again; you can also change your card on your page. Your membership stays open until ' + day + '.', 'Bu ayın ödemesi alınamadı. Tekrar deneyeceğiz; istersen sayfandan kartını değiştirebilirsin. Üyeliğin ' + day + ' tarihine kadar açık kalır.'), S('Change my card', 'Kartımı değiştir')],
    subend: [S('Your monthly payment has stopped', 'Aylık ödemen durdu'), S('Your card will not be charged again. You are with us until ' + day + '.', 'Kartından bir daha çekim yapılmaz. ' + day + ' tarihine kadar bizimlesin.'), S('Open my page', 'Sayfamı aç')],
    night: [shots ? S('The film is ready', 'Film çıktı') : S('How was it?', 'Nasıldı?'), shots ? S('The photographs from ' + desk + ' are open to everyone who was there. Tell us how it was, too.', desk + ' gecesinin fotoğrafları gelenlere açıldı. Nasıl geçtiğini de söyle.') : S('Tell us how ' + desk + ' was, in one tap.', desk + ' nasıldı? Tek dokunuşla söyle.'), S('Open the night', 'Geceyi aç')],
    desk: [S('There is news for you', 'Sana haber var'), S(desk + ' has written to you. Open your page to read and answer.', desk + ' sana yazdı. Okumak ve yanıtlamak için sayfanı aç.'), S('Open', 'Aç')],
    join: [S('Somebody would like to join your table', 'Masana katılmak isteyen var'), S(desk + '. Open the night on your page and say yes or no.', desk + '. Sayfanda geceyi aç, evet ya da hayır de.'), S('See who', 'Kim olduğuna bak')],
    link: [S('Your member page', 'Üye sayfan'), S('Here is the link to your page.', 'Sayfanın linki burada.'), S('Open my page', 'Sayfamı aç')] }[kind];
  const pp = paper ? clubPapers(paper, tr) : { html: '', text: '' };
  return { subject: T[0] + ' · ' + name, html: shell(h1(esc(T[0])) + say(esc(S('Hi ', 'Merhaba ') + hi + '. ' + T[1])) + btn(url, esc(T[2])) + fine(S('This link is yours alone; please do not forward it.', 'Bu link yalnızca sana ait; lütfen başkasına iletme.')) + pp.html, { pre: T[1], lang: m.lang }), text: S('Hi ', 'Merhaba ') + hi + '. ' + T[1] + '\n\n' + url + pp.text };
}
// The monthly letter (clubnews.mjs): the nights, then the places. It reads from the left, and carries the way out twice: in words and in the mail app.
export function newsMail(n, m, { origin, name, off }) {
  const tr = m.lang === 'tr', S = (en, t) => (tr ? t : en), url = origin + '/member' + (m.token ? '?t=' + m.token + '&go=news&e=' + n.month : ''), hi = String(m.firstName || m.name).split(' ')[0], h2 = (t) => '<h2 style="margin:38px 0 14px;font-size:24px;line-height:1.2;font-weight:600;letter-spacing:-.025em;color:' + C.ink + '">' + t + '</h2>';
  const evs = n.events.length ? h2(esc(S('Your nights in ', '') + n.name + S('', ' geceleri'))) + panel(n.events.map((e, k) => (k ? rule : '') + night(e, [[e.time, e.venue, e.city].filter(Boolean).join(', '), e.members ? S('Members only', 'Sadece üyelere') : '', e.note], { tr })).join(''), 0) : '';
  const list = (ps, t) => (ps.length ? h2(esc(t)) + ps.map((p) => '<div style="margin:0 0 22px">' + (p.photo ? '<img src="' + esc(SITE() + p.photo) + '" alt="" width="520" style="display:block;width:100%;height:auto;border-radius:18px;margin:0 0 12px">' : '') + '<b style="font-size:19px;font-weight:600;letter-spacing:-.02em;color:' + C.ink + '">' + esc(p.name) + '</b><br><span style="font-size:15px;color:' + C.mute + '">' + esc([p.sub, p.area].filter(Boolean).join(', ')) + '</span>' + (p.note ? '<br><span style="font-size:16px;color:' + C.soft + '">' + esc(p.note) + '</span>' : '') + '</div>').join('') : '');
  const nw = n.places.filter((p) => p.isNew), ot = n.places.filter((p) => !p.isNew), T1 = S('New in town', 'Şehirde yeni'), T2 = S('Worth going this month', 'Bu ay uğranacaklar');
  const text = (n.intro ? n.intro + '\n\n' : '') + n.events.map((e) => e.date.split('-').reverse().join('.') + ' ' + e.title + [e.time, e.venue].filter(Boolean).map((x) => ', ' + x).join('')).concat(n.places.map((p) => p.name + ', ' + p.area)).join('\n') + '\n\n' + url + '\n\n' + S('Unsubscribe: ', 'Listeden çık: ') + off;
  return { subject: n.title + ' · ' + name, html: shell(h1(esc(n.title)) + say(esc(S('Hi ', 'Merhaba ') + hi + '.') + (n.intro ? '<br><br>' + esc(n.intro).replace(/\n/g, '<br>') : '')) + evs + list(nw, T1) + list(ot, T2) + '<div style="height:20px"></div>' + btn(url, S('Read it in the app', 'Uygulamada aç')) +
    fine(S('You get this letter as a member who agreed to our e-mails. ', 'Bu bülteni, e-postalarımıza izin veren bir üye olduğun için alıyorsun. ') + '<a href="' + esc(off) + '" style="color:' + C.soft + '">' + S('Unsubscribe', 'Listeden çık') + '</a>. ' + S('The button opens your own page; please do not forward it.', 'Düğme sana özel sayfanı açar; lütfen başkasına iletme.')), { pre: n.intro || n.events.map((e) => e.title).concat(n.places.map((p) => p.name)).slice(0, 4).join(', '), lang: m.lang, left: 1 }), text };
}
export function sendNews(n, m, o) { const x = newsMail(n, m, o); return send(m.email, x.subject, x.html, x.text, undefined, unsubHeaders(o.off)); }
export function sendClub(kind, m, o) { const x = clubMail(kind, m, o); return send(m.email, x.subject, x.html, x.text); }

// kind: 'd1' (the day before) or 'h4' (a few hours before doors)
export function reminderMail(e, r, origin, kind) {
  const url = origin + '/pass?t=' + r.passToken, w = whenWhere(e), soon = kind === 'h4';
  const html = shell(poster(e) + h1(soon ? 'Tonight' : 'Tomorrow') + say('Hi ' + first(r) + ', ' + (soon ? 'see you in a few hours.' : 'see you tomorrow.') + ' Have your entry pass ready at the door' + (e.dressCode ? '. Dress code: ' + esc(e.dressCode) : '') + '.') +
    panel(night(e, [w.when + (e.doors ? ' · doors ' + e.doors : ''), w.where])) + btn(url, 'Open your entry pass') + fine('Plans changed? Open your pass and tap “Can’t make it” so your place can go to someone on the waitlist.'), { pre: 'Have your entry pass ready at the door.' });
  return { subject: (soon ? 'Tonight: ' : 'Tomorrow: ') + e.title, html, text: (soon ? 'Tonight: ' : 'Tomorrow: ') + e.title + '\n' + w.when + '\n' + w.where + '\n\nEntry pass: ' + url };
}
export function offerMail(e, r, origin) {
  const url = origin + '/offer?t=' + r.offer.token, w = whenWhere(e);
  const html = shell(poster(e) + h1('A place has opened') + say('Hi ' + first(r) + ', a place has opened up and it is yours if you want it. Please confirm within 2 hours; after that it goes to the next person on the waitlist.') + panel(night(e, [w.when, w.where])) + btn(url, 'Confirm my place'), { pre: 'It is yours if you confirm within 2 hours.' });
  return { subject: 'A place has opened — ' + e.title, html, text: 'A place has opened: ' + e.title + '\n' + w.when + '\n' + w.where + '\n\nConfirm within 2 hours: ' + url };
}
export function thanksMail(e, r, origin) {
  const html = shell(poster(e) + h1('Thank you') + say('Hi ' + first(r) + ', thank you for being there. It would not have been the same night without you.') + (e.imageId ? '' : panel(night(e, [whenWhere(e).when, whenWhere(e).where]))) + (e.galleryUrl ? btn(e.galleryUrl, 'See the photos') : btn(origin + '/events', 'See what is next')) +
    fine('You are receiving this because you attended ' + esc(e.title) + '.'), { pre: 'It would not have been the same night without you.' });
  return { subject: 'Thank you — ' + e.title, html, text: 'Thank you for being there: ' + e.title + (e.galleryUrl ? '\n\nPhotos: ' + e.galleryUrl : '\n\nWhat is next: ' + origin + '/events') };
}
// Invitation to someone in the CRM who has not applied yet. `c` is a contact, `token` the event's invite key.
// optUrl: the person's signed opt-out link (kvkk.mjs). Every invitation carries it, and the mail app's unsubscribe button uses it too.
const unsubHeaders = (optUrl) => (optUrl ? { 'List-Unsubscribe': '<' + optUrl + '>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : undefined);
export function inviteMail(e, c, origin, token, optUrl) {
  const url = origin + '/invite?t=' + token + '&utm_source=email&utm_medium=invite', w = whenWhere(noVenue(e)), n = /@/.test(c.name || '') ? '' : esc(String(c.name || '').trim().split(/\s+/)[0]);
  const html = shell(poster(e) + '<p style="margin:0 0 8px;font-size:16px;color:' + C.soft + '">Private invitation</p>' + h1(esc(e.title)) + say((e.waPromo ? esc(e.waPromo) + '<br><br>' : '') + (n ? n + ', you' : 'You') + '’re on the list.') + panel(night(e, [w.when, w.where])) + btn(url, 'Request your place') +
    fine('This invitation is personal; please do not forward it. Would you rather not receive invitations from More Life? <a href="' + esc(optUrl || origin + '/acik-riza') + '" style="color:' + C.soft + '">Unsubscribe</a> (free, one click) · <a href="' + esc(origin + '/kvkk') + '" style="color:' + C.soft + '">Privacy notice</a>'), { pre: e.waPromo || [w.when, w.where].filter(Boolean).join(', ') });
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
  const a = (path, t) => '<a href="' + esc(path) + '" style="color:' + C.soft + '">' + t + '</a>', small = (t) => '<p style="margin:0;font-size:14px;line-height:1.55;color:' + C.soft + '">' + t + '</p>';
  const html = shell(h1('Welcome to More Life') + say((n ? 'Merhaba ' + esc(n) + ', artık' : 'Merhaba, artık') + ' listemizdesin. Etkinlik duyurularımız ve davetlerimiz sana <b style="font-weight:600;color:' + C.ink + '">' + esc(tr) + '</b> ile gelecek.') + btn(origin + '/events', 'Sıradaki etkinlikler · What’s next') +
    '<div style="height:26px;line-height:26px;font-size:0">&nbsp;</div>' + panel(small('More Life etkinlik duyurularını ve davetlerini ' + esc(tr) + ' ile almak için verdiğin izni ' + esc(day) + ' tarihinde kaydettik. Bu izni dilediğin zaman, ücretsiz olarak geri alabilirsin: ' + a(optUrl, 'izni geri al') + ', WhatsApp mesajlarımıza STOP yaz ya da ' + mailTo('info@morelife.events') + ' adresine yaz.') + rule +
      small('You agreed to receive More Life event announcements and invitations by ' + esc(en) + '. You can withdraw at any time, free of charge: ' + a(optUrl, 'unsubscribe') + ', reply STOP to our WhatsApp messages or write to ' + mailTo('info@morelife.events') + '.'), 0) +
    fine(a(origin + '/acik-riza', 'Açık rıza metni') + ' · ' + a(origin + '/kvkk', 'KVKK aydınlatma metni')), { lang: 'tr', pre: 'Duyuru iznin kaydedildi. Your permission is on record.' });
  const text = 'More Life etkinlik duyurularını ve davetlerini ' + tr + ' ile almak için verdiğin izni ' + day + ' tarihinde kaydettik.\nİzni geri almak (ücretsiz): ' + optUrl + '\nWhatsApp mesajlarımıza STOP yazarak ya da info@morelife.events adresine yazarak da geri alabilirsin.\n\nYou agreed to receive More Life event announcements and invitations by ' + en + '. Unsubscribe (free): ' + optUrl + '\n\nAçık rıza metni: ' + origin + '/acik-riza\nKVKK aydınlatma metni: ' + origin + '/kvkk';
  return { subject: 'Welcome to More Life · Duyuru iznin kaydedildi', html, text };
}
export function sendConsentMail(c, origin, optUrl) { const m = consentMail(c, origin, optUrl); return send(c.email, m.subject, m.html, m.text, undefined, unsubHeaders(optUrl)); }
const out = (r, m) => send(r.email, m.subject, m.html, m.text);
export const sendReminder = (e, r, origin, kind) => out(r, reminderMail(e, r, origin, kind));
export const sendOffer = (e, r, origin) => out(r, offerMail(e, r, origin));
export const sendThanks = (e, r, origin) => out(r, thanksMail(e, r, origin));
// addresses and numbers as our own links: left bare, a mail app paints them blue
const mailTo = (m, c = C.soft) => '<a href="mailto:' + esc(m) + '" style="color:' + c + ';text-decoration:none">' + esc(m) + '</a>';
const hqTitle = (t) => '<h1 style="margin:0 0 20px;font-size:34px;line-height:1.1;font-weight:500;letter-spacing:-.035em;color:' + C.ink + '">' + t + '</h1>';
export function notifyEnquiry(q, origin) {
  const to = process.env.HQ_NOTIFY_EMAIL || process.env.HQ_ADMIN_EMAIL; if (!to) return Promise.resolve({ status: 'off' });
  // a KVKK application says what is asked and by when it must be answered; the ID number stays in HQ and never travels by e-mail
  const rows = [['Tür', q.kindLabel], ['Talep', q.requestLabel], ['Yasal yanıt süresi', q.dueAt ? 'En geç ' + new Date(q.dueAt).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Istanbul' }) + ' (30 gün)' : ''], ['Ad', q.name], ['E-posta', q.email], ['Telefon', q.phone], ['Etkinlik', q.eventTitle], ['Kişi sayısı', q.party], ['Seçtiği masa', q.pickLabel], ['Depozito', q.deposit && ['paid', 'partial'].includes(q.deposit.status) ? (q.split ? 'Bölünmüş ödeme, ' + q.split.paid + '/' + q.split.n + ' pay ödendi: ' : 'Ödendi: ') + q.deposit.amount + ' ' + (q.deposit.currency || '') + ' · sipariş ' + q.deposit.orderNo : ''], ['Alan', q.pick ? '' : q.area ? { backstage: 'Backstage', standard: 'Normal masa', either: 'Fark etmez' }[q.area] : ''], ['Şirket', q.company], ['Konu', q.topic || q.service], ['Şehir', q.city], ['Tarih', q.preferredDates], ['Mekân', q.venue], ['Kapasite', q.capacity], ['Bütçe', q.budget], ['Sanatçı', q.artist], ['Mesaj', q.message]].filter((x) => x[1]);
  // who and what first (the table and the head count for a table request), then their words, then how to reach them, then the rest
  const val = Object.fromEntries(rows), table = q.kind === 'table', tel = String(q.phone || '').replace(/[^\d+]/g, ''), top = ['Tür', 'Ad', 'E-posta', 'Telefon', 'Mesaj'].concat(table ? ['Etkinlik', 'Kişi sayısı', 'Seçtiği masa', 'Alan'] : []);
  const small = (t) => '<span style="font-size:13px;line-height:1.5;color:' + C.mute + '">' + t + '</span><br>', big = (t) => '<span style="font-size:16px;line-height:1.45;color:' + C.ink + '">' + t + '</span>';
  const blocks = [
    table ? fact(esc(val['Seçtiği masa'] || val.Alan || 'Masa'), val['Kişi sayısı'] ? esc(val['Kişi sayısı']) + ' kişi' : '') + (q.eventTitle ? under(esc(q.eventTitle)) : '') : '',
    q.message ? small('Mesaj') + big(esc(q.message).replace(/\n/g, '<br>')) : '',
    ...rows.filter((x) => !top.includes(x[0])).map((x) => small(x[0]) + big(esc(x[1]).replace(/\n/g, '<br>'))),
    [q.phone ? (tel ? '<a href="tel:' + esc(tel) + '" style="color:' + C.ink + ';text-decoration:none">' + esc(q.phone) + '</a>' : esc(q.phone)) : '', q.email ? mailTo(q.email, C.ink) : ''].filter(Boolean).map(big).join('<br>'),
  ].filter(Boolean);
  const html = shell('<p style="margin:0 0 6px;font-size:16px;color:' + C.amber + '">' + esc(q.requestLabel || q.kindLabel) + '</p>' + hqTitle(esc(q.name)) + panel(blocks.join(rule)) + btn(origin + '/hq?view=talepler', 'HQ’da aç') + (q.email ? fine('Bu e-postayı yanıtlarsan cevabın doğrudan ' + esc(q.name) + ' kişisine gider.') : ''), { left: true, hq: true, lang: 'tr', pre: [q.eventTitle, val['Seçtiği masa'], q.party && q.party + ' kişi', q.message].filter(Boolean).join(' · ') });
  return send(to, 'Yeni talep: ' + q.kindLabel + ' — ' + q.name, html, rows.map((x) => x[0] + ': ' + x[1]).join('\n'), q.email);
}
// Table confirmation to the guest. p: confirmParams() from whatsapp.mjs, so both channels say the same thing.
// e: the event, for its flyer and date; the mail is complete without it.
export function confirmMail(p, e) {
  const html = shell(h1('Your table is confirmed') + say('Hi ' + esc(p.name) + ', we are expecting you. Give your name at the door.') +
    panel((p.event ? night({ ...(e || {}), title: p.event }, [p.line], { thumb: true }) + rule : '') + fact(esc(p.table)) + under('Under ' + esc(p.under)), p.guests ? 14 : 0) + (p.guests ? say('Everyone at your table needs their own entry pass. Add your guests, or let them scan the table’s QR code on the same page.') + btn(SITE() + p.guests, 'Add my guests') : '') + fine('If your plans change, reply to this email.'), { pre: p.table + ', under ' + p.under });
  return { subject: 'Your table is confirmed' + (p.event ? ' — ' + p.event : ''), html, text: 'Hi ' + p.name + ', your table is confirmed.\n\n' + (p.event ? p.event + '\n' + (p.line ? p.line + '\n' : '') + '\n' : '') + p.table + ', under ' + p.under + '.\n' + (p.guests ? '\nEveryone at your table needs their own entry pass. Add your guests here: ' + SITE() + p.guests + '\n\n' : '') + 'Give your name at the door. If your plans change, reply to this email.' };
}
export function sendConfirm(q, p, e) { const m = confirmMail(p, e); return send(q.email, m.subject, m.html, m.text, process.env.HQ_NOTIFY_EMAIL || process.env.HQ_ADMIN_EMAIL); }

// A table approved and waiting for its payment, or another table suggested (tableoffer.mjs). The same words as on WhatsApp.
export function tableOfferMail(p, url, e) {
  const dep = !!(p.amount && p.deposit), t = tableOfferText(p), kicker = p.remind ? 'Your table is still waiting' : p.asked ? 'Another table for you' : 'Your table is approved';
  const html = shell(h1(kicker) + say('Hi ' + esc(p.name) + ', ' + (p.remind ? 'a quick reminder: ' + (dep ? 'pay the deposit below to keep your table.' : p.amount ? 'pay below to keep your table.' : 'confirm below to keep your table.') : p.asked ? esc(p.asked) + ' is not available, but we have another table for you. See where it is and take it below.' : (dep ? 'pay the deposit below and it is yours.' : p.amount ? 'pay below and it is yours.' : 'take it below and it is yours.'))) +
    panel(night({ ...(e || {}), title: p.event }, [p.line], { thumb: true }) + rule + fact(esc(p.table), p.amount && !dep ? esc(p.amount) : '') + (dep ? rule + fact('Deposit', esc(p.amount)) + under('Deducted from your bill on the night.') : '') + under('Held for you until ' + esc(p.until) + ' (Istanbul time)', true)) +
    btn(url, p.asked && !(p.remind && p.amount) ? 'See the table' : dep ? 'Pay the deposit' : 'Pay for my table') + fine('If your plans change, reply to this email.'), { pre: p.table + (p.amount ? ', ' + p.amount + (dep ? ' deposit' : '') : '') + '. Held for you until ' + p.until + '.' });
  return { subject: kicker + ' — ' + p.event, html, text: t + '\n\n' + url };
}
export function sendTableOffer(q, p, url, e) { const m = tableOfferMail(p, url, e); return send(q.email, m.subject, m.html, m.text, process.env.HQ_NOTIFY_EMAIL || process.env.HQ_ADMIN_EMAIL); }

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
  const m = (n) => amount(n, o.currency, tr), row = (l, r, dim) => '<tr><td style="padding:6px 0;color:' + (dim ? '#9A9086' : '#C9C0B5') + '">' + l + '</td><td style="padding:6px 0;text-align:right;white-space:nowrap;color:' + (dim ? '#9A9086' : '#F3EEE6') + '">' + r + '</td></tr>';
  const lines = o.items.map((i) => row(esc(i.qty + ' × ' + i.name) + (i.unitDue > 0 ? ' · ' + (tr ? 'depozito' : 'deposit') : ''), esc(m(r2((i.unitPay != null ? i.unitPay : i.unitNet) * i.qty))))).join('') +
    (o.fee > 0 ? row(tr ? 'Hizmet bedeli' : 'Service fee', esc(m(o.fee))) : '') + (o.due > 0 ? row(tr ? 'Mekânda ödenecek kalan' : 'Rest, paid at the venue', esc(m(o.due)), true) : '');
  const vat = legal && legal.vat && legal.vat.parts.length ? (tr ? 'Tüm vergiler dâhil · İçindeki ' : 'All taxes included · Includes ') + legal.vat.parts.map((p) => (tr ? 'KDV %' + p.rate + ': ' : 'VAT ' + p.rate + '%: ') + m(p.amount)).join(' · ') : (tr ? 'Tüm vergiler dâhil' : 'All taxes included');
  const keep = (x) => esc(x).replace(/(KDV|VAT) (%?\d+%?): /g, '$1&nbsp;$2:&nbsp;'); // "KDV %20: ₺525" stays on one line
  const html = '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-family:' + FONT + ';font-size:15px;line-height:1.45">' + lines +
    '<tr><td style="padding:10px 0 0;border-top:1px solid #332A26;font-weight:600;color:#F3EEE6">' + (tr ? 'Ödenen toplam' : 'Total paid') + '</td><td style="padding:10px 0 0;border-top:1px solid #332A26;text-align:right;font-weight:600;white-space:nowrap;color:#F3EEE6">' + esc(m(o.total)) + '</td></tr>' +
    '<tr><td colspan="2" style="padding:4px 0 0;font-size:12px;color:#9A9086">' + keep(vat) + '</td></tr></table>';
  const text = o.items.map((i) => i.qty + ' × ' + i.name + ': ' + m(r2((i.unitPay != null ? i.unitPay : i.unitNet) * i.qty))).join('\n') + (o.fee > 0 ? '\n' + (tr ? 'Hizmet bedeli: ' : 'Service fee: ') + m(o.fee) : '') + (o.due > 0 ? '\n' + (tr ? 'Mekânda ödenecek kalan: ' : 'Rest, paid at the venue: ') + m(o.due) : '') +
    '\n' + (tr ? 'Ödenen toplam: ' : 'Total paid: ') + m(o.total) + '\n' + vat;
  return { html, text };
}
function orderPapers(o, legal, tr, origin) {
  const h = (t) => '<p style="margin:18px 0 6px;color:#C9C0B5;font-weight:600;font-size:13px">' + t + '</p>', p = (t) => '<p style="margin:0 0 8px">' + esc(t).replace(/\n/g, '<br>') + '</p>';
  const when = legal.acceptedAt ? at(legal.acceptedAt, tr) : '', link = (path, t) => '<a href="' + esc(origin + path) + '" style="color:#C9C0B5">' + t + '</a>';
  const html = '<div style="margin:36px 0 0;padding:18px 0 0;text-align:left;border-top:1px solid #332A26;font-size:12px;line-height:1.55;color:#9A9086">' +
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
// The same for a membership: what was paid, for which days, the seller and the agreement as it was accepted.
function clubPapers(x, tr) {
  const sum = orderSummary(x.o, x, tr), day = (d) => (tr ? dateTr(d) : dateEn(d)), when = at(x.acceptedAt, tr), span = day(x.from) + ' – ' + day(x.to), h = (t) => '<p style="margin:18px 0 6px;color:#C9C0B5;font-weight:600;font-size:13px">' + t + '</p>', p = (t) => '<p style="margin:0 0 8px">' + esc(t).replace(/\n/g, '<br>') + '</p>';
  const T1 = tr ? 'Üyelik süresi' : 'Membership period', T2 = tr ? 'Üyelik sözleşmesi' : 'Membership agreement (Turkish)', T3 = tr ? 'Ödemeden önce, ' + when + ' tarihinde onayladığın metin. Bu e-postayı saklamanı öneririz.' : 'The text you accepted before paying, on ' + when + '. Please keep this email.';
  return { html: '<div style="margin:36px 0 0;text-align:left">' + sum.html + '</div><div style="margin:20px 0 0;text-align:left;font-size:12px;line-height:1.55;color:#9A9086">' + h(T1) + p(span) + h(tr ? 'Sipariş no' : 'Order no') + p(x.o.no) + h(tr ? 'Sağlayıcı' : 'Provider') + p(x.seller) + (x.terms ? h(T2) + p(T3) + paras(x.terms).map(p).join('') : '') + '</div>',
    text: '\n\n' + sum.text + '\n' + T1 + ': ' + span + '\n' + x.o.no + '\n\n' + x.seller + (x.terms ? '\n\n' + T2 + '\n' + T3 + '\n\n' + x.terms : '') };
}
export function orderMail(e, o, tickets, origin, transfer, legal) {
  const tr = o.lang === 'tr', w = ww(e, tr), ok = tickets.filter((t) => t.status === 'valid'), paid = !transfer && o.total > 0;
  const hello = tr ? 'Merhaba ' + first(o.buyer) + ', ' + (transfer ? 'adına bir bilet düzenlendi.' : '<b>' + esc(o.no) + '</b> numaralı siparişin için teşekkürler.') + ' Her biletin kendi QR kodu var ve kapıda bir kez okutulur.'
    : 'Hi ' + first(o.buyer) + ', ' + (transfer ? 'a ticket has been put in your name.' : 'thank you for your order <b>' + esc(o.no) + '</b>.') + ' Each ticket has its own QR code and is scanned once at the door.';
  const sum = paid ? orderSummary(o, legal, tr) : null, papers = paid && legal ? orderPapers(o, legal, tr, origin) : null;
  const title = tr ? (transfer ? 'Senin için bir bilet' : 'Biletlerin') : (transfer ? 'A ticket for you' : 'Your tickets');
  const html = shell(poster(e) + h1(title) + say(hello) + panel(night(e, [w.when + (e.doors ? ' · ' + (tr ? 'kapı ' : 'doors ') + e.doors : ''), w.where], { tr }), 12) +
    (ok.length ? opens(ok.map((t) => [t.typeName, t.name, origin + '/pass?t=' + t.token]), tr ? 'Bileti aç' : 'Open ticket') : '') +
    (transfer ? '' : (sum ? panel(sum.html) : '') + btn(origin + '/order?t=' + o.token, tr ? 'Siparişini görüntüle' : 'View your order') +
      fine(tr ? 'Sipariş sayfandan bir bileti arkadaşının adına geçirebilirsin.' : 'From your order page you can put a ticket in a friend’s name.') + (papers ? papers.html : '')), { lang: o.lang, pre: [w.when, w.where].filter(Boolean).join(', ') });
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
  const html = shell(h1(tr ? 'İade' : 'Refund') + say(body) + panel(night(e, [ww(e, tr).when], { tr, thumb: true }) + rule + fact(tr ? 'İade tutarı' : 'Refunded', money) + under(tr ? 'Tutarın hesabına yansıması bankana göre birkaç iş günü sürebilir.' : 'Depending on your bank, the amount can take a few working days to appear on your statement.')) + btn(origin + '/order?t=' + o.token, tr ? 'Siparişini görüntüle' : 'View your order'), { lang });
  return send(o.buyer.email, (tr ? 'İade — ' : 'Refund — ') + e.title, html, (tr ? count + ' bilet için ' + amount(sum, o.currency, true) + ' iade edildi. Sipariş ' : 'We have refunded ' + amount(sum, o.currency) + ' for ' + count + ' ticket(s) on order ') + o.no + '.\n' + origin + '/order?t=' + o.token);
}
// The invoice of an order, once it has been issued (invoices.mjs). url opens the PDF through the order's private key.
export function sendInvoiceMail(inv, url, lang) {
  const tr = lang === 'tr', who = esc(String(inv.buyer.person || inv.buyer.name || '').trim().split(/\s+/)[0]), money = esc(amount(inv.total, inv.currency, tr)), doc = inv.doc === 'e-fatura' ? 'e-Fatura' : tr ? 'e-Arşiv faturası' : 'e-Arşiv invoice';
  const body = tr ? 'Merhaba ' + who + ', <b>' + esc(inv.orderNo) + '</b> numaralı siparişinin ' + doc + ' kesildi: <b>' + esc(inv.number) + '</b> · ' + money + '.'
    : 'Hi ' + who + ', the ' + doc + ' for your order <b>' + esc(inv.orderNo) + '</b> has been issued: <b>' + esc(inv.number) + '</b> · ' + money + '.';
  const html = shell(h1(tr ? 'Faturan' : 'Your invoice') + say(body) + panel(fact(esc(inv.event.title), money) + under(esc(inv.number))) + btn(url, tr ? 'Faturayı indir' : 'Download invoice') + fine(tr ? 'Fatura, sipariş sayfanda da duruyor.' : 'You can also find it on your order page.'), { lang });
  return send(inv.buyer.email, (tr ? 'Faturan — ' : 'Your invoice — ') + inv.event.title, html, (tr ? 'Fatura ' : 'Invoice ') + inv.number + ': ' + url);
}
// To someone who asked to be told. Nothing is held for them: the mail says so.
export function sendWaitlist(e, w, typeName, url, onsale, lang) {
  const tr = lang === 'tr', x = ww(e, tr), hi = w.name ? (tr ? 'Merhaba ' : 'Hi ') + esc(w.name.split(' ')[0]) + ', ' : '';
  const body = tr ? hi + (onsale ? '<b>' + esc(typeName) + '</b> biletleri satışa çıktı.' : '<b>' + esc(typeName) + '</b> için yer açıldı.') + ' Biletler ilk gelene satılır; bu e-posta senin için bilet ayırmaz.'
    : hi + (onsale ? '<b>' + esc(typeName) + '</b> tickets are now on sale.' : 'a place has opened up for <b>' + esc(typeName) + '</b>.') + ' Tickets go to whoever buys first; this email does not hold one for you.';
  const html = shell(poster(e) + h1(tr ? (onsale ? 'Satış açıldı' : 'Bilet açıldı') : (onsale ? 'On sale now' : 'Tickets available')) + say(body) + panel(night(e, [x.when, x.where], { tr })) + btn(url, tr ? 'Bilet al' : 'Get tickets') + fine(tr ? 'Bu e-postayı, bu etkinlik için haber verilmesini istediğin için aldın. Başka e-posta gönderilmeyecek.' : 'You are receiving this because you asked to be told about this event. No further emails will follow.'), { lang });
  return send(w.email, (tr ? (onsale ? 'Satış açıldı — ' : 'Bilet açıldı — ') : (onsale ? 'On sale now — ' : 'Tickets available — ')) + e.title, html, (tr ? 'Bilet al: ' : 'Get tickets: ') + url);
}
// Right after somebody asks to be told: says the request is in, and that nothing is held for them.
export function sendWaitJoined(e, w, typeName, url, onsale, lang) {
  const tr = lang === 'tr', x = ww(e, tr), hi = w.name ? (tr ? 'Merhaba ' : 'Hi ') + esc(w.name.split(' ')[0]) + ', ' : '';
  const body = tr ? hi + (onsale ? '<b>' + esc(typeName) + '</b> biletleri satışa çıktığında sana bir kez e-posta göndereceğiz.' : '<b>' + esc(typeName) + '</b> için bekleme listesindesin. Yer açılırsa sana bir kez e-posta göndereceğiz.') + ' Biletler ilk gelene satılır; bu kayıt senin için bilet ayırmaz.'
    : hi + (onsale ? 'we will email you once when <b>' + esc(typeName) + '</b> tickets go on sale.' : 'you are on the waitlist for <b>' + esc(typeName) + '</b>. We will email you once if a ticket becomes available.') + ' Tickets go to whoever buys first; this does not hold one for you.';
  const html = shell(h1(tr ? 'Talebin alındı' : 'You are on the list') + say(body) + panel(night(e, [x.when, x.where], { tr, thumb: true })) + btn(url, tr ? 'Etkinliği gör' : 'View the event') + fine(tr ? 'Bu e-postayı, bu etkinlik için haber verilmesini istediğin için aldın.' : 'You are receiving this because you asked to be told about this event.'), { lang });
  return send(w.email, (tr ? 'Talebin alındı — ' : 'You are on the list — ') + e.title, html, (tr ? 'Etkinlik: ' : 'Event: ') + url);
}
// Tickets sold on request (tshop.request): the note right after somebody asks, and their own link to buy once HQ confirms
// them. r: the request (treq.mjs); e: the event as the public sees it. A hidden venue stays hidden: it is told on the pass.
const untilOf = (iso, tr) => { try { return new Date(iso).toLocaleString(tr ? 'tr-TR' : 'en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' }); } catch { return ''; } };
const asked = (r) => r.items.map((i) => i.qty + ' × ' + esc(i.name)).join(', ');
const dates = (e, tr, thumb) => { const x = ww(noVenue(e), tr); return panel(night(e, [x.when, x.where], { tr, thumb })); };
export function treqReceivedMail(e, r) {
  const tr = r.lang === 'tr';
  const body = tr ? 'Merhaba ' + first(r) + ', talebini aldık: ' + asked(r) + '. Bu gecenin biletleri talep üzerine satılıyor. Onaylandığında biletlerini alman için sana özel bir link WhatsApp’tan ve e-postayla gelecek.'
    : 'Hi ' + first(r) + ', we have your request: ' + asked(r) + '. Tickets for this night are sold on request. Once you are confirmed, your own link to buy them arrives on WhatsApp and by email.';
  const html = shell(h1(tr ? 'Talebin alındı' : 'Request received') + say(body) + dates(e, tr, true) + '<p style="margin:0;font-size:13px;color:' + C.mute + '">' + (tr ? 'Şu an hiçbir ücret alınmadı.' : 'Nothing has been charged.') + '</p>', { lang: r.lang });
  return { subject: (tr ? 'Talebin alındı — ' : 'Request received — ') + e.title, html, text: (tr ? 'Talebin alındı: ' : 'Request received: ') + e.title + '\n\n' + body.replace(/<[^>]+>/g, '') };
}
export function sendTreqReceived(e, r) { const m = treqReceivedMail(e, r); return send(r.email, m.subject, m.html, m.text); }
// url: the private link (/invite?t=<key>). It opens the event with the shop unlocked for this person, up to r.grant.qty tickets.
export function treqOkMail(e, r, url) {
  const tr = r.lang === 'tr', n = r.grant.qty, until = r.grant.expiresAt ? untilOf(r.grant.expiresAt, tr) : '';
  const body = tr ? 'Merhaba ' + first(r) + ', talebin onaylandı. ' + n + ' bilete kadar alabileceğin, sana özel satın alma linkin aşağıda.' + (until ? ' Link şu saate kadar geçerli: ' + esc(until) + '.' : '')
    : 'Hi ' + first(r) + ', you are confirmed. Below is your own link to buy up to ' + n + (n === 1 ? ' ticket' : ' tickets') + '.' + (until ? ' It works until ' + esc(until) + ' (Istanbul time).' : '');
  const html = shell(poster(e) + h1(tr ? 'Onaylandın' : 'You are confirmed') + say(body) + dates(e, tr) + btn(url, tr ? 'Biletlerimi al' : 'Get my tickets') +
    fine(tr ? 'Bu link yalnızca senin için. Lütfen başkasıyla paylaşma: biletler alındıktan sonra yeniden kullanılamaz.' : 'This link is yours alone. Please do not forward it: once your tickets are bought it cannot be used again.'), { lang: r.lang });
  return { subject: (tr ? 'Onaylandın — ' : 'You are confirmed — ') + e.title, html, text: body.replace(/<[^>]+>/g, '') + '\n\n' + (tr ? 'Biletlerimi al: ' : 'Get my tickets: ') + url };
}
export function sendTreqOk(e, r, url) { const m = treqOkMail(e, r, url); return send(r.email, m.subject, m.html, m.text); }

// One note after an unpaid basket ran out. Sent only when the event has this switched on.
export function sendCart(e, o, url, lang) {
  const tr = lang === 'tr', x = ww(e, tr), list = o.items.map((i) => i.qty + ' × ' + esc(i.name)).join(', ');
  const body = tr ? 'Merhaba ' + first(o.buyer) + ', sepetindeki biletlerin (' + list + ') ödemesi tamamlanmadı ve biletler yeniden satışa döndü. Hesabından para çekilmedi. Hâlâ gelmek istersen biletler satışta olduğu sürece yeniden alabilirsin.'
    : 'Hi ' + first(o.buyer) + ', the payment for the tickets in your basket (' + list + ') was not completed and they went back on sale. No money was taken. If you still want to come, you can buy again while tickets last.';
  const html = shell(poster(e) + h1(tr ? 'Biletlerin seni bekliyor' : 'Still coming?') + say(body) + panel(night(e, [x.when, x.where], { tr })) + btn(url, tr ? 'Etkinliğe dön' : 'Back to the event') + fine(tr ? 'Bu sipariş için başka hatırlatma gönderilmeyecek.' : 'You will not get another reminder about this order.'), { lang });
  return send(o.buyer.email, (tr ? 'Ödeme tamamlanmadı — ' : 'Payment not completed — ') + e.title, html, (tr ? 'Etkinliğe dön: ' : 'Back to the event: ') + url);
}

// A notice from the organiser to ticket holders about the event they bought for. Plain text in, paragraphs out.
export function sendNotice(e, to, subject, text, origin) {
  const w = whenWhere(e), paras = esc(text).split(/\n{2,}/).map((p) => '<p style="margin:0 0 16px">' + p.replace(/\n/g, '<br>') + '</p>').join('');
  const html = shell(hqTitle(esc(subject)) + paras + '<div style="height:10px;font-size:0;line-height:10px">&nbsp;</div>' + panel(night(e, [w.when, w.where], { thumb: true }), 0) + fine('You are receiving this because you hold a ticket for this event.'), { left: true });
  return send(to, subject + ' — ' + e.title, html, text);
}
export function sendMyTickets(to, orders, lang) {
  const tr = lang === 'tr', rows = orders.map((o) => [o.title, (tr ? 'Sipariş ' : 'Order ') + o.no, o.url]);
  const html = shell(h1(tr ? 'Biletlerin' : 'Your tickets') + say(tr ? 'Yaklaşan etkinlikler için siparişlerin burada. Bu linkleri kimseyle paylaşma: linke sahip olan biletleri açabilir.' : 'Here are your orders for upcoming events. Keep these links to yourself: whoever has a link can open the tickets.') + opens(rows, tr ? 'Biletleri aç' : 'Open tickets') + '<p style="margin:0;font-size:13px;color:' + C.mute + '">' + (tr ? 'Bu e-postayı sen istemediysen bir şey yapmana gerek yok.' : 'If you did not ask for this email, you can ignore it.') + '</p>', { lang });
  return send(to, tr ? 'Biletlerin — More Life' : 'Your tickets — More Life', html, orders.map((o) => o.title + ': ' + o.url).join('\n'));
}

/* ---------- to the owner: HQ's own health and the weekly backup copy ---------- */
const hqRow = (p, i) => (i ? rule : '') + '<b style="font-weight:600">' + esc(p.title) + '</b>' + (p.sub ? '<br><span style="font-size:15px;color:' + C.soft + '">' + esc(p.sub) + '</span>' : '');
// problems: what HQ found wrong with itself (see health.mjs); sent at most once a day per problem
export function sendHealthMail(to, problems, origin) {
  const html = shell(hqTitle('Kontrol etmeniz gereken ' + (problems.length > 1 ? problems.length + ' şey' : 'bir şey') + ' var') + panel(problems.map(hqRow).join('')) + btn(origin + '/hq', 'HQ’yu aç') + fine('Aynı uyarı en fazla günde bir kez gelir. Sorun çözülünce Özet ekranından da kalkar.'), { left: true, hq: true, lang: 'tr' });
  const text = problems.map((p) => '- ' + p.title + (p.sub ? ': ' + p.sub : '')).join('\n') + '\n\n' + origin + '/hq';
  return send(to, 'HQ uyarısı: ' + problems[0].title + (problems.length > 1 ? ' (+' + (problems.length - 1) + ')' : ''), html, text);
}
// The newest backup as a gzip file, so a copy of More Life's data also lives outside Netlify.
export function sendBackupMail(to, meta, b64, filename, origin) {
  const when = new Date(meta.at).toLocaleString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });
  const html = shell(hqTitle('Verilerin bir kopyası ekte') + say(esc(when) + ' tarihli haftalık yedek: <b style="font-weight:600;color:' + C.ink + '">' + meta.total + '</b> kayıt.') + panel('<span style="font-size:15px;line-height:1.5;color:' + C.soft + '">Dosya kişisel veri içerir (CRM, başvurular). Güvenli bir yerde saklayın, kimseyle paylaşmayın. Ekip şifreleri ve giriş anahtarları dosyada yoktur.</span>', 0) +
    fine('HQ’ya erişim kaybolursa bu dosyayla veriler geri kurulabilir. Bu e-postayı HQ → Yedekler’den kapatabilirsiniz.'), { left: true, hq: true, lang: 'tr' });
  return send(to, 'More Life HQ yedeği — ' + when, html, 'More Life HQ haftalık yedeği ekte (' + meta.total + ' kayıt). Dosya kişisel veri içerir; güvenli saklayın.\n\n' + origin + '/hq?view=yedekler', '', undefined, [{ filename, content: b64 }]);
}
