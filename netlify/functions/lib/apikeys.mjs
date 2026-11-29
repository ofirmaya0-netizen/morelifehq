// Access keys: how a program the owner trusts (his own assistant, Jarvis) uses HQ without a browser session.
// A key is shown once, when it is created; only its SHA-256 is stored, so nobody can read a key back out of HQ.
// Each key carries one of the team roles, and every admin route applies that role exactly as it does for a person.
// Keys are created, switched off and deleted by the owner only (see team.mjs → allowed), and a key can never manage
// keys, the team or backups, whatever its role.
import crypto from 'node:crypto';
import { token, id } from './auth.mjs';
import { json, fail, now, str, body } from './util.mjs';
import { ROLES } from './team.mjs';

const PREFIX = 'mlhq_', KEY_ROLES = ['viewer', 'rsvp', 'manager'], MAX_KEYS = 20, SEEN_EVERY = 5 * 60 * 1000;
const digest = (secret) => crypto.createHash('sha256').update(secret).digest('hex');

// The key a request carries, or '' when it carries none (a browser session then decides).
export function bearer(req) {
  const m = (req.headers.get('authorization') || '').match(/^Bearer\s+(\S+)$/i);
  return m && m[1].startsWith(PREFIX) ? m[1] : '';
}
// The key's holder as a user, or null when the key is unknown or switched off.
export async function keyUser(s, secret) {
  if (secret.length < 30 || secret.length > 100) return null;
  const h = digest(secret), ref = await s.get('apikeyHash/' + h), k = ref && await s.get('apikeys/' + ref.id);
  if (!k || !k.active || k.hash !== h || !KEY_ROLES.includes(k.role)) return null;
  if (!k.lastUsedAt || Date.now() - Date.parse(k.lastUsedAt) > SEEN_EVERY) { k.lastUsedAt = now(); await s.set('apikeys/' + k.id, k); } // not on every request
  return { id: 'key:' + k.id, email: '', name: k.name, role: k.role, viaKey: true };
}

const view = (k) => ({ id: k.id, name: k.name, role: k.role, roleLabel: ROLES[k.role].label, active: !!k.active, hint: k.hint, createdAt: k.createdAt, lastUsedAt: k.lastUsedAt || '' });
export async function keysRoute(req, parts, s) {
  const m = req.method;
  if (!parts[1] && m === 'GET') {
    const out = []; for (const key of await s.list('apikeys/')) { const k = await s.get(key); if (k) out.push(view(k)); }
    return json({ keys: out.sort((a, b) => a.createdAt.localeCompare(b.createdAt)), roles: KEY_ROLES.map((r) => ({ key: r, ...ROLES[r] })), base: '/api/hq' });
  }
  if (!parts[1] && m === 'POST') {
    const b = await body(req), name = str(b.name, 60), role = KEY_ROLES.includes(b.role) ? b.role : '';
    if (!name) return fail(400, 'Anahtara bir ad verin (ör. Jarvis).');
    if (!role) return fail(400, 'Bir yetki seçin.');
    if ((await s.list('apikeys/')).length >= MAX_KEYS) return fail(409, 'En fazla ' + MAX_KEYS + ' anahtar olabilir. Kullanılmayanları silin.');
    const secret = PREFIX + token(32), k = { id: id(), name, role, active: true, hash: digest(secret), hint: secret.slice(-4), createdAt: now(), lastUsedAt: '' };
    await s.set('apikeys/' + k.id, k); await s.set('apikeyHash/' + k.hash, { id: k.id });
    return json({ key: view(k), secret }, 201); // the only time the key itself leaves the server
  }
  const k = await s.get('apikeys/' + str(parts[1], 40)); if (!k) return fail(404, 'Anahtar bulunamadı.');
  if (!parts[2] && m === 'PUT') {
    const b = await body(req);
    if ('name' in b) { k.name = str(b.name, 60); if (!k.name) return fail(400, 'Ad boş olamaz.'); }
    if ('role' in b) { if (!KEY_ROLES.includes(b.role)) return fail(400, 'Geçersiz yetki.'); k.role = b.role; }
    if ('active' in b) k.active = !!b.active;
    await s.set('apikeys/' + k.id, k);
    return json({ key: view(k) });
  }
  if (!parts[2] && m === 'DELETE') {
    await s.del('apikeyHash/' + k.hash); await s.del('apikeys/' + k.id);
    return json({ ok: true, deleted: { name: k.name } });
  }
  return fail(404, 'Bulunamadı.');
}
