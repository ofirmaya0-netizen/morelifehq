// Sign-in with a passkey: the fingerprint reader of a Mac (Touch ID), Face ID on a phone, Windows Hello… (WebAuthn).
// A passkey is a key pair made by the device. The private half never leaves it and is only used after the device has
// checked the person's fingerprint or face, so one touch is both steps of the sign-in at once: something the person
// has (the device) and something they are. HQ therefore signs a passkey in without the password and the code.
// The password and the authenticator stay as they are: they are the way in from a device without a passkey, and adding
// a passkey asks for a current authenticator code.
//
// Records: passkey/<uid> holds a person's passkeys (public key, name, counter); pkId/<hash of the credential id> says
// whose a credential is, so the sign-in page needs no e-mail first; pkChal/<challenge> is the minute or so between
// asking the device and its answer. None of them goes into backups (see backup.mjs): a restore never brings a removed
// passkey back.
import crypto from 'node:crypto';
import { hash } from './auth.mjs';
import { now, str } from './util.mjs';

const RP_NAME = 'More Life HQ', MAX_KEYS = 8, CHAL_MIN = 5;
const b64u = (b) => Buffer.from(b).toString('base64url');
const bin = (s) => Buffer.from(String(s || ''), 'base64url');
const sha256 = (b) => crypto.createHash('sha256').update(b).digest();

// The address the passkey belongs to. A passkey made on morelife.events only ever answers to morelife.events.
function rp(req) { const u = new URL(req.url); return { id: u.hostname.replace(/^www\./, ''), origin: u.origin }; }

/* ---------- CBOR: just what an attestation object and a COSE key use ---------- */
function cbor(buf, pos = 0) {
  const first = buf[pos++], major = first >> 5, info = first & 31;
  if (first === undefined) throw new Error('cbor: short');
  let n = info;
  if (info === 24) n = buf.readUInt8(pos++);
  else if (info === 25) { n = buf.readUInt16BE(pos); pos += 2; }
  else if (info === 26) { n = buf.readUInt32BE(pos); pos += 4; }
  else if (info === 27) { n = Number(buf.readBigUInt64BE(pos)); pos += 8; }
  else if (info > 27) throw new Error('cbor: unsupported');
  if (major === 0) return [n, pos];
  if (major === 1) return [-1 - n, pos];
  if (major === 2 || major === 3) { if (pos + n > buf.length) throw new Error('cbor: short'); const b = buf.subarray(pos, pos + n); return [major === 2 ? Buffer.from(b) : b.toString('utf8'), pos + n]; }
  if (major === 4) { const a = []; for (let i = 0; i < n; i++) { let v; [v, pos] = cbor(buf, pos); a.push(v); } return [a, pos]; }
  if (major === 5) { const m = new Map(); for (let i = 0; i < n; i++) { let k, v; [k, pos] = cbor(buf, pos); [v, pos] = cbor(buf, pos); m.set(k, v); } return [m, pos]; }
  if (major === 7) return [info === 21 ? true : info === 20 ? false : null, pos];
  throw new Error('cbor: unsupported');
}

// The device's public key (COSE) as a JWK: ES256 (every Apple, Android and Windows passkey) or RS256 (older Windows Hello).
function coseToJwk(m) {
  const kty = m.get(1), alg = m.get(3);
  if (kty === 2 && alg === -7 && m.get(-1) === 1 && m.get(-2)?.length === 32 && m.get(-3)?.length === 32) return { kty: 'EC', crv: 'P-256', x: b64u(m.get(-2)), y: b64u(m.get(-3)) };
  if (kty === 3 && alg === -257 && m.get(-1)?.length >= 256) return { kty: 'RSA', n: b64u(m.get(-1)), e: b64u(m.get(-2)) };
  return null;
}

/* ---------- what the device sends back ---------- */
// The part every answer has: made for this challenge, on our own address, with the person present and verified.
function readAuthData(ad, rpId) {
  if (!Buffer.isBuffer(ad) || ad.length < 37) return null;
  if (!crypto.timingSafeEqual(ad.subarray(0, 32), sha256(rpId))) return null; // made for another site
  const flags = ad[32];
  return { present: !!(flags & 1), verified: !!(flags & 4), synced: !!(flags & 16), hasKey: !!(flags & 64), counter: ad.readUInt32BE(33), rest: ad.subarray(37) };
}
function parseClientData(raw) { try { const c = JSON.parse(raw.toString('utf8')); return c && typeof c.challenge === 'string' ? c : null; } catch { return null; } }
const clientDataOk = (c, type, origin) => c.type === type && c.origin === origin && c.crossOrigin !== true;

/* ---------- challenges: asked once, answered once, within a few minutes ---------- */
async function newChallenge(s, rec) {
  for (const k of (await s.list('pkChal/')).slice(0, 60)) { const x = await s.get(k); if (!x || Date.parse(x.exp) < Date.now()) await s.del(k); } // abandoned ones
  const c = b64u(crypto.randomBytes(32));
  await s.set('pkChal/' + c, { ...rec, at: now(), exp: new Date(Date.now() + CHAL_MIN * 60000).toISOString() });
  return c;
}
async function takeChallenge(s, c, kind) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(String(c || ''))) return null;
  const k = 'pkChal/' + c, x = await s.get(k);
  if (!x) return null;
  await s.del(k); // one answer per challenge, right or wrong
  return x.kind === kind && Date.parse(x.exp) >= Date.now() ? x : null;
}

/* ---------- records ---------- */
const listOf = async (s, uid) => ((await s.get('passkey/' + uid)) || {}).keys || [];
export const passkeyView = (keys) => (keys || []).map((k) => ({ id: k.pid, name: k.name, createdAt: k.createdAt, lastAt: k.lastAt || '', synced: !!k.synced }));
export const passkeysOf = async (s, uid) => passkeyView(await listOf(s, uid));
// Every passkey of a person goes (their authenticator was reset, or they were removed from the team).
export async function passkeysRemove(s, uid) {
  for (const k of await listOf(s, uid)) await s.del('pkId/' + hash(k.id));
  await s.del('passkey/' + uid);
}

/* ---------- adding one (signed in, after a current authenticator code) ---------- */
export async function registerOptions(s, req, me) {
  const keys = await listOf(s, me.id), r = rp(req);
  if (keys.length >= MAX_KEYS) return { error: 'En fazla ' + MAX_KEYS + ' cihaz eklenebilir. Önce kullanmadığın birini kaldır.' };
  return { publicKey: {
    challenge: await newChallenge(s, { kind: 'reg', uid: me.id }), rp: { id: r.id, name: RP_NAME },
    user: { id: b64u(me.id), name: me.email, displayName: me.name || me.email },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
    excludeCredentials: keys.map((k) => ({ type: 'public-key', id: k.id })), // the same device is not added twice
    attestation: 'none', timeout: 120000
  } };
}
export async function registerFinish(s, req, me, b) {
  const r = rp(req), bad = { error: 'Parmak izi kaydedilemedi. Yeniden deneyin.' };
  try {
    const cd = parseClientData(bin(b.clientDataJSON)); if (!cd) return bad;
    const ch = await takeChallenge(s, cd.challenge, 'reg'); if (!ch || ch.uid !== me.id) return { error: 'Süre doldu. Yeniden deneyin.' };
    if (!clientDataOk(cd, 'webauthn.create', r.origin)) return bad;
    const [att] = cbor(bin(b.attestationObject)), ad = readAuthData(att.get('authData'), r.id);
    if (!ad || !ad.present || !ad.hasKey) return bad;
    if (!ad.verified) return { error: 'Bu cihaz parmak izi, yüz ya da ekran kilidiyle doğrulama yapmadı. Cihazda ekran kilidi açık olmalı.' };
    const idLen = ad.rest.readUInt16BE(16), credId = ad.rest.subarray(18, 18 + idLen);
    if (!idLen || idLen > 1023 || credId.length !== idLen) return bad;
    const [cose] = cbor(ad.rest, 18 + idLen), jwk = coseToJwk(cose); if (!jwk) return { error: 'Bu cihazın anahtar türü desteklenmiyor.' };
    crypto.createPublicKey({ key: jwk, format: 'jwk' }); // a key that cannot be read is refused here, not at the next sign-in
    const id = b64u(credId), rec = (await s.get('passkey/' + me.id)) || { keys: [] };
    if (rec.keys.length >= MAX_KEYS) return { error: 'En fazla ' + MAX_KEYS + ' cihaz eklenebilir.' };
    if (!(await s.create('pkId/' + hash(id), { uid: me.id, at: now() }))) return { error: 'Bu cihaz zaten ekli.' };
    const key = { pid: hash('pk:' + id).slice(0, 12), id, jwk, counter: ad.counter, synced: ad.synced, name: str(b.name, 60) || 'Cihaz', createdAt: now(), lastAt: '' };
    rec.keys.push(key); await s.set('passkey/' + me.id, rec);
    return { ok: true, passkey: passkeyView([key])[0], passkeys: passkeyView(rec.keys) };
  } catch { return bad; }
}
export async function passkeyRemove(s, uid, pid) {
  const rec = await s.get('passkey/' + uid), i = rec && rec.keys ? rec.keys.findIndex((k) => k.pid === pid) : -1;
  if (i < 0) return { error: 'Bulunamadı.' };
  const [gone] = rec.keys.splice(i, 1);
  await s.del('pkId/' + hash(gone.id)); await s.set('passkey/' + uid, rec);
  return { ok: true, name: gone.name, passkeys: passkeyView(rec.keys) };
}

/* ---------- signing in with one ---------- */
// No e-mail is asked: the device offers the passkeys it holds for this address and says whose the chosen one is.
export async function loginOptions(s, req) {
  return { publicKey: { challenge: await newChallenge(s, { kind: 'auth' }), rpId: rp(req).id, userVerification: 'required', allowCredentials: [], timeout: 120000 } };
}
// Returns { uid, name } of the person the passkey belongs to, or { error }. The caller decides whether that account may sign in.
export async function loginFinish(s, req, b) {
  const r = rp(req), bad = { error: 'Parmak iziyle giriş yapılamadı. Şifrenle giriş yap.' };
  try {
    const rawCd = bin(b.clientDataJSON), cd = parseClientData(rawCd); if (!cd) return bad;
    if (!(await takeChallenge(s, cd.challenge, 'auth'))) return { error: 'Süre doldu. Yeniden deneyin.' };
    if (!clientDataOk(cd, 'webauthn.get', r.origin)) return bad;
    const id = b64u(bin(b.id)), own = await s.get('pkId/' + hash(id)); if (!own) return { error: 'Bu cihaz HQ’da kayıtlı değil. Şifrenle giriş yap.', unknown: true };
    const rec = await s.get('passkey/' + own.uid), key = rec && (rec.keys || []).find((k) => k.id === id); if (!key) return bad;
    if (b.userHandle && bin(b.userHandle).toString('utf8') !== own.uid) return bad;
    const rawAd = bin(b.authenticatorData), ad = readAuthData(rawAd, r.id);
    if (!ad || !ad.present || !ad.verified) return bad; // the fingerprint (or face, or device PIN) is the second step: without it, no sign-in
    if (!crypto.verify('sha256', Buffer.concat([rawAd, sha256(rawCd)]), crypto.createPublicKey({ key: key.jwk, format: 'jwk' }), bin(b.signature))) return bad;
    // A device that counts its uses must count upwards; a copy of the key would fall behind. (Synced passkeys always say 0.)
    if ((ad.counter || key.counter) && ad.counter <= key.counter) return { ...bad, cloned: true, uid: own.uid, name: key.name };
    key.counter = ad.counter; key.lastAt = now(); key.synced = ad.synced; await s.set('passkey/' + own.uid, rec);
    return { uid: own.uid, name: key.name };
  } catch { return bad; }
}
