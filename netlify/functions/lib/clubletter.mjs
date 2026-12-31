// The two great letters of the club: accepted (approved) and the first day as a member (welcome). They look like the member's
// card and the application page, not like the ticket mails: a bone ground, one large card in the card's own colour, a thin serif.
// Formal "siz", like the application form. The colour field is a picture with a cell of the same colour under it, so the name
// and the headline stay real text and nothing breaks where pictures are blocked.
import { esc, dateEn, dateTr } from './util.mjs';
import { lookOf } from './clubwallet.mjs';

const C = { bg: '#ECE8DF', paper: '#F8F5EE', ink: '#131210', soft: '#4F4A42', mute: '#645F56', line: '#D0C9BA' };
const SANS = "'Inter Tight','Helvetica Neue',Helvetica,Arial,sans-serif", SERIF = "'Instrument Serif','Iowan Old Style',Georgia,'Times New Roman',serif";
const RANGE = [['latin-ext', 'U+0100-02BA,U+1E00-1E9F,U+20A0-20AB,U+20AD-20C0'], ['latin', 'U+0000-00FF,U+0131,U+0152-0153,U+2000-206F,U+20AC']];
const face = (site, name, file, w) => RANGE.map(([k, r]) => "@font-face{font-family:'" + name + "';font-weight:" + w + ';src:url(' + site + '/fonts/' + file + '-' + k + '-' + w + "-normal.woff2) format('woff2');unicode-range:" + r + '}').join('');
const hex = (c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
// the same count as seed() in site/js/club-apply.js, so the card of the application comes back in the letter;
// 693 = every engraving there is, so the address of the picture says nothing about the name
const seed = (s) => { let n = 7; for (const x of s.toLocaleLowerCase('tr').split('')) n = (n * 31 + x.charCodeAt(0)) % 9973; return n % 693; };
const and = (a, w) => (a.length > 1 ? a.slice(0, -1).join(', ') + ' ' + w + ' ' + a[a.length - 1] : a.join(''));

export function clubLetter(kind, m, { site, url, name, until, set, cities, papers }) {
  const tr = m.lang === 'tr', S = (en, t) => (tr ? t : en), won = kind === 'approved', full = String(m.name || m.firstName), look = lookOf(won ? {} : m), bg = hex(look.paper), ink = hex(look.ink);
  const life = !until || until >= '2099', end = life ? S('No end date', 'Süresiz') : S('Until ', 'Bitiş: ') + (tr ? dateTr(until) : dateEn(until)), desk = set.desk && set.desk.on ? set.desk.name : '', at = cities.map((c) => c[tr ? 1 : 0]), n = set.entries;
  const title = won ? S('You have been accepted.', 'Kulübe kabul edildiniz.') : S('Welcome to the club.', 'Aramıza hoş geldiniz.');
  const lead = won ? S('This door does not open for everyone. It has opened for you.', 'Bu kapı herkese açılmaz. Size açıldı.')
    : m.founding ? S('You are one of the first ' + set.founding + ' members of the club.', 'Kulübün ilk ' + set.founding + ' üyesinden birisiniz.') : S('From today, the door is open to you.', 'Bugünden itibaren kapı size açık.');
  const more = won ? S('We have read your application, and we would like you to be one of us. The engraving above was drawn from your name. On the day your membership starts, your member number takes its place, and that number is never given to anyone else.', 'Başvurunuzu okuduk ve sizi aramızda görmek istiyoruz. Yukarıdaki desen isminizden çizildi. Üyeliğiniz başladığı gün yerini üye numaranız alır ve o numara sizden başka kimseye verilmez.')
    : S('Number ' + m.no + ' is yours alone, and the engraving on your card is drawn from it.', m.no + ' numara yalnızca size ait; kartınızdaki desen de bu numaradan çizildi.') + (m.founding ? S(' As a founding member you may propose one person to the club.', ' Kurucu üye olarak kulübe bir kişi önerebilirsiniz.') : '');
  const go = won ? S('Start my membership', 'Üyeliğimi başlat') : S('Open my card', 'Kartımı aç');
  const rows = won ? [
    [S('The nights', 'Geceler'), S(n.m3 + ' nights are included in three months, ' + n.m12 + ' in a year. Tickets open to members first.', 'Üç aylık üyelikte ' + n.m3 + ', yıllık üyelikte ' + n.m12 + ' gece dahildir. Biletler önce üyelere açılır.')],
    [S('One card', 'Tek kart'), S('At the door, your member card is all you show.', 'Kapıda yalnızca üye kartınızı gösterirsiniz.')],
    desk && [desk, S('Your concierge for tables and plans in ' + and(at, 'and') + '.', 'Masalar ve planlar için concierge’iniz: ' + and(at, 've') + '.')]
  ] : [
    [S('Your card', 'Kartınız'), S('Keep it on your phone and show it at the door.', 'Telefonunuzda dursun, kapıda göstermeniz yeterli.')],
    [S('Your nights', 'Geceleriniz'), S('See the nights open to you and reserve your place.', 'Size açık geceleri görün, yerinizi ayırın.')],
    desk && [desk, S('Write to your concierge from your page.', 'Concierge’inize sayfanızdan yazabilirsiniz.')]
  ];
  const last = (won ? S('To start, choose three or twelve months on your page. ', 'Başlatmak için sayfanızda üç ya da on iki ay seçmeniz yeterli. ') : '') + S('This link is yours alone; please do not forward it.', 'Bu link yalnızca size özeldir; lütfen kimseyle paylaşmayın.');
  const pic = site + '/api/public/club/art?' + (won ? 's=' + seed(full) : 'n=' + m.no + (m.founding ? '&f=1' : ''));
  const T = (inner, style = '', attr = '') => '<table role="presentation" width="100%" cellspacing="0" cellpadding="0"' + attr + (style ? ' style="' + style + '"' : '') + '>' + inner + '</table>';
  const status = won ? S('Accepted', 'Kabul edildi') : m.founding ? S('Founding member ', 'Kurucu üye ') + m.no + ' / ' + set.founding : S('Member', 'Üye');
  const card = T('<tr><td style="font-size:0;line-height:0;border-radius:28px 28px 0 0;overflow:hidden"><a href="' + esc(url) + '"><img src="' + esc(pic) + '" alt="more life' + (won ? '' : ' № ' + m.no) + '" width="568" style="display:block;width:100%;height:auto;border:0;border-radius:28px 28px 0 0;font:400 40px ' + SERIF + ';color:' + ink + '"></a></td></tr>' +
    '<tr><td class="cx" style="padding:6px 36px 38px;color:' + ink + '"><h1 class="h1" style="margin:0 0 30px;font-family:' + SERIF + ';font-weight:400;font-size:68px;line-height:.98;letter-spacing:-.025em;color:' + ink + '">' + esc(title) + '</h1>' +
    T('<tr><td valign="bottom" style="font-family:' + SANS + ';font-size:19px;line-height:1.35;font-weight:500;color:' + ink + '">' + esc(full) + '</td><td valign="bottom" align="right" style="padding-left:16px;font-family:' + SANS + ';font-size:15px;line-height:1.5;color:' + ink + ';text-align:right">' + esc(status) + (won ? '' : '<br>' + esc(end)) + '</td></tr>') + '</td></tr>', 'border-collapse:separate;border-radius:28px;background:' + bg, ' bgcolor="' + bg + '"');
  const button = T('<tr><td align="center" bgcolor="' + C.ink + '" style="background:' + C.ink + ';border-radius:16px"><a href="' + esc(url) + '" style="display:block;padding:20px;font-family:' + SANS + ';font-size:17px;line-height:20px;font-weight:600;color:#FFFFFF;text-decoration:none">' + esc(go) + '</a></td></tr>');
  const what = T(rows.filter(Boolean).map((r) => '<tr><td class="st" width="190" valign="top" style="padding:20px 16px 20px 0;border-top:1px solid ' + C.line + ';font-family:' + SERIF + ';font-size:27px;line-height:1.1;letter-spacing:-.015em;color:' + C.ink + '">' + esc(r[0]) + '</td><td class="st sb" valign="top" style="padding:22px 0 20px;border-top:1px solid ' + C.line + ';font-family:' + SANS + ';font-size:16px;line-height:1.5;color:' + C.soft + '">' + esc(r[1]) + '</td></tr>').join(''));
  const html = '<!DOCTYPE html><html lang="' + (tr ? 'tr' : 'en') + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"><title>' + esc(name) + '</title>' +
    '<!--[if !mso]><!--><style>:root{color-scheme:light only}' + face(site, 'Inter Tight', 'inter-tight', 400) + face(site, 'Inter Tight', 'inter-tight', 500) + face(site, 'Inter Tight', 'inter-tight', 600) + face(site, 'Instrument Serif', 'instrument-serif', 400) +
    '@media (max-width:480px){.out{padding:10px 10px 0!important}.cx{padding:2px 22px 26px!important}.h1{font-size:50px!important;margin-bottom:24px!important}.px{padding-left:14px!important;padding-right:14px!important}.lead{font-size:28px!important}.st{display:block!important;width:auto!important;padding:18px 0 0!important}.sb{border-top:0!important;padding:5px 0 18px!important}}</style><!--<![endif]--></head>' +
    '<body style="margin:0;padding:0;background:' + C.bg + '"><div style="display:none;max-height:0;overflow:hidden;opacity:0;color:' + C.bg + '">' + esc(lead) + '&#847;&zwnj;&nbsp;'.repeat(30) + '</div>' +
    T('<tr><td align="center"><table role="presentation" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px"><tr><td class="out" style="padding:28px 16px 0">' + card + '</td></tr>' +
      '<tr><td class="px" style="padding:44px 40px 0;text-align:left"><p class="lead" style="margin:0 0 18px;font-family:' + SERIF + ';font-size:34px;line-height:1.12;letter-spacing:-.02em;color:' + C.ink + '">' + esc(lead).replace('. ', '.<br>') + '</p><p style="margin:0 0 30px;font-family:' + SANS + ';font-size:17px;line-height:1.55;color:' + C.soft + '">' + esc(more) + '</p>' + button + '<div style="height:44px;line-height:44px;font-size:0">&nbsp;</div>' + what +
      '<p style="margin:0;padding:22px 0 0;border-top:1px solid ' + C.line + ';font-family:' + SANS + ';font-size:14px;line-height:1.55;color:' + C.mute + '">' + esc(last) + '</p>' + (papers ? '<div style="font-family:' + SANS + '">' + light(papers.html) + '</div>' : '') + '</td></tr>' +
      '<tr><td class="px" style="padding:44px 40px 48px;font-family:' + SANS + ';font-size:14px;line-height:1.6;color:' + C.mute + '">' + esc(name) + ' &nbsp;&nbsp; <a href="' + site + '" style="color:' + C.mute + ';text-decoration:none">morelife.events</a></td></tr></table></td></tr>', 'background:' + C.bg, ' bgcolor="' + C.bg + '"') + '</body></html>';
  const text = full + '\n\n' + title + '\n\n' + lead + '\n' + more + (won ? '' : '\n' + status + ', ' + end) + '\n\n' + go + ': ' + url + '\n\n' + rows.filter(Boolean).map((r) => r[0] + ': ' + r[1]).join('\n') + '\n\n' + last + (papers ? papers.text : '');
  return { subject: (won ? S('You have been accepted', 'Kulübe kabul edildiniz') : S('Welcome to the club', 'Aramıza hoş geldiniz')) + ' · ' + name, html, text };
}
// the order and the agreement are written for the dark mails; here they are ink on bone
const light = (h) => h.replace(/#(9A9086|C9C0B5|F3EEE6|332A26)\b/g, (_, c) => ({ '9A9086': C.mute, C9C0B5: C.soft, F3EEE6: C.ink, '332A26': C.line })[c]);
