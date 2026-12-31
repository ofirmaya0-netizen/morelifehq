// Two-step sign-in. After the password, HQ asks for the 6-digit code of an authenticator app on the person's phone
// (TOTP, RFC 6238: Google Authenticator, Microsoft Authenticator, 1Password, the iPhone Passwords app…) or for one of
// their one-time recovery codes. Every browser sign-in passes this step, the owner's too; it cannot be switched off.
// Access keys (Jarvis) are separate credentials and do not sign in through here.
//
// Records: mfa/<uid> holds a person's authenticator (its key sealed with AES-256-GCM, the last code step used, and the
// hashes of their recovery codes); mfaTicket/<random> is the few minutes between a correct password and the code.
// Neither prefix goes into backups (see backup.mjs), so no download or restore ever carries or rolls back a key.
import crypto from 'node:crypto';
import { token, hash } from './auth.mjs';
import { now, str } from './util.mjs';
import { storeName } from './store.mjs';
import { passkeysRemove } from './passkey.mjs';

export const ISSUER = 'More Life HQ';
const STEP = 30, DIGITS = 6, WINDOW = 1; // a code is good for its own 30 seconds and one step either side (a phone clock a little off)
const TICKET_MIN = { code: 5, setup: 15, move: 15 }, MAX_TRIES = 5, RECOVERY_COUNT = 10;
export const MFA_LIMITS = { tries: MAX_TRIES, recovery: RECOVERY_COUNT };

/* ---------- base32 + TOTP ---------- */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function b32encode(buf) {
  let out = '', bits = 0, val = 0;
  for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } val &= (1 << bits) - 1; }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
export function b32decode(s) {
  const c = String(s || '').toUpperCase().replace(/[^A-Z2-7]/g, ''), out = []; let bits = 0, val = 0;
  for (const ch of c) { val = (val << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } val &= (1 << bits) - 1; }
  return Buffer.from(out);
}
export function hotp(key, counter) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', key).update(msg).digest(), o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 10 ** DIGITS).padStart(DIGITS, '0');
}
const stepAt = (ms) => Math.floor(ms / 1000 / STEP);
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
// The step a typed code belongs to, or -1. `after`: the last step already used, so a code works once (no replay).
export function matchStep(key, code, after = -1, at = Date.now()) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return -1;
  const t = stepAt(at); let hit = -1;
  for (let s = t - WINDOW; s <= t + WINDOW; s++) if (same(hotp(key, s), c) && s > after && hit < 0) hit = s; // every candidate is compared, whatever matches
  return hit;
}
export const looksLikeTotp = (code) => /^\d{6}$/.test(String(code || '').replace(/\s/g, ''));

/* ---------- recovery codes ---------- */
const RC_ALPHA = 'abcdefghjkmnpqrstuvwxyz23456789'; // no 0/o, 1/l/i: easy to read back from paper
const rcNorm = (c) => String(c || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const rcHash = (c) => crypto.createHash('sha256').update('mlhq-recovery:' + rcNorm(c)).digest('hex');
function newRecovery() {
  const codes = [];
  while (codes.length < RECOVERY_COUNT) { let x = ''; for (let i = 0; i < 10; i++) x += RC_ALPHA[crypto.randomInt(RC_ALPHA.length)]; codes.push(x.slice(0, 5) + '-' + x.slice(5)); }
  return codes;
}

/* ---------- the authenticator key, sealed at rest ---------- */
// A random 256-bit key made once and kept server-side (config/ is never backed up or sent to a browser).
const sealKeys = {};
async function sealKey(s) {
  const n = storeName(); if (sealKeys[n]) return sealKeys[n];
  let rec = await s.get('config/mfaKey');
  if (!rec || !rec.k) { await s.create('config/mfaKey', { k: crypto.randomBytes(32).toString('base64'), at: now() }); rec = await s.get('config/mfaKey'); }
  return (sealKeys[n] = Buffer.from(rec.k, 'base64'));
}
export async function seal(s, text) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', await sealKey(s), iv), enc = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}
export async function unseal(s, blob) {
  const [iv, tag, enc] = String(blob || '').split('.').map((x) => Buffer.from(x, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', await sealKey(s), iv); d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}

/* ---------- records ---------- */
export const mfaOf = (s, uid) => s.get('mfa/' + uid);
export const mfaView = (rec) => (rec && rec.secret ? { on: true, since: rec.enabledAt, recoveryLeft: (rec.recovery || []).length, lastAt: rec.lastAt || '', movedAt: rec.movedAt || '' } : { on: false });
// Resetting someone's authenticator (a lost phone, the owner's HQ_2FA_RESET) also removes their passkeys: the lost device may hold one.
export async function mfaRemove(s, uid) { await s.del('mfa/' + uid); await passkeysRemove(s, uid); }

// What a new authenticator needs: the otpauth link, its QR (a PNG data URL) and the key in groups of four for typing in.
async function setupInfo(secret, email) {
  const label = encodeURIComponent(ISSUER + ':' + email), uri = 'otpauth://totp/' + label + '?secret=' + secret + '&issuer=' + encodeURIComponent(ISSUER) + '&algorithm=SHA1&digits=6&period=30';
  const { default: QR } = await import('qrcode');
  return { uri, key: secret.match(/.{1,4}/g).join(' '), qr: await QR.toDataURL(uri, { margin: 2, width: 440, errorCorrectionLevel: 'M', color: { dark: '#0E0B0A', light: '#FFFFFF' } }), account: email };
}

/* ---------- tickets: the minutes between the password and the code ---------- */
async function newTicket(s, rec) {
  for (const k of (await s.list('mfaTicket/')).slice(0, 60)) { const x = await s.get(k); if (!x || Date.parse(x.exp) < Date.now()) await s.del(k); } // abandoned ones
  const t = token(24); await s.set('mfaTicket/' + t, { ...rec, tries: 0, at: now(), exp: new Date(Date.now() + TICKET_MIN[rec.kind] * 60000).toISOString() });
  return t;
}
export async function readTicket(s, t, kinds) {
  const k = 'mfaTicket/' + str(t, 60), x = t ? await s.get(k) : null;
  if (!x || !kinds.includes(x.kind)) return null;
  if (Date.parse(x.exp) < Date.now()) { await s.del(k); return null; }
  return { key: k, x };
}

// Right after a correct password (or a password set through a one-time link). Nothing is signed in yet.
// who: { id: 'owner' | member id, email }. Returns what the sign-in page shows next.
export async function secondStep(s, who) {
  const rec = await mfaOf(s, who.id);
  if (rec && rec.secret) return { step: 'code', ticket: await newTicket(s, { uid: who.id, kind: 'code' }), recoveryLeft: (rec.recovery || []).length, account: who.email };
  const secret = b32encode(crypto.randomBytes(20));
  return { step: 'setup', ticket: await newTicket(s, { uid: who.id, kind: 'setup', secret: await seal(s, secret) }), ...(await setupInfo(secret, who.email)) };
}

// Checks the code typed for a ticket. Returns { ok, how, recovery?, recoveryLeft } or { error, status, restart?, left? }.
// A ticket allows five tries; after that the password has to be typed again.
export async function checkTicket(s, tk, code) {
  const { key, x } = tk; x.tries = (x.tries || 0) + 1;
  if (x.tries > MAX_TRIES) { await s.del(key); return { error: 'Çok fazla hatalı kod. Güvenlik için yeniden giriş yapın.', status: 429, restart: true, locked: true, uid: x.uid }; }
  await s.set(key, x);
  const left = MAX_TRIES - x.tries, wrong = { error: 'Kod tutmadı. Uygulamadaki güncel kodu yazın.' + (left ? '' : ' Bir sonraki hatada yeniden giriş yapmanız gerekecek.'), status: 400, left };
  if (x.kind === 'setup') { // the first code proves the phone holds the key
    const st = matchStep(b32decode(await unseal(s, x.secret)), code);
    if (st < 0) return wrong;
    const codes = newRecovery();
    await s.set('mfa/' + x.uid, { secret: x.secret, enabledAt: now(), lastStep: st, lastAt: now(), recovery: codes.map(rcHash), recoveryAt: now() });
    await s.del(key);
    return { ok: true, how: 'setup', recovery: codes, recoveryLeft: codes.length, uid: x.uid };
  }
  const rec = await mfaOf(s, x.uid);
  if (!rec || !rec.secret) { await s.del(key); return { error: 'Doğrulayıcı sıfırlanmış. Yeniden giriş yapın.', status: 401, restart: true }; }
  let how = 'totp';
  if (looksLikeTotp(code)) {
    const st = matchStep(b32decode(await unseal(s, rec.secret)), code, rec.lastStep ?? -1);
    if (st < 0) return wrong;
    rec.lastStep = st;
  } else {
    const i = (rec.recovery || []).indexOf(rcHash(code));
    if (!rcNorm(code) || i < 0) return { ...wrong, error: 'Kurtarma kodu tutmadı ya da daha önce kullanılmış.' + (left ? '' : ' Bir sonraki hatada yeniden giriş yapmanız gerekecek.') };
    rec.recovery.splice(i, 1); how = 'recovery'; // each recovery code works once
  }
  rec.lastAt = now(); await s.set('mfa/' + x.uid, rec); await s.del(key);
  return { ok: true, how, recoveryLeft: rec.recovery.length, uid: x.uid };
}

/* ---------- inside HQ: the person's own security settings ---------- */
// A current code from the authenticator, checked without a ticket (for changes made while signed in).
async function currentCode(s, uid, code) {
  const rec = await mfaOf(s, uid); if (!rec || !rec.secret) return { error: 'İki adımlı doğrulama kurulu değil.' };
  const st = matchStep(b32decode(await unseal(s, rec.secret)), code, rec.lastStep ?? -1);
  if (st < 0) return { error: 'Kod tutmadı. Doğrulayıcı uygulamadaki güncel kodu yazın.' };
  rec.lastStep = st; return { rec };
}
// For a change that only asks "is it really you": the code is checked and used up.
export async function confirmCode(s, uid, code) { const r = await currentCode(s, uid, code); if (r.error) return r; await s.set('mfa/' + uid, r.rec); return { ok: true }; }
export async function renewRecovery(s, uid, code) {
  const r = await currentCode(s, uid, code); if (r.error) return r;
  const codes = newRecovery(); r.rec.recovery = codes.map(rcHash); r.rec.recoveryAt = now(); await s.set('mfa/' + uid, r.rec);
  return { recovery: codes };
}
// Moving to a new phone: a current code first, then the new key, which is saved only once the new phone shows a right code.
export async function startMove(s, who, code) {
  const r = await currentCode(s, who.id, code); if (r.error) return r;
  await s.set('mfa/' + who.id, r.rec);
  const secret = b32encode(crypto.randomBytes(20));
  return { ticket: await newTicket(s, { uid: who.id, kind: 'move', secret: await seal(s, secret) }), ...(await setupInfo(secret, who.email)) };
}
export async function finishMove(s, who, t, code) {
  const tk = await readTicket(s, t, ['move']); if (!tk || tk.x.uid !== who.id) return { error: 'Süre doldu. Baştan başlayın.', restart: true };
  tk.x.tries = (tk.x.tries || 0) + 1;
  if (tk.x.tries > MAX_TRIES) { await s.del(tk.key); return { error: 'Çok fazla hatalı kod. Baştan başlayın.', restart: true }; }
  await s.set(tk.key, tk.x);
  const st = matchStep(b32decode(await unseal(s, tk.x.secret)), code);
  if (st < 0) return { error: 'Kod tutmadı. Yeni telefondaki uygulamanın kodunu yazın.' };
  const rec = await mfaOf(s, who.id); if (!rec) return { error: 'İki adımlı doğrulama kurulu değil.', restart: true };
  rec.secret = tk.x.secret; rec.lastStep = st; rec.movedAt = now(); await s.set('mfa/' + who.id, rec); await s.del(tk.key);
  return { ok: true };
}

/* ---------- the owner's way back in ---------- */
// If the owner loses both the phone and the recovery codes: set HQ_2FA_RESET in Netlify to a new value and deploy.
// At the next correct password the owner's authenticator is cleared once (and every owner session ends), and a new one is set up.
export async function ownerBreakGlass(s) {
  const v = str(process.env.HQ_2FA_RESET, 300); if (!v) return false;
  const oa = (await s.get('config/ownerAuth')) || {}, mark = hash('reset:' + v);
  if (oa.resetSeen === mark) return false;
  await mfaRemove(s, 'owner'); oa.resetSeen = mark; oa.sv = (oa.sv || 0) + 1; oa.resetAt = now(); await s.set('config/ownerAuth', oa);
  return true;
}
