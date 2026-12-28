// The members' monthly letter: the month's nights and the new places in town. It writes itself as a draft, HQ reads, edits and
// sends it. Every active member reads it in the app; by e-mail it goes to those whose permission covers advertising mail
// (kvkk.mjs), because a letter that announces events is one.
//
// clubNews/<yyyy-mm>        { month, title, titleEn, intro, introEn, skip: [event ids], drop: [place ids], add: [place ids], status: draft | sent, sentAt, by, snap }
// clubNewsTo/<month>/<mid>  one per mail, created before sending, so nobody gets the letter twice { status, tries, at }
import { all, pool } from './store.mjs';
import { json, fail, now, str, body, istToday, noVenue } from './util.mjs';
import { live, isListed } from './model.mjs';
import { evCfg, stateOf } from './club.mjs';
import { places, placeView } from './clubdesk.mjs';
import { covers, formConsent, optoutUrl } from './kvkk.mjs';
import { newsMail, sendNews, emailStatus } from './email.mjs';

const key = (k) => 'clubNews/' + k, isMonth = (v) => /^\d{4}-(0[1-9]|1[0-2])$/.test(v), TRIES = 3, DRAFT_DAY = 25;
const MONTHS = { tr: ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'], en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] };
const monthName = (k, tr) => MONTHS[tr ? 'tr' : 'en'][+k.slice(5) - 1];
// The issue being written: this month's, and from the 25th on the next one's.
export function issueMonth(d = istToday()) { const y = +d.slice(0, 4), m = +d.slice(5, 7); return +d.slice(8) < DRAFT_DAY ? d.slice(0, 7) : m === 12 ? y + 1 + '-01' : y + '-' + String(m + 1).padStart(2, '0'); }
const blank = (k) => ({ month: k, title: '', titleEn: '', intro: '', introEn: '', skip: [], drop: [], add: [], status: 'draft', at: now() });
const sentOnes = async () => (await all('clubNews/')).filter((x) => x.status === 'sent').sort((a, b) => b.month.localeCompare(a.month));

// What the letter holds today. A sent letter keeps what it said (snap).
async function compose(s, n) {
  if (n.snap) return { events: n.snap.events, places: n.snap.places, allEvents: [] };
  const last = (await sentOnes())[0], since = last ? last.sentAt : new Date(Date.now() - 60 * 864e5).toISOString(), td = istToday(), evs = [];
  for (const e0 of await all('events/')) {
    const e = live(e0); if (!e || !e.date || !e.date.startsWith(n.month) || e.date < td || e.eventStatus === 'cancelled') continue; const cfg = await evCfg(s, e0.id, e0); if (!cfg.on) continue;
    const v = noVenue(e); evs.push({ id: e0.id, title: e.title, date: e.date, time: e.time || '', venue: v.venue || '', city: v.city || '', image: e.imageId ? '/api/public/image/' + e.imageId : '', members: !isListed(e0), note: cfg.note || '' });
  }
  evs.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const ps = (await places(s)).map((p) => ({ ...placeView(p), isNew: !!p.freshAt && p.freshAt > since })), pick = ps.filter((p) => (p.isNew && !n.drop.includes(p.id)) || n.add.includes(p.id)).sort((a, b) => b.isNew - a.isNew);
  return { events: evs.filter((e) => !n.skip.includes(e.id)), allEvents: evs, places: pick };
}
const issueView = async (s, n, lang) => { const tr = lang === 'tr', c = await compose(s, n); return { month: n.month, name: monthName(n.month, tr), title: (tr ? n.title : n.titleEn || n.title) || monthName(n.month, tr), intro: tr ? n.intro : n.introEn || n.intro, events: c.events, places: c.places }; };

/* ---------- the member ---------- */
const contactOf = (s, m) => (m.contactId ? s.get('contacts/' + m.contactId) : null);
const byMail = async (s, m) => (m.contactId ? m.news !== false && covers(await contactOf(s, m), 'mail') : m.news === true);
export async function newsBrief(s, m) { const l = (await sentOnes())[0]; return l ? { month: l.month, title: (m.lang === 'tr' ? l.title : l.titleEn || l.title) || monthName(l.month, m.lang === 'tr'), name: monthName(l.month, m.lang === 'tr'), unread: (m.newsAt || '') < l.month } : null; }
export async function newsRead(s, m, k, lang, locked, save) {
  const xs = await sentOnes(), n = (isMonth(k || '') && xs.find((x) => x.month === k)) || (k ? null : xs[0]); if (!n) return fail(404, 'Not found');
  if ((m.newsAt || '') < n.month) await locked(s, m.id, async () => { const c = await s.get('clubMember/' + m.id); if (c) { c.newsAt = n.month; await save(s, c); } });
  return json({ ...(await issueView(s, n, lang)), older: xs.filter((x) => x.month !== n.month).slice(0, 12).map((x) => ({ month: x.month, name: monthName(x.month, lang === 'tr') + ' ' + x.month.slice(0, 4) })), mail: await byMail(s, m) });
}
// The member's own switch. On: a permission of their own, confirmed to them by e-mail like every other one. Off: the letter alone.
export async function newsSwitch(s, m, on, origin, locked, save) {
  if (on && m.contactId && !covers(await contactOf(s, m), 'mail')) await formConsent(s, m.contactId, 'Kulüp bülteni', origin, '');
  await locked(s, m.id, async () => { const c = await s.get('clubMember/' + m.id); c.news = on; await save(s, c); }); return json({ ok: true, mail: await byMail(s, { ...m, news: on }) });
}

/* ---------- sending ---------- */
async function audience(s) { const act = (await all('clubMember/')).filter((m) => !m.erasedAt && stateOf(m) === 'active'), to = (await pool(act, 12, async (m) => { if (!m.email || m.news === false) return null; const c = await contactOf(s, m); return covers(c, 'mail') ? { m, c } : null; })).filter(Boolean); return { active: act.length, to }; }
const open = (r) => !r || (r.status === 'failed' && r.tries < TRIES);
// Sends for at most `ms`; what is left goes with the next call (HQ keeps asking while the page is open, the schedule does the rest).
async function deliver(s, n, set, origin, ms) {
  const t0 = Date.now(), { to } = await audience(s), out = { sent: 0, left: 0 }; if (!emailStatus().connected) return { ...out, left: to.length };
  const iss = {}, late = Date.parse(n.sentAt) + 7 * 864e5 < Date.now(); if (late) return out; // nobody gets last month's letter
  for (const { m, c } of to) {
    const k = 'clubNewsTo/' + n.month + '/' + m.id, r = await s.get(k); if (!open(r)) continue; if (Date.now() - t0 > ms) { out.left += 1; continue; }
    if (r) await s.set(k, { ...r, status: 'sending' }); else if (!(await s.create(k, { status: 'sending', tries: 0, at: now() }))) continue;
    const lang = m.lang === 'tr' ? 'tr' : 'en'; iss[lang] = iss[lang] || await issueView(s, n, lang);
    const x = await sendNews(iss[lang], m, { origin, name: set.name, off: await optoutUrl(s, origin, c.id) }); await s.set(k, { status: x.status === 'sent' ? 'sent' : 'failed', tries: ((r && r.tries) || 0) + 1, at: now() });
    if (x.status === 'sent') out.sent += 1; else if (((r && r.tries) || 0) + 1 < TRIES) out.left += 1; await new Promise((k0) => setTimeout(k0, 120));
  }
  return out;
}
// On the schedule: the draft from the 25th on, told to HQ once; and what is left of a letter being sent.
export async function newsRun(s, set, origin) {
  const k = issueMonth(), out = { draft: 0, sent: 0 };
  if (+istToday().slice(8) >= DRAFT_DAY && !(await s.get(key(k))) && await s.create(key(k), blank(k))) { out.draft = 1; const { pushClub } = await import('./push.mjs'); pushClub(monthName(k, true) + ' bülteni taslağı hazır', 'Okuyup gönderin: Kulüp, Bülten'); }
  const l = (await sentOnes())[0]; if (l) out.sent = (await deliver(s, l, set, origin, 12000)).sent; return out;
}

/* ---------- HQ: /club/news[/<month>[/preview | /test | /send]] ---------- */
export async function newsAdmin(req, parts, url, s, set, me) {
  const m = req.method, k = str(parts[2], 7), what = parts[3] || '', cur = issueMonth();
  const status = async (x) => { const rs = await all('clubNewsTo/' + x.month + '/'); return { month: x.month, name: monthName(x.month, true) + ' ' + x.month.slice(0, 4), sentAt: x.sentAt, by: x.by || '', mailed: rs.filter((r) => r.status === 'sent').length, failed: rs.filter((r) => r.status === 'failed').length }; };
  if (!k && m === 'GET') {
    const td = istToday().slice(0, 7), months = [...new Set([td, cur])], docs = []; // on the last days both the month at hand and the next can still be open
    for (const x of months) { const n = await s.get(key(x)); if ((!n && x === cur) || (n && n.status !== 'sent')) docs.push(n || blank(x)); }
    const n = docs.find((x) => x.month === url.searchParams.get('m')) || docs[docs.length - 1] || null, c = n && await compose(s, n), a = await audience(s);
    return json({ draft: n && { ...n, name: monthName(n.month, true) + ' ' + n.month.slice(0, 4), events: c.allEvents.map((e) => ({ ...e, on: !n.skip.includes(e.id) })), places: c.places }, sent: await pool(await sentOnes(), 6, status), active: a.active, mails: a.to.length, connected: emailStatus().connected });
  }
  if (!isMonth(k)) return fail(404, 'Bülten bulunamadı.'); const n = (await s.get(key(k))) || (k === cur ? blank(k) : null); if (!n) return fail(404, 'Bülten bulunamadı.'); const name = monthName(k, true) + ' ' + k.slice(0, 4);
  if (what === 'preview' && m === 'GET') { const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'tr', x = newsMail(await issueView(s, n, lang), { firstName: lang === 'tr' ? 'Üye' : 'Member', name: '', lang, token: '' }, { origin: url.origin, name: set.name, off: url.origin + '/acik-riza' }); return json({ subject: x.subject, html: x.html }); }
  if (m === 'PUT' && !what) {
    if (n.status === 'sent') return fail(409, 'Bu bülten gönderildi, değiştirilemez.'); const b = await body(req), ids = (v) => (Array.isArray(v) ? v.map((x) => str(x, 80)).filter(Boolean).slice(0, 60) : undefined);
    for (const f of ['title', 'titleEn']) if (b[f] !== undefined) n[f] = str(b[f], 90); for (const f of ['intro', 'introEn']) if (b[f] !== undefined) n[f] = str(b[f], 1500); for (const f of ['skip', 'drop', 'add']) { const v = ids(b[f]); if (v) n[f] = v; }
    n.updatedAt = now(); await s.set(key(k), n); return json({ ok: true, name });
  }
  if (what === 'test' && m === 'POST') {
    if (!emailStatus().connected) return fail(409, 'E-posta servisi bağlı değil.'); if (!me.email) return fail(400, 'Hesabınızda e-posta adresi yok.');
    const x = await sendNews(await issueView(s, n, 'tr'), { firstName: String(me.name || '').split(' ')[0] || 'Üye', name: '', lang: 'tr', token: '', email: me.email }, { origin: url.origin, name: set.name, off: url.origin + '/acik-riza' }); return x.status === 'sent' ? json({ ok: true, to: me.email, name }) : fail(502, 'Deneme gönderilemedi: ' + (x.error || 'bilinmeyen hata'));
  }
  if (what === 'send' && m === 'POST') {
    if (!set.enabled) return fail(409, 'Kulüp kapalıyken bülten gönderilmez.');
    if (n.status !== 'sent') {
      const c = await compose(s, n); if (!c.events.length && !c.places.length && !n.intro) return fail(400, 'Bülten boş. Bir giriş yazın, etkinlik ya da mekân ekleyin.');
      n.snap = { events: c.events, places: c.places }; n.status = 'sent'; n.sentAt = now(); n.by = me.name || me.email || ''; await s.set(key(k), n);
    }
    return json({ ok: true, name, ...(await deliver(s, n, set, url.origin, 6000)) });
  }
  return fail(404, 'Bulunamadı.');
}
export const newsErase = async (s, mid) => { for (const k of await s.list('clubNewsTo/')) if (k.endsWith('/' + mid)) await s.del(k); };
