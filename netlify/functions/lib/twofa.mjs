// Two-step sign-in for the platform owner: a six-digit code from an authenticator app (TOTP, RFC 6238), asked after
// the password. The secret lives in More Life's own store under config/ (never returned once enabled, never in a backup).
// Lost the phone: set HQ_TOTP_DISABLE=1 in the environment, sign in, set it up again, remove the variable.
import crypto from 'node:crypto';
import { json, fail, now, body } from './util.mjs';
import { PRODUCT } from './tenant.mjs';

const KEY = 'config/ownerTotp', B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32 = (buf) => { let bits = '', out = ''; for (const x of buf) bits += x.toString(2).padStart(8, '0'); for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)]; return out; };
const unb32 = (str) => { let bits = ''; for (const c of String(str).toUpperCase().replace(/[^A-Z2-7]/g, '')) bits += B32.indexOf(c).toString(2).padStart(5, '0'); const out = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out); };
export function totp(secret, at = Date.now(), step = 0) {
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(Math.floor(at / 30000) + step));
  const h = crypto.createHmac('sha1', unb32(secret)).update(c).digest(), o = h[h.length - 1] & 15;
  return String(((h[o] & 127) << 24 | h[o + 1] << 16 | h[o + 2] << 8 | h[o + 3]) % 1e6).padStart(6, '0');
}
const matches = (secret, code) => { const v = String(code || '').replace(/\D/g, ''); return v.length === 6 && [-1, 0, 1].some((d) => crypto.timingSafeEqual(Buffer.from(totp(secret, Date.now(), d)), Buffer.from(v))); };
export async function totpRequired(s) { if (process.env.HQ_TOTP_DISABLE === '1') return false; const r = await s.get(KEY); return !!(r && r.enabledAt); }
export async function totpOk(s, code) { const r = await s.get(KEY); return !!(r && r.enabledAt && matches(r.secret, code)); }
// /api/platform/2fa — GET state · POST setup (a new secret to scan) · POST enable { code } · POST disable { code }
export async function twofaRoute(req, parts, s, owner) {
  const m = req.method, r = (await s.get(KEY)) || {};
  if (!parts[1] && m === 'GET') return json({ enabled: !!r.enabledAt, enabledAt: r.enabledAt || '', bypass: process.env.HQ_TOTP_DISABLE === '1' });
  if (m !== 'POST') return fail(405, 'Desteklenmiyor.');
  const b = await body(req);
  if (parts[1] === 'setup') {
    if (r.enabledAt) return fail(409, 'İki adımlı giriş zaten açık. Yenilemek için önce kapatın.');
    const secret = b32(crypto.randomBytes(20)); await s.set(KEY, { secret, pendingAt: now() });
    return json({ secret, uri: 'otpauth://totp/' + encodeURIComponent(PRODUCT() + ' Platform:' + owner.email) + '?secret=' + secret + '&issuer=' + encodeURIComponent(PRODUCT() + ' Platform') });
  }
  if (parts[1] === 'enable') {
    if (r.enabledAt) return fail(409, 'Zaten açık.');
    if (!r.secret || !matches(r.secret, b.code)) return fail(400, 'Kod hatalı. Uygulamadaki güncel altı haneli kodu yazın.');
    await s.set(KEY, { secret: r.secret, enabledAt: now() }); return json({ enabled: true });
  }
  if (parts[1] === 'disable') {
    if (!r.enabledAt) return fail(409, 'Zaten kapalı.');
    if (!matches(r.secret, b.code)) return fail(400, 'Kod hatalı.');
    await s.del(KEY); return json({ enabled: false });
  }
  return fail(404, 'Bulunamadı.');
}
