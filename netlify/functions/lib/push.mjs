// Notifications to the phone (Web Push). HQ installed on the home screen registers the device here; whatever happens
// in HQ that a person would want to hear about (a new request, a sale, a table, a WhatsApp message…) is queued during
// the request with pushQueue() and sent as the request ends (flushPush), so no guest ever waits for a push service.
//
// No outside service and nothing to configure: the signing key pair (VAPID, RFC 8292) is made once and kept in the
// server-side store; the message is encrypted for the device (RFC 8291, aes128gcm) with Node's own crypto. A push
// service only ever sees ciphertext. What a person receives follows their role: the same screens() the menu uses,
// and a member limited to some events hears only about those.
import crypto from 'node:crypto';
import { all, pool } from './store.mjs';
import { screens } from './team.mjs';
import { hash } from './auth.mjs';
import { json, fail, now, str, body } from './util.mjs';

// What can be switched on and off, with the screen a role must have to hear about it. `event`: tied to one event,
// so a member limited to some events gets it for theirs; without it only people who see every event do.
export const KINDS = {
  rsvp: { label: 'Başvurular', text: 'Yeni katılım başvurusu, misafirin kendi iptali, bekleme listesinden gelen', screen: 'rsvp', event: true },
  ticket: { label: 'Bilet satışları', text: 'Ödenen her sipariş', screen: 'satislar', event: true },
  request: { label: 'Bilet talepleri', text: 'Talep ile satışta yeni talep, bekleme listesine yazılanlar', screen: 'satislar', event: true },
  table: { label: 'Masalar', text: 'Masa talebi, ödenen masa, masa önerisine yanıt, süresi dolan ödeme linki, şişe seçimi', screen: 'talepler', event: true },
  club: { label: 'Kulüp', text: 'Yeni başvuru, ödenen üyelik', screen: 'kulup' },
  desk: { label: 'Concierge', text: 'Üyenin mesajı, isteği, seçimi, iptali; cevap bekleyen üye için hatırlatma', screen: 'kulup' },
  enquiry: { label: 'Site talepleri', text: 'İletişim, partnerlik, community kaydı, KVKK başvurusu', screen: 'talepler' },
  message: { label: 'WhatsApp mesajları', text: 'Gelen kutusuna düşen her mesaj', screen: 'mesajlar' },
  team: { label: 'Ekibin yaptıkları', text: 'Ekipten biri HQ’da bir şeyi değiştirdiğinde', screen: 'ekip' },
  tax: { label: 'Muhasebe', text: 'Vergi ve prim son günleri, gelen gider faturaları', screen: 'muhasebe', owner: true },
  system: { label: 'Sistem uyarıları', text: 'Otomatik işler ya da gönderimler aksadığında', owner: true }
};
const MAX_DEVICES = 10, TTL = 24 * 3600, TIMEOUT = 5000;
// The only places a message is ever posted to: the push services of the browsers. A stored address that is anything
// else is refused, so a made-up "device" can never make HQ call an address of someone's choosing.
const SERVICES = [/^fcm\.googleapis\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];
const local = () => !!process.env.HQ_LOCAL_STORE; // tests and the dev server: a stand-in push service on localhost is accepted
export function endpointOk(u) {
  let x; try { x = new URL(String(u || '')); } catch { return false; }
  if (local() && x.protocol === 'http:' && (x.hostname === 'localhost' || x.hostname === '127.0.0.1')) return true;
  return x.protocol === 'https:' && !x.username && !x.password && (!x.port || x.port === '443') && SERVICES.some((r) => r.test(x.hostname));
}

/* ---------- keys and encryption ---------- */
const b64u = (b) => Buffer.from(b).toString('base64url'), unb = (v) => Buffer.from(String(v || ''), 'base64url');
let vapid = null, vapidStore = '';
// The key pair that signs every message (made once per store; the private half never leaves the server).
async function keys(s, storeId) {
  if (vapid && vapidStore === storeId) return vapid;
  let rec = await s.get('config/pushKeys');
  if (!rec || !rec.jwk) {
    const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    await s.create('config/pushKeys', { jwk: privateKey.export({ format: 'jwk' }), at: now() });
    rec = await s.get('config/pushKeys'); // whoever wrote first wins; everyone reads the same pair
  }
  const j = rec.jwk, pub = Buffer.concat([Buffer.from([4]), unb(j.x), unb(j.y)]);
  vapid = { key: crypto.createPrivateKey({ key: j, format: 'jwk' }), pub: b64u(pub) }; vapidStore = storeId;
  return vapid;
}
export const publicKey = async (s, storeId) => (await keys(s, storeId || '')).pub;

const subject = () => 'mailto:' + String(process.env.HQ_NOTIFY_EMAIL || process.env.HQ_ADMIN_EMAIL || 'hello@morelife.events').trim();
function authHeader(k, endpoint) {
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' })), claims = b64u(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject() }));
  const sig = crypto.sign('sha256', Buffer.from(head + '.' + claims), { key: k.key, dsaEncoding: 'ieee-p1363' });
  return 'vapid t=' + head + '.' + claims + '.' + b64u(sig) + ', k=' + k.pub;
}
// RFC 8291: a one-time key agreed with the device's public key, then one aes128gcm record (RFC 8188).
export function encrypt(sub, text) {
  const ua = unb(sub.keys.p256dh), auth = unb(sub.keys.auth);
  if (ua.length !== 65 || ua[0] !== 4 || auth.length !== 16) throw new Error('keys');
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const as = ecdh.getPublicKey(), secret = ecdh.computeSecret(ua), salt = crypto.randomBytes(16);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', secret, auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua, as]), 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce), ct = Buffer.concat([c.update(Buffer.concat([Buffer.from(text, 'utf8'), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([as.length]), as, ct]);
}
// One message to one device. → { ok } | { gone } (the device no longer exists: forget it) | { error }
async function sendOne(k, sub, payload) {
  if (!endpointOk(sub.endpoint)) return { gone: true };
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const r = await fetch(sub.endpoint, { method: 'POST', redirect: 'manual', signal: ctl.signal, body: encrypt(sub, JSON.stringify(payload)),
      headers: { 'content-type': 'application/octet-stream', 'content-encoding': 'aes128gcm', ttl: String(TTL), urgency: 'high', authorization: authHeader(k, sub.endpoint) } });
    if (r.status === 404 || r.status === 410) return { gone: true };
    return r.status >= 200 && r.status < 300 ? { ok: true } : { error: 'HTTP ' + r.status };
  } catch (err) { return { error: err && err.name === 'AbortError' ? 'zaman aşımı' : err && err.message === 'keys' ? 'cihaz anahtarı okunamadı' : 'bağlantı kurulamadı' }; }
  finally { clearTimeout(timer); }
}

/* ---------- who hears what ---------- */
const subKey = (uid, id) => 'push/' + uid + '/' + id;
const devicesOf = (uid) => all('push/' + uid + '/');
const prefsOf = async (s, uid) => { const p = await s.get('pushPrefs/' + uid); return p && Array.isArray(p.off) ? p.off : []; };
// The kinds a person's role lets them hear about at all (the list their settings show).
export function kindsFor(u) {
  const sc = screens(u.role, Array.isArray(u.events));
  return Object.keys(KINDS).filter((k) => (KINDS[k].owner ? u.role === 'owner' : sc.includes(KINDS[k].screen)) && (KINDS[k].event || KINDS[k].owner || !Array.isArray(u.events)));
}
const hears = (u, n) => kindsFor(u).includes(n.kind) && (!Array.isArray(u.events) || (!!n.eventId && u.events.includes(String(n.eventId)))) && n.by !== u.id;
const person = async (s, uid, cache) => {
  if (!cache.has(uid)) {
    const m = uid === 'owner' ? { id: 'owner', role: 'owner', events: null } : await s.get('users/' + uid);
    cache.set(uid, m && (uid === 'owner' || (m.active && m.pass)) ? { id: uid, role: m.role, events: Array.isArray(m.events) ? m.events : null, off: await prefsOf(s, uid) } : null);
  }
  return cache.get(uid);
};

/* ---------- the queue ---------- */
// n: { kind, title, body, url, eventId?, by? (the person who did it: they are not told about their own action) }
const queue = [];
export function pushQueue(n) { if (n && KINDS[n.kind] && n.title && queue.length < 200) queue.push({ ...n, title: str(n.title, 80), body: str(n.body, 180), url: /^\/hq(\?|$)/.test(n.url || '') ? n.url : '/hq' }); }
// Sends what this request queued. Returns null when there is nothing to do, so the caller can skip it entirely.
export function flushPush(s, storeId) {
  if (!queue.length) return null;
  const list = queue.splice(0);
  return (async () => {
    const subs = await all('push/'); if (!subs.length) return { sent: 0 };
    const k = await keys(s, storeId || ''), cache = new Map(), jobs = [];
    for (const sub of subs) {
      const u = await person(s, sub.uid, cache); if (!u) continue;
      for (const n of list) if (hears(u, n) && !u.off.includes(n.kind)) jobs.push({ sub, n });
    }
    let sent = 0;
    await pool(jobs, 8, async ({ sub, n }) => {
      const r = await sendOne(k, sub, { title: n.title, body: n.body, url: n.url, tag: n.kind + (n.eventId ? ':' + n.eventId : n.about ? ':' + n.about : '') });
      if (r.gone) await s.del(subKey(sub.uid, sub.id)); else if (r.ok) sent += 1; else console.error('push', sub.uid, r.error);
    });
    return { sent };
  })().catch((err) => { console.error('push', err); return { sent: 0 }; });
}

/* ---------- a person's own devices (/api/hq/me/push) ---------- */
const view = (d) => ({ id: d.id, name: d.name, createdAt: d.createdAt });
async function state(s, me, storeId) {
  const off = await prefsOf(s, me.id);
  return { key: await publicKey(s, storeId), devices: (await devicesOf(me.id)).sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || '')).map(view), kinds: kindsFor(me).map((k) => ({ id: k, label: KINDS[k].label, text: KINDS[k].text, on: !off.includes(k) })) };
}
export async function pushRoute(req, parts, s, me, storeId) {
  const m = req.method, p2 = parts[2];
  if (!p2 && m === 'GET') return json(await state(s, me, storeId));
  // this device joins: the address and keys the browser was given by its push service
  if (!p2 && m === 'POST') {
    const b = await body(req), sub = b.subscription || {}, ep = str(sub.endpoint, 1000), kk = sub.keys || {};
    if (!endpointOk(ep) || unb(kk.p256dh).length !== 65 || unb(kk.auth).length !== 16) return fail(400, 'Bu cihazın bildirim adresi tanınmadı. Uygulamayı kapatıp açın ve tekrar deneyin.');
    const id = hash(ep).slice(0, 20), had = await s.get(subKey(me.id, id));
    if (!had && (await devicesOf(me.id)).length >= MAX_DEVICES) return fail(409, 'En fazla ' + MAX_DEVICES + ' cihaz eklenebilir. Önce kullanmadığınız birini kaldırın.');
    // one phone belongs to one person: whoever signs in on it and switches notifications on takes it over
    for (const o of await all('push/')) if (o.id === id && o.uid !== me.id) await s.del(subKey(o.uid, o.id));
    await s.set(subKey(me.id, id), { id, uid: me.id, endpoint: ep, keys: { p256dh: str(kk.p256dh, 200), auth: str(kk.auth, 60) }, name: str(b.name, 60) || 'Cihaz', createdAt: (had && had.createdAt) || now(), updatedAt: now() });
    return json({ ...(await state(s, me, storeId)), id }, 201);
  }
  if (p2 === 'prefs' && m === 'PUT') {
    const b = await body(req), mine = kindsFor(me), off = (Array.isArray(b.off) ? b.off : []).map((x) => str(x, 20)).filter((x) => mine.includes(x));
    await s.set('pushPrefs/' + me.id, { off: [...new Set(off)], updatedAt: now() });
    return json(await state(s, me, storeId));
  }
  // a message to this person's own devices only, to see that it arrives
  if (p2 === 'test' && m === 'POST') {
    const subs = await devicesOf(me.id); if (!subs.length) return fail(409, 'Önce bu cihazda bildirimleri açın.');
    const k = await keys(s, storeId || ''); let sent = 0; const errors = [];
    for (const sub of subs) { const r = await sendOne(k, sub, { title: 'More Life HQ', body: 'Bildirimler çalışıyor.', url: '/hq', tag: 'test' }); if (r.gone) await s.del(subKey(sub.uid, sub.id)); else if (r.ok) sent += 1; else errors.push(sub.name + ': ' + r.error); }
    return sent ? json({ ok: true, sent, errors }) : fail(502, 'Bildirim gönderilemedi' + (errors.length ? ' (' + errors[0] + ')' : '') + '. Bildirimleri kapatıp yeniden açın.');
  }
  if (p2 && m === 'DELETE') { await s.del(subKey(me.id, str(p2, 20).replace(/[^A-Za-z0-9_-]/g, ''))); return json(await state(s, me, storeId)); }
  return fail(404, 'Bulunamadı.');
}

/* ---------- what is said ---------- */
const guestsText = (n) => (n > 1 ? ' +' + (n - 1) : '');
const cash = (n, cur) => { try { return new Intl.NumberFormat('tr-TR', { style: 'currency', currency: cur || 'TRY', maximumFractionDigits: n % 1 ? 2 : 0 }).format(n); } catch { return n + ' ' + (cur || ''); } };
export const pushRsvp = (e, r, plus) => pushQueue({ kind: 'rsvp', eventId: e.id, title: 'Yeni başvuru · ' + e.title, body: r.name + guestsText(plus || r.guests), url: '/hq?view=rsvp&event=' + e.id });
export const pushRsvpCancel = (e, r) => pushQueue({ kind: 'rsvp', eventId: e.id, title: 'Misafir iptal etti · ' + e.title, body: r.name + guestsText(r.guests), url: '/hq?view=rsvp&event=' + e.id });
export const pushRsvpOffer = (e, r) => pushQueue({ kind: 'rsvp', eventId: e.id, title: 'Bekleme listesinden geldi · ' + e.title, body: r.name + ' boşalan yeri aldı', url: '/hq?view=rsvp&event=' + e.id });
export function pushOrder(e, o) {
  const qty = (o.items || []).reduce((n, i) => n + (i.addon ? 0 : i.qty), 0), names = (o.items || []).map((i) => i.qty + ' × ' + i.name).join(', ');
  pushQueue({ kind: 'ticket', eventId: e.id, title: 'Bilet satıldı · ' + ((e.live && e.live.title) || e.title), body: o.buyer.name + ' · ' + (names || qty + ' bilet') + ' · ' + cash(o.total, o.currency), url: '/hq?view=etkinlik&id=' + e.id });
}
export const pushTicketRequest = (e, r) => pushQueue({ kind: 'request', eventId: e.id, title: 'Bilet talebi · ' + e.title, body: r.name + (r.qty > 1 ? ' · ' + r.qty + ' bilet' : ''), url: '/hq?view=etkinlik&id=' + e.id });
export const pushWaitlist = (e, w, type) => pushQueue({ kind: 'request', eventId: e.id, title: (w.kind === 'onsale' ? 'Satış açılınca haber ver' : 'Bekleme listesi') + ' · ' + e.title, body: w.name + ' · ' + (w.qty > 1 ? w.qty + ' × ' : '') + type, url: '/hq?view=etkinlik&id=' + e.id });
export function pushEnquiry(q) {
  if (q.kind === 'table') {
    const paid = q.deposit && ['paid', 'partial'].includes(q.deposit.status);
    return pushQueue({ kind: 'table', eventId: q.eventId || '', title: (paid ? 'Masa · ödeme alındı' : 'Masa talebi') + (q.eventTitle ? ' · ' + q.eventTitle : ''), body: q.name + ' · ' + q.party + ' kişi' + (q.pickLabel ? ' · ' + q.pickLabel : '') + (paid ? ' · ' + cash(q.deposit.amount, q.deposit.currency) + (q.split ? ' (' + q.split.paid + '/' + q.split.n + ' pay)' : '') : ''), url: '/hq?view=talepler' });
  }
  pushQueue({ kind: 'enquiry', title: 'Yeni talep · ' + (q.kindLabel || 'Site'), body: q.name + (q.company ? ' · ' + q.company : '') + (q.requestLabel ? ' · ' + q.requestLabel : ''), url: '/hq?view=talepler' });
}
const splitPush = (q, title, body) => pushQueue({ kind: 'table', eventId: q.eventId || '', title: title + (q.eventTitle ? ' · ' + q.eventTitle : ''), body, url: '/hq?view=talepler' });
const splitWho = (q) => (q.pickLabel ? q.pickLabel + ' · ' : '') + q.name + ' · ' + q.split.paid + '/' + q.split.n + ' pay · ' + cash(q.deposit.amount, q.deposit.currency) + ' / ' + cash(q.split.total, q.deposit.currency);
export const pushShare = (q, who) => splitPush(q, q.deposit.status === 'paid' ? 'Masa · ödeme tamamlandı' : 'Masa payı ödendi', who + ' ödedi · ' + splitWho(q));
export const pushSplitLate = (q) => splitPush(q, 'Masa ödemesi tamamlanmadı', splitWho(q) + ' · süre doldu');
export const pushTableOffer = (q, what) => splitPush(q, what === 'accepted' ? 'Masa önerisi kabul edildi' : what === 'late' ? 'Masa linkinin süresi doldu' : q.offer.suggested ? 'Masa önerisi reddedildi' : 'Misafir masadan vazgeçti', q.name + ' · ' + (q.pickLabel || q.offer.table || 'Masa') + ' · ' + q.party + ' kişi');
export const pushBottles = (e, tbl, o, first) => pushQueue({ kind: 'table', eventId: e.id, title: (first ? 'Şişe seçimi' : 'Şişe seçimi değişti') + ' · ' + e.title, body: (tbl.name || tbl.label || 'Masa') + ' · ' + o.bottles + ' şişe', url: '/hq?view=etkinlik&id=' + e.id });
export const pushTableGuest = (e, tbl, who, n, gone) => pushQueue({ kind: 'table', eventId: e.id, title: (tbl.label || 'Masa') + ' · ' + tbl.name + ' · ' + n + '/' + tbl.limit, body: who + (gone ? ' masadan çıkarıldı' : ' masaya eklendi') + ' · ' + e.title, url: '/hq?view=etkinlik&id=' + e.id + '&tab=masalar' });
export const pushClub = (title, body0) => pushQueue({ kind: 'club', title, body: body0, url: '/hq?view=kulup' });
export const pushDesk = (mid, title, body0) => pushQueue({ kind: 'desk', about: mid, title, body: body0, url: '/hq?view=kulup&tab=concierge&uye=' + mid }); // one notice per member: two of them never cover each other
export const pushMessage = (t, text) => pushQueue({ kind: 'message', title: t.name || t.phone, body: text, url: '/hq?view=mesajlar' });
export const pushTeam = (who, line) => pushQueue({ kind: 'team', by: who.id || '', title: (who.name || 'Ekip') + ' · ' + line[0], body: [line[1], line[2]].filter(Boolean).join(' · '), url: '/hq?view=ekip' });
export const pushSystem = (list) => pushQueue({ kind: 'system', title: 'HQ uyarısı', body: list.map((p) => p.title || p.text || p.code).join(' · '), url: '/hq?view=ozet' });
