// What every guest-facing form asks for, since December 2026: first and last name, e-mail, phone, date of birth and
// gender. The invitation and RSVP form, table requests, ticket checkout, the ticket waitlist, the community sign-up and
// the link-in-bio page all read their person through here, so the rule and its messages are the same everywhere.
// Business forms (contact, partnership) and KVKK applications keep their own fields.
import { str, now, normEmail, normPhone, emailOk, intlPhone, PHONE_HINT } from './util.mjs';
import { hash, id } from './auth.mjs';
import { guessGender } from './names.mjs';

// stored as in the CRM: kadin | erkek | diger
const GENDER_IN = { female: 'kadin', kadin: 'kadin', 'kadın': 'kadin', woman: 'kadin', f: 'kadin', k: 'kadin', male: 'erkek', erkek: 'erkek', man: 'erkek', m: 'erkek', e: 'erkek', other: 'diger', diger: 'diger', 'diğer': 'diger', d: 'diger' };
export const genderIn = (v) => GENDER_IN[String(v || '').trim().toLocaleLowerCase('tr')] || '';

// YYYY-MM-DD of a real day, between 1900 and today; anything else is ''
export function birthIn(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || '').trim()); if (!m) return '';
  const [y, mo, d] = [+m[1], +m[2], +m[3]], t = new Date(Date.UTC(y, mo - 1, d));
  if (y < 1900 || t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return '';
  return t.getTime() > Date.now() ? '' : m[0];
}
// full years on a day (YYYY-MM-DD; today when empty)
export function ageOn(birth, day) {
  const b = birthIn(birth); if (!b) return null;
  const on = /^\d{4}-\d{2}-\d{2}$/.test(day || '') ? day : new Date().toISOString().slice(0, 10);
  const [by, bm, bd] = b.split('-').map(Number), [y, m, d] = on.split('-').map(Number);
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}
// The event's age limit as a number: "18+", "+21", "18 yaş", "21 and over" → 18 / 21; adult: the ticket shop's "18+" box.
export function ageLimitOf(e, adult) {
  const m = /(\d{2})/.exec(String((e && e.ageLimit) || '')), n = m ? +m[1] : 0;
  return Math.max(n >= 13 && n <= 30 ? n : 0, adult ? 18 : 0);
}

const T = {
  en: { name: 'Please enter your first and last name.', email: 'Please enter a valid email.', birth: 'Please enter your date of birth.', gender: 'Please choose your gender.', young: (n) => 'Sorry, this event is for guests aged ' + n + ' and over.',
    pName: 'Please enter the first and last name of each guest you are bringing.', pPhone: 'Please enter a phone number with its country code for each guest you are bringing.', pGender: 'Please choose the gender of each guest you are bringing.', pSame: 'Each guest needs a phone number of their own.' },
  tr: { name: 'Lütfen adınızı ve soyadınızı girin.', email: 'Lütfen geçerli bir e-posta girin.', birth: 'Lütfen doğum tarihinizi girin.', gender: 'Lütfen cinsiyetinizi seçin.', young: (n) => 'Bu etkinlik ' + n + ' yaş ve üzeri içindir.',
    pName: 'Lütfen getirdiğiniz her misafirin adını ve soyadını girin.', pPhone: 'Lütfen getirdiğiniz her misafir için ülke koduyla bir telefon numarası girin.', pGender: 'Lütfen getirdiğiniz her misafirin cinsiyetini seçin.', pSame: 'Her misafirin kendi telefon numarası olmalı.' },
};
const PHONE_TR = 'Lütfen telefon numaranızı ülke koduyla girin, örneğin +90 532 123 45 67.';
const clean = (v) => str(v, 60).replace(/[,;\s]+/g, ' ').trim(); // commas separate names in a request's guest list
// first and last name from the form; an older form that still sends one "name" with at least two words is split at the last
export function namesIn(b) {
  let first = clean(b.firstName), last = clean(b.lastName);
  if (!first && !last && b.name) { const w = str(b.name, 120).trim().split(/\s+/); if (w.length > 1) { last = w.pop(); first = w.join(' '); } }
  return { first, last, name: first && last ? first + ' ' + last : '' };
}

// The person of a form: { p } or { error }. ev: the event (its age limit applies), adult: the ticket shop's 18+ setting.
export function personIn(b, { L = 'en', ev = null, adult = false, phone = true } = {}) {
  const t = T[L] || T.en, n = namesIn(b), email = normEmail(b.email), birthDate = birthIn(b.birthDate), gender = genderIn(b.gender);
  if (!n.name) return { error: t.name, field: 'name' };
  if (!emailOk(email)) return { error: t.email, field: 'email' };
  const ph = intlPhone(str(b.phone, 40)); if (phone && !ph) return { error: L === 'tr' ? PHONE_TR : PHONE_HINT, field: 'phone' };
  if (!birthDate) return { error: t.birth, field: 'birthDate' };
  if (!gender) return { error: t.gender, field: 'gender' };
  const lim = ageLimitOf(ev, adult); if (lim && ageOn(birthDate, (ev && ev.date) || '') < lim) return { error: t.young(lim), field: 'birthDate', young: lim };
  return { p: { name: n.name, firstName: n.first, lastName: n.last, email, phone: ph, birthDate, gender } };
}

// The people a guest brings: first and last name, phone and gender each (date of birth and e-mail are theirs to give).
// taken: phone numbers already used in this request (the host's); every guest has a number of their own.
export function plusIn(list, count, { L = 'en', taken = [] } = {}) {
  const t = T[L] || T.en, seen = new Set(taken.filter(Boolean)), out = [];
  const arr = Array.isArray(list) ? list : [];
  for (let k = 0; k < count; k++) {
    const x = arr[k] || {}, n = namesIn(x), ph = intlPhone(str(x.phone, 40)), gender = genderIn(x.gender);
    if (!n.name) return { error: t.pName };
    if (!ph) return { error: t.pPhone };
    if (seen.has(ph)) return { error: t.pSame };
    if (!gender) return { error: t.pGender };
    seen.add(ph); out.push({ name: n.name, phone: ph, gender });
  }
  return { list: out };
}

// What a person says about themselves in a form goes on their CRM card: date of birth and gender (their own answer replaces
// a guess from the name), and a phone or e-mail the card did not have yet, unless another card already uses it.
// soft: someone else said it (a host about the guest they bring), so it only fills what the card does not have.
export async function fillCard(s, cid, p, { soft = false } = {}) {
  const c = cid && await s.get('contacts/' + cid); if (!c || !p) return;
  let ch = false;
  if (p.birthDate && c.birthDate !== p.birthDate && !(soft && c.birthDate)) { c.birthDate = p.birthDate; ch = true; }
  if (p.gender && c.gender !== p.gender && !(soft && c.gender)) { c.gender = p.gender; ch = true; }
  if (p.phone && !c.phone && !(await s.get('contactPhone/' + hash(normPhone(p.phone))))) { c.phone = p.phone; await s.set('contactPhone/' + hash(normPhone(p.phone)), { id: c.id }); ch = true; }
  if (p.email && !c.email && !(await s.get('contactEmail/' + hash(p.email)))) { c.email = p.email; await s.set('contactEmail/' + hash(p.email), { id: c.id }); ch = true; }
  if (ch) { c.updatedAt = now(); await s.set('contacts/' + c.id, c); }
}

// The CRM card of somebody who asked for a place, or gave their details for a table: found by e-mail or phone, else made.
export async function upsertContactFromRsvp(s, r) {
  const hit = (r.email && await s.get('contactEmail/' + hash(r.email))) || (r.phone && await s.get('contactPhone/' + hash(normPhone(r.phone))));
  if (hit) { await fillCard(s, hit.id, r, { soft: !!r.plusOfName }); return hit.id; } // a host's word about their +1 never replaces the +1's own
  const c = { id: id(), name: r.name, email: r.email, phone: r.phone, instagram: '', company: '', tags: ['rsvp'], source: r.plusOfName ? 'RSVP (+1)' : 'RSVP', notes: '', gender: r.gender || guessGender(r.name), ...(r.birthDate ? { birthDate: r.birthDate } : {}), createdAt: now(), updatedAt: now() };
  await s.set('contacts/' + c.id, c); if (c.email) await s.set('contactEmail/' + hash(c.email), { id: c.id });
  if (c.phone) await s.set('contactPhone/' + hash(normPhone(c.phone)), { id: c.id });
  return c.id;
}
