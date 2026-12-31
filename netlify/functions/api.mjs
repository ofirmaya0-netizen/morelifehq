// More Life HQ — one Netlify Function: public pages (home, event, invite, sitemap, robots), the guest API
// (/api/public/*), the gated HQ page (/hq) and the admin API (/api/hq/*). Every admin route passes the same session check.
import crypto from 'node:crypto';
import { store, all, pool, setDeployContext, storeName, flushDirty, allContacts } from './lib/store.mjs';
import { missingConfig, initSecret, checkLogin, verifyPassword, sessionCookie, clearCookie, sameOrigin, token, id, hash } from './lib/auth.mjs';
import { currentUser, ownerUser, ownerAccount, findMember, allowed, screens, scopedTo, inScope, scopeGate, ROLES, logAudit, describe, auditRoute, teamRoute, setupRoute, meRoute } from './lib/team.mjs';
import { secondStep, readTicket, checkTicket, ownerBreakGlass } from './lib/mfa.mjs';
import { loginOptions, loginFinish } from './lib/passkey.mjs';
import { bearer, keyUser, keysRoute } from './lib/apikeys.mjs';
import { bookingsRoute, bookingAlerts } from './lib/bookings.mjs';
import { backupsRoute } from './lib/backup.mjs';
import { pnlRoute } from './lib/pnl.mjs';
import { booksRoute, taxDue } from './lib/books.mjs';
import { hitSet, hitsWeek } from './lib/hits.mjs';
import { pastSalesRoute, pastOf, pastSummary } from './lib/pastsales.mjs';
import { cardStepPage } from './lib/paystep.mjs';
import { identityOf } from './lib/payments.mjs';
import { ticketsPublic, ticketsAdmin, testPayPage, eventSales, eventTickets, ticketGuest, findTicket, shopOf, emit, saleInfo, notifyAllWaiting, depositInfo, saleTypesIn, startSale } from './lib/tickets.mjs';
import { keyOpened } from './lib/treq.mjs';
import { json, fail, page, gated, now, str, int, emailOk, normEmail, normPhone, intlPhone, PHONE_HINT, body, ipOf, istToday, csv, isBot, slugify, noVenue } from './lib/util.mjs';
import { eventInput, snapshot, isDirty, live, isListed, formState, guestEvent, guestList, counts, guestsOf, DEFAULT_SEO_SETTINGS, eventSeo, RSVP_STATUS } from './lib/model.mjs';
import { renderHome, renderLegal, LEGAL_PAGES, SITE_PAGES, renderSection, renderEvent, renderShop, notFound, sitemap, robots } from './lib/render.mjs';
import { approve, offerNext, cancelByGuest, runSchedule } from './lib/guestflow.mjs';
import { reminderMail, offerMail, thanksMail } from './lib/email.mjs';
import { migrate } from './lib/migrations.mjs';
import { admin2 } from './lib/admin2.mjs';
import { inviteRoute, personalOf, markPersonal, personalOpen, shareToken, shareUrl } from './lib/invites.mjs';
import { guestEarn, guestOffer, normCode } from './lib/earn.mjs';
import { emailStatus, sendPass, sendTable, passMail, notifyEnquiry } from './lib/email.mjs';
import { waSend, waStatus, waSettings, lineOf, lineName, lineReady, tplFor, sendPassWa, sendTableWa, sendGuestNamesWa, guestNamesParams, guestNamesText, sendGuestsChangedWa, guestsChangedParams, guestsChangedText, passParams, invitePreview, passQrPng, deliveries, reasonTr, seedDeliveries, checkDeliveries, deliveryRun } from './lib/whatsapp.mjs';
import { waHook, inboxRoute, unreadThreads } from './lib/inbox.mjs';
import { guessGender } from './lib/names.mjs';
import { personIn, plusIn, fillCard, upsertContactFromRsvp } from './lib/person.mjs';
import { problems } from './lib/health.mjs';
import { APP_HTML, LOGIN_HTML, DOOR_HTML } from './lib/hq-html.mjs';
import { LEGACY_EVENTS } from './lib/legacy-events.mjs';
import { tableAsk } from './lib/tableask.mjs';
import { venuePublic, venueAdmin, inviteOk, venueOfInvite, pickState, expectedAt } from './lib/venue.mjs';
import { tableGuestsPublic, tableGuestsAdmin, tableQr, doorTable, doorTables, passTable } from './lib/tableguests.mjs';
import { bottlesPublic, bottlesAdmin } from './lib/bottles.mjs';
import { clubPublic, clubAdmin, clubDoor } from './lib/club.mjs';
import { appLinks } from './lib/clubapp.mjs';
import { formConsent, optoutRoute, NOTICE_VERSION } from './lib/kvkk.mjs';
import { invoicesAdmin, invoicePublic } from './lib/invoices.mjs';
import { afterRequest } from './lib/birdsync.mjs';
import { pushRoute, flushPush, pushRsvp, pushRsvpCancel, pushRsvpOffer, pushEnquiry, pushTeam } from './lib/push.mjs';

export const config = { path: ['/', '/hakkimizda', '/gizlilik', '/kvkk', '/acik-riza', '/cerez-politikasi', '/kvkk-basvuru', '/teslimat-iade', '/mesafeli-satis', '/on-bilgilendirme', '/urun-ve-hizmetler', '/events', '/gallery', '/artists', '/references', '/shop', '/about', '/contact', '/book', '/community', '/partnerships', '/guide', '/events/*', '/invite', '/sitemap.xml', '/robots.txt', '/.well-known/apple-app-site-association', '/door', '/pay/*', '/tickets', '/tickets/*', '/hq', '/hq/*', '/api/hq/*', '/api/public/*', '/api/door/*'] };

// Abuse limits count requests per network address without keeping the address: a record is named by a keyed hash that
// changes every day, so it cannot be turned back into an address or linked across days, and the scheduled run deletes
// the records of earlier days (sweepRate). The privacy notice (/kvkk) says exactly this.
const rateSalts = {};
export async function rateKey(s, key) {
  const n = storeName();
  if (!rateSalts[n]) { if (!(await s.get('config/rateSalt'))) await s.create('config/rateSalt', { k: crypto.randomBytes(32).toString('base64url'), at: now() }); rateSalts[n] = (await s.get('config/rateSalt')).k; }
  const day = istToday(); return 'rate/' + day + '/' + crypto.createHmac('sha256', rateSalts[n]).update(day + '|' + key).digest('base64url').slice(0, 32);
}
export async function limited(key, max, windowSec) {
  const s = await store(), k = await rateKey(s, key), t = Date.now();
  const r = (await s.get(k)) || { n: 0, t };
  if (t - r.t > windowSec * 1000) { r.n = 0; r.t = t; }
  r.n += 1; await s.set(k, r);
  return r.n > max;
}
// Read-only: has this key already reached its limit? (limited() above counts; this only looks.)
async function blocked(key, max, windowSec) { const s = await store(), r = await s.get(await rateKey(s, key)); return !!r && Date.now() - r.t <= windowSec * 1000 && r.n >= max; } // reads the record limited() writes (same daily keyed name)
export const seoSettings = async (s) => ({ ...DEFAULT_SEO_SETTINGS, ...((await s.get('settings/seo')) || {}) });
const rsvpsOf = (eventId) => all('rsvps/' + eventId + '/');
const inviteUrl = (e) => '/invite?t=' + e.inviteToken;

// A data subject's application under KVKK art. 11 (/kvkk-basvuru). The Communiqué on applications asks for name, ID number
// (for foreigners: nationality and passport number), address, contact details and the request; the answer is due within
// 30 days. It is tied to the CRM person with that e-mail if there is one, and never creates one.
const KVKK_REQ = { info: 'Verilerim işleniyor mu, nasıl?', copy: 'Verilerimin bir kopyası', fix: 'Düzeltme', erase: 'Silme / yok etme', optout: 'Ticari ileti iznini geri alma', object: 'İtiraz / diğer' };
async function kvkkApplication(s, b, q, url) {
  Object.assign(q, { phone: str(b.phone, 40), idNo: str(b.idNo, 60), address: str(b.address, 300), request: KVKK_REQ[b.request] ? b.request : '', message: str(b.message, 4000) });
  q.requestLabel = KVKK_REQ[q.request] || ''; q.dueAt = new Date(Date.now() + 30 * 864e5).toISOString();
  if (!q.name || !emailOk(q.email)) return fail(400, 'Lütfen adınızı ve geçerli bir e-posta adresi yazın.');
  if (!q.idNo) return fail(400, 'Lütfen T.C. kimlik numaranızı (yabancılar: uyruk ve pasaport numarası) yazın.');
  if (!q.address) return fail(400, 'Lütfen tebligat adresinizi yazın.');
  if (!q.request) return fail(400, 'Lütfen talebinizi seçin.');
  if (!q.message) return fail(400, 'Lütfen talebinizi kısaca açıklayın.');
  const hit = await s.get('contactEmail/' + hash(q.email)); if (hit) q.contactId = hit.id;
  await s.set('enquiries/' + q.id, q);
  q.notify = await notifyEnquiry(q, url.origin); if (q.notify.status !== 'off') await s.set('enquiries/' + q.id, q);
  pushEnquiry(q);
  return json({ ok: true, dueAt: q.dueAt });
}

/* ---------- public pages ---------- */
async function publicPage(req, url, parts) {
  const s = await store(), set = await seoSettings(s);
  // a draft preview is for people who can open the event in HQ; a member limited to some events previews only those, and not the home page
  const viewer = url.searchParams.get('preview') === '1' ? await currentUser(req, s) : null, previewer = !!viewer && screens(viewer.role, !!scopedTo(viewer)).includes('etkinlikler'), preview = previewer && !scopedTo(viewer);
  const noStore = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' }, cache = preview ? noStore : { 'cache-control': 'public, max-age=0, must-revalidate' };
  if (url.pathname === '/robots.txt') return new Response(robots(), { headers: { 'content-type': 'text/plain; charset=utf-8' } });
  if (url.pathname === '/sitemap.xml') {
    const home = await s.get('pages/home'), evs = (await all('events/')).filter(isListed).map(live);
    return new Response(sitemap(!(home && home.live && home.live.seo && home.live.seo.index === 'noindex'), evs, set), { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=300' } });
  }
  const sect = url.pathname.length > 1 && !url.searchParams.has('t') && SITE_PAGES[url.pathname.replace(/\/$/, '')] ? url.pathname.replace(/\/$/, '') : '';
  if (url.pathname === '/' || sect || LEGAL_PAGES[url.pathname]) {
    const rec = await s.get('pages/home'), c = (preview ? rec && rec.draft : rec && rec.live) || {};
    let featured = null;
    if (c.featuredEventId) { const fe = await s.get('events/' + c.featuredEventId); if (fe && isListed(fe)) featured = live(fe); }
    const home = renderHome(rec, set, featured, preview);
    return page(sect ? renderSection(home, sect) : LEGAL_PAGES[url.pathname] ? renderLegal(home, url.pathname) : home, 200, cache);
  }
  if (url.pathname === '/invite') {
    const it = str(url.searchParams.get('t'), 60), ref = await s.get('invites/' + it), e0 = ref && await s.get('events/' + ref.eventId), e = e0 && live(e0);
    // a confirmed ticket request's private link works even with the invitation link switched off: it was given to one person
    if (!e || !(await inviteOk(s, e0, it)) || (e.invite && e.invite.enabled === false && !ref.reqId)) return page(notFound('Invitation unavailable.', 'This invitation link is not active.'), 404, { 'x-robots-tag': 'noindex', 'cache-control': 'no-store' });
    if ((ref.contactId || ref.rsvpId) && !isBot(req.headers.get('user-agent'))) await personalOpen(s, e0, ref.contactId || 'r-' + ref.rsvpId); // how often a personal link was opened
    if (ref.reqId && !isBot(req.headers.get('user-agent'))) await keyOpened(s, e0.id, ref.reqId);
    return page(renderEvent(e, set, { mode: 'invite', token: it, selling: !!(await shopOf(s, e.id)).enabled }), 200, { 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer' });
  }
  if (parts[0] === 'tickets') { // the shop alone: /tickets/slug for public events, /tickets?t=invite-key for private ones; ?embed=1 inside an iframe
    const tk = str(url.searchParams.get('t'), 60), ref = parts[1] ? await s.get('slugs/' + slugify(parts[1])) : tk ? await s.get('invites/' + tk) : null, e0 = ref && await s.get('events/' + (ref.id || ref.eventId)), e = e0 && live(e0);
    if (!e || (parts[1] ? !isListed(e0) : !(await inviteOk(s, e0, tk)))) return page(notFound('Tickets not found.', 'This ticket page does not exist or is no longer published.'), 404, { 'x-robots-tag': 'noindex' });
    const embed = url.searchParams.get('embed') === '1';
    // the embedded page must be allowed inside other sites' frames; everything else it links to opens at the top level
    return page(renderShop(e, { token: parts[1] ? '' : tk, embed, look: (await shopOf(s, e.id)).look || {} }), 200, { 'cache-control': 'no-store', 'x-robots-tag': 'noindex', ...(parts[1] ? {} : { 'referrer-policy': 'no-referrer' }) });
  }
  if (parts[0] === 'events' && parts[1]) {
    const slug = slugify(parts[1]), ref = await s.get('slugs/' + slug), e0 = ref && await s.get('events/' + ref.id);
    if (e0 && previewer && inScope(viewer, e0.id)) return page(renderEvent(e0, set, { mode: 'preview' }), 200, noStore);
    const e = e0 && live(e0);
    if (e && e.slug === slug && e.visibility === 'public') return page(renderEvent(e, set, { mode: 'public', ga: process.env.GA4_MEASUREMENT_ID || '', selling: !!(await shopOf(s, e.id)).enabled }), 200, cache);
    const red = await s.get('redirects/' + slug);
    if (red) return new Response(null, { status: 301, headers: { location: '/events/' + red.to } });
    return page(notFound('Event not found.', 'This event page does not exist or is no longer published.'), 404, { 'x-robots-tag': 'noindex' });
  }
  return page(notFound('Page not found.', 'This page does not exist.'), 404, { 'x-robots-tag': 'noindex' });
}

/* ---------- guest API ---------- */
async function publicApi(req, ctx, parts, url) {
  const s = await store();
  if (parts[0] === 'club') return clubPublic(req, s, parts, url, { limited, ip: ipOf(req, ctx), again: (p, b) => { const u = new URL('/api/public/' + p, url.origin), h = new Headers(req.headers); h.set('content-type', 'application/json'); h.delete('content-length'); return publicApi(new Request(u, { method: 'POST', headers: h, body: JSON.stringify(b) }), ctx, p.split('/'), u); } }); // the members club: application, member page, payment
  if (parts[0] === 'wa-hook') return waHook(req, s, url); // Bird → HQ: incoming WhatsApp messages, signed
  if (parts[0] === 'events' && req.method === 'GET') {
    const evs = (await all('events/')).filter(isListed).map(live).filter((e) => url.searchParams.get('scope') === 'all' || !e.date || (e.endDate || e.date) >= istToday());
    const out = evs.sort((a, b) => (a.date || '').localeCompare(b.date || '')).map(guestEvent);
    if (url.searchParams.get('sale') === '1') { const raw = (await all('events/')).filter(isListed); for (const g of out) { const e0 = raw.find((x) => live(x).slug === g.slug); g.sale = e0 ? await saleInfo(s, e0).catch(() => null) : null; } } // listings that show prices ask for it
    return json({ events: out });
  }
  // Events a table can be asked for: every published event that has not passed, private ones included. Title and date only;
  // nothing here opens a private event's page.
  if (parts[0] === 'table-events' && req.method === 'GET') {
    const evs = (await all('events/')).filter((e) => e.status === 'published' && e.live && (!e.live.date || (e.live.endDate || e.live.date) >= istToday()));
    return json({ events: evs.map((e) => ({ id: e.id, title: e.live.title, date: e.live.date || '' })).sort((a, b) => (a.date || '9').localeCompare(b.date || '9')) }, 200, { 'cache-control': 'no-store' });
  }
  // The floor plan of one event for the table page: which tables can still be picked. Shapes and table ids only, no names.
  if (parts[0] === 'table-plan' && req.method === 'GET') {
    const e0 = await s.get('events/' + (str(url.searchParams.get('e'), 40).replace(/[^A-Za-z0-9_-]/g, '') || '-'));
    if (!e0 || e0.status !== 'published' || !e0.live || (e0.live.date && (e0.live.endDate || e0.live.date) < istToday())) return fail(404, 'Not found');
    const st = await pickState(s, e0);
    // the event's own name comes along, so a link made for one event never depends on the list of events to know which it is
    const ev = { id: e0.id, title: e0.live.title, date: e0.live.date || '' }, dp = await depositInfo(s, e0); if (dp && dp.amount > 0) ev.deposit = { amount: dp.amount, currency: dp.currency };
    // each table's own price, when HQ asks for the full amount online: only tables that are on this plan
    if (dp && dp.mode === 'full' && st) { const pr = {}; for (const sh of st.plan.shapes) if (sh.k === 'table' && dp.prices[sh.id] > 0) pr[sh.id] = dp.prices[sh.id]; if (Object.keys(pr).length) ev.tablePrices = { currency: dp.currency, prices: pr }; }
    return json(st ? { event: ev, plan: { name: st.plan.name, w: st.plan.w, h: st.plan.h, shapes: st.plan.shapes }, taken: [...st.taken], ...(st.lim.on ? { max: st.lim.seats } : {}) } : { event: ev, plan: null }, 200, { 'cache-control': 'no-store' });
  }
  if (parts[0] === 'image' && req.method === 'GET') {
    const key = str(parts[1], 60).replace(/[^A-Za-z0-9_-]/g, ''), img = key && await s.getBin('images/' + key);
    if (!img) return fail(404, 'Not found');
    return new Response(img.buf, { headers: { 'content-type': img.type, 'cache-control': 'public, max-age=31536000, immutable' } });
  }
  // The entry QR as a picture, for the WhatsApp pass message. Whoever holds the pass key already holds the pass.
  if (parts[0] === 'pass-qr' && req.method === 'GET') {
    const t = str(parts[1], 70).replace(/\.png$/, '').replace(/[^A-Za-z0-9_-]/g, ''), ref = t && await s.get('passes/' + t);
    const r = ref && (ref.ticketId ? await findTicket(s, ref.eventId, ref.ticketId) : await s.get('rsvps/' + ref.eventId + '/' + ref.rsvpId));
    if (!r || (ref.ticketId ? r.status !== 'valid' : r.status !== 'approved') || await limited('passqr/' + hash(ipOf(req, ctx)), 300, 3600)) return fail(404, 'Not found');
    return new Response(await passQrPng(url.origin, t), { headers: { 'content-type': 'image/png', 'cache-control': 'private, max-age=300', 'x-robots-tag': 'noindex', 'referrer-policy': 'no-referrer' } });
  }
  if (parts[0] === 'rsvp' && req.method === 'POST') {
    const b = await body(req);
    if (str(b.website)) return json({ ok: true, created: false }); // honeypot: pretend success
    if (await limited('rsvp/' + hash(ipOf(req, ctx)), 12, 3600)) return fail(429, 'Too many requests. Please try again later.');
    let e0 = null;
    if (b.t) { const ref = await s.get('invites/' + str(b.t, 60)); e0 = ref && await s.get('events/' + ref.eventId); if (e0 && !(await inviteOk(s, e0, str(b.t, 60)))) e0 = null; }
    else if (b.slug) { const ref = await s.get('slugs/' + slugify(b.slug)); e0 = ref && await s.get('events/' + ref.id); if (e0 && !isListed(e0)) e0 = null; }
    const e = e0 && live(e0);
    if (!e) return fail(404, 'This event is not available.');
    if ((await shopOf(s, e.id)).enabled) return fail(409, 'This event is ticketed. Please get your ticket on the event page.');
    const st = formState(e);
    if (st !== 'open') return fail(409, st === 'early' ? 'Requests for this event are not open yet.' : 'Requests for this event are closed.');
    const plusList = [];
    // first and last name, e-mail, phone (international form, so the entry pass can go out by WhatsApp), date of birth, gender;
    // someone under the event's age limit is told so and nothing is saved
    const iv = e.invite || {}, me = personIn(b, { ev: e });
    if (me.error) return fail(400, me.error);
    const r = { ...me.p, note: iv.askNote ? str(b.note, 600) : '', guests: 1 + int(b.plus, 0, iv.plusOnes || 0) };
    // bringing people: each one with first and last name, a phone number of their own and gender, or the request is not taken.
    // With passes of their own (plusPass) they become guests in their own right below; otherwise they stay on the host's request.
    if (r.guests > 1) {
      const pl = plusIn(b.guestPeople, r.guests - 1, { taken: [r.phone] });
      if (pl.error) return fail(400, pl.error);
      r.guestNames = pl.list.map((x) => x.name).join(', ');
      if (iv.plusPass === true) plusList.push(...pl.list); else r.plusPeople = pl.list;
    }
    // `consent` is the required box that says the privacy notice (/kvkk) was read; advertising has its own optional box (`marketing`).
    if (b.consent !== true) return fail(400, 'Please confirm that you have read the privacy notice.');
    const u = b.utm && typeof b.utm === 'object' ? b.utm : {}, utm = {};
    for (const k of ['source', 'medium', 'campaign', 'content']) if (u[k]) utm[k] = str(u[k], 80).toLowerCase();
    Object.assign(r, { id: id(), eventId: e.id, status: 'pending', createdAt: now(), decidedAt: '', passToken: '', checkedInAt: '', scanCount: 0, showName: b.showName === true, referredBy: '', utm, via: b.t ? 'invite' : 'event-page', notice: NOTICE_VERSION, marketing: b.marketing === true });
    // asked through the venue's own invitation link: marked, so HQ sees whose guest this is
    const byVenue = b.t ? venueOfInvite(e0, str(b.t, 60)) : ''; if (byVenue) { r.via = 'venue'; r.invitedBy = byVenue; }
    // asked through one person's own link: theirs, or passed on by them
    const owner = b.t && !byVenue ? await personalOf(s, e0, str(b.t, 60)) : null; if (owner) markPersonal(r, owner);

    // One request per e-mail per event: only the first writer of this key creates a guest.
    if (!(await s.create('rsvpEmail/' + e.id + '/' + hash(r.email), { id: r.id }))) return json({ ok: true, created: false });
    if (b.ref) { const rf = await s.get('refs/' + str(b.ref, 20).replace(/[^A-Za-z0-9_-]/g, '')); if (rf && rf.eventId === e.id) r.referredBy = rf.rsvpId; }
    // through a promoter's link (`?p=CODE`): the promoter's guest, counted at the door (Getir & kazan). A promoter's link wins over a friend's for who earns.
    if (b.p) { const pm = await s.get('tpromo/' + e.id + '/' + normCode(b.p)); if (pm && pm.active !== false) r.promoter = pm.code; }
    r.contactId = await upsertContactFromRsvp(s, r);
    // the people a host brings are in the CRM too, with what the host told about them
    for (const p of r.plusPeople || []) p.contactId = await upsertContactFromRsvp(s, { ...p, email: '', plusOfName: r.name });
    if (r.marketing) await formConsent(s, r.contactId, 'RSVP formu · ' + e.title, url.origin, r.phone);
    // their own link to pass on (a CRM person keeps the one they were sent), so the next ring is traced to them
    if (b.t && !byVenue) await shareToken(s, e0, r, owner && !owner.rsvp && r.personal ? str(b.t, 60) : '');
    // The people they bring are guests in their own right: one record each, tied to the host, decided together with the host.
    if (plusList.length) {
      r.guests = 1; r.plus = [];
      for (const p of plusList) {
        const c = { id: id(), eventId: e.id, name: p.name, email: '', phone: p.phone, gender: p.gender, note: '', guests: 1, status: 'pending', createdAt: r.createdAt, decidedAt: '', passToken: '', checkedInAt: '', scanCount: 0, showName: r.showName, referredBy: '', utm, via: r.via, plusOf: r.id, plusOfName: r.name };
        if (r.invitedBy) c.invitedBy = r.invitedBy;
        c.contactId = await upsertContactFromRsvp(s, c);
        await s.set('rsvps/' + e.id + '/' + c.id, c); r.plus.push(c.id);
      }
    }
    await s.set('rsvps/' + e.id + '/' + r.id, r);
    pushRsvp(e, r, plusList.length ? 1 + plusList.length : r.guests); // HQ's phones hear about it as the request ends
    const share = shareUrl(e0, r);
    return json({ ok: true, created: true, ref: hash(r.id).slice(0, 16), share, earn: share ? await guestOffer(s, e.id) : null });
  }
  if (parts[0] === 'enquiries' && req.method === 'POST') {
    const b = await body(req);
    if (str(b.website)) return json({ ok: true }); // honeypot
    if (await limited('enq/' + hash(ipOf(req, ctx)), 8, 3600)) return fail(429, 'Too many requests. Please try again in a few minutes.');
    const KIND = { contact: 'İletişim', community: 'Community kaydı', partner: 'Partnerlik', table: 'Masa talebi', kvkk: 'KVKK başvurusu' }, kind = KIND[b.kind] ? b.kind : 'contact';
    const q = { id: id(), kind, brief: !!b.brief, kindLabel: b.brief ? 'Proje brief’i' : KIND[kind], name: str(b.name, 120), email: normEmail(b.email), consent: b.consent === true, path: str(b.analyticsPath, 80), status: 'new', note: '', notice: NOTICE_VERSION, createdAt: now(), updatedAt: now() };
    if (kind === 'kvkk') return kvkkApplication(s, b, q, url);
    for (const f of ['company', 'topic', 'service', 'city', 'preferredDates', 'venue', 'capacity', 'budget', 'artist']) q[f] = str(b[f], 200);
    q.message = str(b.message, 4000);
    // the link-in-bio page (/links) may also pass a phone and an Instagram handle
    // The table page (/tables): how many people, which area, for which event. A phone number is how the table gets confirmed.
    const table = kind === 'table';
    if (table) {
      q.phone = str(b.phone, 40); q.party = int(b.party, 0, 200, 0); q.area = ['backstage', 'standard', 'either'].includes(b.area) ? b.area : 'either';
      const ref = b.eventSlug ? await s.get('slugs/' + slugify(b.eventSlug)) : null, te = await s.get('events/' + (ref ? ref.id : str(b.eventId, 40).replace(/[^A-Za-z0-9_-]/g, '') || '-'));
      q.eventId = te && te.status === 'published' && te.live ? te.id : ''; q.eventTitle = q.eventId ? te.live.title : '';
    }
    // Asked from an invitation ("Standing or a table"): the request belongs to that invitation's event and is traced like a place request.
    let inv = null;
    if (table && b.t) {
      const tk = str(b.t, 60), rf = await s.get('invites/' + tk), ie = rf && await s.get('events/' + rf.eventId);
      if (ie && ie.status === 'published' && ie.live && (ie.invite || {}).enabled !== false && await inviteOk(s, ie, tk)) { inv = { e0: ie, tk }; q.eventId = ie.id; q.eventTitle = ie.live.title; q.via = 'invite'; }
    }
    const bio = q.path === '/links';
    if (bio) { q.phone = str(b.phone, 40); q.instagram = str(b.instagram, 60).replace(/^@+/, ''); }
    const tags = [kind === 'community' ? 'community' : table ? 'masa-talebi' : 'site-talebi'].concat(bio ? ['instagram-bio'] : []);
    // A guest's form (community, a table, the link page) asks for the whole person, like every guest form; the age limit of
    // the table's event applies. Business enquiries (contact, partnership) keep name and e-mail.
    const guestForm = kind === 'community' || table || bio;
    if (guestForm) {
      const qe = q.eventId ? await s.get('events/' + q.eventId) : null, me = personIn(b, { ev: qe ? live(qe) || qe : null });
      if (me.error) return fail(400, me.error);
      Object.assign(q, me.p);
    }
    if (!q.name || !emailOk(q.email)) return fail(400, 'Please enter your name and a valid email.');
    if (kind === 'community' && !q.consent) return fail(400, 'Please tick the consent box to join the list.');
    if (table && q.party < 1) return fail(400, 'Please tell us how many guests.');
    if (kind !== 'community' && !table && !q.message) return fail(400, 'Please write a message.');
    if (inv) { // the venue's own link, one person's own link (theirs, or passed on by them), or the shared link
      const byVenue = venueOfInvite(inv.e0, inv.tk), owner = byVenue ? null : await personalOf(s, inv.e0, inv.tk);
      if (byVenue) { q.via = 'venue'; q.invitedBy = byVenue; } else if (owner) markPersonal(q, owner);
    }
    // A table picked on the event's floor plan: it must be a free table of that plan, and one person holds one table per event.
    const pickId = table && q.eventId ? str(b.tableId, 60) : '';
    if (pickId) {
      const st = await pickState(s, await s.get('events/' + q.eventId)), tbl = st && st.plan.shapes.find((x) => x.k === 'table' && x.id === pickId);
      if (!tbl) return fail(400, 'Please choose a table on the plan.');
      if (st.holds.some((h) => h.email === q.email)) return fail(409, 'You already have a table on hold for this event. We will be in touch to confirm it.');
      // a payment left half way before tables were approved first: the person's own unpaid hold makes way
      for (const p of (st.pend || []).filter((x) => x.q.email === q.email)) { await s.del('enqPending/' + p.q.id); if (!st.holds.some((h) => h.pick === p.q.pick) && !(st.pend || []).some((x) => x !== p && x.q.pick === p.q.pick)) st.taken.delete(p.q.pick); }
      if (st.taken.has(pickId)) return fail(409, 'That table has just been taken. Please choose another one.', { taken: true });
      if (st.lim.seats[tbl.id] && q.party > st.lim.seats[tbl.id]) return fail(400, tbl.label + ' is for up to ' + st.lim.seats[tbl.id] + ' guests. Please choose a bigger table or fewer guests.', { max: st.lim.seats[tbl.id] });
      q.pick = tbl.id; q.pickLabel = tbl.label;
    }
    // one CRM person per e-mail; the form adds what the person said about themselves (birth date, gender, a missing phone)
    // and never overwrites the rest of what HQ knows about them
    const hit = await s.get('contactEmail/' + hash(q.email));
    if (hit) { q.contactId = hit.id; const c = await s.get('contacts/' + hit.id); const add = c ? tags.filter((t) => !(c.tags || []).includes(t)) : []; if (add.length) { c.tags = (c.tags || []).concat(add); c.updatedAt = now(); await s.set('contacts/' + c.id, c); } if (guestForm) await fillCard(s, hit.id, q); }
    else {
      const c = { id: id(), name: q.name, email: q.email, phone: guestForm ? q.phone : '', instagram: bio ? q.instagram : '', company: q.company, tags, source: bio ? 'Link sayfası (Instagram bio)' : 'Site formu: ' + q.kindLabel, notes: '', gender: q.gender || guessGender(q.name), ...(q.birthDate ? { birthDate: q.birthDate } : {}), createdAt: now(), updatedAt: now() };
      await s.set('contacts/' + c.id, c); await s.set('contactEmail/' + hash(c.email), { id: c.id }); q.contactId = c.id;
      if (normPhone(c.phone).length >= 7 && !(await s.get('contactPhone/' + hash(normPhone(c.phone))))) await s.set('contactPhone/' + hash(normPhone(c.phone)), { id: c.id });
    }
    // The community list is advertising by nature, so joining it is the permission; a table request has an optional box for it.
    if (kind === 'community' || (table && b.marketing === true)) { q.marketing = true; await formConsent(s, q.contactId, kind === 'community' ? (bio ? 'Link sayfası (Instagram bio)' : 'Community kaydı') : 'Masa talebi formu' + (q.eventTitle ? ' · ' + q.eventTitle : ''), url.origin, bio || table ? q.phone : ''); }
    // Nothing is paid here, whatever the event charges for its tables: HQ approves first, then the guest gets a payment link (tableoffer.mjs).
    await s.set('enquiries/' + q.id, q);
    // two people picking the same table at the same moment: the first one keeps it
    if (q.pick && (await all('enquiries/')).some((o) => o.id !== q.id && o.kind === 'table' && o.eventId === q.eventId && o.pick === q.pick && !o.table && o.status !== 'done' && (o.createdAt < q.createdAt || (o.createdAt === q.createdAt && o.id < q.id)))) { await s.del('enquiries/' + q.id); return fail(409, 'That table has just been taken. Please choose another one.', { taken: true }); }
    q.notify = await notifyEnquiry(q, url.origin); if (q.notify.status !== 'off') await s.set('enquiries/' + q.id, q);
    pushEnquiry(q);
    return json({ ok: true });
  }
  if (parts[0] === 'guests' && req.method === 'GET') {
    const e0 = await s.get('events/' + str(url.searchParams.get('e'), 40).replace(/[^A-Za-z0-9_-]/g, '')), e = e0 && live(e0);
    if (!e) return fail(404, 'Not found');
    const pref = url.searchParams.get('p') ? await s.get('passes/' + str(url.searchParams.get('p'), 60)) : null;
    const pr = pref && pref.eventId === e.id ? await s.get('rsvps/' + e.id + '/' + pref.rsvpId) : null, holder = !!pr && pr.status === 'approved';
    // a private event's list opens only with its invite key or an entry pass
    if (e.visibility !== 'public' && !holder && !(await inviteOk(s, e0, str(url.searchParams.get('t'), 60)))) return fail(404, 'Not found');
    if ((e.invite || {}).showGuests === false) return json({ enabled: false }, 200, { 'cache-control': 'no-store' });
    return json({ enabled: true, ...guestList(await rsvpsOf(e.id), holder) }, 200, { 'cache-control': 'no-store' });
  }
  // The venue's own page: who is coming and who has a table, for the events at that venue only.
  if (parts[0] === 'venue') return venuePublic(req, s, url, () => limited('venue/' + hash(ipOf(req, ctx)), 900, 3600));
  // Who sits at a table: the holder's page and the one its QR opens (lib/tableguests.mjs), and that QR as a picture.
  if (parts[0] === 'table-guests') return tableGuestsPublic(req, s, url, { limited, ip: ipOf(req, ctx), origin: url.origin });
  if (parts[0] === 'table-qr' && req.method === 'GET') {
    const t = str(parts[1], 70).replace(/\.png$/, '').replace(/[^A-Za-z0-9_-]/g, ''), png = t && !(await limited('tableqr/' + hash(ipOf(req, ctx)), 300, 3600)) ? await tableQr(s, t, url.origin) : null;
    return png ? new Response(png, { headers: { 'content-type': 'image/png', 'cache-control': 'private, max-age=300', 'x-robots-tag': 'noindex', 'referrer-policy': 'no-referrer' } }) : fail(404, 'Not found');
  }
  // A table's own link to choose its bottles ahead of the night (lib/bottles.mjs).
  if (parts[0] === 'bottles') return bottlesPublic(req, s, url, () => limited('bottles/' + hash(ipOf(req, ctx)), 400, 3600));
  if (parts[0] === 'invoice' && req.method === 'GET') { if (await limited('invoice/' + hash(ipOf(req, ctx)), 60, 3600)) return fail(429, 'Too many attempts. Please try again later.'); return invoicePublic(url, s); } // the buyer's invoice PDF, by the order's private key
  if (['shop', 'checkout', 'treq', 'pay', 'order', 'ticket', 'waitlist', 'resale', 'promoter', 'mytickets', 'legal', 'split', 'table-offer'].includes(parts[0])) return ticketsPublic(req, ctx, parts, url, s, { limited, ip: ipOf(req, ctx) });
  if (parts[0] === 'pass' && req.method === 'GET') {
    const ref = await s.get('passes/' + str(url.searchParams.get('t'), 60));
    if (ref && ref.ticketId) { // a bought ticket opens in the same pass page as an approved guest
      const tk = await findTicket(s, ref.eventId, ref.ticketId), ev = tk && await s.get('events/' + tk.eventId);
      if (!tk || !ev || tk.status !== 'valid') return fail(404, 'This ticket is not valid.');
      return json({ eventId: ev.id, pass: { name: tk.name, guests: 1, checkedIn: !!tk.checkedInAt, canCancel: false, friendUrl: '', type: tk.typeName, order: tk.orderNo }, event: guestEvent(live(ev) || ev) });
    }
    const r = ref && await s.get('rsvps/' + ref.eventId + '/' + ref.rsvpId), e = r && await s.get('events/' + r.eventId);
    if (!r || !e || r.status !== 'approved') return fail(404, 'This pass is not valid.');
    const le = live(e) || e, iv = e.invite || {}, open = !r.checkedInAt && (!e.date || Date.now() < Date.parse(e.date + 'T23:59:00+03:00'));
    // the friend link is offered for public events only: a private event's invite key stays with the host
    // `earn`: what the guest's own link brought, when the event pays guests for the friends who come (Getir & kazan)
    return json({ eventId: e.id, pass: { name: r.name, guests: r.guests, checkedIn: !!r.checkedInAt, canCancel: open && iv.selfCancel !== false, friendUrl: open && iv.referrals !== false && isListed(e) && r.refCode ? '/events/' + le.slug + '?ref=' + r.refCode : open ? shareUrl(e, r) : '', earn: iv.referrals !== false ? await guestEarn(s, e, r) : null, table: r.tbl ? await passTable(s, e, r) : null }, event: guestEvent(le) });
  }
  if (parts[0] === 'pass' && req.method === 'POST') { // the guest gives the place back
    const b = await body(req), ref = await s.get('passes/' + str(b.t, 60));
    if (ref && ref.ticketId) return fail(403, 'Tickets are refunded by More Life, not from this page.');
    const r = ref && await s.get('rsvps/' + ref.eventId + '/' + ref.rsvpId), e = r && await s.get('events/' + r.eventId);
    if (!r || !e || r.status !== 'approved' || b.action !== 'cancel') return fail(404, 'This pass is not valid.');
    if (r.checkedInAt) return fail(409, 'This pass has already been used.');
    if ((e.invite || {}).selfCancel === false) return fail(403, 'Please contact More Life to cancel.');
    await cancelByGuest(s, e, r, url.origin); pushRsvpCancel(e, r);
    return json({ ok: true });
  }
  if (parts[0] === 'offer') { // a waitlisted guest takes a freed place
    const t = str(req.method === 'GET' ? url.searchParams.get('t') : (await body(req)).t, 60), ref = t && await s.get('offers/' + t);
    const r = ref && await s.get('rsvps/' + ref.eventId + '/' + ref.rsvpId), e = r && await s.get('events/' + r.eventId);
    if (!r || !e || !r.offer || r.offer.token !== t || r.status !== 'waitlist') return fail(404, 'This offer is no longer available.');
    if (r.offer.expired || Date.parse(r.offer.expiresAt) < Date.now()) return fail(410, 'This offer has expired. The place went to the next person on the waitlist.');
    if (req.method === 'GET') return json({ name: r.name.split(' ')[0], expiresAt: r.offer.expiresAt, event: guestEvent(noVenue(live(e) || e)) });
    if (req.method !== 'POST' || !(await s.create('offerTaken/' + t, { at: now() }))) return fail(409, 'This offer has already been used.');
    await approve(s, e, r, url.origin); await s.del('offers/' + t); pushRsvpOffer(e, r);
    return json({ ok: true, pass: '/pass?t=' + r.passToken });
  }
  if (parts[0] === 'optout' && (req.method === 'GET' || req.method === 'POST')) return optoutRoute(req, s, url);
  if (parts[0] === 'hit' && req.method === 'POST') {
    const b = await body(req), kind = b.k === 'ticket' ? 'ticket' : 'view', eid = str(b.e, 40).replace(/[^A-Za-z0-9_-]/g, '');
    if (isBot(req.headers.get('user-agent')) || !eid || await limited('hit/' + hash(ipOf(req, ctx)), 120, 3600)) return json({ ok: true });
    const e = await s.get('events/' + eid); if (!e || e.status !== 'published') return json({ ok: true });
    const u = b.utm && typeof b.utm === 'object' ? b.utm : {};
    await hitSet(s, eid, kind, { s: str(u.source, 80).toLowerCase(), m: str(u.medium, 80).toLowerCase(), c: str(u.campaign, 80).toLowerCase() });
    return json({ ok: true });
  }
  // Link-in-bio page counter: one record per page view or link press. Holds no personal data.
  if (parts[0] === 'linkhit' && req.method === 'POST') {
    const b = await body(req), label = b.k === 'view' ? 'view' : str(b.l, 30).toLowerCase().replace(/[^a-z0-9-]/g, '');
    if (isBot(req.headers.get('user-agent')) || !label || (b.k !== 'view' && label === 'view') || await limited('linkhit/' + hash(ipOf(req, ctx)), 120, 3600)) return json({ ok: true });
    await s.set('linkhits/' + istToday() + '/' + label + '/' + id(), { at: now() });
    return json({ ok: true });
  }
  return fail(404, 'Not found');
}

/* ---------- check-in (used by HQ and by the door link) ---------- */
// The check-in record is created atomically: of two devices scanning the same pass, exactly one gets true.
// Whoever walks through the door is tagged in the CRM, so the regulars are visible later.
async function markAttended(s, r) { const c = r.contactId && await s.get('contacts/' + r.contactId); if (c && !(c.tags || []).includes('katıldı')) { c.tags = (c.tags || []).concat('katıldı'); c.updatedAt = now(); await s.set('contacts/' + c.id, c); } }
async function checkIn(s, r, undo, by, when) { const res = await checkInRaw(s, r, undo, by, when); if (res && ['ok', 'duplicate', 'undone'].includes(res.result) && r.email && !r.addon) { const { memberOf, noteNight } = await import('./lib/loyalty.mjs'); if (res.result !== 'duplicate') await noteNight(s, r.email, r.eventId, r.checkedInAt, res.result === 'undone').catch(() => {}); const mem = res.result === 'undone' ? null : await memberOf(s, r.email).catch(() => null); if (mem && mem.level) res.member = { name: mem.name, nights: mem.nights, priority: mem.priority }; } return res; }
async function checkInRaw(s, r, undo, by, when) {
  // r is an RSVP or a bought ticket (r.ticket set); both get one atomic check-in record
  const key = 'checkins/' + r.eventId + '/' + (r.ticket ? 'tk-' : '') + r.id, save = () => s.set((r.ticket ? 'tickets/' : 'rsvps/') + r.eventId + '/' + r.id, r), out = (o) => (r.ticket ? { ...o, rsvp: { ...ticketGuest(r), email: r.email } } : o);
  if (undo) { await s.del(key); r.checkedInAt = ''; r.checkedInBy = ''; r.scanCount = 0; await save(); return out({ result: 'undone', rsvp: r }); }
  // a device that was offline reports the time it let the guest in; accepted when it lies in the last 24 hours
  const ms = Date.parse(when || ''), at = ms && ms <= Date.now() && Date.now() - ms < 864e5 ? new Date(ms).toISOString() : now(), first = await s.create(key, { at, by: by || '' });
  if (first) { r.checkedInAt = at; r.checkedInBy = by || ''; r.scanCount = 1; await save(); if (!r.ticket) await markAttended(s, r); else await emit(s, 'ticket.checked_in', { ticket: { id: r.id, type: r.typeName, name: r.name, orderNo: r.orderNo, eventId: r.eventId, at } }); return out({ result: 'ok', message: 'Giriş onaylandı.', rsvp: r }); }
  const prev = await s.get(key); r.checkedInAt = (prev && prev.at) || r.checkedInAt || at; r.scanCount = (r.scanCount || 1) + 1; await save();
  return out({ result: 'duplicate', message: 'Bu kart daha önce kullanıldı.', rsvp: r });
}
async function findPass(s, b, eventId) {
  let r = null;
  if (b.token) { const ref = await s.get('passes/' + str(b.token, 60)); if (ref && ref.club) return clubDoor(s, ref, eventId, !!b.undo); r = ref && (ref.ticketId ? await findTicket(s, ref.eventId, ref.ticketId) : await s.get('rsvps/' + ref.eventId + '/' + ref.rsvpId)); if (r && ref.ticketId) r.ticket = r.typeName; }
  else if (eventId && /^tk-/.test(b.rsvpId || '')) { r = await findTicket(s, eventId, str(b.rsvpId, 44).slice(3)); if (r) r.ticket = r.typeName; }
  else if (eventId && b.rsvpId) r = await s.get('rsvps/' + eventId + '/' + str(b.rsvpId, 40));
  if (!r && b.token) { const t = await doorTable(s, b.token, eventId); if (t) return { out: t }; } // the QR of a table, not of a person
  if (!r) return { out: { result: 'invalid', message: 'Geçersiz kart.' } };
  if (eventId && r.eventId !== eventId) { const other = await s.get('events/' + r.eventId); return { out: { result: 'wrong-event', message: 'Bu kart başka bir etkinliğe ait' + (other ? ': ' + other.title : '') + '.' } }; }
  if (r.ticket ? r.status !== 'valid' : r.status !== 'approved') return { out: { result: 'not-approved', message: r.ticket ? 'Bu bilet iptal edilmiş ya da iade edilmiş.' : 'Bu başvuru onaylı değil.' }, r: r.ticket ? { ...ticketGuest(r) } : r };
  return { r };
}

/* ---------- door link: check-in for one event, without an HQ account ---------- */
// A door key opens only the check-in list of its own event: names and party size, no e-mail, phone or notes.
// `h` is a one-way mark of the QR key: a door device that lost its connection can match a scanned code against its list without ever holding the keys
const doorGuest = (r) => (r.ticket ? { id: /^tk-/.test(r.id) ? r.id : 'tk-' + r.id, name: r.name, guests: r.addon ? 0 : 1, checkedInAt: r.checkedInAt, scanCount: r.scanCount, eventId: r.eventId, ticket: r.ticket, h: r.h || (r.token ? hash(r.token).slice(0, 20) : ''), ...(r.due ? { due: r.due, currency: r.currency } : {}), ...(r.addon ? { addon: true } : {}) } : { id: r.id, name: r.name, guests: r.guests, checkedInAt: r.checkedInAt, scanCount: r.scanCount, eventId: r.eventId, h: r.passToken ? hash(r.passToken).slice(0, 20) : '', ...(r.tbl ? { tk: r.tbl.key } : {}) });
const doorValid = (e) => e && e.status === 'published' && e.door && e.door.token && (!e.date || istToday() <= new Date(Date.parse(e.endDate || e.date) + 2 * 864e5).toISOString().slice(0, 10));
async function doorApi(req, ctx, parts, url) {
  const s = await store(), key = str(req.headers.get('x-door') || '', 60), ref = key && await s.get('doors/' + key), e = ref && await s.get('events/' + ref.eventId);
  if (await limited('door/' + hash(ipOf(req, ctx)), 3000, 3600)) return fail(429, 'Çok fazla istek.');
  if (!doorValid(e) || e.door.token !== key) return fail(401, 'Bu kapı linki geçerli değil.');
  if (parts[0] === 'list' && req.method === 'GET') return json({ event: { id: e.id, title: e.title, date: e.date, venue: e.venue }, tables: await doorTables(s, e), guests: (await all('rsvps/' + e.id + '/')).filter((r) => r.status === 'approved').map(doorGuest).concat((await eventTickets(e.id)).map(ticketGuest)) });
  if (parts[0] === 'checkin' && req.method === 'POST') {
    const b = await body(req), f = await findPass(s, b, e.id);
    if (f.out) return json(f.r ? { ...f.out, rsvp: doorGuest(f.r) } : f.out);
    const o = await checkIn(s, f.r, !!b.undo, 'Kapı linki', b.at); return json({ ...o, ...(f.note ? { note: f.note } : {}), rsvp: doorGuest(o.rsvp) });
  }
  return fail(404, 'Bulunamadı.');
}

/* ---------- admin API: events, RSVP, check-in ---------- */
// What a capacity check says when tables or tickets are part of the number: where it comes from.
const crowdText = (c) => (c.tablePeople || c.tickets ? ' Şu an ' + [c.list + ' guestlist', c.tablePeople ? c.tablePeople + ' masa misafiri' : '', c.tickets ? c.tickets + ' bilet' : ''].filter(Boolean).join(' + ') + ' = ' + c.expected + ' kişi.' : '');
const adminEvent = (e, rs) => ({ ...e, doorUrl: e.door && e.door.token ? '/door?k=' + e.door.token : '', counts: counts(rs), dirty: isDirty(e), formState: formState(e), inviteUrl: inviteUrl(e), publicUrl: '/events/' + (e.live ? e.live.slug : e.slug), listed: isListed(e) });
async function uniqueSlug(s, slug, eventId) {
  let cand = slug, n = 1;
  for (;;) { const hit = await s.get('slugs/' + cand); if (!hit || hit.id === eventId) return cand; n += 1; cand = slug.slice(0, 74) + '-' + n; }
}
async function saveSlug(s, e, prevSlug) {
  e.slug = await uniqueSlug(s, e.slug, e.id);
  await s.set('slugs/' + e.slug, { id: e.id });
  if (prevSlug && prevSlug !== e.slug && !(e.live && e.live.slug === prevSlug)) await s.del('slugs/' + prevSlug);
}
// What publishing would change on the public site (shown before the admin confirms).
function routeChanges(e) {
  const out = [];
  if (!e.live) out.push({ type: 'new', url: e.visibility === 'public' ? '/events/' + e.slug : inviteUrl(e) + ' (özel davet, listelenmez)' });
  else if (e.live.slug !== e.slug) out.push({ type: 'moved', from: '/events/' + e.live.slug, to: '/events/' + e.slug });
  return out;
}
async function publish(s, e, redirect) {
  const old = e.live && e.live.slug;
  if (old && old !== e.slug) {
    await s.del('slugs/' + old);
    if (redirect) {
      await s.set('redirects/' + old, { to: e.slug, at: now() });
      for (const k of await s.list('redirects/')) { const r = await s.get(k); if (r && r.to === old) await s.set(k, { to: e.slug, at: now() }); } // no chains
    }
  }
  await s.del('redirects/' + e.slug); // a live page never redirects away from itself (no loops)
  e.live = snapshot(e); e.status = 'published'; e.publishedAt = now(); e.updatedAt = now();
  await s.set('slugs/' + e.slug, { id: e.id }); await s.set('events/' + e.id, e);
}

async function adminApi(req, ctx, parts, url) {
  const s = await store(), m = req.method;
  // Sign-in is two steps. 1) e-mail + password: answers with a short-lived ticket, signs nothing in. 2) login/code: the
  // 6-digit code of the authenticator app (set up here the first time) or a one-time recovery code; only then the cookie.
  if (parts[0] === 'login' && parts[1] === 'code' && m === 'POST') {
    if (!sameOrigin(req)) return fail(403, 'İstek reddedildi.');
    if (await limited('mfa/' + hash(ipOf(req, ctx)), 30, 900)) return fail(429, 'Çok fazla deneme. 15 dakika sonra tekrar deneyin.');
    const b = await body(req), tk = await readTicket(s, b.ticket, ['code', 'setup']);
    if (!tk) return fail(401, 'Doğrulama süresi doldu. Yeniden giriş yapın.', { restart: true });
    const who = tk.x.uid === 'owner' ? await ownerAccount(s) : await s.get('users/' + tk.x.uid);
    if (!who || (who.id !== 'owner' && (!who.active || !who.pass))) { await s.del(tk.key); return fail(401, 'Bu hesapla giriş yapılamıyor.', { restart: true }); }
    const r = await checkTicket(s, tk, b.code), actor = { id: who.id, name: who.name, email: who.email, role: who.role };
    if (r.locked) await logAudit(s, actor, 'Doğrulama kodunu 5 kez hatalı girdi', '', 'Şifre doğru girildi ama kod tutmadı; giriş durduruldu. Bu siz değilseniz şifreyi hemen değiştirin.');
    if (r.error) return fail(r.status, r.error, { restart: !!r.restart, left: r.left });
    if (who.id !== 'owner') { who.lastLoginAt = now(); await s.set('users/' + who.id, who); }
    if (r.how === 'setup') await logAudit(s, actor, 'İki adımlı doğrulamayı kurdu', '');
    await logAudit(s, actor, 'Giriş yaptı', '', r.how === 'recovery' ? 'Kurtarma koduyla · ' + r.recoveryLeft + ' kod kaldı' : '');
    return json({ ok: true, recovery: r.recovery || null, recoveryLeft: r.recoveryLeft }, 200, { 'set-cookie': sessionCookie(req, who) });
  }
  if (parts[0] === 'login' && m === 'POST') {
    if (!sameOrigin(req)) return fail(403, 'İstek reddedildi.');
    if (await limited('login/' + hash(ipOf(req, ctx)), 8, 900)) return fail(429, 'Çok fazla deneme. 15 dakika sonra tekrar deneyin.');
    const b = await body(req), acct = 'acct/' + hash(normEmail(b.email));
    // wrong passwords are counted per account too, so guesses spread over many addresses do not add up
    if (await blocked(acct, 10, 900)) return fail(429, 'Bu hesap için çok fazla hatalı deneme. 15 dakika sonra tekrar deneyin.');
    let who = null;
    if (checkLogin(b.email, b.password)) {
      if (await ownerBreakGlass(s)) await logAudit(s, ownerUser(), 'Doğrulayıcısı HQ_2FA_RESET ile sıfırlandı', '', 'Bu girişte yeni doğrulayıcı kuruldu.');
      who = await ownerAccount(s);
    } else { const u = await findMember(s, b.email); if (verifyPassword(b.password, u && u.active ? u.pass : null)) who = u; }
    if (!who) { await limited(acct, 10, 900); return fail(401, 'E-posta veya şifre hatalı.'); }
    return json(await secondStep(s, who)); // nothing is signed in until the code
  }
  // Sign-in with a passkey (Touch ID, Face ID, Windows Hello): the device checks the fingerprint and signs our challenge,
  // which is both steps at once, so the cookie is issued here. See passkey.mjs.
  if (parts[0] === 'passkey' && m === 'POST' && (parts[1] === 'options' || parts[1] === 'login')) {
    if (!sameOrigin(req)) return fail(403, 'İstek reddedildi.');
    if (await limited('pk/' + hash(ipOf(req, ctx)), 40, 900)) return fail(429, 'Çok fazla deneme. 15 dakika sonra tekrar deneyin.');
    if (parts[1] === 'options') return json(await loginOptions(s, req));
    const r = await loginFinish(s, req, await body(req));
    const who = r.uid ? (r.uid === 'owner' ? await ownerAccount(s) : await s.get('users/' + r.uid)) : null;
    const actor = who && { id: who.id, name: who.name, email: who.email, role: who.role };
    if (r.cloned && actor) await logAudit(s, actor, 'Parmak iziyle giriş reddedildi', r.name, 'Cihazın sayacı geriye gitti: anahtar kopyalanmış olabilir. Güvenlik ekranından bu cihazı kaldırıp yeniden ekleyin.');
    if (r.error) return fail(401, r.error);
    if (!who || (who.id !== 'owner' && (!who.active || !who.pass))) return fail(401, 'Bu hesapla giriş yapılamıyor.');
    if (who.id !== 'owner') { who.lastLoginAt = now(); await s.set('users/' + who.id, who); }
    await logAudit(s, actor, 'Giriş yaptı', '', 'Parmak iziyle · ' + r.name);
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie(req, who) });
  }
  if (parts[0] === 'logout' && m === 'POST') return json({ ok: true }, 200, { 'set-cookie': clearCookie() });
  if (parts[0] === 'setup') { // one-time link of a team member; the key in the link is the credential
    if (m !== 'GET' && !sameOrigin(req)) return fail(403, 'İstek reddedildi.');
    if (await limited('setup/' + hash(ipOf(req, ctx)), 20, 900)) return fail(429, 'Çok fazla deneme. 15 dakika sonra tekrar deneyin.');
    return setupRoute(req, url, s);
  }
  // A program with an access key (see apikeys.mjs) or a person with a browser session. A request that carries a key is
  // judged by the key alone; the same-origin rule protects cookies, which a key request does not use.
  const key = bearer(req);
  if (key && await limited('key/' + hash(ipOf(req, ctx)), 600, 60)) return fail(429, 'Çok fazla istek. Bir dakika sonra tekrar deneyin.');
  const me = key ? await keyUser(s, key) : await currentUser(req, s);
  if (!me && key) { if (await limited('keybad/' + hash(ipOf(req, ctx)), 10, 900)) return fail(429, 'Çok fazla deneme. 15 dakika sonra tekrar deneyin.'); return fail(401, 'Erişim anahtarı geçersiz ya da kapatılmış.'); }
  if (!me) return fail(401, 'Giriş gerekli.');
  if (!key && m !== 'GET' && !sameOrigin(req)) return fail(403, 'İstek reddedildi.');
  if (me.viaKey && ['keys', 'team', 'backups', 'me'].includes(parts[0])) return fail(403, 'Erişim anahtarları bu bölüme giremez.');
  if (!allowed(me, m, parts)) return fail(403, 'Bu işlem için yetkiniz yok (' + ROLES[me.role].label + ').');
  const outOfScope = await scopeGate(req, parts, url, s, me); // a member limited to some events reaches only those
  if (outOfScope) return fail(403, outOfScope);
  // Every change is written to the record of actions with the person who made it.
  const copy = m === 'GET' ? null : req.clone(), res = await adminRoutes(req, ctx, parts, url, s, me);
  if (copy && res.status < 400 && (res.headers.get('content-type') || '').includes('json')) {
    try { const line = await describe(s, parts, m, await body(copy), await res.clone().json()); if (line) { await logAudit(s, me, line[0], line[1], line[2]); pushTeam(me, line); } } catch (err) { console.error('audit', err); }
  }
  return res;
}

async function adminRoutes(req, ctx, parts, url, s, me) {
  const m = req.method;
  if (parts[0] === 'session') return json({ email: me.email, name: me.name, role: me.role, roleLabel: ROLES[me.role].label, screens: screens(me.role, !!scopedTo(me)), readOnly: me.role === 'viewer', scoped: !!scopedTo(me), events: scopedTo(me), store: storeName() });
  if (parts[0] === 'me' && parts[1] === 'push') return pushRoute(req, parts, s, me, storeName()); // this person's phones and what they hear about (push.mjs)
  if (parts[0] === 'me') return meRoute(req, parts, s, me);
  if (parts[0] === 'team') return teamRoute(req, parts, s);
  if (parts[0] === 'keys') return keysRoute(req, parts, s);
  if (parts[0] === 'audit' && m === 'GET') return auditRoute(url, s);
  if (parts[0] === 'bookings') return bookingsRoute(req, parts, url, s, me);
  if (parts[0] === 'backups') return backupsRoute(req, parts, url, s, me);
  if (parts[0] === 'tickets') return ticketsAdmin(req, parts, url, s, me, ipOf(req, ctx));
  if (parts[0] === 'invoices') return invoicesAdmin(req, parts, url, s, me);
  if (parts[0] === 'loyalty') { const { loyaltyAdmin } = await import('./lib/loyalty.mjs'); return loyaltyAdmin(req, parts, s, me); }
  if (parts[0] === 'club') return clubAdmin(req, parts, url, s, me);
  if (parts[0] === 'books') return booksRoute(req, parts, url, s, me);
  if (parts[0] === 'pnl') return pnlRoute(req, parts, s, me);
  if (parts[0] === 'pastsales') return pastSalesRoute(req, parts, s, me);
  if (parts[0] === 'inbox') return inboxRoute(req, parts, url, s, me);

  if (parts[0] === 'summary') {
    // One read for the Özet screen: what is waiting for a decision today, and how each upcoming event is doing.
    // a member limited to some events sees only those, and none of what spans every event (tasks, requests, messages, payments)
    const scoped = !!scopedTo(me), evs = (await all('events/')).filter((e) => inScope(me, e.id)), td = istToday(), up = [], waiting = [], ticketWaiting = [], full = ['owner', 'manager', 'viewer'].includes(me.role), money = ['owner', 'manager'].includes(me.role) && !scoped;
    const day = (n) => new Date(Date.parse(td) + n * 864e5).toISOString().slice(0, 10), w1 = Date.now() - 7 * 864e5, w2 = Date.now() - 14 * 864e5;
    const deskNow = async (names) => { if (!money) return []; const c = await import('./lib/club.mjs'), set = await c.clubSettings(s); return set.enabled && set.desk.on ? (await import('./lib/clubdesk.mjs')).deskWaiting(names) : []; }; // members the concierge owes something
    let pending = 0, approved = 0;
    // each published event's requests, page hits and sales are read side by side; the totals are then added up in order
    // a request for a night that is over needs no decision any more, so past events are not read (the night before still is: it may be running)
    const badge = url.searchParams.get('badge') === '1', open = evs.filter((e) => e.status === 'published' && !(e.date && (e.endDate || e.date) < day(-1)));
    if (badge) { // the numbers in the menu, asked for on every screen: nothing else is read
      const [lists, enq, unread, desk] = await Promise.all([pool(open, 8, (e) => rsvpsOf(e.id)), full && !scoped ? all('enquiries/') : [], full && !scoped ? unreadThreads() : 0, deskNow()]);
      return json({ pendingRsvps: lists.reduce((n, l) => n + counts(l).pending, 0), newEnquiries: enq.filter((x) => x.status === 'new').length, unreadMessages: unread, deskWaiting: desk.length });
    }
    const wide = full && !scoped, bg = Promise.all([wide ? all('tasks/') : [], wide ? all('enquiries/') : [], wide ? unreadThreads() : 0, money ? bookingAlerts(14) : null, me.role === 'owner' && !scoped ? taxDue(s).catch((err) => { console.error('tax', err); return null; }) : null]);
    const enqAll = open.length ? await all('enquiries/') : [];
    const per = await pool(open, 8, async (e) => {
      const soon = !(e.date && (e.endDate || e.date) < td), [rs, week, sales, tr] = await Promise.all([rsvpsOf(e.id), soon && full ? hitsWeek(s, e.id, day) : { views: 0, tickets: 0 }, soon && full ? eventSales(s, e.id) : null, soon && full ? all('treq/' + e.id + '/') : []]);
      const crowd = soon ? await expectedAt(e, enqAll).catch(() => null) : null;
      return { e, rs, week, sales, crowd, treq: tr.filter((r) => r.status === 'pending') }; // ticket requests waiting (tickets sold on request)
    });
    const [tasks0, enq0, unread0, alerts0, tax0] = await bg;
    for (const { e, rs, week, sales, crowd, treq } of per) {
      const c = counts(rs);
      pending += c.pending;
      if (c.pending) waiting.push({ id: e.id, title: e.title, date: e.date, pending: c.pending, oldest: rs.filter((r) => r.status === 'pending').map((r) => r.createdAt).sort()[0] || '' });
      if (e.date && (e.endDate || e.date) < td) continue;
      if (treq.length) ticketWaiting.push({ id: e.id, title: e.title, date: e.date, pending: treq.length, oldest: treq.map((r) => r.updatedAt || r.createdAt).sort()[0] || '' });
      approved += c.approved;
      const v = adminEvent(e, rs);
      v.daysLeft = e.date ? Math.round((Date.parse(e.date) - Date.parse(td)) / 864e5) : null;
      // requests in the last 7 days against the 7 before, plus page visits and ticket-link clicks of the last 7 days (clicks are not sales)
      v.pace = { last7: rs.filter((r) => Date.parse(r.createdAt) >= w1).length, prev7: rs.filter((r) => Date.parse(r.createdAt) < w1 && Date.parse(r.createdAt) >= w2).length, views7: week.views, clicks7: week.tickets };
      v.crowd = crowd; // guest list, tables and tickets together
      v.sales = sales; // tickets sold here: count, net revenue and the 7-day pace
      up.push(v);
    }
    const out = { role: me.role, name: me.name, upcoming: up.sort((a, b) => (a.date || '9').localeCompare(b.date || '9')), waiting: waiting.sort((a, b) => (a.oldest || '').localeCompare(b.oldest || '')), ticketWaiting: ticketWaiting.sort((a, b) => a.oldest.localeCompare(b.oldest)), pendingRsvps: pending, approvedGuests: approved,
      newEnquiries: 0, unreadMessages: 0, openTasks: 0, overdueTasks: 0, drafts: 0, tasks: [], unpublished: [], enquiries: [], payments: null, offers: null, activeBookings: null };
    if (full && !scoped) {
      const open = tasks0.filter((x) => x.status !== 'done'), enq = enq0.filter((x) => x.status === 'new').sort((a, b) => b.createdAt.localeCompare(a.createdAt)), title = new Map(evs.map((e) => [e.id, e.title]));
      Object.assign(out, { newEnquiries: enq.length, unreadMessages: unread0, openTasks: open.length, overdueTasks: open.filter((x) => x.due && x.due < td).length, drafts: evs.filter((e) => e.status === 'draft').length,
        tasks: open.filter((x) => x.due && x.due <= day(7)).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 12).map((x) => ({ id: x.id, title: x.title, due: x.due, late: x.due < td, assignee: x.assignee, priority: x.priority, eventId: x.eventId, event: title.get(x.eventId) || '' })),
        unpublished: evs.filter((e) => e.status === 'published' && isDirty(e)).map((e) => ({ id: e.id, title: e.title })),
        enquiries: enq.slice(0, 5).map((q) => ({ id: q.id, name: q.name, kind: q.kindLabel, at: q.createdAt })) });
    }
    out.desk = await deskNow((id) => s.get('clubMember/' + id)).catch((err) => { console.error('desk', err); return []; }); out.deskWaiting = out.desk.length;
    if (tax0) out.tax = tax0;
    if (money) { const al = alerts0; out.payments = al.payments; out.offers = al.offers; out.activeBookings = al.active; }
    out.health = full && !scoped ? await problems(s, { events: evs, rsvps: new Map(per.map((x) => [x.e.id, x.rs])) }).catch((err) => { console.error('health', err); return []; }) : [];
    return json(out);
  }

  if (parts[0] === 'events') {
    if (!parts[1] && m === 'GET') {
      const seeMoney = ['owner', 'manager'].includes(me.role);
      const enqAll = await all('enquiries/');
      const out = await pool((await all('events/')).filter((e) => inScope(me, e.id)), 6, async (e) => {
        const v = adminEvent(e, await rsvpsOf(e.id)), sh = await shopOf(s, e.id);
        v.sale = sh.enabled ? (sh.request ? 'request' : 'tickets') : ''; // how the event takes its guests: tickets, tickets on request, or (empty) its RSVP
        if (e.status !== 'archived' && (!e.date || (e.endDate || e.date) >= istToday())) v.crowd = await expectedAt(e, enqAll).catch(() => null); // guest list, tables and tickets together
        // what the priced tables of a coming event add up to; only for the roles that see money
        if (seeMoney && e.status !== 'archived' && (!e.date || (e.endDate || e.date) >= istToday())) { if (sh.tablePrices && Object.keys(sh.tablePrices).length) { const { tableRevenue } = await import('./lib/venue.mjs'); v.tableRevenue = await tableRevenue(s, e, sh).catch(() => null); } }
        // tickets the event sold before HQ sold tickets (Weeztix, another platform), entered by hand; money, so the same roles as Kâr/Zarar
        if (seeMoney && !scopedTo(me)) { const p = pastSummary(await pastOf(s, e.id)); if (p) v.pastSales = { tickets: p.tickets, paid: p.paid, free: p.free, revenue: p.revenue, currency: p.currency, source: p.source }; }
        return v;
      });
      return json({ events: out.sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.createdAt.localeCompare(a.createdAt)) });
    }
    if (!parts[1] && m === 'POST') {
      // HQ's new-event flow says first what kind of night it is: a guest list (rsvp), tickets, or tickets sold on request.
      // A ticketed one has no RSVP form (the place is the ticket) and starts with its ticket types and an open sale.
      const nb = await body(req), kind = ['rsvp', 'tickets', 'request'].includes(nb.kind) ? nb.kind : '', sale = kind === 'tickets' || kind === 'request';
      const tv = sale ? saleTypesIn(nb.types, nb.chain === true) : null; if (tv && tv.error) return fail(400, tv.error);
      if (sale) nb.useRsvp = false; else if (kind === 'rsvp') nb.useRsvp = true;
      const r = eventInput(nb, { visibility: kind === 'request' ? 'private' : 'public' }); if (r.error) return fail(400, r.error);
      if (r.event.visibility === 'private' && !('waLine' in nb) && (await waSettings(s)).lines.private.channelId) r.event.waLine = 'private'; // private events write from the Inner Circle line once it is set up
      const e = { ...r.event, id: id(), status: 'draft', inviteToken: token(24), createdAt: now(), updatedAt: now(), live: null };
      await saveSlug(s, e, ''); await s.set('events/' + e.id, e); await s.set('invites/' + e.inviteToken, { eventId: e.id });
      if (sale) await startSale(s, e, { types: tv.types, currency: nb.currency, request: kind === 'request' });
      return json({ event: adminEvent(e, []), kind, types: tv ? tv.types.length : 0 }, 201);
    }
    const e = await s.get('events/' + parts[1]);
    if (!e) return fail(404, 'Etkinlik bulunamadı.');
    if (parts[2] === 'messages' && m === 'GET') {
      const sample = { name: 'Ada Yılmaz', email: 'ada@example.com', guests: 1, passToken: 'ornek', offer: { token: 'ornek' } }, pm = passMail(e, sample, url.origin), ws = await waSettings(s), ln = lineOf(e), tp = (k) => { const x = tplFor(ws, k, ln); return lineReady(ws, ln) && !!(x.projectId && x.version); }, iv = e.invite || {};
      const pv = (key, label, on, m) => ({ key, label, on, subject: m.subject, html: m.html });
      return json({ email: { status: emailStatus(), pass: { subject: pm.subject, html: pm.html }, all: [pv('pass', 'Giriş kartı (onayda)', true, pm), pv('d1', 'Hatırlatma: bir gün önce', iv.reminders !== false, reminderMail(e, sample, url.origin, 'd1')), pv('h4', 'Hatırlatma: son 4 saat', iv.reminders !== false, reminderMail(e, sample, url.origin, 'h4')), pv('offer', 'Bekleme listesi: yer açıldı', iv.autoWaitlist === true, offerMail(e, sample, url.origin)), pv('thanks', 'Teşekkür (ertesi gün)', iv.thanks !== false, thanksMail(e, sample, url.origin))] }, whatsapp: { status: waStatus(), line: ln, lineName: lineName(ws, ln), lineReady: lineReady(ws, ln), lines: [['main', lineName(ws, 'main')]].concat(ws.lines.private.channelId || ln === 'private' ? [['private', lineName(ws, 'private')]] : []), inviteReady: tp('invite'), passReady: tp('pass'), invite: invitePreview(e, sample), pass: passParams(e, sample) } });
    }
    if (['invite-sends', 'invite-send', 'invite-tracking', 'invite-links.csv'].includes(parts[2])) return inviteRoute(req, s, e, url, parts[2], me);
    if (!parts[2] && m === 'GET') return json({ event: adminEvent(e, await rsvpsOf(e.id)), changes: routeChanges(e), seo: eventSeo(e, await seoSettings(s)) });
    if (!parts[2] && m === 'PUT') {
      // _base: what this person's screen showed for the fields being saved. A field somebody else has changed since is not
      // overwritten silently: the answer names it, and saving again with _force is the person's own decision.
      const { _base: base, _force: force, ...b } = await body(req), cur = adminEvent(e, []);
      if (base && typeof base === 'object' && !force) {
        const obj = (v) => v && typeof v === 'object' && !Array.isArray(v), same = (x, y) => JSON.stringify(x == null ? '' : x) === JSON.stringify(y == null ? '' : y), hit = [];
        for (const k of Object.keys(b)) if (k in base) for (const [p, was, is, want] of obj(b[k]) ? Object.keys(b[k]).map((x) => [k + '.' + x, (base[k] || {})[x], (cur[k] || {})[x], b[k][x]]) : [[k, base[k], cur[k], b[k]]]) if (!same(was, is) && !same(is, want)) hit.push(p);
        if (hit.length) return fail(409, 'Bu etkinliği siz açıkken başka biri değiştirdi.', { conflict: hit, by: e.updatedBy || '', at: e.updatedAt || '' });
      }
      const r = eventInput(b, e); if (r.error) return fail(400, r.error);
      const next = { ...r.event, updatedAt: now(), updatedBy: me.name || me.email || '' };
      await saveSlug(s, next, e.slug); await s.set('events/' + e.id, next);
      return json({ event: adminEvent(next, await rsvpsOf(e.id)), changes: routeChanges(next) });
    }
    if (parts[2] === 'publish' && m === 'POST') {
      const b = await body(req);
      if (!e.date) return fail(400, 'Yayınlamak için tarih gerekli.');
      await publish(s, e, b.redirect !== false);
      return json({ event: adminEvent(e, await rsvpsOf(e.id)) });
    }
    if (parts[2] === 'status' && m === 'POST') {
      const st = (await body(req)).status;
      if (!['draft', 'archived'].includes(st)) return fail(400, 'Geçersiz durum.');
      e.status = st; e.updatedAt = now(); await s.set('events/' + e.id, e); // e.live is kept so the event can be re-published as it was
      return json({ event: adminEvent(e, await rsvpsOf(e.id)) });
    }
    if (parts[2] === 'door-link' && m === 'POST') { // create / renew / close the door staff link
      const b = await body(req);
      if (e.door && e.door.token) await s.del('doors/' + e.door.token);
      e.door = b.close ? null : { token: token(24), createdAt: now() }; e.updatedAt = now();
      if (e.door) await s.set('doors/' + e.door.token, { eventId: e.id });
      await s.set('events/' + e.id, e);
      return json({ event: adminEvent(e, await rsvpsOf(e.id)) });
    }
    if (parts[2] === 'invite-token' && m === 'POST') { // old link stops working immediately
      await s.del('invites/' + e.inviteToken);
      e.inviteToken = token(24); e.updatedAt = now();
      await s.set('invites/' + e.inviteToken, { eventId: e.id }); await s.set('events/' + e.id, e);
      return json({ event: adminEvent(e, await rsvpsOf(e.id)) });
    }
    return fail(404, 'Bulunamadı.');
  }

  if (parts[0] === 'images' && m === 'POST') {
    const b = await body(req), mt = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(b.dataUrl || ''));
    if (!mt) return fail(400, 'Görsel JPEG, PNG veya WebP olmalı.');
    const buf = Buffer.from(mt[2], 'base64');
    if (buf.length > 3 * 1024 * 1024) return fail(413, 'Görsel 3 MB’tan küçük olmalı.');
    const key = id(); await s.setBin('images/' + key, buf, mt[1]);
    return json({ id: key, url: '/api/public/image/' + key }, 201);
  }

  // The same run the schedule makes in production; here so it can be tried on a preview.
  if (parts[0] === 'automation' && parts[1] === 'run' && m === 'POST') return json({ ...(await runSchedule(s, url.origin)), ...(await notifyAllWaiting(s, url.origin)), deliveries: await deliveryRun(s, new Date(Date.parse(istToday()) - 864e5).toISOString().slice(0, 10)) });
  if (parts[0] === 'rsvps.csv') {
    const e = await s.get('events/' + str(url.searchParams.get('event'), 40)); if (!e) return fail(404, 'Etkinlik bulunamadı.');
    const st = url.searchParams.get('status') || '', q = (url.searchParams.get('q') || '').toLocaleLowerCase('tr');
    const rows = (await rsvpsOf(e.id)).filter((r) => (!st || (st === 'checkedin' ? !!r.checkedInAt : r.status === st)) && (!q || (r.name + ' ' + r.email + ' ' + r.phone).toLocaleLowerCase('tr').includes(q))).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return csv('misafir-' + e.slug + '.csv', [['Ad Soyad', 'E-posta', 'Telefon', 'Kişi', 'Durum', 'Not', 'Başvuru', 'Karar', 'Giriş', 'Kaynak', 'Kampanya', 'Davet eden', 'Misafir isimleri']].concat(rows.map((r) => [r.name, r.email, r.phone, r.guests, r.checkedInAt ? 'giriş yaptı' : r.status, r.note, r.createdAt, r.decidedAt, r.checkedInAt, (r.utm && r.utm.source) || '', (r.utm && r.utm.campaign) || '', r.via === 'venue' ? 'Mekân: ' + (r.invitedBy || '') : r.via === 'forward' ? 'İletti: ' + (r.forwardedByName || '') : r.personal ? 'Kişisel link' : '', r.guestNames || ''])));
  }
  if (parts[0] === 'rsvps' && parts[1]) {
    const e = await s.get('events/' + parts[1]); if (!e) return fail(404, 'Etkinlik bulunamadı.');
    const rs = await rsvpsOf(e.id);
    if (!parts[2] && m === 'GET') {
      // the door role gets what a door link gets: approved guests, name and party size only
      if (me.role === 'door') return json({ event: { id: e.id, title: e.title, date: e.date, venue: e.venue, status: e.status, counts: counts(rs) }, rsvps: rs.filter((r) => r.status === 'approved').map((r) => ({ ...doorGuest(r), status: r.status, email: '', phone: '' })), tickets: (await eventTickets(e.id)).map(ticketGuest), tables: await doorTables(s, e), email: { connected: false }, whatsapp: { connected: false } });
      const dl = await deliveries(s, e.id), gen = new Map((await allContacts()).filter((c) => c.gender).map((c) => [c.id, c.gender]));
      const withDlv = (x) => { const v = x && x.id && dl.m[x.id]; return v ? { ...x, dlv: v.s, dlvAt: v.t, ...(v.s === 'failed' ? { dlvWhy: reasonTr(v.e) } : {}) } : x; };
      const rows = rs.map((r) => ({ ...r, gender: r.gender || gen.get(r.contactId) || '', wa: withDlv(r.wa), tableWa: withDlv(r.tableWa), namesWa: withDlv(r.namesWa), guestsWa: withDlv(r.guestsWa), ...(r.notices ? { notices: Object.fromEntries(Object.entries(r.notices).map(([k, x]) => [k, withDlv(x)])) } : {}) }));
      return json({ tables: await doorTables(s, e), event: adminEvent(e, rs), rsvps: rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt)), delivery: { checkedAt: dl.at || '', seeded: !!dl.seeded }, tickets: (await eventTickets(e.id)).map((x) => ({ ...ticketGuest(x), email: x.email })), email: emailStatus(), whatsapp: { ...waStatus(), line: lineOf(e), lineName: lineName(await waSettings(s), lineOf(e)), table: !!tplFor(await waSettings(s), 'table', lineOf(e)).projectId, guestNames: !!tplFor(await waSettings(s), 'guestNames', lineOf(e)).projectId, guestNamesText: guestNamesText(guestNamesParams(e, { name: 'Ada Yılmaz', guests: 3 })), guestsChanged: !!tplFor(await waSettings(s), 'guestsChanged', lineOf(e)).projectId, guestsChangedText: guestsChangedText(guestsChangedParams(e, { name: 'Ada Yılmaz', guests: 4 })) } });
    }
    if (parts[2] === 'wa-status' && m === 'POST') {
      if (!waStatus().connected) return fail(409, 'WhatsApp bağlı değil.');
      const b = await body(req), seeded = b.seed ? await seedDeliveries(s, e, true) : 0;
      try { return json({ seeded, ...(await checkDeliveries(s, { ev: e.id, limit: 40, force: true })) }); }
      catch (err) { return fail(502, 'Bird teslim durumunu vermedi: ' + String(err.message || err)); }
    }
    let freed = false;
    const plusOf = (r) => rs.filter((x) => x.plusOf === r.id);
    const decide1 = async (r, dec) => {
      r.decidedBy = me.name;
      if (dec === 'approved') return approve(s, e, r, url.origin);
      if (r.status === 'approved') freed = true;
      r.status = dec; r.decidedAt = now(); delete r.offer;
      await s.set('rsvps/' + e.id + '/' + r.id, r);
    };
    // Approval is one person at a time: the host can be let in without the people they bring, so each of them has a decision
    // of their own. Turning the host down (or putting them on the waitlist) still takes their undecided guests along.
    const decide = async (r, dec) => { const was = r.status; await decide1(r, dec); if (dec !== 'approved') for (const c of plusOf(r)) if (c.status === was && c.status !== dec) await decide1(c, dec); };
    if (parts[2] === 'bulk' && m === 'POST') {
      const b = await body(req), dec = b.decision, ids = Array.isArray(b.ids) ? b.ids.map(String) : [];
      if (!RSVP_STATUS.includes(dec) || dec === 'pending') return fail(400, 'Geçersiz karar.');
      const pick = rs.filter((r) => ids.includes(r.id) && r.status !== dec), crowd = await expectedAt(e), used = crowd.expected;
      const add = dec === 'approved' ? pick.reduce((n, r) => n + (r.guests || 1), 0) : -pick.filter((r) => r.status === 'approved').reduce((n, r) => n + (r.guests || 1), 0);
      const info = { count: pick.length, guests: pick.reduce((n, r) => n + (r.guests || 1), 0), capacity: e.capacity || 0, approvedNow: used, approvedAfter: used + add, crowd, over: !!e.capacity && used + add > e.capacity };
      if (b.dryRun) return json(info);
      if (info.over && dec === 'approved' && !b.force) return fail(409, 'Kapasite aşılıyor (' + info.approvedAfter + ' / ' + e.capacity + ').' + crowdText(crowd), { overCapacity: true, ...info });
      for (const r of pick) await decide(r, dec);
      if (freed) await offerNext(s, e, url.origin);
      return json({ ok: true, ...info });
    }
    const r = rs.find((x) => x.id === parts[2]); if (!r) return fail(404, 'Başvuru bulunamadı.');
    if (parts[3] === 'send-pass-wa' && m === 'POST') {
      if (r.status !== 'approved' || !r.passToken) return fail(400, 'Giriş kartı yalnızca onaylı başvuruya gönderilir.');
      if (!waStatus().connected) return fail(409, 'WhatsApp bağlı değil.');
      if (!r.phone) return fail(400, 'Bu başvuruda telefon numarası yok.');
      r.wa = await sendPassWa(s, live(e) || e, r, url.origin); await s.set('rsvps/' + e.id + '/' + r.id, r);
      return r.wa.status === 'sent' ? json({ rsvp: r }) : fail(502, 'WhatsApp gönderilemedi: ' + (r.wa.error || ''), { rsvp: r });
    }
    // Asks a guest who is bringing people for their names, by WhatsApp (its own approved template). The reply arrives in Mesajlar.
    if (parts[3] === 'send-guest-names' && m === 'POST') {
      if (r.status !== 'approved') return fail(400, 'İsimler yalnızca onaylı misafire sorulur.');
      if ((r.guests || 1) < 2) return fail(400, 'Bu misafir yanında kimseyi getirmiyor.');
      if (!waStatus().connected) return fail(409, 'WhatsApp bağlı değil.');
      if (!tplFor(await waSettings(s), 'guestNames', lineOf(e)).projectId) return fail(409, 'Misafir isimleri şablonu Ayarlar’da tanımlı değil.');
      if (!r.phone) return fail(400, 'Bu başvuruda telefon numarası yok.');
      r.namesWa = await sendGuestNamesWa(s, live(e) || e, r); await s.set('rsvps/' + e.id + '/' + r.id, r);
      return r.namesWa.status === 'sent' ? json({ rsvp: r }) : fail(502, 'WhatsApp gönderilemedi: ' + (r.namesWa.error || ''), { rsvp: r });
    }
    // The host changes how many people a guest brings (the form's own limit does not bind the host). For an approved
    // guest the event's capacity is checked like at approval; places given back go to the waiting list.
    // The guest's own details, corrected by the team (a mistyped number, a name as the venue should read it). One guest per
    // e-mail per event: the address cannot be one another guest of the event already uses.
    if (parts[3] === 'details' && m === 'PUT') {
      const b = await body(req), name = str(b.name, 120).trim(), email = normEmail(b.email), raw = str(b.phone, 40).trim(), phone = raw ? intlPhone(raw) : '';
      if (!name) return fail(400, 'Ad boş olamaz.');
      if (!emailOk(email)) return fail(400, 'Geçerli bir e-posta girin.');
      if (raw && !phone) return fail(400, 'Telefon ülke koduyla yazılmalı, örneğin +90 532 123 45 67.');
      if (email !== r.email) { if (!(await s.create('rsvpEmail/' + e.id + '/' + hash(email), { id: r.id }))) return fail(409, 'Bu e-postayla bu etkinlikte başka bir başvuru var.'); await s.del('rsvpEmail/' + e.id + '/' + hash(r.email)); }
      r.name = name; r.email = email; r.phone = phone; r.editedAt = now(); r.editedBy = me.name; await s.set('rsvps/' + e.id + '/' + r.id, r);
      return json({ rsvp: r });
    }
    if (parts[3] === 'guests' && m === 'PUT') {
      const b = await body(req), plus = parseInt(b.plus, 10);
      if (!(plus >= 0 && plus <= 50)) return fail(400, 'Misafir sayısı 0 ile 50 arasında olmalı.');
      const was = r.guests || 1, now2 = plus + 1;
      if (r.status === 'approved' && now2 > was && e.capacity && !b.force) { const c = await expectedAt(e), n = c.expected - was + now2; if (n > e.capacity) return fail(409, 'Kapasite aşılıyor (' + n + ' / ' + e.capacity + ').' + crowdText(c), { overCapacity: true }); }
      r.guests = now2; r.guestsSetAt = now(); r.guestsWas = was; await s.set('rsvps/' + e.id + '/' + r.id, r);
      // On request, the guest is told by WhatsApp (its own approved template). Only an approved guest has a pass to speak of.
      let told = '';
      if (b.notify && now2 !== was) {
        if (r.status !== 'approved') told = 'Yalnızca onaylı misafire bildirilir.';
        else if (!waStatus().connected) told = 'WhatsApp bağlı değil.';
        else if (!tplFor(await waSettings(s), 'guestsChanged', lineOf(e)).projectId) told = 'Misafir sayısı şablonu Ayarlar’da tanımlı değil.';
        else if (!r.phone) told = 'Bu başvuruda telefon numarası yok.';
        else { r.guestsWa = await sendGuestsChangedWa(s, live(e) || e, r); await s.set('rsvps/' + e.id + '/' + r.id, r); told = r.guestsWa.status === 'sent' ? 'sent' : 'WhatsApp gönderilemedi: ' + (r.guestsWa.error || ''); }
      }
      if (r.status === 'approved' && now2 < was) await offerNext(s, e, url.origin);
      return json({ rsvp: r, was, notified: told === 'sent', notifyError: told && told !== 'sent' ? told : '' });
    }
    // The host keeps a guest off the event's public guest list (or puts them back). It never shows a guest who did not
    // ask to be shown; the guest still counts in the number of people going.
    if (parts[3] === 'list-hidden' && m === 'PUT') {
      r.listHidden = (await body(req)).hidden === true; await s.set('rsvps/' + e.id + '/' + r.id, r);
      return json({ rsvp: r });
    }
    // The names the guest sent back, typed in by the team.
    if (parts[3] === 'guest-names' && m === 'PUT') {
      r.guestNames = str((await body(req)).names, 400); await s.set('rsvps/' + e.id + '/' + r.id, r);
      return json({ rsvp: r });
    }
    // The table page of this event, to an approved guest: by WhatsApp (needs its own approved template) or by e-mail.
    if (parts[3] === 'send-table' && m === 'POST') {
      const ch = (await body(req)).channel === 'wa' ? 'wa' : 'mail';
      if (r.status !== 'approved') return fail(400, 'Masa linki yalnızca onaylı misafire gönderilir.');
      if (ch === 'wa') {
        if (!waStatus().connected) return fail(409, 'WhatsApp bağlı değil.');
        if (!r.phone) return fail(400, 'Bu başvuruda telefon numarası yok.');
        r.tableWa = await sendTableWa(s, live(e) || e, r); await s.set('rsvps/' + e.id + '/' + r.id, r);
        return r.tableWa.status === 'sent' ? json({ rsvp: r }) : fail(502, 'WhatsApp gönderilemedi: ' + (r.tableWa.error || ''), { rsvp: r });
      }
      if (!emailStatus().connected) return fail(409, 'E-posta servisi bağlı değil.');
      r.tableMail = await sendTable(live(e) || e, r, url.origin); await s.set('rsvps/' + e.id + '/' + r.id, r);
      return r.tableMail.status === 'sent' ? json({ rsvp: r }) : fail(502, 'E-posta gönderilemedi: ' + (r.tableMail.error || ''), { rsvp: r });
    }
    // An announcement to an approved guest, by WhatsApp: any template Meta approved in Bird, named by its project and
    // version ids. The template has no variables unless vars is set ('name': name only; true: name, event). What happened is kept on the
    // guest under the template's project id, so the same announcement is not sent to the same guest twice by mistake.
    if (parts[3] === 'send-notice' && m === 'POST') {
      const b = await body(req), ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, pid = str(b.projectId, 40).toLowerCase(), ver = str(b.version, 40).toLowerCase();
      if (r.status !== 'approved') return fail(400, 'Duyuru yalnızca onaylı misafire gönderilir.');
      if (!waStatus().connected) return fail(409, 'WhatsApp bağlı değil.');
      if (!ID.test(pid) || !ID.test(ver)) return fail(400, 'Şablonun Project ID ve Version ID değerleri gerekli.');
      if (!r.phone) return fail(400, 'Bu başvuruda telefon numarası yok.');
      const le = live(e) || e, x = await waSend(s, r.phone, { projectId: pid, version: ver, locale: 'en' }, b.vars === 'name' ? { name: r.name.trim().split(/\s+/)[0] } : b.vars ? { name: r.name.trim().split(/\s+/)[0], event: le.title } : {}, lineOf(e), { ev: e.id, kind: 'notice', rid: r.id });
      const cur = (await s.get('rsvps/' + e.id + '/' + r.id)) || r; cur.notices = { ...(cur.notices || {}), [pid]: { ...x, version: ver, label: str(b.label, 80) } }; await s.set('rsvps/' + e.id + '/' + cur.id, cur);
      return x.status === 'sent' ? json({ rsvp: cur }) : fail(502, 'WhatsApp gönderilemedi: ' + (x.error || ''), { rsvp: cur });
    }
    if (parts[3] === 'send-pass' && m === 'POST') {
      if (r.status !== 'approved' || !r.passToken) return fail(400, 'Giriş kartı yalnızca onaylı başvuruya gönderilir.');
      if (!emailStatus().connected) return fail(409, 'E-posta servisi bağlı değil.');
      r.mail = await sendPass(live(e) || e, r, url.origin); await s.set('rsvps/' + e.id + '/' + r.id, r);
      return r.mail.status === 'sent' ? json({ rsvp: r }) : fail(502, 'E-posta gönderilemedi: ' + (r.mail.error || ''), { rsvp: r });
    }
    if (parts[3] === 'decision' && m === 'POST') {
      const b = await body(req), dec = b.decision;
      if (!RSVP_STATUS.includes(dec)) return fail(400, 'Geçersiz karar.');
      if (dec === 'approved' && r.status !== 'approved' && e.capacity && !b.force) { const c = await expectedAt(e); if (c.expected + (r.guests || 1) > e.capacity) return fail(409, 'Kapasite doldu (' + c.expected + ' / ' + e.capacity + ').' + crowdText(c), { overCapacity: true }); }
      await decide(r, dec);
      if (freed) await offerNext(s, e, url.origin);
      return json({ rsvp: r });
    }
    return fail(404, 'Bulunamadı.');
  }

  if (parts[0] === 'checkin' && m === 'POST') {
    const b = await body(req), f = await findPass(s, b, str(b.eventId, 40));
    if (f.out && f.out.result === 'wrong-event' && scopedTo(me)) f.out.message = 'Bu kart başka bir etkinliğe ait.'; // without naming an event they cannot open
    if (f.out) return json(f.r ? { ...f.out, rsvp: me.role === 'door' ? doorGuest(f.r) : f.r } : f.out);
    const o = { ...(await checkIn(s, f.r, !!b.undo, me.name)), ...(f.note ? { note: f.note } : {}) };
    return json(me.role === 'door' ? { ...o, rsvp: doorGuest(o.rsvp) } : o);
  }

  if (parts[0] === 'import-site-events' && m === 'POST') { // one-off: the archive that is hard-coded in the public site
    let created = 0, skipped = 0;
    for (const x of LEGACY_EVENTS) {
      if (await s.get('slugs/' + x.slug)) { skipped += 1; continue; }
      const r = eventInput({ ...x, useRsvp: false, useTickets: false, visibility: 'public' }, {}); if (r.error) { skipped += 1; continue; }
      const e = { ...r.event, id: id(), status: 'draft', inviteToken: token(24), createdAt: now(), updatedAt: now(), live: null, imported: 'site-archive' };
      await s.set('invites/' + e.inviteToken, { eventId: e.id }); await publish(s, e, false); created += 1;
    }
    return json({ ok: true, created, skipped, total: LEGACY_EVENTS.length });
  }

  if (parts[0] === 'venue-links' && parts[1] === 'ask' && !parts[2]) return tableAsk(req, s, url, me);
  if (parts[0] === 'venue-links' && !parts[2]) return venueAdmin(req, s, url, me, parts[1] || '');
  if (parts[0] === 'table-guests' && parts[1]) return tableGuestsAdmin(req, s, url, me, parts);
  if (parts[0] === 'bottles' && parts[1]) return bottlesAdmin(req, s, url, me, parts);

  return admin2(req, ctx, parts, url, s, { seoSettings, adminEvent, rsvpsOf, me });
}

/* ---------- router ---------- */
export default async function handler(req, ctx) {
  try { return await route(req, ctx); }
  finally {
    try { await flushDirty(); } catch (err) { console.error('stamp', err); } // contact snapshot learns about this request's writes
    // people this request added to the CRM go to Bird's contacts; on Netlify after the answer has left, so nobody waits for Bird
    try { const job = afterRequest(await store()); if (job) { if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(job); else await job; } } catch (err) { console.error('bird', err); }
    // what this request queued for HQ's phones (push.mjs), sent the same way: after the answer has left
    try { const job = flushPush(await store(), storeName()); if (job) { if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(job); else await job; } } catch (err) { console.error('push', err); }
  }
}
async function route(req, ctx) {
  const url = new URL(req.url), parts = url.pathname.split('/').filter(Boolean);
  setDeployContext((ctx && ctx.deploy && ctx.deploy.context) || process.env.CONTEXT);
  try {
    if (parts[0] === '.well-known') return appLinks();
    const s = await store();
    await migrate(s, storeName());
    const miss = missingConfig();
    if (!miss.length) await initSecret(s);
    if (parts[0] === 'hq') {
      if (miss.length) return gated('<!doctype html><meta charset="utf-8"><title>More Life HQ</title><body style="font-family:system-ui;background:#0E0B0A;color:#F3EEE6;padding:40px"><h1>HQ henüz yapılandırılmadı</h1><p>Netlify’da şu ortam değişkenlerini tanımlayın: ' + miss.join(', ') + '</p></body>', 503);
      return gated(!url.searchParams.get('kur') && await currentUser(req, s) ? APP_HTML : LOGIN_HTML, 200);
    }
    if (parts[0] === 'api' && parts[1] === 'hq') {
      if (miss.length) return fail(503, 'HQ yapılandırılmadı: ' + miss.join(', '));
      return await adminApi(req, ctx, parts.slice(2), url);
    }
    if (parts[0] === 'api' && parts[1] === 'public') return await publicApi(req, ctx, parts.slice(2), url);
    if (parts[0] === 'api' && parts[1] === 'door') return await doorApi(req, ctx, parts.slice(2), url);
    // the payment step while card payments are not open yet (Tami under review): the order and how it will be paid, no card asked for
    if (parts[0] === 'pay' && parts[1] === 'card') { const html = await cardStepPage(s, url); return html ? page(html, 200, { 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'referrer-policy': 'no-referrer' }) : new Response(null, { status: 303, headers: { location: url.searchParams.get('o') ? '/order?t=' + encodeURIComponent(url.searchParams.get('o')) : '/' } }); }
    if (parts[0] === 'pay' && parts[1] === 'monthly') { const { subPage, clubMonthlyPage } = await import('./lib/club.mjs'), r = await subPage(s, url.searchParams.get('k')); return r ? page(clubMonthlyPage(r), 200, { 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'x-frame-options': 'DENY' }) : new Response(null, { status: 303, headers: { location: '/member' } }); }
    if (parts[0] === 'pay' && parts[1] === 'test') { const html = await testPayPage(s, url); return html ? page(html, 200, { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' }) : new Response(null, { status: 303, headers: { location: url.searchParams.get('o') ? '/order?t=' + encodeURIComponent(url.searchParams.get('o')) : '/' } }); }
    if (parts[0] === 'door') return page(DOOR_HTML, 200, { 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY' });
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(405, 'Method not allowed');
    return await publicPage(req, url, parts);
  } catch (err) {
    console.error(err);
    if (SITE_PAGES[url.pathname]) { const { SITE_HTML } = await import('./lib/site-html.mjs'); return page(renderSection(SITE_HTML, url.pathname), 200); }
    if (url.pathname === '/' || LEGAL_PAGES[url.pathname]) { const { SITE_HTML } = await import('./lib/site-html.mjs'); return page(LEGAL_PAGES[url.pathname] ? renderLegal(SITE_HTML, url.pathname) : SITE_HTML, 200); } // never take the home page down with the database
    return parts[0] === 'api' ? fail(500, 'Sunucu hatası.') : page(notFound('Something went wrong.', 'Please try again in a moment.'), 500, { 'x-robots-tag': 'noindex' });
  }
}
