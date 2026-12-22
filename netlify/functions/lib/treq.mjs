// Tickets sold on request (tshop/<event>.request), for private ticketed nights.
// Whoever opens the event's shared link, its public page or a link somebody passed on picks tickets and sends a request
// instead of paying. HQ confirms it, and the person gets a private link of their own (`invites/<key>` → { eventId, reqId })
// that opens the same page with the shop unlocked for them: up to the number of tickets confirmed, until the link runs out,
// once (a paid order closes it). A personal invitation sent from HQ (`pinv/`) is such a link already: its owner buys
// directly, and anybody else who opens it is asked to send a request of their own. No stock is held for a confirmed
// request: tickets go to whoever pays first, as on any shop.
//
// treq/<event>/<id>: the person (as every guest form asks), the tickets asked for, answers to the event's own questions,
// where the request came from, status (pending → approved → bought, or declined), the grant once confirmed
// { token, qty, expiresAt, sentAt, by, wa, mail, opened, openedAt } and the order once bought.
// treqMail/<event>/<hash of e-mail> → { id }: one request per e-mail and event.
import { all } from './store.mjs';
import { id, token, hash } from './auth.mjs';
import { json, fail, now, str, int, normEmail, normPhone, intlPhone, emailOk, body, dateEn } from './util.mjs';
import { live } from './model.mjs';
import { personIn } from './person.mjs';
import { formConsent } from './kvkk.mjs';
import { emailStatus, sendTreqReceived, sendTreqOk } from './email.mjs';
import { waStatus, waSettings, waSend, lineOf, lineReady, tplFor, LINE_OFF, deliveries, reasonTr, ticketOkParams } from './whatsapp.mjs';
import { personalOf, markPersonal } from './invites.mjs';
import { inviteGen, venueOfInvite } from './venue.mjs';
import { shopOf, formOf, typesView, upsertBuyer, eventFor, mapOf } from './tickets.mjs';

const HOURS = 48; // how long a private link works unless the event says otherwise; 0 = until the event
export const hoursOf = (shop) => (shop.requestHours == null ? HOURS : shop.requestHours);
const key = (eventId, rid) => 'treq/' + eventId + '/' + rid;
const over = (r) => !!(r.grant && r.grant.expiresAt && Date.now() > Date.parse(r.grant.expiresAt));
const langOf = (v) => (v === 'tr' ? 'tr' : 'en');
const GENDER_OUT = { kadin: 'female', erkek: 'male', diger: 'other' }; // the form's values for what the CRM stores
const firstOf = (n) => (/@/.test(n || '') ? '' : String(n || '').trim().split(/\s+/)[0]); // a CRM person saved without a name carries the e-mail

/* ---------- who may do what on the page ---------- */
// open: the shop is not on request, anybody buys · request: they ask first · buy: their own link (a confirmed request,
// `req`, or a personal invitation, `contact`) · used: the confirmed link already bought · expired: its time ran out.
export async function accessOf(s, e0, shop, t) {
  if (!shop.request) return { mode: 'open' };
  const k = str(t, 60), ref = k && k !== e0.inviteToken ? await s.get('invites/' + k) : null;
  if (ref && ref.reqId && ref.eventId === e0.id) {
    const r = await s.get(key(e0.id, ref.reqId));
    if (!r || !r.grant || r.grant.token !== k) return { mode: 'request' };
    if (r.status === 'bought') return { mode: 'used', req: r };
    if (r.status !== 'approved') return { mode: 'request' };
    return over(r) ? { mode: 'expired', req: r } : { mode: 'buy', req: r };
  }
  if (ref && ref.contactId && ref.eventId === e0.id && ref.g === inviteGen(e0)) return { mode: 'buy', contact: (await s.get('contacts/' + ref.contactId)) || { id: ref.contactId, name: '', email: '', phone: '' } };
  return { mode: 'request' };
}
// What the shop page is told. A confirmed link brings back what the person gave when asking, so they only check and pay.
export function accessView(a) {
  if (!a || a.mode === 'open') return null;
  const r = a.req, c = a.contact;
  return { mode: a.mode, name: firstOf(r ? r.name : c ? c.name : ''), personal: !!c,
    ...(r ? { max: r.grant.qty, until: a.mode === 'buy' ? r.grant.expiresAt || '' : '', pick: (r.items || []).map((i) => ({ typeId: i.typeId, qty: i.qty })) } : {}),
    ...(r && a.mode === 'buy' ? { me: { firstName: r.firstName || '', lastName: r.lastName || '', email: r.email || '', phone: r.phone || '', birthDate: r.birthDate || '', gender: GENDER_OUT[r.gender] || '' }, answers: Object.fromEntries((r.answers || []).map((x) => [x.id, x.value])) } : {}),
    ...(a.mode === 'used' && r.orderTok ? { order: '/order?t=' + r.orderTok } : {}) };
}
// At checkout: {} (anybody may buy), { req } / { contact } (their own link), or { status, error, extra } to refuse.
// lines: the basket as checkout read it; a table is one line of one.
export async function buyGate(s, e0, shop, b, buyer, lines, L) {
  const say = (en, tr) => (L === 'tr' ? tr : en), a = await accessOf(s, e0, shop, b.t), ask = { request: true };
  if (a.mode === 'open') return {};
  if (a.mode === 'used') return { status: 409, error: say('Your private link has already been used. Your tickets are on your order page.', 'Sana özel link kullanıldı. Biletlerin sipariş sayfanda.'), extra: { used: true } };
  if (a.mode === 'expired') return { status: 410, error: say('Your private link has expired. Send a new request and we will come back to you.', 'Sana özel linkin süresi doldu. Yeni bir talep gönder, sana dönelim.'), extra: ask };
  if (a.mode === 'request') return { status: 403, error: say('Tickets for this night are sold on request. Send a request; once you are confirmed you get your own link to buy.', 'Bu gecenin biletleri talep üzerine satılıyor. Talep gönder; onaylandığında satın alman için sana özel link gelir.'), extra: ask };
  if (a.req) {
    const units = lines.filter((x) => !x.t.addon).reduce((n, x) => n + x.qty, 0), q = a.req.grant.qty;
    if (units > q) return { status: 400, error: say('Your link is for up to ' + q + (q === 1 ? ' ticket.' : ' tickets.'), 'Linkin en fazla ' + q + ' bilet için.') };
    return { req: a.req };
  }
  // a personal invitation buys for its owner only: the e-mail, the phone or the name on the order must be theirs
  const c = a.contact, fold = (n) => str(n, 120).toLocaleLowerCase('tr').replace(/\s+/g, ' ');
  const self = (c.email && normEmail(c.email) === buyer.email) || (c.phone && buyer.phone && normPhone(c.phone) === normPhone(buyer.phone)) || (c.name && !/@/.test(c.name) && fold(c.name) === fold(buyer.name));
  if (!self && (c.email || c.phone || c.name)) { const who = firstOf(c.name); return { status: 403, error: say('This link was sent to ' + (who || 'someone else') + ' personally. Send a request for your own tickets and we will come back to you.', 'Bu link ' + (who || 'başkası') + ' için gönderilmiş kişisel bir davet. Kendi biletlerin için talep gönder, sana dönelim.'), extra: { ...ask, forwarded: true } }; }
  return { contact: c };
}
// A paid order bought through a confirmed link: the request is done and the link stops selling.
export async function markBought(s, o) {
  const r = o.reqId && await s.get(key(o.eventId, o.reqId)); if (!r) return;
  Object.assign(r, { status: 'bought', orderId: o.id, orderNo: o.no, orderTok: o.token, boughtAt: now(), updatedAt: now() });
  await s.set(key(o.eventId, r.id), r);
}
// The private link was opened (link-preview robots are not counted): shown in HQ as “açtı”.
export async function keyOpened(s, eventId, reqId) {
  const r = await s.get(key(eventId, reqId)); if (!r || !r.grant) return;
  r.grant.opened = (r.grant.opened || 0) + 1; r.grant.openedAt = now(); await s.set(key(eventId, r.id), r);
}

/* ---------- the request ---------- */
// POST /api/public/treq { t | slug, items, the person, answers, consent, marketing, lang, utm, ref, promo }
export async function requestPublic(req, s, url, h) {
  const b = await body(req), L = langOf(b.lang), say = (en, tr) => (L === 'tr' ? tr : en);
  if (str(b.website)) return json({ ok: true }); // honeypot
  if (await h.limited('treq/' + hash(h.ip), 20, 3600)) return fail(429, say('Too many attempts. Please try again later.', 'Çok fazla deneme. Lütfen biraz sonra tekrar deneyin.'));
  const e0 = await eventFor(s, b); if (!e0) return fail(404, say('This event is not available.', 'Bu etkinlik şu an açık değil.'));
  const le = live(e0), shop = await shopOf(s, e0.id);
  if (!shop.enabled || le.eventStatus === 'cancelled') return fail(409, say('Tickets are not on sale for this event.', 'Bu etkinlik için bilet satışı açık değil.'));
  if (!shop.request) return fail(409, say('Tickets for this event can be bought directly.', 'Bu etkinliğin biletleri doğrudan satın alınabilir.'));
  // the whole person, like every guest form; under the event's age limit nothing is kept
  const me = personIn(b, { L, ev: le, adult: formOf(shop).adult }); if (me.error) return fail(400, me.error);
  if (b.consent !== true) return fail(400, say('Please confirm that you have read the privacy notice.', 'Lütfen aydınlatma metnini okuduğunuzu onaylayın.'));
  // what they would like, read like a basket: types on sale now, within their limits; a table counts as one
  const view = await typesView(s, e0.id), map = await mapOf(s, e0.id), items = [];
  for (const x of Array.isArray(b.items) ? b.items.slice(0, 20) : []) {
    const t = view.find((y) => y.id === x.typeId), tables = t && t.mapped && Array.isArray(x.tables) ? map.tables.filter((tb) => tb.typeId === t.id && x.tables.includes(tb.id)).map((tb) => tb.label) : [], qty = t && t.mapped ? tables.length : int(x.qty, 0, 20); // a table asked for is kept by its name
    if (!qty) continue;
    if (!t || t.hidden || t.state !== 'on') return fail(409, (t ? t.name : say('A ticket', 'Bir bilet')) + say(' is not on sale right now.', ' şu an satışta değil.'));
    if (!t.mapped && (qty < t.min || qty > t.max)) return fail(400, t.name + say(': choose between ' + t.min + ' and ' + t.max + '.', ': ' + t.min + ' ile ' + t.max + ' arasında seçin.'));
    if (t.mapped && qty > t.max) return fail(400, t.name + say(': at most ' + t.max + '.', ': en fazla ' + t.max + '.'));
    items.push({ typeId: t.id, name: t.name, qty, ...(t.addon ? { addon: true } : {}), ...(t.mapped ? { tables } : {}) });
  }
  if (!items.some((i) => !i.addon)) return fail(400, say('Please choose at least one ticket.', 'Lütfen en az bir bilet seçin.'));
  const qty = items.filter((i) => !i.addon).reduce((n, i) => n + i.qty, 0);
  if (qty > 20) return fail(400, say('At most 20 tickets per request.', 'Bir talepte en fazla 20 bilet.'));
  const answers = [];
  for (const q of shop.questions || []) { // the organiser's own questions, asked here too; the answers go on with the order
    const v = str(b.answers && b.answers[q.id], 300);
    if (q.required && !v) return fail(400, say('Please answer: ', 'Lütfen yanıtlayın: ') + q.label);
    if (v && q.options.length && !q.options.includes(v)) return fail(400, say('Please choose one of the options: ', 'Lütfen seçeneklerden birini seçin: ') + q.label);
    if (v) answers.push({ id: q.id, label: q.label, value: v });
  }
  const u = b.utm && typeof b.utm === 'object' ? b.utm : {}, utm = {}; for (const k of ['source', 'medium', 'campaign', 'content']) if (u[k]) utm[k] = str(u[k], 80).toLowerCase();
  const tk = str(b.t, 60), byVenue = tk ? venueOfInvite(e0, tk) : '', owner = tk && !byVenue ? await personalOf(s, e0, tk) : null;
  const rf = b.ref ? await s.get('refs/' + str(b.ref, 20).replace(/[^A-Za-z0-9_-]/g, '')) : null, pm = b.promo ? await s.get('tpromo/' + e0.id + '/' + str(b.promo, 20).toUpperCase().replace(/[^A-Z0-9_-]/g, '')) : null;
  const r = { id: id(), eventId: e0.id, status: 'pending', ...me.p, items, qty, answers, lang: L, utm, via: byVenue ? 'venue' : tk ? 'invite' : 'event-page', ...(byVenue ? { invitedBy: byVenue } : {}),
    referredBy: rf && rf.eventId === e0.id && rf.orderId ? rf.orderId : '', promoter: pm && pm.active ? pm.code : '', marketing: b.marketing === true ? now() : '', createdAt: now(), updatedAt: now() };
  if (owner) markPersonal(r, owner); // through somebody's own link: theirs, or passed on by them
  // one request per e-mail and event; asking again while it waits (or after the link ran out) replaces the old answer
  const mk = 'treqMail/' + e0.id + '/' + hash(r.email);
  if (!(await s.create(mk, { id: r.id }))) {
    const ref = await s.get(mk), old = ref && await s.get(key(e0.id, ref.id));
    if (old) {
      if (old.status === 'bought') return fail(409, say('You already have tickets for this night. You can find them under “My tickets”.', 'Bu gece için biletin zaten var. “Biletlerim”den bulabilirsin.'), { bought: true });
      if (old.status === 'approved' && !over(old)) return fail(409, say('You are already confirmed. Your private link to buy was sent to you on WhatsApp and by email.', 'Zaten onaylandın. Satın alma linkin sana WhatsApp’tan ve e-postayla gönderildi.'), { approved: true });
      if (old.status === 'declined') return json({ ok: true }); // nothing changes: HQ decides again only if it reopens the request
      if (old.grant) { await s.del('invites/' + old.grant.token); old.grant = null; } // the run-out link is gone for good
      Object.assign(old, { ...me.p, items, qty, answers, lang: L, status: 'pending', updatedAt: now(), again: (old.again || 0) + 1 });
      await s.set(key(e0.id, old.id), old); (await import('./push.mjs')).pushTicketRequest({ id: e0.id, title: le.title }, old); return json({ ok: true, again: true });
    }
    await s.set(mk, { id: r.id }); // an old key with no request behind it
  }
  r.contactId = await upsertBuyer(s, me.p, false, '', 'bilet-talebi', 'Bilet talebi');
  if (r.marketing) await formConsent(s, r.contactId, 'Bilet talebi formu · ' + le.title, url.origin, r.phone);
  r.received = await sendTreqReceived(le, r); // "we have your request"; nothing is charged
  await s.set(key(e0.id, r.id), r);
  (await import('./push.mjs')).pushTicketRequest({ id: e0.id, title: le.title }, r);
  return json({ ok: true });
}

/* ---------- HQ: event → Biletler → Bilet talepleri ---------- */
const until = (iso) => { try { return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' }); } catch { return ''; } };
const row = (r, dl) => {
  const dlv = (x) => { const v = dl && x && x.id && dl.m[x.id]; return v ? { ...x, dlv: v.s, dlvAt: v.t, ...(v.s === 'failed' ? { dlvWhy: reasonTr(v.e) } : {}) } : x; }, g = r.grant;
  return { id: r.id, status: r.status === 'approved' && over(r) ? 'expired' : r.status, name: r.name, email: r.email || '', phone: r.phone || '', gender: r.gender || '', birthDate: r.birthDate || '', items: r.items || [], qty: r.qty || 0, answers: r.answers || [], via: r.via || '', invitedBy: r.invitedBy || '', personal: !!r.personal, forwardedByName: r.forwardedByName || '', again: r.again || 0,
    createdAt: r.createdAt, updatedAt: r.updatedAt || '', decidedAt: r.decidedAt || '', decidedBy: r.decidedBy || '', by: r.by || '', received: (r.received || {}).status || '', orderId: r.orderId || '', orderNo: r.orderNo || '', boughtAt: r.boughtAt || '',
    grant: g ? { qty: g.qty, expiresAt: g.expiresAt || '', sentAt: g.sentAt || '', by: g.by || '', opened: g.opened || 0, openedAt: g.openedAt || '', url: r.status === 'declined' ? '' : '/invite?t=' + g.token, wa: dlv(g.wa) || null, mail: g.mail || null } : null };
};
// What a confirmation can carry right now: WhatsApp needs the event's line and the "Bilet talebi onayı" template.
export async function sendState(s, e) {
  const ws = await waSettings(s), line = lineOf(e), tpl = tplFor(ws, 'ticketOk', line), on = waStatus().connected && lineReady(ws, line), wa = on && !!(tpl.projectId && tpl.version), mail = emailStatus().connected;
  return { wa, mail, waWhy: wa ? '' : !waStatus().connected ? 'WhatsApp bağlı değil.' : !lineReady(ws, line) ? LINE_OFF : 'Bilet talebi onayı şablonu Ayarlar → WhatsApp’ta tanımlı değil.', mailWhy: mail ? '' : 'E-posta servisi bağlı değil.', hours: hoursOf(await shopOf(s, e.id)) };
}
export async function requestsView(s, e) {
  const [rs, dl] = await Promise.all([all('treq/' + e.id + '/'), deliveries(s, e.id)]);
  return rs.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((r) => row(r, dl));
}
export async function requestsAdmin(req, parts, url, s, me, e) {
  const m = req.method, shop = await shopOf(s, e.id), le = live(e) || e;
  // Confirms (or sends again) a request: the private link, by every channel that can carry it unless `send` is false.
  // A resend keeps the same link and starts its time again.
  const approve = async (r, b) => {
    if (!live(e)) return fail(409, 'Etkinlik yayında değil; özel link çalışmaz. Önce etkinliği yayınlayın.');
    const same = r.status === 'approved' && r.grant && r.grant.token, tok = same ? r.grant.token : token(24), hrs = 'hours' in b && b.hours !== '' ? int(b.hours, 0, 720, hoursOf(shop)) : hoursOf(shop);
    if (!same) await s.set('invites/' + tok, { eventId: e.id, reqId: r.id });
    r.grant = { ...(same ? r.grant : {}), token: tok, qty: int(b.qty, 1, 20, (same && r.grant.qty) || r.qty || 1), expiresAt: hrs ? new Date(Date.now() + hrs * 36e5).toISOString() : '', sentAt: now(), by: me.name, wa: null, mail: null };
    if (!same) { r.decidedAt = now(); r.decidedBy = me.name; }
    r.status = 'approved'; r.updatedAt = now();
    const link = url.origin + '/invite?t=' + tok, st = await sendState(s, e), go = b.send !== false;
    if (go && st.mail && r.email) r.grant.mail = await sendTreqOk(le, r, link);
    if (go && st.wa && r.phone) { const line = lineOf(e), tpl = tplFor(await waSettings(s), 'ticketOk', line); r.grant.wa = await waSend(s, r.phone, tpl, ticketOkParams(le, r, r.grant.expiresAt ? until(r.grant.expiresAt) : dateEn(le.date) || 'the event'), line, { ev: e.id, kind: 'ticketOk', tq: r.id }); }
    await s.set(key(e.id, r.id), r);
    return json({ request: row(r), url: link, eventTitle: e.title });
  };
  // a private link made by hand for somebody who did not ask through the page (a DM, a friend): no request needed
  if (!parts[3] && m === 'POST') {
    const b = await body(req), name = str(b.name, 120).replace(/\s+/g, ' '), email = b.email ? normEmail(b.email) : '', phone = b.phone ? intlPhone(b.phone) : '';
    if (name.split(' ').length < 2) return fail(400, 'Ad ve soyad girin.');
    if (b.email && !emailOk(email)) return fail(400, 'E-posta geçersiz.');
    if (b.phone && !phone) return fail(400, 'Telefonu ülke koduyla girin (+90…).');
    if (email) { const ref = await s.get('treqMail/' + e.id + '/' + hash(email)), old = ref && await s.get(key(e.id, ref.id)); if (old) return fail(409, 'Bu e-postayla zaten bir talep var (' + old.name + '). Listeden onaylayın ya da yeniden gönderin.'); }
    const w = name.split(' '), r = { id: id(), eventId: e.id, status: 'pending', name, firstName: w.slice(0, -1).join(' '), lastName: w[w.length - 1], email, phone, birthDate: '', gender: '', items: [], qty: int(b.qty, 1, 20, 1), answers: [], lang: b.lang === 'tr' || (b.lang !== 'en' && shop.lang === 'tr') ? 'tr' : 'en', utm: {}, via: 'hq', by: me.name, createdAt: now(), updatedAt: now() };
    if (email) { await s.set('treqMail/' + e.id + '/' + hash(email), { id: r.id }); r.contactId = await upsertBuyer(s, { name, email, phone }, false, '', 'bilet-talebi', 'Bilet talebi (HQ)'); }
    return approve(r, b);
  }
  const r = await s.get(key(e.id, str(parts[3], 40))); if (!r) return fail(404, 'Talep bulunamadı.');
  const act = parts[4];
  if (act === 'approve' && m === 'POST') { if (r.status === 'bought') return fail(409, r.name + ' biletini aldı.'); return approve(r, await body(req)); }
  if (act === 'resend' && m === 'POST') { if (r.status !== 'approved' || !r.grant) return fail(409, 'Önce talebi onaylayın.'); return approve(r, await body(req)); }
  if (act === 'decline' && m === 'POST') { // also takes back a confirmed link that was not used: it stops working at once
    if (r.status === 'bought') return fail(409, r.name + ' biletini aldı; iptal için siparişten iade yapın.');
    if (r.grant) { await s.del('invites/' + r.grant.token); r.grant.revokedAt = now(); }
    Object.assign(r, { status: 'declined', decidedAt: now(), decidedBy: me.name, updatedAt: now() }); await s.set(key(e.id, r.id), r);
    return json({ request: row(r), eventTitle: e.title });
  }
  if (act === 'reopen' && m === 'POST') {
    if (r.status !== 'declined') return fail(409, 'Yalnızca reddedilen bir talep geri alınır.');
    Object.assign(r, { status: 'pending', grant: null, updatedAt: now() }); await s.set(key(e.id, r.id), r);
    return json({ request: row(r), eventTitle: e.title });
  }
  return fail(404, 'Bulunamadı.');
}
