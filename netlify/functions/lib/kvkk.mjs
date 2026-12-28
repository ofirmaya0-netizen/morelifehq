// KVKK (Law 6698) and commercial electronic messages (Law 6563): the records that show people were informed and asked
// before they were advertised to, and the tools that answer a person's request about their own data.
//  · Consent: one record on each CRM person (`c.consent`): marketing permission yes / no, the channels it covers (email,
//    whatsapp), when and where it was given, which version of the consent text (/acik-riza) was shown, and its history.
//    The tags `pazarlama-izni` (yes) and `mesaj-istemiyor` (withdrawn: never messaged) follow the record.
//  · Proof to the person: a permission given on the site is confirmed to their e-mail at once, with a way out (the
//    regulation asks for this within 24 hours), and every invitation e-mail carries a signed one-click opt-out link.
//  · A person's data: everything held about them as one JSON file (KVKK art. 11), and erasure: their records are deleted or
//    anonymised. Sales records stay where a law makes us keep them (tax and commercial books), and the answer says so.
//    An erasure leaves a marker (`kvkkErased/<id>`, hashes only) so a restored backup cannot bring the person back.
import crypto from 'node:crypto';
import { all, pool, storeName } from './store.mjs';
import { now, str, normEmail, normPhone, esc, page, csvCell } from './util.mjs';
import { hash } from './auth.mjs';
import { waThreadKey } from './whatsapp.mjs';
import { sendConsentMail } from './email.mjs';

export const CONSENT_TAG = 'pazarlama-izni', OPT_OUT = 'mesaj-istemiyor';
// The dates of the texts on /kvkk and /acik-riza. A record keeps the version that was shown: change these with the texts.
export const NOTICE_VERSION = '2026-12-24', CONSENT_VERSION = '2026-12-16';
export const CHANNELS = ['email', 'whatsapp'];
export const GONE = 'Silinmiş kişi';
export const LOG_MAX = 40;
const chList = (x) => [...new Set((Array.isArray(x) ? x : []).filter((c) => CHANNELS.includes(c)))];
export const formChannels = (phone) => (normPhone(phone || '').length >= 8 ? ['email', 'whatsapp'] : ['email']);

/* ---------- consent ---------- */
// Where a person stands. A record written here wins; before records existed the tags said it (`pazarlama-izni` came from
// the ticket checkout box, which asked about e-mail only, so an old tag covers e-mail and nothing else).
export function consentOf(c) {
  const k = (c && c.consent) || null, tags = (c && c.tags) || [];
  if (k && typeof k.marketing === 'boolean') return { state: k.marketing ? 'yes' : 'no', channels: k.marketing ? chList(k.channels) : [], at: k.at || '', source: k.source || '', version: k.version || '', log: k.log || [], confirm: k.confirm || null };
  if (tags.includes(OPT_OUT)) return { state: 'no', channels: [], at: '', source: 'Etiket', version: '', log: [], confirm: null };
  if (tags.includes(CONSENT_TAG)) return { state: 'yes', channels: ['email'], at: '', source: 'Etiket (kayıt tutulmadan önce)', version: '', log: [], confirm: null };
  return { state: '', channels: [], at: '', source: '', version: '', log: [], confirm: null };
}
// Does this person's permission cover a message on this channel ('wa' | 'mail')?
export const covers = (c, ch) => { const k = consentOf(c); return k.state === 'yes' && k.channels.includes(ch === 'wa' ? 'whatsapp' : 'email'); };

export function syncTags(c) {
  if (!c.consent || typeof c.consent.marketing !== 'boolean') return c;
  const t = new Set(c.tags || []);
  if (c.consent.marketing) { t.add(CONSENT_TAG); t.delete(OPT_OUT); } else { t.delete(CONSENT_TAG); t.add(OPT_OUT); }
  c.tags = [...t]; return c;
}
// Writes a change onto the contact; the caller saves it. Returns true for a new or wider permission (one to confirm to the person).
// x: { granted, channels, source, by?, note? }. A withdrawal covers every channel and stops all messages (`mesaj-istemiyor`).
export function applyConsent(c, x) {
  const at = now(), was = consentOf(c), granted = !!x.granted, channels = chList(x.channels);
  const entry = { at, granted, channels: granted ? channels : [], source: str(x.source, 120), ...(granted ? { version: CONSENT_VERSION } : {}), ...(x.by ? { by: str(x.by, 80) } : {}), ...(x.note ? { note: str(x.note, 300) } : {}) };
  const log = ((c.consent && c.consent.log) || []).concat(entry).slice(-LOG_MAX);
  let wider = false;
  if (granted) {
    const ch = chList((was.state === 'yes' ? was.channels : []).concat(channels)), prev = was.state === 'yes' && c.consent && c.consent.marketing === true ? c.consent : null;
    wider = was.state !== 'yes' || ch.length > was.channels.length;
    c.consent = { marketing: true, channels: ch, at: prev && !wider ? prev.at : at, source: prev && !wider ? prev.source : entry.source, version: CONSENT_VERSION, log };
  } else c.consent = { marketing: false, channels: [], at, source: entry.source, version: was.version || '', log };
  syncTags(c); c.updatedAt = now();
  return wider;
}
// A box ticked on one of the site's forms: kept on the CRM person and confirmed to them by e-mail (Regulation art. 7/3).
// phone: the number given on the form. A CRM person found by e-mail who has no number yet gets it, so a WhatsApp permission
// always sits next to the number it was given for; without a number of their own, the permission covers e-mail only.
export async function formConsent(s, contactId, source, origin, phone) {
  const c = contactId && await s.get('contacts/' + contactId); if (!c) return null;
  const ph = normPhone(phone || '');
  if (!normPhone(c.phone || '') && /^\+\d{8,15}$/.test(ph) && !(await s.get('contactPhone/' + hash(ph)))) { c.phone = ph; await s.set('contactPhone/' + hash(ph), { id: c.id }); }
  const wider = applyConsent(c, { granted: true, channels: formChannels(normPhone(c.phone || '') === ph ? ph : ''), source });
  if (wider && c.email) {
    const r = await sendConsentMail(c, origin, await optoutUrl(s, origin, c.id)).catch(() => ({ status: 'failed' }));
    c.consent.confirm = { at: now(), status: r.status }; // 'off' when the mail service is not connected: HQ shows it as not confirmed
  }
  await s.set('contacts/' + c.id, c);
  return c;
}

/* ---------- opt-out link ---------- */
// The link carries the CRM id and an HMAC of it, so it needs no stored token and cannot be guessed for somebody else.
const optKeys = {};
async function optKey(s) {
  const n = storeName(); if (optKeys[n]) return optKeys[n];
  if (!(await s.get('config/optoutKey'))) await s.create('config/optoutKey', { k: crypto.randomBytes(32).toString('base64url'), at: now() });
  return (optKeys[n] = (await s.get('config/optoutKey')).k);
}
const sig = (k, cid) => crypto.createHmac('sha256', k).update('optout:' + cid).digest('base64url').slice(0, 32);
export async function optoutUrl(s, origin, cid) { return origin + '/api/public/optout?c=' + encodeURIComponent(cid) + '&t=' + sig(await optKey(s), cid); }
async function optoutOk(s, cid, t) { const want = sig(await optKey(s), cid); return !!t && t.length === want.length && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(want)); }

const optPage = (title, body) => '<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>' + esc(title) + ' — More Life</title><link rel="stylesheet" href="/css/fonts.css"><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0E0B0A;color:#F3EEE6;font:16px/1.55 "Inter Tight",system-ui,sans-serif;padding:24px}main{max-width:460px;background:#17110F;border:1px solid #3a302c;border-radius:20px;padding:28px}h1{font:400 34px/1.1 "Instrument Serif",Georgia,serif;margin:0 0 14px}p{margin:0 0 12px;color:#C9C0B5}p.en{font-size:14px;color:#8F867D}button{min-height:48px;padding:0 20px;border:0;border-radius:12px;background:#F3EEE6;color:#0E0B0A;font:600 16px "Inter Tight",system-ui,sans-serif;cursor:pointer;margin:6px 0 16px}a{color:#F3EEE6}</style></head><body><main>' + body + '<p class="en"><a href="/kvkk">KVKK aydınlatma metni</a> · <a href="/acik-riza">Açık rıza metni</a></p></main></body></html>';
const noStore = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' };
// GET shows a button (mail scanners open links, so opening one never unsubscribes); POST unsubscribes, and is also what a
// mail app's own unsubscribe button sends (RFC 8058 one-click).
export async function optoutRoute(req, s, url) {
  const cid = str(url.searchParams.get('c'), 40), t = str(url.searchParams.get('t'), 60);
  const c = cid && await optoutOk(s, cid, t) ? await s.get('contacts/' + cid) : null;
  if (!c) return page(optPage('Bağlantı geçersiz', '<h1>Bağlantı geçersiz</h1><p>Bu çıkış bağlantısı tanınmadı ya da kişi kaydı artık yok. İleti almak istemiyorsan info@morelife.events adresine yazman yeterli.</p><p class="en">This unsubscribe link is not valid. Write to info@morelife.events and we will stop all messages.</p>'), 404, noStore);
  if (req.method === 'POST') {
    if (consentOf(c).state !== 'no') { applyConsent(c, { granted: false, source: 'E-postadaki çıkış bağlantısı' }); await s.set('contacts/' + c.id, c); }
    return page(optPage('İzin geri alındı', '<h1>İzin geri alındı</h1><p>More Life’tan artık duyuru ve davet almayacaksın. Satın aldığın bir biletle ya da onaylanan bir başvurunla ilgili zorunlu bilgilendirmeler (giriş kartı gibi) gelmeye devam eder.</p><p class="en">You are unsubscribed. You will no longer receive announcements or invitations from More Life. Messages about a ticket or a confirmed place (such as your entry pass) still reach you.</p>'), 200, noStore);
  }
  if (consentOf(c).state === 'no') return page(optPage('Zaten çıktın', '<h1>Zaten çıktın</h1><p>Bu adres için duyuru ve davet izni zaten geri alınmış.</p><p class="en">You are already unsubscribed.</p>'), 200, noStore);
  return page(optPage('Duyurulardan çık', '<h1>Duyurulardan çık</h1><p>More Life’ın etkinlik duyuruları ve davetleri artık gelmesin mi? Bu işlem ücretsizdir ve tüm kanallar (e-posta, WhatsApp) için geçerlidir.</p><form method="post"><button type="submit">Evet, izni geri al</button></form><p class="en">Stop More Life announcements and invitations by email and WhatsApp? Press the button to unsubscribe.</p>'), 200, noStore);
}

/* ---------- a person's data ---------- */
const same = (c) => {
  const email = normEmail(c.email || ''), phone = normPhone(c.phone || '');
  return (x) => !!x && ((x.contactId && x.contactId === c.id) || (!!email && normEmail(x.email || '') === email) || (phone.length >= 8 && normPhone(x.phone || '') === phone));
};
// Everything kept about one CRM person, found by their id, e-mail and phone.
async function findPerson(s, c) {
  const mine = same(c), email = normEmail(c.email || ''), phone = normPhone(c.phone || ''), events = await all('events/');
  const f = { events, rsvps: [], orders: [], tickets: [], waits: [], treqs: [], enquiries: [], threads: [], links: [], audiences: [] };
  await pool(events, 4, async (e) => {
    const [rs, os, ts, ws, tq] = await Promise.all([all('rsvps/' + e.id + '/'), all('orders/' + e.id + '/'), email ? all('tickets/' + e.id + '/') : [], email ? all('twait/' + e.id + '/') : [], all('treq/' + e.id + '/')]);
    for (const r of rs) if (mine(r)) f.rsvps.push({ e, r });
    for (const o of os) if (o.contactId === c.id || mine(o.buyer)) f.orders.push({ e, o });
    for (const t of ts) if (normEmail(t.email || '') === email) f.tickets.push({ e, t });
    for (const w of ws) if (normEmail(w.email || '') === email) f.waits.push({ e, w });
    for (const r of tq) if (mine(r)) f.treqs.push({ e, r }); // ticket requests (tickets sold on request)
    const l = await s.get('pinv/' + e.id + '/' + c.id); if (l) f.links.push({ e, l });
  });
  for (const q of await all('enquiries/')) if (mine(q)) f.enquiries.push(q);
  if (phone.length >= 8) for (const line of ['main', 'private']) { const k = waThreadKey(phone, line), t = await s.get('wathreads/' + k); if (t) f.threads.push({ k, line, t, msgs: await all('wamsgs/' + k + '/') }); }
  for (const a of await all('audiences/')) if (Array.isArray(a.members) && a.members.includes(c.id)) f.audiences.push(a);
  return f;
}
const omit = (o, keys) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => !keys.includes(k)));
export const RECIPIENTS = ['Etkinliğin yapıldığı mekân: misafir ve masa listesi (yalnızca o etkinlik için)', 'iyzico: ödeme', 'Netlify (ABD): barındırma ve veri saklama', 'Resend (ABD): e-posta gönderimi', 'Bird (Hollanda) ve WhatsApp / Meta: WhatsApp mesajları', 'Google (yalnızca analitiğe izin verdiysen): ziyaret ölçümü', 'Mali müşavir ve yetkili kamu kurumları: yasal yükümlülük hâlinde'];
// KVKK art. 11: what is processed about the person, and a copy of it.
export async function personExport(s, c) {
  const f = await findPerson(s, c), k = consentOf(c);
  return {
    generatedAt: now(), controller: 'More Life Events (morelife.events) · info@morelife.events', notice: '/kvkk',
    person: omit(c, ['id', 'consent']),
    marketingPermission: { state: k.state === 'yes' ? 'given' : k.state === 'no' ? 'withdrawn' : 'none', channels: k.channels, since: k.at, source: k.source, consentTextVersion: k.version, confirmation: k.confirm, history: k.log },
    eventRequests: f.rsvps.map(({ e, r }) => ({ event: e.title, date: e.date || '', status: r.status, guests: r.guests, name: r.name, email: r.email, phone: r.phone || '', guestNames: r.guestNames || '', note: r.note || '', showName: !!r.showName, requestedAt: r.createdAt, decidedAt: r.decidedAt || '', checkedInAt: r.checkedInAt || '', via: r.via || '', campaign: r.utm || {}, privacyNotice: r.notice || '', marketingBox: r.marketing === true })),
    orders: f.orders.map(({ e, o }) => ({ event: e.title, date: e.date || '', ...omit(o, ['id', 'token', 'slots', 'tickets', 'eventId', 'contactId', 'answers']) })),
    tickets: f.tickets.map(({ e, t }) => ({ event: e.title, type: t.typeName, name: t.name, status: t.status, checkedInAt: t.checkedInAt || '', orderNo: t.orderNo })),
    ticketWaitlists: f.waits.map(({ e, w }) => ({ event: e.title, name: w.name, qty: w.qty, status: w.status, at: w.at })),
    ticketRequests: f.treqs.map(({ e, r }) => ({ event: e.title, date: e.date || '', status: r.status, tickets: (r.items || []).map((i) => i.qty + ' × ' + i.name).join(', '), name: r.name, email: r.email || '', phone: r.phone || '', birthDate: r.birthDate || '', gender: r.gender || '', answers: (r.answers || []).map((x) => x.label + ': ' + x.value), requestedAt: r.createdAt, decidedAt: r.decidedAt || '', boughtAt: r.boughtAt || '', via: r.via || '', marketingBox: !!r.marketing })),
    enquiries: f.enquiries.map((q) => omit(q, ['id', 'contactId', 'notify', 'idNo', 'offer'])),
    whatsapp: f.threads.map((x) => ({ line: x.line, phone: x.t.phone, profileName: x.t.name || '', messages: x.msgs.sort((a, b) => a.at.localeCompare(b.at)).map((m) => ({ dir: m.dir, at: m.at, kind: m.kind, text: m.text })) })),
    invitations: f.links.map(({ e, l }) => ({ event: e.title, personalLinkSince: l.createdAt })),
    club: await (await import('./club.mjs')).clubExport(s, c),
    lists: f.audiences.map((a) => a.name),
    recipients: RECIPIENTS
  };
}
export async function personErase(s, c, by) {
  const f = await findPerson(s, c), at = now(), done = { rsvps: 0, enquiries: 0, whatsapp: 0, links: 0, lists: 0, waitlists: 0, ticketRequests: 0 }, kept = { orders: f.orders.length, tickets: f.tickets.length, kvkk: 0 };
  // Event requests stay as anonymous numbers (requests, approvals, entries); the person and their entry pass go.
  const gone = new Set(f.rsvps.map((x) => x.r.id));
  for (const { e, r } of f.rsvps) {
    if (r.email) await s.del('rsvpEmail/' + e.id + '/' + hash(r.email));
    if (r.passToken) await s.del('passes/' + r.passToken);
    Object.assign(r, { name: GONE, email: '', phone: '', note: '', guestNames: '', utm: {}, showName: false, passToken: '', contactId: '', erasedAt: at });
    await s.set('rsvps/' + e.id + '/' + r.id, r); done.rsvps += 1;
  }
  // …and other people's requests stop naming them (as the host of a plus-one, or as the person who passed a link on).
  await pool(f.events, 4, async (e) => {
    for (const r of await all('rsvps/' + e.id + '/')) {
      if (gone.has(r.id)) continue;
      let ch = false;
      if (r.plusOf && gone.has(r.plusOf) && r.plusOfName) { r.plusOfName = GONE; ch = true; }
      if ((r.forwardedBy === c.id || (r.referredBy && gone.has(r.referredBy))) && r.forwardedByName) { r.forwardedByName = GONE; ch = true; }
      if (ch) await s.set('rsvps/' + e.id + '/' + r.id, r);
    }
  });
  for (const q of f.enquiries) {
    if (q.kind === 'kvkk') { kept.kvkk += 1; continue; } // the application itself is the proof that it was answered
    Object.assign(q, { name: GONE, email: '', phone: '', instagram: '', company: '', message: '', note: '', contactId: '', erasedAt: at }); delete q.offer;
    await s.set('enquiries/' + q.id, q); done.enquiries += 1;
  }
  for (const x of f.threads) { for (const k of await s.list('wamsgs/' + x.k + '/')) await s.del(k); await s.del('wathreads/' + x.k); done.whatsapp += 1; }
  for (const { e, l } of f.links) {
    await s.del('invites/' + l.token); await s.del('pinv/' + e.id + '/' + c.id); done.links += 1;
    for (const k of await s.list('pinvhits/' + e.id + '/' + c.id + '/')) await s.del(k);
  }
  await pool(f.events, 4, async (e) => { for (const k of await s.list('sent/' + e.id + '/c-' + c.id + '/')) await s.del(k); });
  for (const a of f.audiences) { const cur = await s.get('audiences/' + a.id); if (cur && Array.isArray(cur.members)) { cur.members = cur.members.filter((x) => x !== c.id); await s.set('audiences/' + a.id, cur); done.lists += 1; } }
  for (const { e, w } of f.waits) { await s.del('twait/' + e.id + '/' + w.id); done.waitlists += 1; }
  // Ticket requests stay as anonymous numbers (asked, confirmed, bought); the person and their private link go.
  for (const { e, r } of f.treqs) {
    if (r.email) await s.del('treqMail/' + e.id + '/' + hash(normEmail(r.email)));
    if (r.grant && r.grant.token) await s.del('invites/' + r.grant.token);
    Object.assign(r, { name: GONE, firstName: '', lastName: '', email: '', phone: '', birthDate: '', gender: '', answers: [], utm: {}, contactId: '', grant: r.grant ? { qty: r.grant.qty, sentAt: r.grant.sentAt || '' } : null, orderTok: '', erasedAt: at });
    await s.set('treq/' + e.id + '/' + r.id, r); done.ticketRequests += 1;
  }
  await pool(f.events, 4, async (e) => { for (const r of await all('treq/' + e.id + '/')) if (r.forwardedBy === c.id && r.forwardedByName) { r.forwardedByName = GONE; await s.set('treq/' + e.id + '/' + r.id, r); } });
  done.club = await (await import('./club.mjs')).clubErase(s, c, GONE); // the membership card, page and invitation
  await s.del('loyalty/index'); // nights are counted again without them
  // The record of actions keeps what the team did, without the person's name (a full name only: one word could be anybody's).
  const nm = String(c.name || '').trim(); done.audit = 0;
  if (nm.length >= 5 && /\s/.test(nm)) await pool(await s.list('audit/'), 16, async (k) => {
    const r = await s.get(k); if (!r) return; let ch = false;
    for (const f of ['target', 'detail']) if (typeof r[f] === 'string' && r[f].includes(nm)) { r[f] = r[f].split(nm).join(GONE); ch = true; }
    if (ch) { await s.set(k, r); done.audit += 1; }
  });
  if (c.email) await s.del('contactEmail/' + hash(normEmail(c.email)));
  if (normPhone(c.phone || '').length >= 7) await s.del('contactPhone/' + hash(normPhone(c.phone)));
  await s.del('contacts/' + c.id);
  for (const k of ['birdsync/c/', 'birdq/', 'birdfail/']) await s.del(k + c.id); // HQ's notes about this person's Bird contact; the contact in Bird itself is removed by hand in Bird
  // A marker without the person's details: a backup restored later is cleaned again (see reapplyErasures).
  await s.set('kvkkErased/' + c.id, { at, by: by || '', e: c.email ? hash('e:' + normEmail(c.email)) : '', p: normPhone(c.phone || '').length >= 7 ? hash('p:' + normPhone(c.phone)) : '' });
  return { at, done, kept };
}
// After a backup is restored: the people erased since then are erased again.
export async function reapplyErasures(s) {
  let n = 0;
  for (const k of await s.list('kvkkErased/')) { const cid = k.slice('kvkkErased/'.length), c = await s.get('contacts/' + cid); if (c) { const m = await s.get(k); await personErase(s, c, m && m.by); n += 1; } }
  return n;
}

/* ---------- İYS ---------- */
// The permissions and withdrawals given on the site, one row per address and channel, for uploading to İYS (the national
// register of commercial message permissions). WhatsApp permissions are listed as MESAJ against the phone number.
export function iysRows(contacts, since) {
  const rows = [['ALICI', 'TÜR', 'KAYNAK', 'DURUM', 'İZİN TARİHİ', 'ALICI TİPİ', 'Ad soyad', 'Nereden']];
  const fmt = (iso) => { const d = new Date(Date.parse(iso) + 3 * 3600 * 1000).toISOString(); return d.slice(0, 10) + ' ' + d.slice(11, 19); };
  for (const c of contacts) {
    const k = c.consent; if (!k || typeof k.marketing !== 'boolean' || (since && (k.at || '') < since)) continue;
    const st = k.marketing ? 'ONAY' : 'RET', chans = k.marketing ? k.channels : ['email', 'whatsapp'];
    for (const ch of chans) {
      const to = ch === 'email' ? normEmail(c.email || '') : normPhone(c.phone || '');
      if (!to || (ch === 'whatsapp' && !/^\+\d{8,15}$/.test(to))) continue;
      rows.push([to, ch === 'email' ? 'EPOSTA' : 'MESAJ', /HQ/.test(k.source) ? 'HS_FIZIKSEL_ORTAM' : 'HS_WEB', st, fmt(k.at), 'BIREYSEL', c.name || '', k.source || '']);
    }
  }
  return rows;
}
// The usual CSV guard puts an apostrophe before a leading “+”, which İYS would read as part of the number; a phone that is
// nothing but “+” and digits cannot carry a formula, so it is written as it is. (In Excel, import that column as text.)
export function iysCsv(contacts, since) {
  const cell = (v, i) => (i === 0 && /^\+\d{8,15}$/.test(String(v)) ? String(v) : csvCell(v));
  return new Response('\ufeff' + iysRows(contacts, since).map((r) => r.map(cell).join(',')).join('\r\n'), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="iys-izinler-' + new Date().toISOString().slice(0, 10) + '.csv"', 'cache-control': 'no-store' } });
}

/* ---------- housekeeping ---------- */
// Abuse-limit records (see rateKey in api.mjs) live for the day they count and the next; older ones go, legacy names included.
export async function sweepRate(s) {
  const d = new Date(Date.now() + 3 * 3600 * 1000), today = d.toISOString().slice(0, 10), yday = new Date(d - 864e5).toISOString().slice(0, 10);
  const old = (await s.list('rate/')).filter((k) => !k.startsWith('rate/' + today + '/') && !k.startsWith('rate/' + yday + '/'));
  await pool(old, 16, (k) => s.del(k));
  return old.length;
}
