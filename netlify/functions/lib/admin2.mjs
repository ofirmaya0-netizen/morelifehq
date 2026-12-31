// Admin API, part 2: CRM, tasks, website content, SEO, campaign links, marketing reports, settings.
// Reached only from adminApi() in api.mjs, i.e. after the session and same-origin checks.
import { guessGender } from './names.mjs';
import crypto from 'node:crypto';
import { all, pool, allContacts, deployCtx } from './store.mjs';
import { id, hash } from './auth.mjs';
import { json, fail, now, str, int, emailOk, normEmail, normPhone, intlPhone, tagList, body, ipOf, istToday, csv, slugify } from './util.mjs';
import { seoInput, eventSeo, homeSeo, eventJsonLd, orgJsonLd, isListed, live, isDirty, DEFAULT_SEO_SETTINGS, SITE_URL } from './model.mjs';
import { HOME_FIELDS, homeDefaults } from './render.mjs';
import { SCHEMA_VERSION } from './migrations.mjs';
import { SITE_HTML } from './site-html.mjs';
import { offerTable } from './tableoffer.mjs';
import { emailStatus, confirmMail, sendConfirm } from './email.mjs';
import { waStatus, waSettings, waChannels, waSend, confirmParams, confirmText, channelId, lineOf, lineName, lineReady, tplFor, TPL_KEYS, LINE_OFF } from './whatsapp.mjs';
import { connect as hookConnect, disconnect as hookDisconnect, hookStatus } from './inbox.mjs';
import { eventSales, splitExtend, tableMoney, refundTable } from './tickets.mjs';
import { hitsOf } from './hits.mjs';
import { seatPick, unseatRequest, planFor, limitsOf, overLimit } from './venue.mjs';
import { openTable, closeTable, reopenTable, tableUrl } from './tableguests.mjs';
import { inScope, scopedTo, logAudit } from './team.mjs';
import { consentOf, applyConsent, syncTags, personExport, personErase, iysCsv, GONE, CONSENT_TAG, OPT_OUT, LOG_MAX } from './kvkk.mjs';

/* ---------- CRM ---------- */
const C_TEXT = { name: 120, email: 200, phone: 40, instagram: 80, company: 120, source: 80, notes: 4000 };
// City and gender are fields of their own. They used to arrive as tags from imported files (“istanbul”, “kız”), which made
// the tag list a mix of places, genders and real tags.
export const GENDERS = { kadin: 'Kadın', erkek: 'Erkek', diger: 'Diğer' };
const lowTr = (v) => String(v == null ? '' : v).normalize('NFC').replace(/İ/g, 'i').toLocaleLowerCase('tr').replace(/i\u0307/g, 'i').replace(/\s+/g, ' ').trim();
export function genderOf(v) {
  const k = lowTr(v).replace(/[^a-zçğıöşü]/g, '');
  if (['kadin', 'kadın', 'kiz', 'kız', 'kz', 'k', 'f', 'female', 'woman', 'w', 'bayan', 'girl'].includes(k)) return 'kadin'; // “kz”: a “kız” whose ı a wrongly read file lost
  if (['erkek', 'e', 'm', 'male', 'man', 'bay', 'boy'].includes(k)) return 'erkek';
  if (['diger', 'diğer', 'd', 'other', 'nonbinary', 'nonbinari'].includes(k)) return 'diger';
  return '';
}
// A date of birth as HQ keeps it (YYYY-MM-DD), from what a person or a file wrote: 1995-05-31, 31.05.1995, 31/05/1995, 31-5-95
export function birthOf(v) {
  const t = String(v == null ? '' : v).trim(); if (!t) return '';
  let y, m, d, x;
  if ((x = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/.exec(t))) [y, m, d] = [+x[1], +x[2], +x[3]];
  else if ((x = /^(\d{1,2})[-./](\d{1,2})[-./](\d{2}|\d{4})$/.exec(t))) { [d, m, y] = [+x[1], +x[2], +x[3]]; if (y < 100) y += y > (new Date().getFullYear() % 100) ? 1900 : 2000; }
  else return '';
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (y < 1900 || dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d || dt.getTime() > Date.now()) return '';
  return dt.toISOString().slice(0, 10);
}
// One way of writing each place: Turkish spelling for Turkish places, a district under its city, the usual forms merged.
const CITY_FIX = { istanbul: 'İstanbul', 'ıstanbul': 'İstanbul', izmir: 'İzmir', izmit: 'İzmit', iskenderun: 'İskenderun', mugla: 'Muğla', 'muğla/bodrum': 'Bodrum', 'mugla/bodrum': 'Bodrum', 'muğla bodrum': 'Bodrum', 'mugla bodrum': 'Bodrum', 'bodrum/muğla': 'Bodrum', 'bodrum, muğla': 'Bodrum',
  cesme: 'Çeşme', gocek: 'Göcek', nyc: 'New York', ny: 'New York', 'new york city': 'New York', 'new york, ny': 'New York', brooklyn: 'New York', manhattan: 'New York', londres: 'London', londra: 'London', 'münih': 'Munich', 'milan': 'Milano',
  sariyer: 'İstanbul', 'sarıyer': 'İstanbul', 'beşiktaş': 'İstanbul', besiktas: 'İstanbul', 'kadıköy': 'İstanbul', kadikoy: 'İstanbul', 'şişli': 'İstanbul', sisli: 'İstanbul', 'beyoğlu': 'İstanbul', beyoglu: 'İstanbul', 'üsküdar': 'İstanbul', uskudar: 'İstanbul', bebek: 'İstanbul', etiler: 'İstanbul', nisantasi: 'İstanbul', 'nişantaşı': 'İstanbul',
  portugak: 'Portugal', 'gramado - brasil': 'Gramado', 'são paulo': 'São Paulo', 'sao paulo': 'São Paulo' };
export function cityName(v) {
  const raw = String(v == null ? '' : v).normalize('NFC').replace(/\u0307/g, '').replace(/\s+/g, ' ').trim().slice(0, 80); if (!raw) return '';
  const k = lowTr(raw); if (CITY_FIX[k]) return CITY_FIX[k];
  if (raw !== raw.toLocaleLowerCase('tr') && raw !== raw.toLocaleUpperCase('tr')) return raw; // written with capitals by someone: kept as written
  const loc = /[çğıöşü]/.test(k) ? 'tr' : 'en';
  return k.split(' ').map((w) => w.split('-').map((x) => (x ? x[0].toLocaleUpperCase(loc) + x.slice(1) : x)).join('-')).join(' ');
}
// loose: a file being imported; a date of birth it cannot read is left out instead of stopping the row
function contactInput(b, prev = {}, { loose = false } = {}) {
  const c = { ...prev };
  for (const f of Object.keys(C_TEXT)) if (f in b) c[f] = f === 'email' ? normEmail(b[f]) : str(b[f], C_TEXT[f]);
  if ('city' in b) c.city = cityName(b.city);
  if ('gender' in b) c.gender = genderOf(b.gender);
  if ('birthDate' in b) { const bd = birthOf(b.birthDate); if (b.birthDate && !bd && !loose) return { error: 'Doğum tarihi geçerli değil (gün.ay.yıl).' }; c.birthDate = bd; }
  if ('tags' in b) c.tags = tagList(b.tags);
  if (!c.name && !c.email) return { error: 'İsim veya e-posta gerekli.' };
  if (c.email && !emailOk(c.email)) return { error: 'E-posta geçersiz.' };
  if (!c.name) c.name = c.email;
  return { contact: c };
}
const emailKey = (e) => 'contactEmail/' + hash(e), phoneKey = (p) => 'contactPhone/' + hash(normPhone(p));
async function owners(s, c) { // who already owns this e-mail / phone
  const byE = c.email ? await s.get(emailKey(c.email)) : null, byP = c.phone && normPhone(c.phone).length >= 7 ? await s.get(phoneKey(c.phone)) : null;
  return { byE: byE && byE.id, byP: byP && byP.id };
}
async function saveContact(s, c, prev) {
  if (prev && prev.email && prev.email !== c.email) await s.del(emailKey(prev.email));
  if (prev && prev.phone && normPhone(prev.phone) !== normPhone(c.phone || '')) await s.del(phoneKey(prev.phone));
  await s.set('contacts/' + c.id, c);
  if (c.email) await s.set(emailKey(c.email), { id: c.id });
  if (c.phone && normPhone(c.phone).length >= 7) await s.set(phoneKey(c.phone), { id: c.id });
}
const matchC = (c, q, tag) => (!q || [c.name, c.email, c.phone, c.instagram, c.company, c.source, c.city, GENDERS[c.gender], (c.tags || []).join(' '), c.notes].join(' ').toLocaleLowerCase('tr').includes(q)) && (!tag.length || tag.some((x) => (c.tags || []).includes(x))); // several tags: anyone carrying at least one of them

/* ---------- duplicate cards and clean-up ---------- */
// The same person on two or more cards (two imports, an RSVP whose number was written another way…). A shared phone or
// e-mail is a sure sign. A shared full name is one only when nothing on the cards disagrees: two people can carry the same
// name, so cards with the same name but a different number or e-mail are offered as “maybe” and left for HQ to decide.
const fold = (n) => String(n || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/[^a-z0-9]+/g, ' ').trim();
const nameKey = (n) => { if (String(n || '').includes('@')) return ''; const k = fold(n); return k.split(' ').filter((w) => w.length >= 2).length >= 2 ? k : ''; };
const phoneOf = (c) => { const p = normPhone((c && c.phone) || ''); return p.replace(/\D/g, '').length >= 8 ? p : ''; };
const mailOf = (c) => normEmail((c && c.email) || '');
// How well a name is written: capitals, Turkish letters, no characters broken by a wrong file encoding.
const nameQ = (n) => { n = String(n || '').trim(); if (!n || n.includes('@')) return -9; let q = /[_�?]/.test(n) ? -6 : 0; if (n === n.toLocaleLowerCase('tr')) q -= 3; else if (n.length > 3 && n === n.toLocaleUpperCase('tr')) q -= 1; return q + Math.min(3, (n.match(/[çğıöşüÇĞİÖŞÜ]/g) || []).length); };
const hasRecord = (c) => !!(c && c.consent && typeof c.consent.marketing === 'boolean');
const cardScore = (c) => (phoneOf(c) ? 8 : 0) + (mailOf(c) ? 4 : 0) + (hasRecord(c) ? 2 : 0) + (c.instagram ? 1 : 0) + (c.company ? 1 : 0) + Math.min((c.tags || []).length, 5) * 0.2 + nameQ(c.name) * 0.05;
// Who on a group of cards is surely the same person as card k: linked by the same phone or e-mail, or by the same name
// where neither the number nor the e-mail disagrees. Values: 'keep' | 'phone' | 'email' | 'name'.
function sureOf(k, cards) {
  let P = phoneOf(k), E = mailOf(k); const names = new Set([nameKey(k.name)].filter(Boolean)), out = new Map([[k.id, 'keep']]);
  for (let again = true; again;) {
    again = false;
    for (const c of cards) {
      if (out.has(c.id)) continue;
      const p = phoneOf(c), e = mailOf(c), nk = nameKey(c.name);
      const why = p && p === P ? 'phone' : e && e === E ? 'email' : nk && names.has(nk) && (!p || !P) && (!e || !E) ? 'name' : '';
      if (!why) continue;
      out.set(c.id, why); if (!P) P = p; if (!E) E = e; if (nk) names.add(nk); again = true;
    }
  }
  return out;
}
const pubCard = (c) => ({ id: c.id, name: c.name || '', email: c.email || '', phone: c.phone || '', instagram: c.instagram || '', source: c.source || '', tags: c.tags || [], createdAt: c.createdAt || '', consent: consentOf(c).state });
function duplicateGroups(list) {
  const up = list.map((_, i) => i), find = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  for (const key of [phoneOf, mailOf, (c) => nameKey(c.name)]) {
    const first = new Map();
    list.forEach((c, i) => { const k = key(c); if (!k) return; if (!first.has(k)) { first.set(k, i); return; } const a = find(first.get(k)), b = find(i); if (a !== b) up[b] = a; });
  }
  const comps = new Map(); list.forEach((c, i) => { const r = find(i); if (!comps.has(r)) comps.set(r, []); comps.get(r).push(c); });
  const groups = [];
  for (const cards of comps.values()) {
    if (cards.length < 2) continue;
    // the card to keep: the one most of the others are surely the same person as, then the most complete one, then the oldest
    let best = null;
    for (const k of cards) {
      const set = sureOf(k, cards), sc = cardScore(k), at = k.createdAt || '';
      if (!best || set.size > best.set.size || (set.size === best.set.size && (sc > best.sc || (sc === best.sc && (at < best.at || (at === best.at && k.id < best.k.id)))))) best = { k, set, sc, at };
    }
    const k = best.k, P = phoneOf(k), E = mailOf(k);
    const members = [k].concat(cards.filter((c) => c !== k).sort((a, b) => (best.set.has(b.id) - best.set.has(a.id)) || (a.createdAt || '').localeCompare(b.createdAt || ''))).map((c) => {
      const why = best.set.get(c.id);
      if (why) return { ...pubCard(c), link: why };
      const reason = phoneOf(c) && P && phoneOf(c) !== P ? 'Aynı isim, farklı telefon' : mailOf(c) && E && mailOf(c) !== E ? 'Aynı isim, farklı e-posta' : 'Gruptaki başka bir kartla bağlantılı';
      return { ...pubCard(c), link: 'maybe', reason };
    });
    groups.push({ keep: k.id, sure: members.every((x) => x.link !== 'maybe'), members });
  }
  groups.sort((a, b) => a.members[0].name.localeCompare(b.members[0].name, 'tr'));
  const extra = groups.reduce((n, g) => n + g.members.length - 1, 0), sureN = groups.reduce((n, g) => n + g.members.filter((x) => x.link !== 'maybe' && x.link !== 'keep').length, 0);
  return { groups, totals: { groups: groups.length, cards: extra + groups.length, sure: sureN, maybe: extra - sureN } };
}
// One card made of several: the kept card's own details stay, the gaps are filled from the others, and whatever the others
// say differently (another number, e-mail or way of writing the name) goes into the notes so nothing is lost.
function mergedCard(k, rs) {
  const all = [k].concat(rs), m = { ...k }, kk = nameKey(k.name);
  let nm = k.name; for (const c of (kk ? all.filter((c) => nameKey(c.name) === kk) : all)) if (nameQ(c.name) > nameQ(nm)) nm = c.name;
  m.name = String(nm || k.name || '').trim();
  const P = phoneOf(k) || all.map(phoneOf).find(Boolean) || '';
  if (P) { const same = all.filter((c) => phoneOf(c) === P).map((c) => String(c.phone).trim()); m.phone = same.find((x) => x.startsWith('+')) || (/^\+\d{8,15}$/.test(P) ? P : same[0]); } // written in full (+90…) when any card or the number itself allows
  if (!mailOf(k)) m.email = all.map(mailOf).find(Boolean) || '';
  for (const f of ['instagram', 'company', 'city', 'gender', 'birthDate']) if (!m[f]) m[f] = (all.find((c) => c[f]) || {})[f] || '';
  const notes = [], add = (t) => { t = String(t || '').trim(); if (t && !notes.includes(t)) notes.push(t); };
  for (const c of all) add(c.notes);
  const mf = fold(m.name);
  for (const c of rs) {
    if (phoneOf(c) && phoneOf(c) !== phoneOf(m)) add('Diğer telefon: ' + String(c.phone).trim());
    if (mailOf(c) && mailOf(c) !== mailOf(m)) add('Diğer e-posta: ' + mailOf(c));
    const cf = fold(c.name); if (cf && !String(c.name).includes('@') && !mf.includes(cf) && !cf.includes(mf)) add('Diğer isim: ' + String(c.name).trim());
  }
  m.notes = notes.join('\n').slice(0, C_TEXT.notes);
  m.tags = [...new Set(all.flatMap((c) => c.tags || []))];
  // Marketing permission: the latest statement on any of the cards stands, with every card's history kept. Without a
  // record on any card, a "do not message" tag outweighs a permission tag.
  const last = (c) => { const g = (c.consent.log || []).map((x) => x.at || '').sort().pop() || ''; return g > (c.consent.at || '') ? g : c.consent.at || ''; };
  const recs = all.filter(hasRecord).sort((a, b) => last(b).localeCompare(last(a)));
  if (recs.length) {
    const seen = new Set(), log = all.flatMap((c) => (c.consent && c.consent.log) || []).sort((a, b) => String(a.at || '').localeCompare(String(b.at || ''))).filter((x) => { const s = JSON.stringify(x); if (seen.has(s)) return false; seen.add(s); return true; });
    m.consent = { ...recs[0].consent, log: log.slice(-LOG_MAX) }; syncTags(m);
  } else if (m.tags.includes(OPT_OUT)) m.tags = m.tags.filter((t) => t !== CONSENT_TAG);
  const born = all.map((c) => c.createdAt).filter(Boolean).sort()[0]; if (born) m.createdAt = born;
  m.updatedAt = now();
  return m;
}
// After cards are merged, whatever pointed at a removed card points at the kept one: lists, event requests, orders, table
// requests, WhatsApp threads, personal invitation links (their opens and the "sent" marks come along, so nobody is invited twice).
async function repointCards(s, to, names) {
  for (const a of await all('audiences/')) if (Array.isArray(a.members) && a.members.some((x) => to.has(x))) {
    const seen = new Set(), members = [];
    for (const x of a.members) { const y = to.get(x) || x; if (!seen.has(y)) { seen.add(y); members.push(y); } }
    await s.set('audiences/' + a.id, { ...a, members, updatedAt: now() });
  }
  const swap = (o, fields) => { let ch = false; for (const f of fields) if (o[f] && to.has(o[f])) { o[f] = to.get(o[f]); ch = true; } return ch; };
  await pool(await all('events/'), 4, async (e) => {
    for (const r of await all('rsvps/' + e.id + '/')) if (swap(r, ['contactId', 'inviteOf', 'forwardedBy'])) await s.set('rsvps/' + e.id + '/' + r.id, r);
    for (const o of await all('orders/' + e.id + '/')) if (swap(o, ['contactId'])) await s.set('orders/' + e.id + '/' + o.id, o);
  });
  for (const q of await all('enquiries/')) if (swap(q, ['contactId', 'inviteOf', 'forwardedBy'])) await s.set('enquiries/' + q.id, q);
  for (const k of await s.list('wathreads/')) { const t = await s.get(k); if (t && swap(t, ['contactId'])) await s.set(k, t); }
  for (const k of await s.list('pinv/')) { // pinv/<event>/<card>
    const [, eid, cid] = k.split('/'); if (!to.has(cid)) continue;
    const kid = to.get(cid), rec = await s.get(k); if (!rec || await s.get('pinv/' + eid + '/' + kid)) continue; // the kept card has a link of its own: both links go on working as they are
    await s.set('pinv/' + eid + '/' + kid, { ...rec, contactId: kid, name: names.get(kid) || rec.name });
    const ref = rec.token && await s.get('invites/' + rec.token); if (ref && ref.contactId === cid) await s.set('invites/' + rec.token, { ...ref, contactId: kid });
    for (const h of await s.list('pinvhits/' + eid + '/' + cid + '/')) { await s.set('pinvhits/' + eid + '/' + kid + '/' + h.split('/').pop(), (await s.get(h)) || { at: now() }); await s.del(h); }
    await s.del(k);
  }
  for (const k of await s.list('sent/')) { // sent/<event>/c-<card>/<kind>: the person was reached, whichever card it was through
    const p = k.split('/'); if (p.length < 4 || !p[2].startsWith('c-') || !to.has(p[2].slice(2))) continue;
    await s.create('sent/' + p[1] + '/c-' + to.get(p[2].slice(2)) + '/' + p.slice(3).join('/'), (await s.get(k)) || { at: now() });
  }
}
// Takes cards out of the CRM: the card, its e-mail and phone index (when they still point at it) and its place on uploaded
// lists. Event requests, orders and messages are records of their own and stay.
const keysOf = (c) => [...new Set([c.email ? emailKey(c.email) : '', mailOf(c) ? emailKey(mailOf(c)) : '', c.phone && normPhone(c.phone).length >= 7 ? phoneKey(c.phone) : ''].filter(Boolean))];
async function dropCards(s, cards) {
  const gone = new Set(cards.map((c) => c.id));
  await pool(cards, 16, async (c) => {
    for (const key of keysOf(c)) { const x = await s.get(key); if (x && x.id === c.id) await s.del(key); }
    await s.del('contacts/' + c.id);
  });
  for (const a of await all('audiences/')) if (Array.isArray(a.members) && a.members.some((x) => gone.has(x))) await s.set('audiences/' + a.id, { ...a, members: a.members.filter((x) => !gone.has(x)), updatedAt: now() });
}
const lacking = (miss) => (c) => (miss === 'telefon' ? !hasPhone(c) : miss === 'iletisim' ? !hasPhone(c) && !c.email : true);
// ?sehir=<city> and ?cinsiyet=kadin|erkek|diger|yok, on the list and the CSV export
const placed = (url) => { const city = lowTr(url.searchParams.get('sehir')), g = url.searchParams.get('cinsiyet') || ''; return (c) => (!city || lowTr(c.city) === city) && (!g || (g === 'yok' ? !GENDERS[c.gender] : c.gender === g)); };
const countBy = (list, f) => { const o = {}; for (const c of list) { const k = f(c); if (k) o[k] = (o[k] || 0) + 1; } return Object.keys(o).sort((a, b) => o[b] - o[a] || a.localeCompare(b, 'tr')).map((name) => ({ name, count: o[name] })); };

async function contacts(req, parts, url, s, me) {
  const m = req.method;
  if (parts[0] === 'contacts.csv') {
    const q = (url.searchParams.get('q') || '').toLocaleLowerCase('tr'), tag = url.searchParams.getAll('tag').filter(Boolean), lacks = lacking(url.searchParams.get('eksik')), at = placed(url);
    const rows = (await allContacts()).filter((c) => matchC(c, q, tag) && lacks(c) && at(c)).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
    return csv('kisiler.csv', [['Ad Soyad', 'E-posta', 'Telefon', 'Şehir', 'Cinsiyet', 'Doğum tarihi', 'Instagram', 'Şirket', 'Etiketler', 'Kaynak', 'Not', 'Eklendi']].concat(rows.map((c) => [c.name, c.email, c.phone, c.city || '', GENDERS[c.gender] || '', c.birthDate || '', c.instagram, c.company, (c.tags || []).join(', '), c.source, c.notes, c.createdAt])));
  }
  if (!parts[1] && m === 'GET') {
    const list = (await allContacts()).slice().sort((a, b) => a.name.localeCompare(b.name, 'tr')), miss = url.searchParams.get('eksik') || '', lacks = lacking(miss), at = placed(url), narrowed = miss || url.searchParams.get('sehir') || url.searchParams.get('cinsiyet');
    if (!url.searchParams.has('limit')) return json({ contacts: narrowed ? list.filter((c) => lacks(c) && at(c)) : list });
    // One page at a time for the CRM screen: search and tag filter run here, the browser only ever holds what it shows.
    const q = (url.searchParams.get('q') || '').trim().toLocaleLowerCase('tr'), tag = url.searchParams.getAll('tag').filter(Boolean), limit = int(url.searchParams.get('limit'), 1, 200, 100), offset = int(url.searchParams.get('offset'), 0, 1e6), tags = {};
    for (const c of list) for (const x of c.tags || []) tags[x] = (tags[x] || 0) + 1;
    const hit = list.filter((c) => matchC(c, q, tag) && lacks(c) && at(c)), noPhone = list.filter((c) => !hasPhone(c));
    const genders = { kadin: 0, erkek: 0, diger: 0, yok: 0 }; for (const c of list) genders[GENDERS[c.gender] ? c.gender : 'yok'] += 1;
    return json({ contacts: hit.slice(offset, offset + limit), matched: hit.length, total: list.length, noPhone: noPhone.length, noPhoneMail: noPhone.filter((c) => c.email).length, cities: countBy(list, (c) => c.city), genders, next: offset + limit < hit.length ? offset + limit : null, tags: Object.keys(tags).sort((a, b) => a.localeCompare(b, 'tr')).map((name) => ({ name, count: tags[name] })) });
  }
  if (!parts[1] && m === 'POST') {
    const r = contactInput(await body(req)); if (r.error) return fail(400, r.error);
    const o = await owners(s, r.contact); if (o.byE || o.byP) return fail(409, 'Bu e-posta veya telefonla bir kişi zaten var.', { existingId: o.byE || o.byP });
    const c = { tags: [], notes: '', source: 'Elle eklendi', ...r.contact, id: id(), createdAt: now(), updatedAt: now() };
    await saveContact(s, c, null); return json({ contact: c }, 201);
  }
  if (parts[1] === 'import' && m === 'POST') {
    // A big file is handled in windows: the client sends every row each time (so duplicates inside the file are judged
    // against the whole file) plus `from`/`size`, and only that window touches storage. Storage calls run in parallel;
    // one call per row in sequence made a 2,000-row file outlast the function's time limit.
    const b = await body(req), rows = Array.isArray(b.rows) ? b.rows.slice(0, 5000) : [], seen = new Set();
    // `audienceId`: an uploaded list (an audience with `members`). Everyone in the file who is, or now becomes, a CRM person is put on it.
    const aud = b.audienceId ? await s.get('audiences/' + str(b.audienceId, 40)) : null;
    if (b.audienceId && !(aud && Array.isArray(aud.members))) return fail(404, 'Yüklenecek kitle bulunamadı.');
    const from = int(b.from, 0, rows.length), to = b.size ? Math.min(rows.length, from + int(b.size, 1, 500, 250)) : rows.length, out = [];
    for (const [n, raw] of rows.slice(0, to).entries()) {
      const r = contactInput(raw && typeof raw === 'object' ? raw : {}, {}, { loose: true }), line = n + 2, keep = n >= from; // line in the file, header is line 1
      if (r.error) { if (keep) out.push({ line, status: 'invalid', reason: r.error, row: raw }); continue; }
      const c = r.contact, ek = c.email, pk = c.phone ? normPhone(c.phone) : '';
      if ((ek && seen.has('e' + ek)) || (pk && seen.has('p' + pk))) { if (keep) out.push({ line, status: 'duplicate-in-file', row: c }); continue; }
      if (ek) seen.add('e' + ek); if (pk) seen.add('p' + pk);
      if (keep) out.push({ line, status: 'new', row: c });
    }
    await pool(out.filter((o) => o.status === 'new'), 24, async (o) => {
      const h = await owners(s, o.row);
      if (h.byE && h.byP && h.byE !== h.byP) { o.status = 'conflict'; o.reason = 'E-posta bir kişiyle, telefon başka bir kişiyle eşleşiyor.'; return; }
      const hitId = h.byE || h.byP; if (!hitId) return;
      const ex = await s.get('contacts/' + hitId);
      if (ex) { o.status = 'match'; o.match = { id: ex.id, name: ex.name }; o.ex = ex; }
      else o.reuseId = hitId; // an earlier import stopped between the index and the record: finish that person instead of losing them
    });
    const totals = { new: 0, match: 0, conflict: 0, duplicateInFile: 0, invalid: 0 };
    for (const o of out) totals[o.status === 'duplicate-in-file' ? 'duplicateInFile' : o.status] += 1;
    const page = { total: rows.length, next: to < rows.length ? to : null };
    const view = (o) => ({ line: o.line, status: o.status, reason: o.reason, row: o.row, match: o.match });
    if (!b.commit) return json({ totals, rows: out.slice(0, 500).map(view), ...page });
    let created = 0, updated = 0;
    await pool(out, 16, async (o) => {
      if (o.status === 'new') {
        const c = { tags: [], notes: '', ...o.row, gender: o.row.gender || guessGender(o.row.name), source: o.row.source || 'CSV içe aktarma', id: o.reuseId || id(), createdAt: now(), updatedAt: now() };
        // index first: if the request dies here, the next run finds the index and completes the record, so no one is created twice
        if (c.email) await s.set(emailKey(c.email), { id: c.id });
        if (c.phone && normPhone(c.phone).length >= 7) await s.set(phoneKey(c.phone), { id: c.id });
        await s.set('contacts/' + c.id, c); created += 1; o.cid = c.id;
      } else if (o.status === 'match') { // never overwrite: only add tags the person does not have yet
        o.cid = o.ex.id;
        const ex = o.ex, add = (o.row.tags || []).filter((t) => !(ex.tags || []).includes(t)), fill = ['city', 'gender', 'birthDate'].filter((f) => o.row[f] && !ex[f]);
        if (add.length || fill.length) { ex.tags = (ex.tags || []).concat(add); for (const f of fill) ex[f] = o.row[f]; syncTags(ex); ex.updatedAt = now(); await s.set('contacts/' + ex.id, ex); updated += 1; } // a file never overrides a consent record, a city, a gender or a birth date
      }
    });
    let added;
    if (aud) { // windows arrive one after another, so reading and writing the list here loses nobody; a repeated window adds nobody twice
      const cur = (await s.get('audiences/' + aud.id)) || aud, have = new Set(cur.members), fresh = [...new Set(out.map((o) => o.cid).filter(Boolean))].filter((i) => !have.has(i));
      added = fresh.length;
      if (added) await s.set('audiences/' + cur.id, { ...cur, members: cur.members.concat(fresh).slice(0, LIST_MAX), updatedAt: now() });
    }
    return json({ ok: true, created, updated, totals, ...(aud ? { added } : {}), ...page });
  }
  if (parts[1] === 'duplicates' && m === 'GET') return json(duplicateGroups(await allContacts()));
  // Merges duplicate cards: { groups: [{ keep, remove: [ids] }] }, at most 100 groups a call.
  if (parts[1] === 'merge' && m === 'POST') {
    const b = await body(req), used = new Set(), plan = [];
    for (const g of Array.isArray(b.groups) ? b.groups.slice(0, 100) : []) {
      const keep = str(g && g.keep, 40), rm = [...new Set((Array.isArray(g && g.remove) ? g.remove : []).map((x) => str(x, 40)).filter(Boolean))].filter((x) => x !== keep).slice(0, 20);
      if (!keep || !rm.length) continue;
      if ([keep].concat(rm).some((x) => used.has(x))) return fail(400, 'Bir kart aynı anda iki birleştirmede olamaz.');
      [keep].concat(rm).forEach((x) => used.add(x)); plan.push({ keep, rm });
    }
    if (!plan.length) return fail(400, 'Birleştirilecek kart seçin.');
    const to = new Map(), names = new Map(), done = [];
    await pool(plan, 6, async ({ keep, rm }) => {
      const k = await s.get('contacts/' + keep), rs = (await pool(rm, 8, (x) => s.get('contacts/' + x))).filter(Boolean);
      if (!k || !rs.length) return;
      const mc = mergedCard(k, rs), mine = new Set(keysOf(mc));
      await saveContact(s, mc, k); // the kept card is written first: if anything stops halfway, nothing is lost, the copies are only still there
      for (const c of rs) {
        await s.del('contacts/' + c.id);
        for (const key of keysOf(c)) { const x = await s.get(key); if (x && x.id === c.id) { if (mine.has(key)) await s.set(key, { id: mc.id }); else await s.del(key); } }
        to.set(c.id, mc.id);
      }
      names.set(mc.id, mc.name); done.push(mc.name);
    });
    if (to.size) await repointCards(s, to, names);
    return json({ groups: done.length, removed: to.size, names: done.sort((x, y) => x.localeCompare(y, 'tr')) });
  }
  // Deletes cards from the CRM: { ids }, at most 500 a call. A card holding a marketing permission or an opt-out is kept:
  // that is proof to keep (Law 6563, İYS); a person's own deletion request goes through the KVKK erase on their card.
  if (parts[1] === 'delete' && m === 'POST') {
    const b = await body(req), ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map((x) => str(x, 40)).filter(Boolean))].slice(0, 500);
    if (!ids.length) return fail(400, 'Silinecek kişi seçin.');
    const cards = (await pool(ids, 16, (x) => s.get('contacts/' + x))).filter(Boolean), kept = cards.filter((c) => consentOf(c).state), go = cards.filter((c) => !consentOf(c).state);
    await dropCards(s, go);
    return json({ deleted: go.length, kept: kept.length, keptNames: kept.slice(0, 5).map((c) => c.name), missing: ids.length - cards.length });
  }
  // Tags that were really places or genders become the person's city and gender, and leave the tag list:
  // { cityTags: [tag], genderTags: { tag: 'kadin' | 'erkek' }, dropTags: [tag], dryRun }. At most 400 people a call; `left` says how many remain.
  if (parts[1] === 'retag' && m === 'POST') {
    const b = await body(req), list = (x) => new Set((Array.isArray(x) ? x : []).map((t) => str(t, 40)).filter(Boolean).slice(0, 1000));
    const cityT = list(b.cityTags), dropT = list(b.dropTags), genT = new Map(Object.entries(b.genderTags && typeof b.genderTags === 'object' ? b.genderTags : {}).map(([t, g]) => [str(t, 40), genderOf(g)]).filter(([t, g]) => t && g));
    if (!cityT.size && !genT.size && !dropT.size) return fail(400, 'Taşınacak etiket seçin.');
    const plan = { people: 0, city: 0, gender: 0, dropped: 0, otherCity: 0, genderClash: 0 }, places = {}, todo = [];
    for (const c of await allContacts()) {
      const t = c.tags || []; if (!t.some((x) => cityT.has(x) || genT.has(x) || dropT.has(x))) continue;
      const n = { ...c, tags: t.filter((x) => !cityT.has(x) && !genT.has(x) && !dropT.has(x)), updatedAt: now() }, notes = [];
      const ps = [...new Set(t.filter((x) => cityT.has(x)).map(cityName).filter(Boolean))], gs = [...new Set(t.filter((x) => genT.has(x)).map((x) => genT.get(x)))];
      for (const x of t) if (cityT.has(x)) { const k = x + ' → ' + cityName(x); places[k] = (places[k] || 0) + 1; }
      if (!n.city && ps.length) { n.city = ps[0]; plan.city += 1; }
      const other = ps.filter((x) => x !== n.city); if (other.length) { notes.push('Diğer şehir: ' + other.join(', ')); plan.otherCity += 1; }
      if (gs.length > 1) { notes.push('Cinsiyet etiketleri çelişiyordu: ' + t.filter((x) => genT.has(x)).join(', ')); plan.genderClash += 1; } // not guessed
      else if (!n.gender && gs.length) { n.gender = gs[0]; plan.gender += 1; }
      if (notes.length) n.notes = [n.notes].concat(notes).filter(Boolean).join('\n').slice(0, C_TEXT.notes);
      plan.dropped += t.filter((x) => dropT.has(x)).length; plan.people += 1; todo.push(n);
    }
    const mapping = Object.keys(places).sort((a, b) => places[b] - places[a]).map((k) => ({ tag: k.split(' → ')[0], city: k.split(' → ')[1], count: places[k] }));
    if (b.dryRun) return json({ plan, mapping });
    const now1 = todo.slice(0, 400); await pool(now1, 16, (c) => s.set('contacts/' + c.id, c));
    return json({ plan, done: now1.length, left: todo.length - now1.length });
  }
  // The permissions given or withdrawn (since a date), laid out for the İYS bulk upload.
  if (parts[1] === 'consents.csv' && m === 'GET') return iysCsv(await allContacts(), /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('since') || '') ? url.searchParams.get('since') : '');
  const c = await s.get('contacts/' + parts[1]); if (!c) return fail(404, 'Kişi bulunamadı.');
  // Marketing permission set in HQ: a yes needs a note saying how it was obtained (the proof is ours to keep, Law 6563 art. 6).
  if (parts[2] === 'consent' && m === 'POST') {
    const b = await body(req), yes = b.state === 'yes', note = str(b.note, 300), channels = (Array.isArray(b.channels) ? b.channels : []).filter((x) => x === 'email' || x === 'whatsapp');
    if (!['yes', 'no'].includes(b.state)) return fail(400, 'İzin durumu seçin.');
    if (yes && !channels.length) return fail(400, 'İznin kapsadığı kanalı seçin.');
    if (yes && channels.includes('whatsapp') && !/^\+\d{8,15}$/.test(normPhone(c.phone || ''))) return fail(400, 'WhatsApp izni için kişinin telefonu +90… biçiminde kayıtlı olmalı.');
    if (yes && channels.includes('email') && !c.email) return fail(400, 'E-posta izni için kişinin e-posta adresi kayıtlı olmalı.');
    if (yes && note.length < 5) return fail(400, 'İznin nasıl alındığını yazın (ör. “Kapıda imzalı form, 12 Aralık”). İspat yükü bizdedir.');
    applyConsent(c, { granted: yes, channels, source: 'HQ (elle)', by: (me && me.name) || '', note });
    await s.set('contacts/' + c.id, c); return json({ contact: c, consent: consentOf(c) });
  }
  // KVKK art. 11: everything held about the person, as one JSON file to send them.
  if (parts[2] === 'kvkk' && m === 'GET') {
    const x = await personExport(s, c), name = slugify(c.name || 'kisi') || 'kisi';
    if (me) await logAudit(s, me, 'KVKK veri dökümünü indirdi', c.name || '', ''); // reading a whole person out is recorded too
    return new Response(JSON.stringify(x, null, 2), { headers: { 'content-type': 'application/json; charset=utf-8', 'content-disposition': 'attachment; filename="kvkk-' + name + '-' + istToday() + '.json"', 'cache-control': 'no-store' } });
  }
  // Erasure on request: the confirmation is the person's name typed again. Orders stay (tax and commercial records).
  if (parts[2] === 'erase' && m === 'POST') {
    const b = await body(req);
    if (str(b.confirm, 120).toLocaleLowerCase('tr') !== String(c.name || '').trim().toLocaleLowerCase('tr')) return fail(400, 'Onay için kişinin adını aynen yazın.');
    const r = await personErase(s, c, (me && me.name) || '');
    return json({ erased: true, ...r, ref: c.id.slice(0, 6) });
  }
  if (m === 'GET') {
    const evs = await all('events/'), history = [];
    for (const e of evs) for (const r of await all('rsvps/' + e.id + '/')) if (r.contactId === c.id || (c.email && r.email === c.email)) history.push({ eventId: e.id, event: e.title, date: e.date, status: r.status, guests: r.guests, createdAt: r.createdAt, decidedAt: r.decidedAt, checkedInAt: r.checkedInAt, past: !!e.date && e.date < new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10), campaign: (r.utm && r.utm.campaign) || '' });
    return json({ contact: c, consent: consentOf(c), history: history.sort((a, b) => (b.date || '').localeCompare(a.date || '')) });
  }
  if (m === 'PUT') {
    const r = contactInput(await body(req), c); if (r.error) return fail(400, r.error);
    const o = await owners(s, r.contact);
    const other = o.byE && o.byE !== c.id ? { id: o.byE, what: 'e-posta' } : o.byP && o.byP !== c.id ? { id: o.byP, what: 'telefon' } : null;
    if (other) { const x = await s.get('contacts/' + other.id); return fail(409, 'Kaydedilmedi: bu ' + other.what + (x && x.name ? ' ' + x.name + ' adlı kişide' : ' başka bir kişide') + ' kayıtlı. Otomatik birleştirme yapılmaz.'); }
    const next = syncTags({ ...r.contact, updatedAt: now() }); await saveContact(s, next, c); // the two consent tags follow the consent record
    // A corrected number is corrected on the person's table requests too: messages go to the number on the request.
    // Only requests still carrying the old number: one written there by hand is left alone.
    const was = normPhone(c.phone || ''), to = intlPhone(next.phone || ''); let tables = 0;
    if (was && to && was !== to) for (const q of await all('enquiries/')) if (q.kind === 'table' && q.contactId === c.id && !q.cancelled && normPhone(q.phone || '') === was) { await s.set('enquiries/' + q.id, { ...q, phone: to, updatedAt: now() }); tables += 1; }
    return json({ contact: next, tables });
  }
  return fail(405, 'Desteklenmiyor.');
}

/* ---------- audiences: saved CRM segments ---------- */
// An audience stores rules, not a list of people: it is worked out from the CRM each time, so new contacts that fit join by themselves.
const A_REACH = ['any', 'phone', 'email', 'both'], A_STATE = ['applied', 'approved', 'attended', 'noshow', 'none'];
// An uploaded list is the exception: `members` holds the CRM ids of the people in the file, and `forEvent` ties the list to one event
// (offered only in that event's invitations). Its rules, usually empty, are applied on top of the list.
const LIST_MAX = 20000;
const rulesOf = (a) => ({ ...audienceRules(a.rules), ids: Array.isArray(a.members) ? new Set(a.members) : null });
const pubAud = ({ members, ...a }) => ({ ...a, ...(Array.isArray(members) ? { list: true, uploaded: members.length } : {}) }); // the id list never goes to the browser
const hasPhone = (c) => !!c.phone && normPhone(c.phone).length >= 7;
function audienceRules(b) {
  const r = b && typeof b === 'object' ? b : {};
  return { tags: tagList(r.tags), tagMode: r.tagMode === 'all' ? 'all' : 'any', exclude: tagList(r.exclude), cities: [...new Set((Array.isArray(r.cities) ? r.cities : []).map(cityName).filter(Boolean))].slice(0, 30), gender: GENDERS[r.gender] ? r.gender : '', source: str(r.source, 80), reach: A_REACH.includes(r.reach) ? r.reach : 'any', eventId: str(r.eventId, 40), eventState: A_STATE.includes(r.eventState) ? r.eventState : 'applied', union: [...new Set((Array.isArray(r.union) ? r.union : []).map((x) => str(x, 40)).filter(Boolean))].slice(0, 12) };
}
// A merged audience names other audiences: whoever is in any of them is in. The rules of those audiences are read in here (`subs`), so a merge follows its parts as they change.
const flatRules = (r) => [r].concat((r.subs || []).flatMap(flatRules));
async function expand(list, selfIds = []) {
  if (!list.some((r) => r.union && r.union.length)) return list.map((r) => ({ ...r, subs: [] }));
  const byId = Object.fromEntries((await all('audiences/')).map((a) => [a.id, a]));
  const ex = (r, seen) => ({ ...r, subs: (r.union || []).filter((i) => byId[i] && !seen.includes(i)).map((i) => ex(rulesOf(byId[i]), seen.concat(i))) });
  return list.map((r, n) => ex(r, selfIds[n] ? [selfIds[n]] : []));
}
async function audienceEvents(list) { // the RSVPs of every event a rule points at, read once
  const ev = {};
  await pool([...new Set(list.flatMap(flatRules).map((r) => r.eventId).filter(Boolean))], 4, async (eid) => {
    const byId = new Map(), byEmail = new Map();
    for (const r of await all('rsvps/' + eid + '/')) { if (r.contactId) byId.set(r.contactId, r); if (r.email) byEmail.set(r.email, r); }
    ev[eid] = { byId, byEmail };
  });
  return ev;
}
function inAudience(c, r, ev) {
  const t = c.tags || [];
  if (r.ids && !r.ids.has(c.id)) return false;
  if (r.union && r.union.length && !(r.subs || []).some((x) => inAudience(c, x, ev))) return false;
  if (r.tags.length && !(r.tagMode === 'all' ? r.tags.every((x) => t.includes(x)) : r.tags.some((x) => t.includes(x)))) return false;
  if (r.exclude.some((x) => t.includes(x))) return false;
  if (r.cities && r.cities.length && !r.cities.some((x) => lowTr(x) === lowTr(c.city))) return false;
  if (r.gender && c.gender !== r.gender) return false;
  if (r.source && (c.source || '') !== r.source) return false;
  if ((r.reach === 'phone' || r.reach === 'both') && !hasPhone(c)) return false;
  if ((r.reach === 'email' || r.reach === 'both') && !c.email) return false;
  if (r.eventId) {
    const e = ev[r.eventId], v = e && (e.byId.get(c.id) || (c.email && e.byEmail.get(c.email)));
    if (r.eventState === 'none') return !v;
    if (!v) return false;
    if (r.eventState === 'approved') return v.status === 'approved';
    if (r.eventState === 'attended') return !!v.checkedInAt;
    if (r.eventState === 'noshow') return v.status === 'approved' && !v.checkedInAt;
  }
  return true;
}
export async function audienceMembers(a) { const [r] = await expand([rulesOf(a)], [a.id]), ev = await audienceEvents([r]); return (await allContacts()).filter((c) => inAudience(c, r, ev)); }
export const audiencesBrief = async () => (await all('audiences/')).map((a) => ({ id: a.id, name: a.name })).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
const audienceSize = (m) => ({ count: m.length, phone: m.filter(hasPhone).length, email: m.filter((c) => c.email).length });
async function audiences(req, parts, s) {
  const m = req.method, people = async () => (await allContacts()).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  const shape = async (b, prev = {}) => {
    const a = { ...prev, name: 'name' in b ? str(b.name, 80) : prev.name, note: 'note' in b ? str(b.note, 300) : prev.note || '', rules: audienceRules(b.rules || prev.rules) };
    if (!a.name) return { error: 'Kitleye bir ad verin.' };
    if (a.rules.eventId && !(await s.get('events/' + a.rules.eventId))) return { error: 'Seçilen etkinlik bulunamadı.' };
    if (a.rules.union.includes(prev.id)) return { error: 'Bir kitle kendisiyle birleştirilemez.' };
    for (const i of a.rules.union) if (!(await s.get('audiences/' + i))) return { error: 'Birleştirilecek kitlelerden biri bulunamadı.' };
    return { audience: a };
  };
  if (!parts[1] && m === 'GET') {
    const [cs, list, evs] = await Promise.all([people(), all('audiences/'), all('events/')]), rl = await expand(list.map(rulesOf), list.map((a) => a.id)), ev = await audienceEvents(rl);
    const tags = {}, sources = {}, cities = {};
    for (const c of cs) { for (const t of c.tags || []) tags[t] = (tags[t] || 0) + 1; if (c.source) sources[c.source] = (sources[c.source] || 0) + 1; if (c.city) cities[c.city] = (cities[c.city] || 0) + 1; }
    const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'tr')).map(([name, count]) => ({ name, count }));
    const ruleOf = new Map(list.map((a, n) => [a.id, rl[n]]));
    const titleOf = Object.fromEntries(evs.map((e) => [e.id, e.title]));
    return json({ audiences: list.sort((a, b) => a.name.localeCompare(b.name, 'tr')).map((a) => ({ ...pubAud(a), ...(a.forEvent ? { forEventTitle: titleOf[a.forEvent] || '' } : {}), rules: audienceRules(a.rules), ...audienceSize(cs.filter((c) => inAudience(c, ruleOf.get(a.id), ev))) })), total: cs.length,
      options: { tags: top(tags), sources: top(sources), cities: top(cities), events: evs.filter((e) => e.status !== 'archived' || list.some((a) => a.rules.eventId === e.id)).sort((a, b) => (b.date || '').localeCompare(a.date || '')).map((e) => ({ id: e.id, title: e.title, date: e.date })) } });
  }
  if (parts[1] === 'preview' && m === 'POST') { // live count while the rules are being edited; saves nothing
    const pb = await body(req), own = pb.id ? await s.get('audiences/' + str(pb.id, 40)) : null, [rules] = await expand([rulesOf({ rules: pb.rules, members: own && own.members })], [str(pb.id, 40)]), mem = (await people()).filter(((ev) => (c) => inAudience(c, rules, ev))(await audienceEvents([rules])));
    return json({ ...audienceSize(mem), sample: mem.slice(0, 6).map((c) => c.name) });
  }
  if (!parts[1] && m === 'POST') {
    const cb = await body(req), r = await shape(cb); if (r.error) return fail(400, r.error);
    const a = { ...r.audience, id: id(), createdAt: now(), updatedAt: now() };
    if (cb.forEvent) { // an empty list for one event; the people are put on it by `contacts/import` with `audienceId`
      const fe = await s.get('events/' + str(cb.forEvent, 40)); if (!fe) return fail(400, 'Seçilen etkinlik bulunamadı.');
      a.forEvent = fe.id; a.members = [];
    }
    await s.set('audiences/' + a.id, a); return json({ audience: pubAud(a) }, 201);
  }
  const isCsv = /\.csv$/.test(parts[1] || ''), a = await s.get('audiences/' + (parts[1] || '').replace(/\.csv$/, '')); if (!a) return fail(404, 'Kitle bulunamadı.');
  if (m === 'GET') {
    const [ar] = await expand([rulesOf(a)], [a.id]), ev = await audienceEvents([ar]), mem = (await people()).filter((c) => inAudience(c, ar, ev));
    a.rules = audienceRules(a.rules);
    if (isCsv) return csv('kitle-' + (slugify(a.name) || a.id) + '.csv', [['Ad Soyad', 'E-posta', 'Telefon', 'Instagram', 'Şirket', 'Etiketler', 'Kaynak']].concat(mem.map((c) => [c.name, c.email, c.phone, c.instagram, c.company, (c.tags || []).join(', '), c.source])));
    const fe = a.forEvent ? await s.get('events/' + a.forEvent) : null;
    return json({ audience: { ...pubAud(a), ...(a.forEvent ? { forEventTitle: fe ? fe.title : '' } : {}), ...audienceSize(mem) }, members: mem.map((c) => ({ id: c.id, name: c.name, email: c.email, phone: c.phone, tags: c.tags || [] })) });
  }
  if (m === 'PUT') { const r = await shape(await body(req), a); if (r.error) return fail(400, r.error); const n = { ...r.audience, updatedAt: now() }; await s.set('audiences/' + n.id, n); return json({ audience: pubAud(n) }); }
  if (m === 'DELETE') { await s.del('audiences/' + a.id); return json({ ok: true }); } // removes the saved rules only, never a contact
  return fail(405, 'Desteklenmiyor.');
}

/* ---------- site enquiries ---------- */
async function enquiries(req, parts, url, s, me, ip) {
  const m = req.method, list = async () => (await all('enquiries/')).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (parts[0] === 'enquiries.csv') { const st = url.searchParams.get('status') || ''; return csv('talepler.csv', [['Tarih', 'Tür', 'Durum', 'Ad', 'E-posta', 'Şirket', 'Konu', 'Şehir', 'Tarihler', 'Mekân', 'Kapasite', 'Bütçe', 'Sanatçı', 'Mesaj', 'İzin', 'Not', 'Telefon', 'Etkinlik', 'Kişi', 'Alan', 'Masa onayı']].concat((await list()).filter((q) => !st || q.status === st).map((q) => [q.createdAt, q.kindLabel, q.status, q.name, q.email, q.company, q.topic || q.service, q.city, q.preferredDates, q.venue, q.capacity, q.budget, q.artist, q.message, q.consent ? 'evet' : '', q.note, q.phone || '', q.eventTitle || '', q.party || '', q.area || '', q.table ? q.table.at : '']))); }
  const masked = (q) => (q.kind === 'kvkk' && q.idNo && me && me.role === 'viewer' ? { ...q, idNo: '•••••' + q.idNo.slice(-3) } : q); // the ID number of a KVKK application is for those who answer it
  if (!parts[1] && m === 'GET') return json({ enquiries: (await list()).filter((q) => inScope(me, q.eventId)).map(masked), email: emailStatus() }); // a member limited to some events: their events' table requests only
  const q = await s.get('enquiries/' + parts[1]); if (!q) return fail(404, 'Talep bulunamadı.');
  // Confirms a table request and tells the guest: e-mail when the mail service is connected, WhatsApp when the
  // confirmation template is set. dryRun returns the exact message and where it would go, and sends nothing.
  if (parts[2] === 'confirm' && m === 'POST') {
    if (q.kind !== 'table') return fail(400, 'Yalnızca masa talepleri onaylanabilir.');
    const b = await body(req), ev = q.eventId ? await s.get('events/' + q.eventId) : null, e = live(ev || {});
    const c = { area: ['backstage', 'standard'].includes(b.area) ? b.area : q.area === 'backstage' ? 'backstage' : 'standard', party: int(b.party, 1, 200, q.party || 1) };
    const of = await offerTable(s, q, ev, b, c, me, url.origin); if (of.res) return of.res; // a payment link, or another table suggested
    const wset = await waSettings(s), line = lineOf(ev), p = confirmParams(q, e, c), tpl = tplFor(wset, 'tableOk', line), phone = intlPhone(q.phone);
    const waWhy = !waStatus().connected ? 'WhatsApp bağlı değil.' : !lineReady(wset, line) ? LINE_OFF : !(tpl.projectId && tpl.version) ? 'Masa onayı şablonu Ayarlar’da tanımlı değil.' : !phone ? 'Telefon numarası uluslararası biçimde değil.' : !(p.event && p.line) ? 'Talep, tarihi ya da mekânı girilmiş yayında bir etkinliğe bağlı değil.' : '';
    const preview = { ...c, price: of.price || null, text: confirmText(p), mail: { on: emailStatus().connected && !!q.email, to: q.email, subject: confirmMail(p).subject, why: !emailStatus().connected ? 'E-posta servisi bağlı değil.' : q.email ? '' : 'E-posta adresi yazılmamış.' }, wa: { on: !waWhy, to: phone || q.phone || '', why: waWhy } };
    if (b.dryRun) return json({ preview, table: q.table || null });
    if (!preview.mail.on && !preview.wa.on) return fail(409, 'Onay mesajı gönderilemiyor. ' + preview.mail.why + ' ' + preview.wa.why);
    const claim = 'sent/enq/' + q.id + '/confirm'; // one confirmation per request, unless it is sent again on purpose
    if (!(await s.create(claim, { at: now() })) && b.again !== true) return fail(409, 'Bu talep için onay mesajı zaten gönderildi.', { already: true });
    const mail = preview.mail.on ? await sendConfirm(q, { ...p, guests: await tableUrl(s, ev, 'q-' + q.id) }, e) : { status: 'off' }, wa = preview.wa.on ? await waSend(s, phone, tpl, p, line, q.eventId ? { ev: q.eventId, kind: 'tableOk', qid: q.id } : null) : { status: 'off' };
    if (mail.status !== 'sent' && wa.status !== 'sent') { if (!q.table) await s.del(claim); return fail(502, 'Onay mesajı gönderilemedi: ' + [mail.error, wa.error].filter(Boolean).join(' · '), { mail, wa }); }
    const first = !q.table;
    if (first) { if (of.pick) { q.pick = of.pick.id; q.pickLabel = of.pick.label; } if (q.offer) q.offer.amount = 0; /* confirmed without the payment: the link now only says so */ if (!(q.deposit && ['paid', 'partial'].includes(q.deposit.status))) delete q.split; }
    delete q.cancelled; q.table = { status: 'confirmed', ...c, at: now(), by: (me && me.name) || '', mail, wa }; q.status = 'done'; q.updatedAt = now(); await s.set('enquiries/' + q.id, q);
    if (first && q.pick && ev && await seatPick(s, ev, q, (me && me.name) || '')) q.table.seated = q.pickLabel || q.pick; // the table the guest picked on the plan
    if (ev) await openTable(s, ev, q, url.origin); // its guest list opens with the holder on it
    return json({ enquiry: q, confirmed: true });
  }
  // A split payment whose time ran out: the friends get another day.
  if (parts[2] === 'split-extend' && m === 'POST') {
    if (!q.split || !q.deposit || q.deposit.status !== 'partial') return fail(409, 'Bu masada bekleyen bir pay yok.');
    return json({ enquiry: await splitExtend(s, q.id, q.split.key), extended: true });
  }
  // Cancels a table: a confirmed one is no longer a reservation (it leaves the table list, the plan and the venue's page),
  // one still waiting gives its picked table back. The request stays in Talepler, closed and marked cancelled, and can be
  // confirmed again later. Money paid for it is never passed over in silence: whoever cancels says whether it goes back
  // (`refund`). The refund comes first; if the payment provider refuses it, the table is not cancelled. Only a refund is
  // told to the guest, by the refund mail.
  if (parts[2] === 'cancel' && m === 'GET') return q.kind === 'table' ? json({ money: await tableMoney(s, q) }) : fail(400, 'Yalnızca masa talepleri iptal edilebilir.');
  if (parts[2] === 'cancel' && m === 'POST') {
    if (q.kind !== 'table') return fail(400, 'Yalnızca masa talepleri iptal edilebilir.');
    if (!q.table && q.status === 'done') return fail(409, 'Bu talep zaten kapalı.');
    const b = await body(req), money = await tableMoney(s, q), by = (me && me.name) || ''; let back = 0;
    if (money.paid > 0) {
      if (typeof b.refund !== 'boolean') return fail(409, 'Bu masa için ' + money.paid + ' ' + money.currency + ' ödenmiş. İade edilip edilmeyeceğini seçin.', { money });
      if (b.refund) {
        const lock = 'cancelLock/' + q.id, held = await s.get(lock); if (held && Date.now() - Date.parse(held.at) > 120000) await s.del(lock);
        if (!(await s.create(lock, { at: now() }))) return fail(409, 'Bu masanın iadesi şu anda yapılıyor. Birazdan tekrar bakın.');
        try {
          const r = await refundTable(s, q, me, url, ip); back = r.amount;
          if (r.error) return fail(502, (r.amount ? r.amount + ' ' + money.currency + ' iade edildi, kalanı edilemedi. ' : '') + r.error + ' Masa iptal edilmedi.', { money: await tableMoney(s, q) });
        } finally { await s.del(lock); }
        const q2 = await s.get('enquiries/' + q.id); for (const k of Object.keys(q)) delete q[k]; Object.assign(q, q2); // the refund is written on the request
      }
    }
    const was = q.table ? 'confirmed' : 'pending';
    q.cancelled = { at: now(), by, was, ...(money.paid > 0 ? { money: { paid: money.paid, back, currency: money.currency } } : {}), ...(q.table ? { area: q.table.area, party: q.table.party, table: q.table } : {}) };
    delete q.table; q.status = 'done'; q.updatedAt = now(); await s.set('enquiries/' + q.id, q);
    if (was === 'confirmed') { await s.del('sent/enq/' + q.id + '/confirm'); if (q.eventId) { await unseatRequest(s, q.eventId, q, by); await closeTable(s, q.eventId, 'q-' + q.id); } }
    return json({ enquiry: q, cancelled: true });
  }
  // Takes a cancellation back: a table that was confirmed is a reservation again (and back at its table on the plan), one
  // that was waiting waits again and holds the table its guest picked. Nothing is sent to the guest.
  if (parts[2] === 'restore' && m === 'POST') {
    if (q.kind !== 'table' || !q.cancelled || q.table) return fail(409, 'Bu talepte geri alınacak bir iptal yok.');
    const c = q.cancelled, ev = q.eventId ? await s.get('events/' + q.eventId) : null; delete q.cancelled;
    if (c.was === 'confirmed' && c.table) { q.table = c.table; q.status = 'done'; await s.create('sent/enq/' + q.id + '/confirm', { at: now() }); } else q.status = 'new';
    q.updatedAt = now(); await s.set('enquiries/' + q.id, q);
    if (q.table && q.pick && ev) await seatPick(s, ev, q, (me && me.name) || '');
    if (q.table && ev) await reopenTable(s, ev.id, 'q-' + q.id);
    return json({ enquiry: q, restored: true });
  }
  if (m === 'PUT') {
    const b = await body(req);
    // A table request can be corrected field by field: who it is for, how to reach them, how many, which table.
    let moved = false, closed = false;
    if (q.kind === 'table') {
      const name = 'name' in b ? str(b.name, 120).trim() : q.name, email = 'email' in b ? normEmail(b.email) : q.email, raw = 'phone' in b ? str(b.phone, 40).trim() : q.phone || '', phone = raw ? intlPhone(raw) : '';
      if (!name) return fail(400, 'Ad boş olamaz.');
      if (!emailOk(email) && (email || q.email)) return fail(400, 'Geçerli bir e-posta girin.'); // one HQ made from a hand-added table may have none yet
      if ('phone' in b && raw && !phone) return fail(400, 'Telefon ülke koduyla yazılmalı, örneğin +90 532 123 45 67.');
      let tbl = null; const pick = 'pick' in b ? str(b.pick, 60) : q.pick || '';
      if (pick && pick !== (q.pick || '')) {
        const ev = q.eventId ? await s.get('events/' + q.eventId) : null, plan = ev ? await planFor(s, (ev.live || ev).venue) : null;
        tbl = plan && plan.shapes.find((x) => x.k === 'table' && x.id === pick); if (!tbl) return fail(400, 'Planda böyle bir masa yok.');
      }
      if (q.eventId && (tbl || 'party' in b)) { const ev = await s.get('events/' + q.eventId), pl = ev && await planFor(s, (ev.live || ev).venue), at = tbl || (pl && pick && pl.shapes.find((x) => x.id === pick)), no = at && overLimit(await limitsOf(s, ev, pl), at, int(b.party, 1, 200, (q.table && q.table.party) || q.party || 1)); if (no) return fail(409, no); }
      q.name = name; q.email = email; if ('phone' in b) q.phone = phone;
      if ('party' in b) { q.party = int(b.party, 1, 200, q.party || 1); if (q.table) q.table.party = q.party; }
      if ('area' in b && ['backstage', 'standard', 'either'].includes(b.area)) { q.area = b.area; if (q.table && b.area !== 'either') q.table.area = b.area; }
      if (tbl) { q.pick = tbl.id; q.pickLabel = tbl.label; moved = true; }
      else if ('pick' in b && !pick && q.pick) { delete q.pick; delete q.pickLabel; moved = true; }
      // moved by hand while its link was still unpaid: the link was for the other table, so it stops working
      if (moved && q.offer && !q.table && !(q.deposit && ['paid', 'partial'].includes(q.deposit.status))) { delete q.offer; delete q.asked; b.status = 'new'; closed = true; }
    }
    if ('status' in b) q.status = ['open', 'done'].includes(b.status) ? b.status : 'new'; if ('note' in b) q.note = str(b.note, 2000);
    q.updatedAt = now(); await s.set('enquiries/' + q.id, q);
    // a confirmed reservation follows its table on the plan
    if (moved && q.table && q.eventId) { const ev = await s.get('events/' + q.eventId); if (ev) { if (q.pick) await seatPick(s, ev, q, (me && me.name) || ''); else await unseatRequest(s, q.eventId, q, (me && me.name) || ''); } }
    return json({ enquiry: q, ...(closed ? { offerClosed: true } : {}) });
  }
  return fail(405, 'Desteklenmiyor.');
}

/* ---------- tasks ---------- */
async function tasks(req, parts, s, me) {
  const m = req.method;
  const shape = (b, prev = {}) => {
    const t = { ...prev };
    for (const f of ['title', 'assignee', 'eventId', 'notes']) if (f in b) t[f] = str(b[f], f === 'notes' ? 2000 : 200);
    if ('due' in b) t.due = /^\d{4}-\d{2}-\d{2}$/.test(b.due) ? b.due : '';
    if ('status' in b) t.status = ['todo', 'doing', 'done'].includes(b.status) ? b.status : 'todo';
    if ('priority' in b) t.priority = ['low', 'high'].includes(b.priority) ? b.priority : 'normal';
    return t;
  };
  if (!parts[1] && m === 'GET') { const P = { high: 0, normal: 1, low: 2 }; return json({ tasks: (await all('tasks/')).filter((t) => inScope(me, t.eventId)).sort((a, b) => (P[a.priority] ?? 1) - (P[b.priority] ?? 1) || (a.due || '9999').localeCompare(b.due || '9999')) }); }
  if (!parts[1] && m === 'POST') {
    const t = shape(await body(req), { status: 'todo', priority: 'normal', assignee: '', eventId: '', due: '', notes: '' }); if (!t.title) return fail(400, 'Görev başlığı gerekli.');
    if (t.eventId && !(await s.get('events/' + t.eventId))) return fail(400, 'Etkinlik bulunamadı.');
    Object.assign(t, { id: id(), createdAt: now(), updatedAt: now() }); await s.set('tasks/' + t.id, t); return json({ task: t }, 201);
  }
  const t = await s.get('tasks/' + parts[1]); if (!t) return fail(404, 'Görev bulunamadı.');
  if (m === 'PUT') { const n = shape(await body(req), t); if (!n.title) return fail(400, 'Görev başlığı gerekli.'); n.updatedAt = now(); await s.set('tasks/' + t.id, n); return json({ task: n }); }
  if (m === 'DELETE') { await s.del('tasks/' + t.id); return json({ ok: true }); }
  return fail(405, 'Desteklenmiyor.');
}

/* ---------- website content ---------- */
const SECTIONS = () => [...SITE_HTML.matchAll(/<section class="view[^"]*" id="v-([a-z]+)"/g)].map((m) => m[1]).filter((k) => !['home', 'event', 'service'].includes(k));
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function homeView(rec) {
  const draft = { ...homeDefaults(), seo: {}, ...((rec && rec.draft) || {}) }, liveC = rec && rec.live ? { ...homeDefaults(), seo: {}, ...rec.live } : null;
  return { key: 'home', url: '/', name: 'Ana sayfa', fields: HOME_FIELDS.map((f) => ({ key: f[0], label: f[1], def: f[2], max: f[3] })), draft, live: liveC,
    dirty: liveC ? !sameJson(draft, liveC) : !sameJson(draft, { ...homeDefaults(), seo: {} }), publishedAt: (rec && rec.publishedAt) || '', updatedAt: (rec && rec.updatedAt) || '',
    versions: ((rec && rec.versions) || []).map((v) => ({ at: v.at, tagline: v.data.tagline, title: (v.data.seo && v.data.seo.title) || '' })) };
}
async function site(req, parts, s) {
  const m = req.method, rec = (await s.get('pages/home')) || { draft: null, live: null, versions: [] };
  if (!parts[1] && m === 'GET') {
    const evs = (await all('events/')).filter((e) => e.status !== 'archived').map((e) => ({ id: e.id, title: e.title, date: e.date, status: e.status, visibility: e.visibility, listed: isListed(e), dirty: isDirty(e), url: '/events/' + (e.live ? e.live.slug : e.slug) }));
    return json({ home: homeView(rec), sections: SECTIONS().map((k) => ({ key: k, url: '/#' + k })), events: evs, delivery: 'dynamic' });
  }
  if (parts[1] !== 'home') return fail(404, 'Sayfa bulunamadı.');
  if (!parts[2] && m === 'PUT') {
    const b = await body(req), c = b.content || {}, d = { ...homeDefaults(), seo: {}, ...(rec.draft || {}) };
    for (const f of HOME_FIELDS) if (f[0] in c) d[f[0]] = str(c[f[0]], f[3]);
    if ('featuredEventId' in c) d.featuredEventId = str(c.featuredEventId, 40);
    if (!d.tagline) return fail(400, 'Hero alt başlığı boş olamaz.');
    if (!emailOk(d.contactEmail)) return fail(400, 'İletişim e-postası geçersiz.');
    if (!/^https:\/\//.test(d.instagramUrl)) return fail(400, 'Instagram bağlantısı https:// ile başlamalı.');
    if (!/^(#[a-z-]+|\/[^\s]*|https:\/\/[^\s]+)$/.test(d.ctaHref)) return fail(400, 'CTA bağlantısı #bölüm, /sayfa veya https:// adresi olmalı.');
    if (b.seo) { const r = seoInput(b.seo, d.seo); if (r.error) return fail(400, r.error); d.seo = r.seo; }
    rec.draft = d; rec.updatedAt = now(); await s.set('pages/home', rec); return json({ home: homeView(rec) });
  }
  if (parts[2] === 'publish' && m === 'POST') {
    const d = { ...homeDefaults(), seo: {}, ...(rec.draft || {}) };
    if (rec.live) rec.versions = [{ at: rec.publishedAt || now(), data: rec.live }].concat(rec.versions || []).slice(0, 10);
    rec.live = JSON.parse(JSON.stringify(d)); rec.draft = d; rec.publishedAt = now(); await s.set('pages/home', rec);
    return json({ home: homeView(rec), changed: ['/'] });
  }
  if (parts[2] === 'rollback' && m === 'POST') {
    const at = (await body(req)).at, v = (rec.versions || []).find((x) => x.at === at); if (!v) return fail(404, 'Sürüm bulunamadı.');
    rec.versions = [{ at: rec.publishedAt || now(), data: rec.live }].concat((rec.versions || []).filter((x) => x.at !== at)).slice(0, 10);
    rec.live = v.data; rec.draft = JSON.parse(JSON.stringify(v.data)); rec.publishedAt = now(); await s.set('pages/home', rec);
    return json({ home: homeView(rec), changed: ['/'] });
  }
  return fail(404, 'Bulunamadı.');
}

/* ---------- SEO ---------- */
function lengthIssues(seo, out) {
  if (seo.title.length > 60) out.push({ code: 'title-long', level: 'warn', text: 'SEO başlığı 60 karakterden uzun (' + seo.title.length + '); arama sonucunda kesilebilir.' });
  if (seo.title.length < 15) out.push({ code: 'title-short', level: 'warn', text: 'SEO başlığı çok kısa.' });
  if (seo.description.length > 160) out.push({ code: 'desc-long', level: 'warn', text: 'Meta açıklaması 160 karakterden uzun (' + seo.description.length + ').' });
  if (seo.description.length < 50) out.push({ code: 'desc-short', level: 'warn', text: 'Meta açıklaması çok kısa (' + seo.description.length + ').' });
  if (!seo.ogImage) out.push({ code: 'og-image', level: 'warn', text: 'Paylaşım görseli yok.' });
  try { const c = new URL(seo.canonical), u = new URL(seo.url); if (c.host !== u.host) out.push({ code: 'canonical-host', level: 'error', text: 'Canonical başka bir alan adına işaret ediyor: ' + c.host }); else if (c.pathname !== u.pathname) out.push({ code: 'canonical-other', level: 'warn', text: 'Canonical başka bir sayfaya işaret ediyor; bu sayfa sitemap’e girmez.' }); } catch { out.push({ code: 'canonical-bad', level: 'error', text: 'Canonical adres geçersiz.' }); }
}
async function seo(req, parts, s, h) {
  const m = req.method;
  if (parts[1] === 'settings') {
    const cur = await h.seoSettings(s);
    if (m === 'GET') return json({ settings: cur });
    if (m === 'PUT') {
      const b = await body(req), n = { ...cur };
      for (const k of ['orgName', 'siteName', 'homeTitle', 'homeDescription', 'eventTitle', 'eventDescription', 'defaultOgImageId']) if (k in b) n[k] = str(b[k], 320);
      if ('sameAs' in b) n.sameAs = (Array.isArray(b.sameAs) ? b.sameAs : String(b.sameAs).split(/\s+/)).map((x) => str(x, 300)).filter((x) => /^https:\/\//.test(x)).slice(0, 10);
      if (!n.orgName || !n.homeTitle || !n.eventTitle) return fail(400, 'Organizatör adı ve başlık şablonları boş olamaz.');
      await s.set('settings/seo', n); return json({ settings: n });
    }
  }
  if (m !== 'GET') return fail(405, 'Desteklenmiyor.');
  const set = await h.seoSettings(s), rec = await s.get('pages/home'), rows = [], sections = SECTIONS();
  const hv = homeView(rec), liveHome = hv.live || { ...homeDefaults(), seo: {} };
  const mk = (key, type, name, status, eff, draftEff, extra) => {
    const issues = []; lengthIssues(eff, issues);
    return { key, type, name, defaults: extra.defaultsEff, url: eff.url, status, title: eff.title, description: eff.description, canonical: eff.canonical, noindex: eff.noindex, indexSetting: eff.indexSetting, ogTitle: eff.ogTitle, ogDescription: eff.ogDescription, ogImage: eff.ogImage, from: eff.from, draft: draftEff, issues, ...extra, defaultsEff: undefined };
  };
  const homeRow = mk('home', 'Ana sayfa', 'Ana sayfa', 'Yayında', homeSeo(liveHome, set), homeSeo(hv.draft, set), { defaultsEff: homeSeo({ seo: {} }, set), dirty: hv.dirty, updatedAt: hv.publishedAt, h1: 'more life', jsonld: orgJsonLd(set), seoInput: hv.draft.seo, editor: { view: 'website' } });
  if (homeRow.noindex) homeRow.issues.push({ code: 'noindex-live', level: 'error', text: 'Yayındaki ana sayfa noindex olarak ayarlı.' });
  const cta = liveHome.ctaHref || '';
  if (cta.startsWith('#') && !sections.includes(cta.slice(1)) && cta !== '#home') homeRow.issues.push({ code: 'broken-link', level: 'error', text: 'Hero CTA bağlantısı var olmayan bir bölüme gidiyor: ' + cta });
  const evs = (await all('events/')).filter((e) => e.status !== 'archived'), slugs = new Set(evs.filter(isListed).map((e) => e.live.slug));
  if (cta.startsWith('/events/') && !slugs.has(cta.slice(8).replace(/\/$/, ''))) homeRow.issues.push({ code: 'broken-link', level: 'error', text: 'Hero CTA bağlantısı yayında olmayan bir etkinliğe gidiyor: ' + cta });
  rows.push(homeRow);
  for (const e of evs) {
    const pub = live(e), shown = pub || e, eff = eventSeo(shown, set);
    const row = mk('event:' + e.id, 'Etkinlik', e.title, e.status === 'published' ? (e.visibility === 'private' ? 'Yayında · özel davet' : 'Yayında') : 'Taslak', eff, eventSeo(e, set),
      { defaultsEff: eventSeo({ ...e, seo: {} }, set), dirty: isDirty(e), updatedAt: e.publishedAt || e.updatedAt, h1: shown.title, jsonld: isListed(e) ? eventJsonLd(pub, set) : null, seoInput: e.seo || {}, eventId: e.id, listed: isListed(e), editor: { view: 'etkinlik', id: e.id, tab: 'seo' } });
    if (!isListed(e)) row.issues = row.issues.filter((i) => i.code !== 'og-image'); // not a public page: nothing to share
    if (isListed(e) && eff.indexSetting === 'noindex') row.issues.push({ code: 'noindex-live', level: 'error', text: 'Yayındaki herkese açık sayfa noindex olarak ayarlı; sitemap’e girmez.' });
    rows.push(row);
  }
  const indexable = rows.filter((r) => !r.noindex && (r.key === 'home' || r.listed));
  for (const f of ['title', 'description']) {
    const seen = {}; for (const r of indexable) (seen[r[f]] = seen[r[f]] || []).push(r);
    for (const g of Object.values(seen)) if (g.length > 1) for (const r of g) r.issues.push({ code: 'dup-' + f, level: 'warn', text: (f === 'title' ? 'SEO başlığı' : 'Meta açıklaması') + ' başka bir sayfayla aynı: ' + g.filter((x) => x !== r).map((x) => x.url).join(', ') });
  }
  const mine = scopedTo(h.me) ? (r) => !!r.eventId && inScope(h.me, r.eventId) : () => true; // a member limited to some events: their events' rows only
  return json({ rows: rows.filter(mine), settings: set, defaults: DEFAULT_SEO_SETTINGS, sitemap: SITE_URL() + '/sitemap.xml', sitemapUrls: indexable.filter((r) => r.canonical === r.url && mine(r)).map((r) => r.url), note: 'Bu kontroller sitenin kendi çıktısına bakar. Google’ın bir sayfayı indeksleyip indekslemediğini göstermez.' });
}

/* ---------- campaign links + marketing ---------- */
const PRESETS = [['Instagram bio', 'instagram', 'social', 'bio'], ['Instagram Story', 'instagram', 'social', 'story'], ['Instagram reklam', 'instagram', 'paid_social', 'ad'], ['E-posta', 'newsletter', 'email', ''], ['WhatsApp', 'whatsapp', 'messaging', ''], ['Partner paylaşımı', 'partner', 'referral', '']];
const utmKey = (u) => [u.source || '', u.medium || '', u.campaign || ''].join('|');
async function utm(req, parts, s) {
  const m = req.method;
  if (!parts[1] && m === 'GET') return json({ links: (await all('utm/')).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), presets: PRESETS.map((p) => ({ label: p[0], source: p[1], medium: p[2], content: p[3] })) });
  if (!parts[1] && m === 'POST') {
    const b = await body(req), clean = (v) => str(v, 80).toLowerCase().replace(/\s+/g, '-');
    const l = { name: str(b.name, 120), eventId: str(b.eventId, 40), target: str(b.target, 500), source: clean(b.source), medium: clean(b.medium), campaign: clean(b.campaign), content: clean(b.content) };
    if (!l.source || !l.medium || !l.campaign) return fail(400, 'Source, medium ve campaign gerekli.');
    let u; try { u = new URL(l.target, SITE_URL()); } catch { return fail(400, 'Hedef adres geçersiz.'); }
    if (u.protocol !== 'https:') return fail(400, 'Hedef adres https:// olmalı.');
    for (const k of ['source', 'medium', 'campaign', 'content']) if (l[k]) u.searchParams.set('utm_' + k, l[k]); else u.searchParams.delete('utm_' + k); // other query parameters are kept
    Object.assign(l, { id: id(), url: u.toString(), name: l.name || l.campaign, createdAt: now() });
    await s.set('utm/' + l.id, l); return json({ link: l }, 201);
  }
  if (parts[1] && m === 'DELETE') { await s.del('utm/' + parts[1]); return json({ ok: true }); }
  return fail(405, 'Desteklenmiyor.');
}
const istDay = (iso) => (iso ? new Date(new Date(iso).getTime() + 3 * 3600 * 1000).toISOString().slice(0, 10) : '');
async function marketing(req, parts, url, s) {
  if (parts[1] === 'google') return google(url);
  const to = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('to') || '') ? url.searchParams.get('to') : istToday();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('from') || '') ? url.searchParams.get('from') : new Date(Date.parse(to) - 29 * 864e5).toISOString().slice(0, 10);
  const only = url.searchParams.get('event') || '', links = await all('utm/'), camp = {}, events = [];
  const named = (k) => { const l = links.find((x) => utmKey(x) === k); return l ? l.name : ''; };
  const bucket = (k) => (camp[k] = camp[k] || { key: k, source: k.split('|')[0], medium: k.split('|')[1], campaign: k.split('|')[2], name: k === '||' ? 'Bilinmiyor' : named(k), views: 0, ticketClicks: 0, rsvps: 0, approved: 0, checkedIn: 0 });
  let truncated = false;
  const t0 = Date.now();
  await pool((await all('events/')).filter((x) => x.status !== 'draft' && (!only || x.id === only)), 4, async (e) => {
    const row = { id: e.id, title: e.title, date: e.date, views: 0, ticketClicks: 0, rsvps: 0, approved: 0, checkedIn: 0 };
    const [h, rs, sold] = await Promise.all([hitsOf(s, e.id, from, to, t0 + 12000), all('rsvps/' + e.id + '/'), eventSales(s, e.id)]); // a request has under half a minute: what is left of old visits is read on the next look
    row.views = h.views; row.ticketClicks = h.tickets; if (h.unread) truncated = true;
    for (const [k, n] of Object.entries(h.by)) { const b = bucket(k); b.views += n[0]; b.ticketClicks += n[1]; }
    for (const r of rs) {
      const d = istDay(r.createdAt); if (d < from || d > to) continue;
      const b = bucket(utmKey(r.utm || {})); row.rsvps += 1; b.rsvps += 1;
      if (r.status === 'approved') { row.approved += 1; b.approved += 1; }
      if (r.checkedInAt) { row.checkedIn += 1; b.checkedIn += 1; }
    }
    if (sold) { row.tickets = sold.tickets; row.net = sold.net; row.currency = sold.currency; } // sold on More Life's own shop; null when the event sells elsewhere
    events.push(row);
  });
  // link-in-bio page (/links): views, presses per link, and sign-ups that came through its form
  const linkPage = { views: 0, signups: 0, clicks: {} };
  for (const k of (await s.list('linkhits/')).filter((x) => { const d = x.split('/')[1]; return d >= from && d <= to; })) { const l = k.split('/')[2]; if (l === 'view') linkPage.views += 1; else linkPage.clicks[l] = (linkPage.clicks[l] || 0) + 1; }
  for (const q of await all('enquiries/')) if (q.path === '/links' && istDay(q.createdAt) >= from && istDay(q.createdAt) <= to) linkPage.signups += 1;
  const links2 = { views: linkPage.views, signups: linkPage.signups, clicks: Object.entries(linkPage.clicks).map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n) };
  return json({ from, to, links: links2, events: events.sort((a, b) => (b.date || '').localeCompare(a.date || '')), campaigns: Object.values(camp).sort((a, b) => b.rsvps - a.rsvps || b.views - a.views), truncated,
    notes: ['Ziyaret ve bilet linki tıklaması More Life’ın kendi sayacından gelir; etkinlik ve davet sayfalarını kapsar, botlar hariç tutulur.', 'Bilet linki tıklaması satış değildir. Satış sütunu yalnızca More Life’ın kendi sayfasında satılan biletleri sayar; harici bilet linki kullanan etkinliklerde boş kalır.'] });
}

/* ---------- Google (Search Console + GA4 Data API) ---------- */
const G_ENV = { sa: 'GOOGLE_SERVICE_ACCOUNT_JSON', gsc: 'GSC_SITE_URL', ga4: 'GA4_PROPERTY_ID', tag: 'GA4_MEASUREMENT_ID' };
export const googleStatus = () => ({
  gsc: { connected: !!(process.env[G_ENV.sa] && process.env[G_ENV.gsc]), missing: [G_ENV.sa, G_ENV.gsc].filter((k) => !process.env[k]),
    steps: ['Google Cloud’da bir servis hesabı oluşturup JSON anahtarını indirin.', 'Search Console’da morelife.events mülkünde bu servis hesabının e-postasını kullanıcı olarak ekleyin.', 'Netlify’da ' + G_ENV.sa + ' (JSON’un tamamı, gizli) ve ' + G_ENV.gsc + ' (ör. sc-domain:morelife.events) değişkenlerini tanımlayın.'] },
  ga4: { connected: !!(process.env[G_ENV.sa] && process.env[G_ENV.ga4]), tagInstalled: !!process.env[G_ENV.tag], missing: [G_ENV.sa, G_ENV.ga4, G_ENV.tag].filter((k) => !process.env[k]),
    steps: ['Sitede şu an herhangi bir GA4 veya başka ölçüm kodu yok; bir GA4 mülkü oluşturun ya da mevcut mülkü kullanın.', 'GA4 mülkünde servis hesabının e-postasına “Görüntüleyici” yetkisi verin.', 'Netlify’da ' + G_ENV.ga4 + ' (mülk numarası) ve ' + G_ENV.tag + ' (G-XXXX ölçüm kimliği) değişkenlerini tanımlayın.'] }
});
async function googleToken(scope) {
  const sa = JSON.parse(process.env[G_ENV.sa]), t = Math.floor(Date.now() / 1000), b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({ iss: sa.client_email, scope, aud: 'https://oauth2.googleapis.com/token', iat: t, exp: t + 3000 });
  const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key).toString('base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: unsigned + '.' + sig }) });
  const j = await r.json(); if (!r.ok) throw new Error(j.error_description || j.error || 'Google kimlik doğrulaması başarısız.');
  return j.access_token;
}
async function google(url) {
  const st = googleStatus(), to = url.searchParams.get('to') || istToday(), from = url.searchParams.get('from') || new Date(Date.parse(to) - 27 * 864e5).toISOString().slice(0, 10), out = { from, to, gsc: st.gsc, ga4: st.ga4 };
  if (st.gsc.connected) {
    try {
      const tok = await googleToken('https://www.googleapis.com/auth/webmasters.readonly'), site = encodeURIComponent(process.env[G_ENV.gsc]);
      const q = async (dim) => { const r = await fetch('https://www.googleapis.com/webmasters/v3/sites/' + site + '/searchAnalytics/query', { method: 'POST', headers: { authorization: 'Bearer ' + tok, 'content-type': 'application/json' }, body: JSON.stringify({ startDate: from, endDate: to, dimensions: [dim], rowLimit: 50 }) }); const j = await r.json(); if (!r.ok) throw new Error((j.error && j.error.message) || 'Search Console isteği başarısız.'); return (j.rows || []).map((x) => ({ key: x.keys[0], clicks: x.clicks, impressions: x.impressions, ctr: x.ctr, position: x.position })); };
      const days = await q('date'); out.gsc = { ...st.gsc, pages: await q('page'), queries: await q('query'), latest: days.length ? days[days.length - 1].key : '' };
    } catch (e) { out.gsc = { ...st.gsc, error: String(e.message || e) }; }
  }
  if (st.ga4.connected) {
    try {
      const tok = await googleToken('https://www.googleapis.com/auth/analytics.readonly');
      const run = async (dims, mets, filter) => { const r = await fetch('https://analyticsdata.googleapis.com/v1beta/properties/' + encodeURIComponent(process.env[G_ENV.ga4]) + ':runReport', { method: 'POST', headers: { authorization: 'Bearer ' + tok, 'content-type': 'application/json' }, body: JSON.stringify({ dateRanges: [{ startDate: from, endDate: to }], dimensions: dims.map((name) => ({ name })), metrics: mets.map((name) => ({ name })), dimensionFilter: filter, limit: 50 }) }); const j = await r.json(); if (!r.ok) throw new Error((j.error && j.error.message) || 'GA4 isteği başarısız.'); return (j.rows || []).map((x) => ({ dims: x.dimensionValues.map((d) => d.value), mets: x.metricValues.map((d) => Number(d.value)) })); };
      const ev = (name) => ({ filter: { fieldName: 'eventName', stringFilter: { value: name } } });
      out.ga4 = { ...st.ga4, sources: await run(['sessionSource', 'sessionMedium'], ['sessions']), campaigns: await run(['sessionCampaignName'], ['sessions']), landing: await run(['landingPage'], ['sessions']), rsvps: await run(['eventName'], ['eventCount'], ev('rsvp_submitted')), ticketClicks: await run(['eventName'], ['eventCount'], ev('ticket_click')) };
    } catch (e) { out.ga4 = { ...st.ga4, error: String(e.message || e) }; }
  }
  return json(out);
}

/* ---------- WhatsApp (Bird) ---------- */
async function whatsapp(req, parts, s, url, me) {
  const m = req.method, st = waStatus(), set = await waSettings(s);
  const tpl = (b, prev) => ({ projectId: str(b && b.projectId, 60).replace(/[^a-f0-9-]/gi, '') || '', version: str(b && b.version, 60).replace(/[^a-f0-9-]/gi, '') || '', locale: str(b && b.locale, 10) || prev.locale || 'en' });
  if (!parts[1] && m === 'GET') { let channels = [], error = ''; if (st.connected) { try { channels = await waChannels(); } catch (e) { error = String(e.message || e); } } let main = ''; if (st.connected && !error) { try { main = await channelId(s, 'main'); } catch {} } return json({ status: st, settings: set, channels, error, envChannel: !!process.env.BIRD_CHANNEL_ID, mainChannel: main, hook: await hookStatus(s) }); }
  if (parts[1] === 'settings' && m === 'PUT') { const b = await body(req); const n = { ...set, channelId: 'channelId' in b ? str(b.channelId, 60) : set.channelId, pass: b.pass ? { ...tpl(b.pass, set.pass), qr: 'qr' in b.pass ? b.pass.qr === true : !!set.pass.qr } : set.pass, invite: b.invite ? tpl(b.invite, set.invite) : set.invite, table: b.table ? tpl(b.table, set.table) : set.table, tableOk: b.tableOk ? tpl(b.tableOk, set.tableOk) : set.tableOk, guestNames: b.guestNames ? tpl(b.guestNames, set.guestNames) : set.guestNames, guestsChanged: b.guestsChanged ? tpl(b.guestsChanged, set.guestsChanged) : set.guestsChanged, ticketOk: b.ticketOk ? tpl(b.ticketOk, set.ticketOk) : set.ticketOk, bottles: b.bottles ? tpl(b.bottles, set.bottles) : set.bottles, tablePay: b.tablePay ? tpl(b.tablePay, set.tablePay) : set.tablePay, tableSuggest: b.tableSuggest ? tpl(b.tableSuggest, set.tableSuggest) : set.tableSuggest, tableRemind: b.tableRemind ? tpl(b.tableRemind, set.tableRemind) : set.tableRemind };
    // The second line (Inner Circle): its channel, the name shown in HQ, and template ids of its own where they differ.
    const lp = b.lines && b.lines.private, prev = set.lines.private; let hook = '';
    if (lp && typeof lp === 'object') {
      const next = { channelId: 'channelId' in lp ? str(lp.channelId, 60).replace(/[^a-z0-9-]/gi, '') : prev.channelId, name: 'name' in lp ? str(lp.name, 60) || 'More Life Inner Circle' : prev.name, tpl: { ...prev.tpl } };
      for (const k of TPL_KEYS) if (lp.tpl && lp.tpl[k]) next.tpl[k] = { ...tpl(lp.tpl[k], prev.tpl[k]), ...(k === 'pass' ? { qr: 'qr' in lp.tpl[k] ? lp.tpl[k].qr === true : !!prev.tpl.pass.qr } : {}) };
      if (next.channelId && next.channelId !== prev.channelId) {
        if (!st.connected) return fail(409, 'WhatsApp bağlı değil.');
        let main = ''; try { main = await channelId(s, 'main'); } catch {}
        if (next.channelId === main) return fail(400, 'Bu kanal zaten More Life ana hattı. Inner Circle için ikinci numaranın kanalını seçin.');
        let list; try { list = await waChannels(); } catch (e) { return fail(502, 'Bird kanal listesini vermedi: ' + String(e.message || e)); }
        if (!list.some((c) => c.id === next.channelId)) return fail(400, 'Bu kanal Bird’deki WhatsApp kanalları arasında yok.');
      }
      n.lines = { private: next };
      await s.set('settings/whatsapp', n);
      // Incoming messages follow the channel: a new channel is connected when the main line already is, a removed one is disconnected.
      if (next.channelId !== prev.channelId) {
        try { if (!next.channelId) await hookDisconnect(s, 'private'); else if ((await hookStatus(s)).connected) await hookConnect(s, url.origin, me, 'private'); }
        catch (e) { hook = 'Hat kaydedildi, ama gelen mesajlar bağlanamadı: ' + String(e.message || e) + ' Gelen kutusu ekranından yeniden deneyin.'; }
      }
    } else await s.set('settings/whatsapp', n);
    return json({ settings: await waSettings(s), hook: await hookStatus(s), hookError: hook }); }
  if (parts[1] === 'test' && m === 'POST') {
    if (!st.connected) return fail(409, 'WhatsApp bağlı değil.');
    const b = await body(req), params = {}; for (const [k, v] of Object.entries(b.parameters && typeof b.parameters === 'object' ? b.parameters : {})) params[str(k, 40)] = str(v, 300);
    const line = b.line === 'private' ? 'private' : 'main';
    const r = await waSend(s, b.to, tpl(b, {}), params, line);
    return r.status === 'sent' ? json({ result: r }) : fail(502, 'Gönderilemedi: ' + (r.error || ''), { result: r });
  }
  return fail(404, 'Bulunamadı.');
}

/* ---------- settings ---------- */
async function settings(s, storeNameNow) {
  const meta = (await s.get('meta/schema')) || { version: 0, applied: [] };
  return json({ store: storeNameNow, context: deployCtx(), siteUrl: SITE_URL(), schema: { version: meta.version, expected: SCHEMA_VERSION, applied: meta.applied },
    env: Object.fromEntries(['HQ_ADMIN_EMAIL', 'HQ_ADMIN_PASSWORD', 'HQ_SESSION_SECRET', 'RESEND_API_KEY', 'EMAIL_FROM', 'BIRD_ACCESS_KEY', 'BIRD_WORKSPACE_ID', 'BIRD_CHANNEL_ID', 'PARASUT_CLIENT_ID', 'PARASUT_CLIENT_SECRET', 'UYUMSOFT_USERNAME', 'UYUMSOFT_PASSWORD', 'UYUMSOFT_URL', ...Object.values(G_ENV)].map((k) => [k, !!process.env[k]])),
    sessionKey: process.env.HQ_SESSION_SECRET && process.env.HQ_SESSION_SECRET.length >= 32 ? 'env' : 'store',
    legacy: { total: 12 },
    integrations: { whatsapp: { ...waStatus(), note: waStatus().connected ? 'Onaylanan misafire giriş kartı WhatsApp’tan gönderilir (telefon numarası ve onaylı şablon varsa).' : 'WhatsApp bağlı değil.' }, email: { ...emailStatus(), note: emailStatus().connected ? 'Onaylanan misafire giriş kartı e-postası gönderilir; yeni site talepleri yöneticiye bildirilir.' : 'E-posta servisi bağlı değil. Giriş kartı bağlantısı panelden kopyalanıp paylaşılır; hiçbir e-posta gönderildi olarak işaretlenmez.' }, tickets: { connected: false, note: 'Bilet platformu bağlı değil; satış rakamı gösterilmez.' }, google: googleStatus() } });
}

export async function admin2(req, ctx, parts, url, s, h) {
  const { storeName } = await import('./store.mjs');
  if (parts[0] === 'contacts' && parts[1] === 'bird') { const { birdRoute } = await import('./birdsync.mjs'); return birdRoute(req, parts, s, h.me); }
  if (parts[0] === 'contacts' || parts[0] === 'contacts.csv') return contacts(req, parts, url, s, h.me);
  if (parts[0] === 'audiences') return audiences(req, parts, s);
  if (parts[0] === 'whatsapp') return whatsapp(req, parts, s, url, h.me);
  if (parts[0] === 'enquiries' || parts[0] === 'enquiries.csv') return enquiries(req, parts, url, s, h.me, ipOf(req, ctx));
  if (parts[0] === 'tasks') return tasks(req, parts, s, h.me);
  if (parts[0] === 'site') return site(req, parts, s);
  if (parts[0] === 'seo') return seo(req, parts, s, h);
  if (parts[0] === 'utm') return utm(req, parts, s);
  if (parts[0] === 'marketing') return marketing(req, parts, url, s);
  if (parts[0] === 'settings' && req.method === 'GET') return settings(s, storeName());
  return fail(404, 'Bulunamadı.');
}
