// Server-rendered public pages: home (with published content + SEO tags), event pages, invite pages, sitemap, robots.
import { esc, dateEn, str, noVenue } from './util.mjs';
import { SITE_URL, eventSeo, homeSeo, eventJsonLd, orgJsonLd, formState } from './model.mjs';
import { SITE_HTML } from './site-html.mjs';
import { ageLimitOf } from './person.mjs';

const ld = (o) => '<script type="application/ld+json">' + JSON.stringify(o).replace(/</g, '\\u003c') + '</script>';
// The site icon: browsers' tab icon, and the logo search engines show next to the address (they need a square of at least 48 px).
const ICONS = '<link rel="icon" href="/favicon.ico" sizes="48x48">\n<link rel="icon" href="/img/icon-192.png" type="image/png" sizes="192x192">\n<link rel="icon" href="/favicon.svg" type="image/svg+xml">\n<link rel="apple-touch-icon" href="/apple-touch-icon.png">\n';
function headTags(seo, extra = '') {
  return ICONS + '<title>' + esc(seo.title) + '</title>\n<meta name="description" content="' + esc(seo.description) + '">\n' +
    '<link rel="canonical" href="' + esc(seo.canonical) + '">\n<meta name="robots" content="' + (seo.noindex ? 'noindex, nofollow' : 'index, follow') + '">\n' +
    '<meta property="og:type" content="website">\n<meta property="og:site_name" content="More Life">\n<meta property="og:url" content="' + esc(seo.canonical) + '">\n' +
    '<meta property="og:title" content="' + esc(seo.ogTitle) + '">\n<meta property="og:description" content="' + esc(seo.ogDescription) + '">\n' +
    (seo.ogImage ? '<meta property="og:image" content="' + esc(seo.ogImage) + '">\n' : '') +
    '<meta name="twitter:card" content="' + (seo.ogImage ? 'summary_large_image' : 'summary') + '">\n<meta name="twitter:title" content="' + esc(seo.ogTitle) + '">\n<meta name="twitter:description" content="' + esc(seo.ogDescription) + '">\n' +
    (seo.ogImage ? '<meta name="twitter:image" content="' + esc(seo.ogImage) + '">\n' : '') + extra;
}
// GA4 is added only to public pages (never to invite or pass pages, whose URLs carry private keys) and only when configured.
const gaTag = () => (/^G-[A-Z0-9]{4,}$/.test(process.env.GA4_MEASUREMENT_ID || '') ? '<script>window.ML_GA=' + JSON.stringify(process.env.GA4_MEASUREMENT_ID) + ';</script>\n<script src="/js/consent.js" defer></script>\n' : '');
// The Turkish option (TR / EN switch and the Turkish texts), loaded before each page's own scripts: see site/js/i18n.js.
export const I18N = '<script src="/js/i18n-tr.js?v=1"></script>\n<script src="/js/i18n.js?v=1"></script>\n';
const banner = (t) => '<div style="position:fixed;z-index:9999;left:50%;bottom:16px;transform:translateX(-50%);padding:10px 16px;border-radius:999px;background:#F2C46B;color:#0E0B0A;font:600 14px Inter Tight,system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.5)">' + esc(t) + '</div>';

/* ---------- home ---------- */
export const HOME_FIELDS = [
  ['tagline', 'Hero alt başlığı', 'Event production & talent booking', 120],
  ['cardTitle', 'Hero kartı başlığı', 'Stay close to the music.', 80],
  ['cardText', 'Hero kartı açıklaması', 'New shows. Early ticket updates.', 120],
  ['ctaText', 'Hero CTA metni', 'Join the community', 40],
  ['ctaHref', 'Hero CTA bağlantısı', '#community', 300],
  ['contactLead', 'Contact kısa açıklaması', 'An artist, a venue, an idea. Tell us what you have in mind.', 200],
  ['contactEmail', 'İletişim e-postası', 'info@morelife.events', 120],
  ['instagramUrl', 'Instagram bağlantısı', 'https://www.instagram.com/themorelifecommunity/', 300]
];
export const homeDefaults = () => Object.fromEntries(HOME_FIELDS.map((f) => [f[0], f[2]]).concat([['featuredEventId', '']]));
const setText = (html, key, text) => html.replace(new RegExp('(<(\\w+)[^>]*data-cms="' + key + '"[^>]*>)([\\s\\S]*?)(</\\2>)', 'g'), (_, open, tag, inner, close) => open + esc(text) + close);
const setHref = (html, key, href) => html.replace(new RegExp('<a([^>]*data-cms="' + key + '"[^>]*)>', 'g'), (m, attrs) => '<a' + attrs.replace(/href="[^"]*"/, 'href="' + esc(href) + '"') + '>');

export function renderHome(pageRec, set, featured, preview) {
  const c = { ...homeDefaults(), ...((preview ? pageRec && pageRec.draft : pageRec && pageRec.live) || {}) };
  const seo = homeSeo({ seo: c.seo }, set);
  if (preview) seo.noindex = true;
  let h = SITE_HTML;
  h = h.replace(/<title>[\s\S]*?<\/title>\s*<meta name="description"[^>]*>/, headTags(seo, ld(orgJsonLd(set)) + '\n'));
  h = setText(h, 'tagline', c.tagline);
  if (featured) {
    h = setText(h, 'cardTitle', featured.title); h = setText(h, 'cardText', [dateEn(featured.date), featured.venue].filter(Boolean).join(' · '));
    h = setText(h, 'cta', 'View event'); h = setHref(h, 'cta', '/events/' + featured.slug);
  } else { h = setText(h, 'cardTitle', c.cardTitle); h = setText(h, 'cardText', c.cardText); h = setText(h, 'cta', c.ctaText); h = setHref(h, 'cta', c.ctaHref); }
  h = setText(h, 'contactLead', c.contactLead);
  h = setText(h, 'contactEmail', c.contactEmail); h = setHref(h, 'contactEmail', 'mailto:' + c.contactEmail);
  h = setHref(h, 'instagram', c.instagramUrl);
  if (preview) h = h.replace('</body>', banner('Taslak önizleme — yayında değil') + '</body>');
  else h = h.replace('</body>', gaTag() + '</body>');
  return h;
}

/* ---------- legal pages ---------- */
// Each legal page has an address of its own (/gizlilik, /mesafeli-satis …). It is the home document with that page's
// title and canonical address, and with its section already open, so it also reads without scripts.
export const LEGAL_PAGES = {
  '/hakkimizda': ['about', 'Hakkımızda'], '/gizlilik': ['privacy', 'Gizlilik Sözleşmesi'], '/teslimat-iade': ['teslimat-iade', 'Teslimat ve İade Şartları'],
  '/kvkk': ['kvkk', 'KVKK Aydınlatma Metni'], '/acik-riza': ['acik-riza', 'Ticari İleti ve Açık Rıza Metni'], '/cerez-politikasi': ['cerez-politikasi', 'Çerez Politikası'], '/kvkk-basvuru': ['kvkk-basvuru', 'KVKK Başvuru Formu'],
  '/mesafeli-satis': ['mesafeli-satis', 'Mesafeli Satış Sözleşmesi'], '/on-bilgilendirme': ['on-bilgilendirme', 'Ön Bilgilendirme Formu'], '/urun-ve-hizmetler': ['urun-ve-hizmetler', 'Ürün ve Hizmetler']
};
// The sections of the home document as pages of their own, for people and for search engines: [title, description].
export const SITE_PAGES = {
  '/events': ['Events: upcoming and past shows', 'Upcoming More Life nights in Istanbul, Bodrum and Çeşme, and the archive of the shows we have produced.'],
  '/tickets': ['Tickets and tables', 'Tickets and tables for the next More Life nights, sold directly on morelife.events.'],
  '/artists': ['Artists we have booked', 'DJs and live acts More Life has brought to Turkey, and how we handle an international booking from offer to stage.'],
  '/gallery': ['Gallery', 'Photos from More Life nights in Istanbul, Bodrum and Çeşme: the crowd, the stage and the artists.'],
  '/references': ['Venues, agencies and references', 'The venues we have produced shows with and the international agencies behind our artist bookings.'],
  '/about': ['About us', 'More Life is an independent event production and talent booking company, founded in Istanbul in 2023.'],
  '/book': ['Book an artist or a production', 'Artist booking, event production and brand activations. Send your city, dates, venue and direction, and we take it from there.'],
  '/partnerships': ['Partnerships', 'Brand partnerships, activations and shared productions within More Life events.'],
  '/community': ['Join the community', 'Be the first to hear about new shows and early tickets from More Life.'],
  '/guide': ['Questions and answers', 'What More Life does, where we produce shows, how artist booking works, and where to find tickets and tables.'],
  '/contact': ['Contact', 'Write to More Life about bookings, event production, partnerships or your ticket.'],
  '/shop': ['Shop', 'The first More Life collection is on its way.', 'noindex']
};
export function renderSection(home, path) {
  const [title, d, noindex] = SITE_PAGES[path], h = renderLegal(home, path, [path.slice(1), title])
    .replace(/(<meta (?:name="description"|property="og:description"|name="twitter:description") content=")[^"]*/g, (_, a) => a + esc(d));
  return noindex && !/<meta name="robots" content="noindex/.test(h) ? h.replace('</title>', '</title>\n<meta name="robots" content="noindex">') : h;
}
export function renderLegal(home, path, own) {
  const [view, title] = own || LEGAL_PAGES[path], url = SITE_URL() + path, t = title + ' — More Life';
  return home.replace(/<base [^>]*>/, '')
    .replace(/<title>[\s\S]*?<\/title>/, () => '<title>' + esc(t) + '</title>')
    .replace(/(<link rel="canonical" href=")[^"]*/, (_, a) => a + esc(url)).replace(/(<meta property="og:url" content=")[^"]*/, (_, a) => a + esc(url))
    .replace(/(<meta (?:property="og:title"|name="twitter:title") content=")[^"]*/g, (_, a) => a + esc(t))
    .replace(new RegExp('(<section class="view[^"]*)(" id="v-' + view + '")'), '$1 is-active$2');
}

/* ---------- event + invite ---------- */
// "Series: Name" titles put the name on its own line in the serif accent.
const titleHtml = (t) => { const k = t.indexOf(': '); return k > 0 && k < t.length - 2 ? esc(t.slice(0, k + 1)) + ' <span class="serif accent">' + esc(t.slice(k + 2)) + '</span>' : esc(t); };
// The invitation heading sets a name in two voices: the first line plain, the second in the italic serif. The break is
// the name's own ("Presents: Name", "Plus One, Minus Resolutions"), else the gap between words nearest its middle.
const titleTwo = (t) => {
  t = String(t || '').trim();
  let k = t.indexOf(': '), cut = k > 0 && k < t.length - 2 ? k + 1 : -1;
  if (cut < 0) { k = t.indexOf(', '); if (k > 0 && k < t.length - 2) cut = k + 1; }
  if (cut < 0) { let best = -1; for (let i = t.indexOf(' '); i > 0; i = t.indexOf(' ', i + 1)) if (best < 0 || Math.abs(i - t.length / 2) < Math.abs(best - t.length / 2)) best = i; cut = best; }
  return cut > 0 ? esc(t.slice(0, cut).trim()) + ' <span class="g-it">' + esc(t.slice(cut + 1).trim()) + '</span>' : esc(t);
};
const chip = (x) => '<span class="chip" style="cursor:default">' + esc(x) + '</span>';
// WhatsApp-style marks, so a text written for a broadcast reads the same on the page: *bold* and _italic_.
const marks = (h) => h.replace(/(^|[\s(])\*(\S(?:[^*\n]*\S)?)\*(?=$|[\s.,!?;:)])/gm, '$1<strong>$2</strong>').replace(/(^|[\s(])_(\S(?:[^_\n]*\S)?)_(?=$|[\s.,!?;:)])/gm, '$1<em>$2</em>');
// Venues whose own wordmark stands in for their name in the place-and-date block (files in site/img/logos).
const SPOT_LOGOS = { indochine: 'indochine.png' };
const para = (t) => marks(esc(t)).split(/\n{2,}/).map((p) => { p = p.trim(); const spot = /^<strong>[^<]*<\/strong>(\n<strong>[^<]*<\/strong>)*$/.test(p); if (spot) p = p.replace(/^<strong>([^<]*)<\/strong>/, (m, name) => { const f = SPOT_LOGOS[name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')]; return f ? '<img class="g-spot-logo" src="/img/logos/' + f + '" alt="' + name.charAt(0).toUpperCase() + name.slice(1).toLowerCase() + '">' : m; }); return '<p' + (/^<em>[^<]*<\/em>$/.test(p) ? ' class="g-kick"' : spot ? ' class="g-spot"' : '') + '>' + p.replace(/(<img[^>]*>)\n/, '$1').replace(/\n/g, '<br>') + '</p>'; }).join('');
// The event text: a short opening line of its own becomes the headline; a paragraph that is one _italic_ line closes it as the kicker; a paragraph of *bold* lines only is the place and the date.
const desc = (t) => { const ps = String(t).trim().split(/\n{2,}/), head = ps.length > 1 && ps[0].length <= 60 && !/\n/.test(ps[0].trim()) && !/[*_]/.test(ps[0]); return (head ? '<p class="g-lead">' + esc(ps[0].trim()) + '</p>' : '') + para((head ? ps.slice(1) : ps).join('\n\n')); };
const STATUS_NOTE = { cancelled: 'This event has been cancelled.', postponed: 'This event has been postponed. A new date will be announced.', rescheduled: 'This event has a new date.' };
// Country codes beside a phone number: the box shows the code, the list behind it names the country.
const CC = [['TR', '+90'], ['UK', '+44'], ['US/CA', '+1'], ['DE', '+49'], ['FR', '+33'], ['NL', '+31'], ['IT', '+39'], ['ES', '+34'], ['GR', '+30'], ['CH', '+41'], ['RU', '+7'], ['UAE', '+971'], ['IL', '+972'], ['SA', '+966'], ['AZ', '+994'], ['Other', '']];
const ccOptions = (sel) => CC.map(([c, v]) => '<option value="' + v + '"' + (v === sel ? ' selected' : '') + '>' + (v ? c + ' ' + v : c) + '</option>').join('');
// The mark on a pass stub: an entry pass (QR) is issued for this person once the request is confirmed.
const QR_GLYPH = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="6" height="6" rx="1"/><rect x="15" y="3" width="6" height="6" rx="1"/><rect x="3" y="15" width="6" height="6" rx="1"/><path d="M15 15h2.5v2.5H15zM19 19h2M19 15.5h2M15 20h2.5"/></svg>';

// mode: 'public' (/events/slug), 'invite' (/invite?t=…, private or public), 'preview' (admin only)
// selling: tickets are on sale on this page. Once an event is ticketed its pages have no RSVP form, an invitation link included: the place is the ticket.
export function renderEvent(e, set, { mode, token = '', ga = '', selling = false }) {
  e = noVenue(e); // the place is told after approval (entry pass), not on the page
  const seo = eventSeo(e, set), invite = mode === 'invite', state = selling ? 'off' : formState(e);
  if (invite || mode === 'preview') seo.noindex = true;
  if (invite) { seo.canonical = SITE_URL() + '/'; seo.title = (e.inviteTitle || e.title) + ' — Invitation | More Life'; seo.ogTitle = seo.title; seo.ogImage = ''; }
  const i = e.invite || {}, when = [dateEn(e.date) + (e.time ? ' · ' + e.time : ''), e.endDate && e.endDate !== e.date ? 'until ' + dateEn(e.endDate) + (e.endTime ? ' · ' + e.endTime : '') : (e.endTime ? 'until ' + e.endTime : '')].filter(Boolean).join(' ');
  const meta = [when + (when ? ' (Istanbul time)' : ''), [e.venue, e.city].filter(Boolean).join(', '), e.doors ? 'Doors ' + e.doors : '', e.ageLimit ? 'Age ' + e.ageLimit : ''].filter(Boolean);
  // The request form is a stack of passes: yours, then one per guest added. Each answer sits in a box with its label inside.
  const po = Math.max(0, parseInt(i.plusOnes, 10) || 0), pp = i.plusPass === true;
  const box = (id, label, type, ac, req) => '<label class="g-box" for="g-' + id + '"><span class="g-k">' + label + (req ? '' : ' <i>(optional)</i>') + '</span><input id="g-' + id + '" name="' + id + '" type="' + type + '" autocomplete="' + ac + '"' + (req ? ' required' : '') + '></label>';
  const tel = (req) => '<div class="g-box g-tel2"><label class="g-cc"><span class="g-k">Code</span><span class="g-ccv" aria-hidden="true">+90</span><select name="cc" aria-label="Country code">' + ccOptions('+90') + '</select></label><label class="g-num" for="g-phone"><span class="g-k">WhatsApp number' + (req ? '' : ' <i>(optional)</i>') + '</span><input id="g-phone" name="phone" type="tel" autocomplete="tel-national" inputmode="tel" placeholder="532 123 45 67"' + (req ? ' required' : '') + '></label></div>';
  // First and last name, date of birth and gender: every guest form asks for them (with e-mail and phone), since December 2026.
  const nm = (id, name, label, ac) => '<label class="g-box" for="g-' + id + '"><span class="g-k">' + label + '</span><input id="g-' + id + '" name="' + name + '" type="text" autocomplete="' + ac + '" autocapitalize="words" maxlength="60" required></label>';
  const o1 = (v, t) => '<option value="' + v + '">' + t + '</option>', yr = new Date().getFullYear();
  const dob = '<div class="g-box g-dob" role="group" aria-labelledby="g-dob-k"><span class="g-k" id="g-dob-k">Date of birth</span><div class="g-dob3">' +
    '<select id="g-dd" name="dobDay" aria-label="Day" autocomplete="bday-day" required>' + o1('', 'Day') + Array.from({ length: 31 }, (_, k) => o1(k + 1, k + 1)).join('') + '</select>' +
    '<select name="dobMonth" aria-label="Month" autocomplete="bday-month" required>' + o1('', 'Month') + ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map((m, k) => o1(k + 1, m)).join('') + '</select>' +
    '<select name="dobYear" aria-label="Year" autocomplete="bday-year" required>' + o1('', 'Year') + Array.from({ length: 91 }, (_, k) => o1(yr - 10 - k, yr - 10 - k)).join('') + '</select></div></div>';
  const gen = '<label class="g-box g-sel" for="g-g"><span class="g-k">Gender</span><select id="g-g" name="gender" required>' + o1('', 'Select') + o1('female', 'Female') + o1('male', 'Male') + o1('other', 'Other') + '</select></label>';
  // One link for everybody: the guest first says how they are coming, standing (the place request below) or at a table
  // (the table page of this event, which keeps the invitation key so the request is traced like a place request).
  const choice = state === 'open' && i.tableChoice !== false && e.eventStatus !== 'cancelled';
  const tableUrl = '/tables?e=' + encodeURIComponent(e.id) + (invite ? '&t=' + encodeURIComponent(token) : mode === 'public' ? '&s=' + encodeURIComponent(e.slug) : '');
  const GLYPH = { standing: '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="13" cy="17" r="4"/><circle cx="27" cy="12" r="4"/><circle cx="37" cy="24" r="4"/><circle cx="21" cy="28" r="4"/><circle cx="11" cy="36" r="3"/><circle cx="32" cy="37" r="3"/></svg>', table: '<svg viewBox="0 0 48 48" aria-hidden="true"><circle class="ring" cx="24" cy="24" r="19"/><circle cx="24" cy="24" r="11"/></svg>' };
  const opt = (way, href, title, text) => '<a class="g-opt" data-way="' + way + '" href="' + esc(href) + '">' + GLYPH[way] + '<b>' + title + '</b><small>' + text + '</small></a>';
  let form = '';
  if (state === 'open') {
    form = (choice ? '<div class="g-steps" id="g-steps" aria-hidden="true"><i class="on"></i><i></i></div><div class="g-way" id="g-way"><h2>How are you joining us?</h2><div class="g-ways">' + opt('standing', '#g-form', 'Standing', 'Guest list entry.') + opt('table', tableUrl, 'A table', 'For you and your group.') + '</div></div>' : '') +
      '<form class="g-form" id="g-form" novalidate>' + (choice ? '<button class="g-back" id="g-way-back" type="button" hidden>← Standing or a table</button>' : '') +
      '<div class="g-fh"><h2>' + (invite ? 'Request your place' : 'RSVP') + '</h2><p class="g-sub">' + (pp && po ? 'Every request is reviewed. Once you’re confirmed, each guest gets their own pass on WhatsApp.' : 'Every request is reviewed. Your entry pass arrives once you’re confirmed.') + '</p></div>' +
      (e.inviteText ? '<div class="g-itext">' + para(e.inviteText) + '</div>' : '') +
      '<div class="g-passes"><div class="g-pass"><div class="g-pass-top"><b>Your pass</b>' + QR_GLYPH + '</div><div class="g-pass-body">' + '<div class="g-two">' + nm('first', 'firstName', 'First name', 'given-name') + nm('last', 'lastName', 'Last name', 'family-name') + '</div>' + box('email', 'Email', 'email', 'email', 1) + tel(true) + dob + gen + '</div><div class="g-stub" aria-hidden="true">' + QR_GLYPH + '</div></div>' +
      // bringing people: one pass card per guest, added and removed by the guest (guest.js); the count goes as `plus`
      (po ? '<div class="g-crew" id="g-names"></div><button class="g-add" id="g-add" type="button"><span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10M8 3v10"/></svg>Add a guest</span><small id="g-left">' + (po === 1 ? 'One allowed' : 'Up to ' + po) + '</small></button><p class="g-full" id="g-full" hidden>' + (po === 1 ? 'This invitation allows one guest.' : 'This invitation allows up to ' + po + ' guests.') + '</p><input type="hidden" name="plus" value="0">' : '') + '</div>' +
      (i.askNote ? '<label class="g-box g-note" for="g-note"><span class="g-k">Note <i>(optional)</i></span><textarea id="g-note" name="note" rows="3"></textarea></label>' : '') +
      '<div style="position:absolute;left:-9999px" aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off"></label></div>' +
      // Two separate boxes (KVKK Board decision 2026/347): the required one says the privacy notice was read; advertising is optional.
      '<div class="g-checks"><label class="check" for="g-consent"><input id="g-consent" name="consent" type="checkbox" required><span>I have read the <a href="/kvkk" target="_blank" rel="noopener">privacy notice</a> (KVKK Aydınlatma Metni). My details are used to handle this request and, if I am confirmed, my entry.</span></label>' +
      '<label class="check" for="g-mk"><input id="g-mk" name="marketing" type="checkbox"><span>Optional: send me More Life event announcements and invitations by email and WhatsApp (<a href="/acik-riza" target="_blank" rel="noopener">consent text</a>). I can unsubscribe at any time.</span></label>' +
      (i.showGuests !== false ? '<label class="check" for="g-show"><input id="g-show" name="showName" type="checkbox"><span>Show my name on the guest list. Other confirmed guests see names; everyone else sees initials only.</span></label>' : '') +
      '</div><p class="g-msg" id="g-msg" role="alert"></p><button class="btn" type="submit">' + (pp ? 'Request my pass' : 'Send request') + '</button></form>';
  } else if (e.useRsvp && state !== 'off') form = '<div class="g-closed"><h2>' + (state === 'early' ? 'Not open yet' : 'Guest list closed') + '</h2><p>' + (state === 'early' ? 'Requests for this event are not open yet.' : 'Requests for this event are closed.') + '</p></div>';
  const shop = (mode !== 'preview' && e.eventStatus !== 'cancelled' ? '<section id="g-shop" class="g-panel" aria-label="Tickets" hidden></section>' : '');
  const tickets = e.useTickets && e.ticketUrl && e.eventStatus !== 'cancelled' ? '<a class="btn" id="g-tix" href="' + esc(e.ticketUrl) + '" target="_blank" rel="noopener">Get tickets ↗</a>' : '';
  const cfg = { d: e.date || '', e: e.id, t: invite ? token : '', slug: invite ? '' : e.slug, track: mode !== 'preview', ga, guests: i.showGuests !== false, plusPass: pp, plusOnes: po, cc: CC, age: ageLimitOf(e) };
  const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'], dp = (e.date || '').split('-').map(Number);
  const cal = e.date ? { mon: MON[dp[1] - 1], day: dp[2], long: new Date(Date.UTC(dp[0], dp[1] - 1, dp[2])).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) } : null;
  const hours = [e.time, e.endDate && e.endDate !== e.date ? 'until ' + dateEn(e.endDate) + (e.endTime ? ' ' + e.endTime : '') : (e.endTime ? 'until ' + e.endTime : '')].filter(Boolean).join(' ');
  const extra = [e.doors ? 'Doors ' + e.doors : '', e.ageLimit ? 'Age ' + e.ageLimit : '', e.dressCode ? 'Dress code: ' + e.dressCode : ''].filter(Boolean);
  const mapUrl = e.venue || e.city ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([e.venue, e.city].filter(Boolean).join(', ')) : '';
  const shownTitle = invite && e.inviteTitle ? e.inviteTitle : e.title, presents = /^more life presents/i.test(shownTitle), lineupStyle = e.lineupStyle || (e.lineupEqual ? 'stack' : '');
  return '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    headTags(seo, mode === 'public' ? ld(eventJsonLd(e, set)) + '\n' : '') +
    (invite ? '<meta name="referrer" content="no-referrer">\n' : '') +
    '<link rel="stylesheet" href="/css/fonts.css">\n<link rel="stylesheet" href="/css/site.css">\n<link rel="stylesheet" href="/css/guest.css">\n</head>\n<body>\n' + (e.imageId ? '<div class="g-bg" aria-hidden="true" style="background-image:url(/api/public/image/' + esc(e.imageId) + ')"></div>\n' : '') + '<div class="g-wrap">\n' +
    '<a class="g-logo" href="/"><img src="/img/logo.svg" alt="">more life</a>\n<main class="g-stage' + (e.imageId ? ' has-img' : '') + '" id="card">' +
    (e.imageId ? '<div class="g-poster"><img class="g-img" src="/api/public/image/' + esc(e.imageId) + '" alt="' + esc(e.imageAlt || '') + '"></div>' : '') +
    // The heading reads as an invitation: who presents, the name in two voices, a fine rule, the day, then hour and place.
    '<div class="g-body"><header class="g-head"><div class="g-top">' + (invite && e.visibility === 'private' ? '<span class="g-pill hot">Private invitation</span>' : presents ? '<span></span>' : '<span class="g-eye">More Life presents</span>') +
      '<span class="g-top-r"><span class="g-eye g-when" id="g-when" hidden></span>' + (mode === 'public' ? '<button class="g-share" id="g-share" type="button" aria-label="Share"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4M8 8l4-4 4 4M5 13v5a2 2 0 002 2h10a2 2 0 002-2v-5"/></svg><span>Share</span></button>' : '') + '</span></div>' +
    (invite && e.visibility === 'private' && !presents ? '<p class="g-eye g-by">More Life presents</p>' : '') +
    '<h1 class="g-title">' + titleTwo(shownTitle) + '</h1>' +
    (STATUS_NOTE[e.eventStatus] ? '<p class="g-msg bad" style="font-weight:600">' + STATUS_NOTE[e.eventStatus] + '</p>' : '') +
    (e.artist || e.support ? '<div class="g-lineup"><span>Line-up</span>' + (lineupStyle ? '<div class="g-acts' + (lineupStyle === 'side' ? ' side' : '') + '">' + [e.artist].concat(String(e.support || '').split(',')).map((n) => String(n || '').trim()).filter(Boolean).map((n) => '<b>' + esc(n) + '</b>').join('') + '</div>' : '<b>' + esc(e.artist || e.support) + '</b>' + (e.artist && e.support ? '<i>with ' + esc(e.support) + '</i>' : '')) + (e.listenUrl ? '<a class="g-go" style="align-self:flex-start;margin:8px 0 0" href="' + esc(e.listenUrl) + '" target="_blank" rel="noopener">Listen ↗</a>' : '') + '</div>' : '') +
    (e.date || e.venue || e.city ? '<i class="g-rule" aria-hidden="true"></i><div class="g-facts">' + (e.date ? '<b class="g-day">' + esc(new Date(Date.UTC(dp[0], dp[1] - 1, dp[2])).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' }) + ', ' + new Date(Date.UTC(dp[0], dp[1] - 1, dp[2])).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })) + '</b>' : '') +
      '<span class="g-where">' + [hours, e.venue, e.city].filter(Boolean).map(esc).join(' <i aria-hidden="true">·</i> ') + '</span>' +
      (e.venue || e.city ? '<a class="g-dir" href="' + esc(mapUrl) + '" target="_blank" rel="noopener">Directions</a>' : '') + '</div>' : '') + '</header>' +
    (extra.length ? '<div class="g-meta">' + extra.map(chip).join('') + '</div>' : '') +
    (choice ? '<div class="g-panel g-first">' + form + '</div>' : '') +
    (state === 'open' && !choice ? '<a class="btn g-rsvp" data-rsvp href="#g-form">' + (invite ? 'Request your place' : 'RSVP') + '<span aria-hidden="true">↓</span></a>' : selling ? shop + (i.tableChoice !== false && mode !== 'preview' && e.eventStatus !== 'cancelled' ? '<a class="btn quiet g-tbl" href="' + esc(tableUrl) + '">For table inquiries<span aria-hidden="true">→</span></a>' : '') : '') + // on sale: the tickets themselves sit here, not a button that scrolls to them
    (cfg.guests ? '<section id="g-guests" class="g-guests" aria-label="Guest list" hidden></section>' : '') +
    (e.description ? '<div class="g-desc" style="display:flex;flex-direction:column;gap:18px;color:var(--mute)">' + desc(e.description) + '</div>' : '') +
    tickets + (selling ? '' : shop) + (form && !choice ? '<div class="g-panel">' + form + '</div>' : '') + (mode === 'public' ? '<p><a class="link" href="/events">All events</a></p>' : '') + '</div></main>\n</div>\n' +
    (choice ? '<nav class="g-dock" id="g-cta" aria-label="How are you joining us?"><a data-way="standing" href="#g-form">Standing</a><a data-way="table" href="' + esc(tableUrl) + '">A table</a></nav>\n' : state === 'open' ? '<a class="btn g-cta" id="g-cta" data-rsvp href="#g-form">' + (invite ? 'Request your place' : 'RSVP') + '</a>\n' : '') +
    (mode === 'preview' ? banner('Taslak önizleme — yayında değil') : '') + I18N +
    '<script>window.ML=' + JSON.stringify(cfg).replace(/</g, '\\u003c') + ';</script>\n<script src="/js/guests.js" defer></script>\n<script src="/js/person.js" defer></script>\n<script src="/js/guest.js?v=4" defer></script>\n<script src="/js/shop.js?v=2" defer></script>\n' + (mode === 'public' ? gaTag() : '') + '</body>\n</html>';
}

// The shop on a page of its own (/tickets/slug), also used inside an iframe on other sites (?embed=1).
// look: { theme: 'dark' | 'light', accent: '#rrggbb' } — chosen per event in HQ.
export function renderShop(e, { token = '', embed = false, look = {} }) {
  e = noVenue(e);
  const light = look.theme === 'light', acc = /^#[0-9a-f]{6}$/i.test(look.accent || '') ? look.accent : '', when = [dateEn(e.date), e.time].filter(Boolean).join(' · '), where = [e.venue, e.city].filter(Boolean).join(', ');
  const cfg = { d: e.date || '', e: e.id, t: token, slug: token ? '' : e.slug, track: false, embed, alone: true };
  return '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta name="robots" content="noindex">\n' + (token ? '<meta name="referrer" content="no-referrer">\n' : '<link rel="canonical" href="' + esc(SITE_URL() + '/events/' + e.slug) + '">\n') +
    '<title>' + esc('Tickets — ' + e.title + ' | More Life') + '</title>\n<link rel="stylesheet" href="/css/fonts.css">\n<link rel="stylesheet" href="/css/site.css">\n<link rel="stylesheet" href="/css/guest.css">\n' +
    '<style>' + (acc ? ':root{--sh-acc:' + acc + '}' : '') + (embed ? 'html,body{background:transparent!important}.g-wrap{padding:0!important;min-height:0!important}.g-wrap::before{display:none}' : '') + '</style>\n</head>\n<body class="sh-page' + (light ? ' sh-light' : '') + (embed ? ' sh-embed' : '') + '">\n<div class="g-wrap">\n' +
    (embed ? '' : '<a class="g-logo" href="/"><img src="/img/logo.svg" alt="">more life</a>\n') + '<main class="g-card" style="width:100%;max-width:640px">' +
    (embed ? '' : '<div><h1 class="g-title" style="font-size:clamp(28px,6vw,40px)">' + titleHtml(e.title) + '</h1><p style="color:var(--mute);margin:8px 0 0">' + esc(when) + (where ? '<br>' + esc(where) : '') + '</p></div>') +
    '<section id="g-shop" aria-label="Tickets" hidden></section><p id="sh-none" style="color:var(--mute)" hidden>Tickets are not on sale for this event right now.</p>' + (embed || token ? '' : '<p><a class="link" href="/events/' + esc(e.slug) + '">Event details</a></p>') + '</main>\n</div>\n' + I18N +
    '<script>window.ML=' + JSON.stringify(cfg).replace(/</g, '\\u003c') + ';</script>\n<script src="/js/person.js" defer></script>\n<script src="/js/shop.js?v=2" defer></script>\n</body>\n</html>';
}

export const notFound = (title, text) => '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>' + esc(title) + ' — More Life</title><link rel="stylesheet" href="/css/fonts.css"><link rel="stylesheet" href="/css/site.css"><link rel="stylesheet" href="/css/guest.css"></head><body><div class="g-wrap"><a class="g-logo" href="/"><img src="/img/logo.svg" alt="">more life</a><main class="g-card"><h1 class="g-title">' + esc(title) + '</h1><p style="color:var(--mute)">' + esc(text) + '</p><a class="btn" href="/">Go to morelife.events</a></main></div>' + I18N + '</body></html>';

/* ---------- sitemap + robots ---------- */
export function sitemap(homeIndexable, events, set) {
  const urls = [];
  if (homeIndexable) { urls.push({ loc: SITE_URL() + '/' }, { loc: SITE_URL() + '/members-club' }); for (const p of Object.keys(SITE_PAGES).filter((x) => !SITE_PAGES[x][2]).concat(Object.keys(LEGAL_PAGES))) urls.push({ loc: SITE_URL() + p }); }
  for (const e of events) { const s = eventSeo(e, set); if (!s.noindex && s.canonical === s.url) urls.push({ loc: s.url, lastmod: str(e.publishedAt, 10) }); }
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls.map((u) => '<url><loc>' + esc(u.loc) + '</loc>' + (u.lastmod ? '<lastmod>' + u.lastmod + '</lastmod>' : '') + '</url>').join('\n') + '\n</urlset>\n';
}
export const robots = () => 'User-agent: *\nAllow: /\nDisallow: /hq\nDisallow: /api/\nDisallow: /invite\nDisallow: /pass\nDisallow: /order\nDisallow: /my-tickets\nDisallow: /pay\nDisallow: /promoter\nDisallow: /venue\nDisallow: /bottles\nDisallow: /offer\nDisallow: /door\n\nSitemap: ' + SITE_URL() + '/sitemap.xml\n';
