// What the iPhone app (app/) needs beyond the member page: signing in with a code sent by e-mail, notifications through
// Apple, a member somebody does not want to meet, and leaving for good.
//
// clubCode/<hash of e-mail>     { h, exp, tries }   a six-digit code: ten minutes, five tries, used once
// clubDev/<member>/<hash>       { token, at }       a phone that hears from us
// member.blocked                [member ids]        neither sees the other in lists, albums or waves
//
// Environment, all optional: APPLE_TEAM_ID, APNS_KEY_ID, APNS_KEY (the .p8 text) for notifications and links that open the app;
// CLUB_REVIEW_EMAIL + CLUB_REVIEW_CODE: one member made for Apple's reviewers, who cannot read our mail. Usually opened and closed in
// HQ instead (clubReview { on, email, code, memberId, at }). Neither: no such door.
import http2 from 'node:http2';
import crypto from 'node:crypto';
import { all, pool } from './store.mjs';
import { hash } from './auth.mjs';
import { json, fail, now, str, normEmail, emailOk } from './util.mjs';
import { sendClub } from './email.mjs';

export const APP_ID = 'events.morelife.club';
const same = (a, b) => { const x = Buffer.from(hash(a)), y = Buffer.from(hash(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const reviewFor = async (s, email) => { // the account HQ opened (clubReview), or the one named in the environment
  const r = await s.get('clubReview'); if (r && r.on && r.email === email) return r.code;
  const e = normEmail(process.env.CLUB_REVIEW_EMAIL || ''), c = String(process.env.CLUB_REVIEW_CODE || ''); return e && e === email && /^\d{6}$/.test(c) ? c : '';
};

/* ---------- signing in ---------- */
export async function clubSignIn(what, b, s, set, h, say, findMember, origin) {
  const email = normEmail(b.email), k = 'clubCode/' + hash(email), many = () => fail(429, say('Too many attempts. Please try again later.', 'Çok fazla deneme. Lütfen biraz sonra tekrar dene.'));
  if (!emailOk(email)) return fail(400, say('Please enter a valid email.', 'Lütfen geçerli bir e-posta gir.'));
  if (what === 'code') { // the answer is the same for everyone, so it never tells who is a member
    if (await reviewFor(s, email)) return json({ ok: true }); // Apple's reviewers: no mail goes out, so there is nothing to slow down
    if (await h.limited('clubcode/' + hash(h.ip), 10, 3600) || await h.limited('clubcode-to/' + hash(email), 5, 3600)) return many();
    const m = await findMember(s, email);
    if (m && m.status === 'approved') {
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      await s.set(k, { h: hash(email + '|' + code), exp: Date.now() + 10 * 60000, tries: 0 }); await sendClub('code', m, { origin, name: set.name, code });
    }
    return json({ ok: true });
  }
  const code = str(b.code, 12).replace(/\D/g, ''), no = () => fail(403, say('This code is not right or has expired.', 'Bu kod yanlış ya da süresi dolmuş.')), rv = await reviewFor(s, email);
  // the reviewers share one account and one fixed code: more room, but still a ceiling, or the code could be guessed
  if (rv ? await h.limited('clublogin-rv/' + hash(email), 100, 3600) : await h.limited('clublogin/' + hash(h.ip), 30, 3600) || await h.limited('clublogin-to/' + hash(email), 15, 3600)) return many();
  if (rv) { if (!same(code, rv)) return no(); }
  else {
    const c = await s.get(k); if (!c || c.exp < Date.now() || c.tries >= 5) return no();
    if (code.length !== 6 || !same(c.h, hash(email + '|' + code))) { c.tries += 1; await s.set(k, c); return no(); }
    await s.del(k);
  }
  const m = await findMember(s, email); return m && m.status === 'approved' && m.token ? json({ ok: true, t: m.token }) : no();
}

/* ---------- notifications ---------- */
const devKey = (mid, t) => 'clubDev/' + mid + '/' + hash(t).slice(0, 32);
export async function clubDevice(s, m, b) {
  const t = str(b.token, 200).toLowerCase(); if (!/^[0-9a-f]{64,200}$/.test(t)) return fail(400, 'Bad request');
  if (b.on === false) await s.del(devKey(m.id, t));
  else { for (const k of await s.list('clubDev/')) if (k.endsWith('/' + hash(t).slice(0, 32)) && !k.startsWith('clubDev/' + m.id + '/')) await s.del(k); await s.set(devKey(m.id, t), { token: t, at: now() }); } // one phone, one member
  return json({ ok: true });
}
const dropDevices = async (s, mid) => { for (const k of await s.list('clubDev/' + mid + '/')) await s.del(k); };
let jwt = null;
function bearer() { // Apple wants it renewed between twenty and sixty minutes
  if (jwt && Date.now() - jwt.at < 40 * 60000) return jwt.v;
  const e = (x) => Buffer.from(JSON.stringify(x)).toString('base64url'), head = e({ alg: 'ES256', kid: process.env.APNS_KEY_ID }) + '.' + e({ iss: process.env.APPLE_TEAM_ID, iat: Math.floor(Date.now() / 1000) });
  jwt = { at: Date.now(), v: head + '.' + crypto.sign('sha256', Buffer.from(head), { key: String(process.env.APNS_KEY).replace(/\\n/g, '\n'), dsaEncoding: 'ieee-p1363' }).toString('base64url') }; return jwt.v;
}
export const pushReady = () => !!(process.env.APPLE_TEAM_ID && process.env.APNS_KEY_ID && process.env.APNS_KEY);
// n: { title, body, go: 'desk' | 'night', e?: event id }. Never throws: a notification is an extra, the e-mail still goes.
export async function tellPhones(s, mid, n) {
  try {
    if (!pushReady()) return 0; const ds = await all('clubDev/' + mid + '/'); if (!ds.length) return 0;
    const host = process.env.APNS_HOST || 'https://api.push.apple.com', body = JSON.stringify({ aps: { alert: { title: str(n.title, 80), body: str(n.body, 180) }, sound: 'default' }, go: n.go || '', e: n.e || '' });
    const c = http2.connect(host); let sent = 0; c.on('error', () => {});
    try {
      await pool(ds, 4, (d) => new Promise((done) => {
        const r = c.request({ ':method': 'POST', ':path': '/3/device/' + d.token, authorization: 'bearer ' + bearer(), 'apns-topic': APP_ID, 'apns-push-type': 'alert', 'apns-priority': '10' }); let st = 0, txt = '';
        r.setTimeout(6000, () => { r.close(); done(); }); r.on('response', (x) => { st = x[':status']; }); r.on('data', (x) => { txt += x; }); r.on('error', () => done());
        r.on('end', async () => { if (st === 200) sent += 1; else if (st === 410 || /BadDeviceToken|Unregistered/.test(txt)) await s.del(devKey(mid, d.token)); else console.error('apns', st, txt); done(); }); r.end(body);
      }));
    } finally { c.close(); }
    return sent;
  } catch (err) { console.error('apns', err); return 0; }
}

/* ---------- somebody one does not want to meet ---------- */
export const apart = (a, b) => (a.blocked || []).includes(b.id) || (b.blocked || []).includes(a.id);

// Links in our mails that open the app when it is installed. Without a team there is nothing to say.
export const appLinks = () => (process.env.APPLE_TEAM_ID ? json({ applinks: { apps: [], details: [{ appIDs: [process.env.APPLE_TEAM_ID + '.' + APP_ID], components: [{ '/': '/member', '?': { t: '?*' } }] }] } }) : fail(404, 'Not found'));
export const clubAppErase = async (s, m) => { await dropDevices(s, m.id); if (m.email) await s.del('clubCode/' + hash(m.email)); };
