// The members' concierge: a guide to places, and for every member a desk of their own — one conversation, requests with
// options to choose from, and the plan that comes out of them. Shown under the name set in HQ (white label).
//
// clubDesk/<member> { lastAt, lastText, lastBy, hqAt, meAt, mailAt }   what each side has read
//   inAt: the member's last word · askAt: since when an answer is owed ('' none), whoever has read it · askReq: the request it is all about, if one
//   nag: reminders sent to HQ · told { at, mail: sent | failed | later | off, phones }: how the last word of HQ reached the member
// clubChat/<member>/<iso>~<id> { by: 'me' | 'hq', who, text, req? }     the conversation
// clubReq/<member>/<id>  { kind, place, placeName, date, time, party, note, status, options, chosen, detail, pay }
//   status: new → working → options → chosen → confirmed · declined (HQ) · cancelled (member)
// clubTable/<id>  a table HQ holds at a place { place, date, time, min, max, count, spend, cutoff, note } · clubSeat/<table>/<n> who took it (atomic)
// clubWatch/<member>~<place>~<date>  tell this member when a table opens there that day
// clubPlace/<id>  what HQ changed or added on top of the starting guide (club-guide.mjs)
import { pinsFrom, mapKey } from './clubgoogle.mjs';
import { tellPhones, apart } from './clubapp.mjs';
import { all, pool } from './store.mjs';
import { id, token } from './auth.mjs';
import { json, fail, now, str, int, body, istToday, slugify } from './util.mjs';
import { GUIDE, AREAS, CATS } from './club-guide.mjs';
import { sendClub } from './email.mjs';

// what each kind asks beyond day, hour, people and place: key → [Turkish, English]
const ASKED = { city: ['Şehir', 'City'], seat: ['Masa', 'The table'], occasion: ['Vesile', 'Occasion'], diet: ['Alerji, yemediği', 'Allergies, diet'], spot: ['Yer', 'Spot'], lunch: ['Öğle masası', 'Lunch table'], stay: ['Gün batımına kalıyor', 'Staying for sunset'], pier: ['Biniş', 'Boarding at'], length: ['Süre', 'How long'], craft: ['Tekne', 'The boat'], aboard: ['Teknede', 'On board'], trip: ['Yolculuk', 'The ride'], airport: ['Havalimanı', 'Airport'], flight: ['Uçuş no', 'Flight'], from: ['Nereden', 'From'], to: ['Nereye', 'To'], hours: ['Süre', 'For how long'], bags: ['Bavul', 'Suitcases'], car: ['Araç', 'The car'], child: ['Çocuk koltuğu', 'Child seat'], back: ['Dönüş de', 'The way back too'], nights: ['Gece', 'Nights'], rooms: ['Oda sayısı', 'Rooms'], room: ['Oda', 'The room'], budget: ['Bütçe', 'Budget'], late: ['Geç çıkış', 'Late check-out'], start: ['Başlangıç', 'It starts'], with: ['Kiminle', 'Who with'], like: ['Günde olsun', 'In the day'], pace: ['Tempo', 'Pace'], who: ['Kime', 'Who for'], what: ['Ne', 'What'], card: ['Kartta', 'On the card'], secret: ['Adı yazılmasın', 'Without a name'], speed: ['Aciliyet', 'Urgency'] };
const ON = ['lunch', 'stay', 'child', 'back', 'late', 'secret'];
const infoOf = (o) => { const out = {}; if (o && typeof o === 'object' && !Array.isArray(o)) for (const k of Object.keys(ASKED)) { const v = str(o[k], k === 'card' ? 800 : 200); if (v) out[k] = v; } return out; };
const infoRows = (r, en) => Object.entries(r.info || {}).filter(([k]) => ASKED[k]).map(([k, v]) => [ASKED[k][en ? 1 : 0], ON.includes(k) ? (en ? 'Yes' : 'Evet') : v]);
export const KINDS = { table: 'Masa', beach: 'Beach', hotel: 'Otel', car: 'Transfer', boat: 'Tekne', day: 'Gün planı', gift: 'Hediye', other: 'Diğer' };
const OPEN = ['new', 'working', 'options', 'chosen'], isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)), isTime = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const https = (v) => { const u = str(v, 500); try { return new URL(u).protocol === 'https:' ? u : ''; } catch { return ''; } };
const dKey = (m) => 'clubDesk/' + m, rKey = (m, r) => 'clubReq/' + m + '/' + r;
const deskOf = async (s, mid) => (await s.get(dKey(mid))) || { memberId: mid, lastAt: '', lastText: '', lastBy: '', hqAt: '', meAt: '', mailAt: '' };

/* ---------- places ---------- */
export async function places(s, hidden) {
  const mine = Object.fromEntries((await all('clubPlace/')).map((p) => [p.id, p])), base = GUIDE.map((p) => ({ ...p, ...(mine[p.id] || {}) })), ids = new Set(GUIDE.map((p) => p.id));
  return base.concat(Object.values(mine).filter((p) => !ids.has(p.id)).map((p) => ({ ...p, added: true }))).filter((p) => hidden || !p.hidden).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
}
export const placeView = (p) => ({ id: p.id, name: p.name, cat: p.cat, city: p.city, area: p.area, sub: p.sub || '', price: p.price || 0, note: p.note || '', photo: p.photo ? '/api/public/image/' + p.photo : '', ...(p.top ? { top: 1 } : {}), fresh: !!p.freshAt && Date.now() - Date.parse(p.freshAt) < 60 * 864e5, ...(p.lat && p.lng ? { lat: p.lat, lng: p.lng } : {}) });
// Who else saved a place: only between members who chose to be seen, like the list of a night.
async function fansFor(m) {
  if (!m.seen) return {}; const td = istToday(), out = {}; for (const x of await all('clubMember/')) if (x.id !== m.id && x.seen && !apart(m, x) && !x.erasedAt && x.status === 'approved' && (x.periods || []).some((p) => !p.refunded && p.from <= td && p.to >= td)) for (const p of x.saved || []) { const o = (out[p] = out[p] || { n: 0, who: [] }); o.n += 1; if (o.who.length < 3) o.who.push({ name: x.firstName || String(x.name).split(' ')[0], photo: x.photo ? '/api/public/image/' + x.photo : '' }); }
  return out;
}
export const guideView = async (s, m) => ({ fans: await fansFor(m), cities: AREAS, cats: CATS, places: await pinsFrom(s, (await places(s)).map(placeView)), google: mapKey(), tables: (await tablesOpen(s)).filter((t) => t.left > 0 && !past(t)).map(({ id: i, place, date, time, min, max, spend, note, cutoff }) => ({ id: i, place, date, time, min, max, spend, note, cutoff })), watching: (await all('clubWatch/' + m.id + '~')).filter((w) => w.date >= istToday()).map((w) => w.place + '/' + w.date) });

/* ---------- tables the club holds: booked at once, first come first served ---------- */
// the clock on the wall where the table is: Greece is an hour behind in winter and level in summer
const clock = (d, h, zone) => { const u = Date.parse(d + 'T' + h + ':00Z'); if (!zone) return u - 3 * 36e5; const seen = Date.parse(new Date(u).toLocaleString('sv-SE', { timeZone: zone }).replace(' ', 'T') + 'Z'); return u - (seen - u); };
const whenOf = (t) => clock(t.date, t.time || '23:59', t.zone), past = (t) => Date.now() >= whenOf(t) - 30 * 60000; // the last half hour is for the phone
const seatsOf = (s, tid) => all('clubSeat/' + tid + '/');
export async function tablesOpen(s) { const ts = (await all('clubTable/')).filter((t) => t.date >= istToday()); return (await pool(ts, 12, async (t) => { const seats = await seatsOf(s, t.id); return { ...t, seats, left: Math.max(0, t.count - seats.length) }; })).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)); }
async function tellWatchers(s, t, set, origin) { // a table opened: everyone waiting for that place on that day hears once
  const p = (await places(s)).find((x) => x.id === t.place); if (!p) return 0; let n = 0;
  for (const w of (await all('clubWatch/')).filter((x) => x.place === t.place && x.date === t.date && !(x.party && (x.party < t.min || x.party > t.max)))) {
    const m = await s.get('clubMember/' + w.memberId); await s.del('clubWatch/' + w.memberId + '~' + w.place + '~' + w.date); if (!m || m.erasedAt) continue;
    await say(s, m.id, 'hq', m.concierge || set.desk.person || set.desk.name, (m.lang === 'tr' ? 'Masa açıldı: ' : 'A table has opened: ') + [p.name, t.date.split('-').reverse().slice(0, 2).join('.'), t.time].join(' · '), null, { auto: true }); await tellMember(s, m, set, origin, true); n += 1;
  }
  return n;
}
async function freeSeat(s, r) { if (!r.table) return null; const t = await s.get('clubTable/' + r.table); for (const k of await s.list('clubSeat/' + r.table + '/')) { const x = await s.get(k); if (x && x.req === r.id) await s.del(k); } return t; }

/* ---------- the conversation ---------- */
export async function say(s, mid, by, who, text, extra, o = {}) { // o.auto: HQ's machine wrote it · o.fyi: nothing to answer
  const at = now(), m = { by, who, text, at, ...extra }; await s.set('clubChat/' + mid + '/' + at + '~' + id(), m);
  const d = await deskOf(s, mid), owed = owes(d), req = (extra && extra.req) || '';
  if (by === 'me') { d.askReq = owed ? (d.askReq === req ? req : '') : req; d.askAt = owed || (o.fyi ? '' : at); if (!owed) d.nag = 0; d.inAt = at; }
  // something HQ sends by itself answers nobody; a step on a request answers that request, not another question asked meanwhile
  else if (!o.auto) { d.inAt = heardAt(d); d.askAt = req && d.askReq !== req ? owed : ''; if (!d.askAt) { d.askReq = ''; d.nag = 0; } d.hqAt = at; }
  else { d.inAt = heardAt(d); d.askAt = owed; }
  Object.assign(d, { lastAt: at, lastText: text.slice(0, 140), lastBy: by }); if (by === 'me') d.meAt = at; await s.set(dKey(mid), d); return d;
}
// desks from before askAt: the member spoke last, so they are waiting
const heardAt = (d) => (d.inAt === undefined ? (d.lastBy === 'me' ? d.lastAt : '') : d.inAt), owes = (d) => (d.askAt === undefined ? (d.lastBy === 'me' ? d.lastAt : '') : d.askAt), unreadHq = (d) => heardAt(d) > (d.hqAt || '');
// whose turn a request is: HQ's (new, chosen, a change asked for; or taken on), or the member's (options sent)
const turnOf = (r) => (r.change || r.status === 'new' || r.status === 'chosen' ? 'hq' : r.status === 'working' ? 'work' : r.status === 'options' ? 'member' : '');
const chatOf = async (s, mid) => { const ks = (await s.list('clubChat/' + mid + '/')).sort().slice(-200); return (await pool(ks, 32, (k) => s.get(k))).filter(Boolean); };
const reqsOf = async (mid) => (await all('clubReq/' + mid + '/')).sort((a, b) => b.at.localeCompare(a.at));
// The member hears by e-mail when something waits for them: at once for options and a confirmation, at most twice an hour for messages.
export async function tellMember(s, m, set, origin, at_once) {
  const tr = m.lang === 'tr', phones = await tellPhones(s, m.id, { title: set.desk.name, body: at_once ? (tr ? 'Sana haber var.' : 'There is news for you.') : tr ? 'Sana yazdı.' : 'Wrote to you.', go: 'desk' }); // no names or places on a locked screen
  const d0 = await deskOf(s, m.id); let mail = 'later'; // held back: deskRun sends it if the member has still not read it
  if (at_once || !d0.mailAt || Date.now() - Date.parse(d0.mailAt) >= MAIL_GAP) mail = await mailDesk(m, set, origin);
  const d = await deskOf(s, m.id); if (mail === 'sent') d.mailAt = now(); d.told = { at: now(), mail, phones: phones || 0 }; await s.set(dKey(m.id), d);
}
const MAIL_GAP = 30 * 60000, mailDesk = async (m, set, origin) => { const r = await sendClub('desk', m, { origin, name: set.name, desk: set.desk.name }).catch(() => ({ status: 'failed' })); return r.status === 'sent' ? 'sent' : r.status === 'failed' ? 'failed' : 'off'; };

/* ---------- nobody is forgotten ---------- */
// Who needs HQ now: an answer owed, or a request whose next step is HQ's. Oldest first.
export async function deskWaiting(names) {
  const [ds, rs] = await Promise.all([all('clubDesk/'), all('clubReq/')]), out = {};
  for (const d of ds) if (owes(d)) out[d.memberId] = owes(d);
  for (const r of rs) if (turnOf(r) === 'hq') { const at = r.change ? r.change.at : r.updatedAt || r.at; if (!out[r.memberId] || at < out[r.memberId]) out[r.memberId] = at; }
  const l = Object.entries(out).map(([id0, since]) => ({ id: id0, since })).sort((a, b) => a.since.localeCompare(b.since)); if (!names) return l;
  return (await pool(l, 12, async (x) => { const m = await names(x.id); return m && !m.erasedAt ? { ...x, name: m.name } : null; })).filter(Boolean);
}
// Every quarter of an hour. HQ's phones hear about a member who waits: after half an hour, again after three hours (10:00-23:00 in Istanbul);
// and once about a request for today or tomorrow that is still open. A member gets the e-mail that was held back.
export async function deskRun(s, set, origin, hour = +new Date(Date.now() + 3 * 36e5).toISOString().slice(11, 13)) {
  const out = { reminded: 0, mailed: 0 }; if (!set.desk.on) return out; const { pushDesk } = await import('./push.mjs'), awake = hour >= 10 && hour < 23, td = istToday(), tm = new Date(Date.parse(td) + 864e5).toISOString().slice(0, 10);
  for (const d of await all('clubDesk/')) {
    const ask = owes(d), age = ask ? Date.now() - Date.parse(ask) : 0, step = age > 3 * 36e5 ? 2 : age > 30 * 60000 ? 1 : 0, late = d.lastBy === 'hq' && d.told && d.told.mail === 'later' && (d.meAt || '') < d.lastAt && Date.now() - Date.parse(d.mailAt || 0) >= MAIL_GAP;
    if (!(awake && step > (d.nag || 0)) && !late) continue; const m = await s.get('clubMember/' + d.memberId); if (!m || m.erasedAt) continue;
    if (awake && step > (d.nag || 0)) { pushDesk(m.id, m.name + ' cevap bekliyor', (step > 1 ? Math.floor(age / 36e5) + ' saattir' : Math.floor(age / 60000) + ' dakikadır') + (d.lastBy === 'me' ? ' · ' + d.lastText : '')); const c = await deskOf(s, m.id); if (owes(c) === ask) { c.nag = step; await s.set(dKey(m.id), c); } out.reminded += 1; }
    if (late) { const mail = await mailDesk(m, set, origin), c = await deskOf(s, m.id); c.told = { ...c.told, at: now(), mail }; if (mail === 'sent') { c.mailAt = now(); out.mailed += 1; } await s.set(dKey(m.id), c); }
  }
  if (awake) for (const r of await all('clubReq/')) if (['hq', 'work'].includes(turnOf(r)) && (r.date === td || r.date === tm) && r.nagFor !== r.date && Date.now() - Date.parse(r.updatedAt || r.at) > 30 * 60000) {
    const m = await s.get('clubMember/' + r.memberId); if (!m || m.erasedAt) continue; pushDesk(m.id, (r.date === td ? 'Bugün' : 'Yarın') + ' için istek hâlâ açık', m.name + ' · ' + label(r)); const c = await s.get(rKey(m.id, r.id)); if (c) { c.nagFor = r.date; await s.set(rKey(m.id, r.id), c); } out.reminded += 1;
  }
  return out;
}
const label = (r) => [KINDS[r.kind], r.placeName, r.date && r.date.split('-').reverse().slice(0, 2).join('.'), r.time, r.party ? r.party + ' kişi' : ''].filter(Boolean).join(' · ');
const reqView = (r, en) => ({ info: infoRows(r, en === true), id: r.id, kind: r.kind, place: r.place, placeName: r.placeName, date: r.date, time: r.time, party: r.party, note: r.note, status: r.status, options: r.options || [], chosen: r.chosen || '', detail: r.detail || '', pay: r.status === 'confirmed' ? r.pay || '' : '', at: r.at, table: !!r.table, spend: r.spend || 0, cutoff: r.cutoff || 0, change: r.change || null });

/* ---------- the member ---------- */
export async function deskView(s, m, set, read) {
  const [chat, reqs, d] = await Promise.all([chatOf(s, m.id), reqsOf(m.id), deskOf(s, m.id)]);
  if (read && d.meAt < d.lastAt) { d.meAt = now(); await s.set(dKey(m.id), d); }
  return { name: set.desk.name, person: m.concierge || set.desk.person, hours: set.desk.hours, chat: chat.map((c) => ({ by: c.by, who: c.who, text: c.text, at: c.at })), requests: reqs.map((r) => reqView(r, m.lang !== 'tr')) };
}
export const deskUnread = async (s, mid) => { const d = await s.get(dKey(mid)); return !!d && d.lastBy === 'hq' && d.meAt < d.lastAt; };
export const planOf = async (mid) => (await reqsOf(mid)).filter((r) => r.status === 'confirmed' && r.date && r.date >= istToday()).map((r) => reqView(r));
// → a Response, or null when the action is not the concierge's
export async function deskAct(s, m, b, set, tr, origin) {
  const t = (en, x) => (tr ? x : en), { pushDesk } = await import('./push.mjs'), tell = (title, text) => pushDesk(m.id, title, text);
  if (b.action === 'ask') { const text = str(b.text, 2000); if (!text) return fail(400, t('Please write a message.', 'Lütfen bir mesaj yaz.')); await say(s, m.id, 'me', m.name, text); tell(set.desk.name + ' · ' + m.name, text); return json({ ok: true }); }
  if (b.action === 'request') {
    const p = b.place ? (await places(s)).find((x) => x.id === b.place) : null, r = { id: id(), memberId: m.id, kind: KINDS[b.kind] ? b.kind : 'other', place: p ? p.id : '', placeName: p ? p.name : str(b.placeName, 120), date: isDay(b.date) ? b.date : '', time: isTime(b.time) ? b.time : '', party: int(b.party, 0, 100, 0), note: str(b.note, 1000), info: infoOf(b.info), status: 'new', options: [], at: now(), updatedAt: now() };
    if (!r.date || r.date < istToday()) return fail(400, t('Please choose a day from today on.', 'Lütfen bugün ya da sonrası için bir gün seç.'));
    if (!r.placeName && !r.note && !Object.keys(r.info).length) return fail(400, t('Please tell us what you would like.', 'Lütfen ne istediğini yaz.'));
    if ((await reqsOf(m.id)).filter((x) => OPEN.includes(x.status)).length >= 20) return fail(409, t('You have many open requests. Please close one first.', 'Çok sayıda açık isteğin var. Önce birini kapat.'));
    await s.set(rKey(m.id, r.id), r); await say(s, m.id, 'me', m.name, [label(r), ...infoRows(r, !tr).filter(([, v]) => v !== r.placeName).map(([k, v]) => k + ': ' + v), r.note].filter(Boolean).join('\n'), { req: r.id }); tell('Yeni istek · ' + m.name, label(r)); return json({ ok: true, id: r.id });
  }
  if (b.action === 'book') {
    const tb = await s.get('clubTable/' + (str(b.table, 40).replace(/[^A-Za-z0-9_-]/g, '') || '-')), p = tb && (await places(s)).find((x) => x.id === tb.place), n = int(b.party, 0, 100, 0); if (!tb || !p || past(tb)) return fail(404, t('This table is no longer available.', 'Bu masa artık açık değil.'));
    if (n < tb.min || n > tb.max) return fail(400, t('This table is for ' + tb.min + ' to ' + tb.max + ' people.', 'Bu masa ' + tb.min + '-' + tb.max + ' kişilik.'));
    const mine = (await reqsOf(m.id)).filter((x) => x.status === 'confirmed' && x.date === tb.date); if (mine.some((x) => x.table === tb.id)) return fail(409, t('You already have this table.', 'Bu masa zaten senin.')); if (mine.filter((x) => x.table).length >= 2) return fail(409, t('You can hold two tables a day.', 'Bir gün için en fazla iki masa tutabilirsin.'));
    const rid = id(); let got = ''; for (let k = 1; k <= tb.count && !got; k++) if (await s.create('clubSeat/' + tb.id + '/' + k, { memberId: m.id, name: m.name, req: rid, party: n, at: now() })) got = k; if (!got) return fail(409, t('Somebody was faster. This table has just gone.', 'Biri senden hızlıydı. Bu masa az önce gitti.'));
    const r = { id: rid, memberId: m.id, kind: p.cat === 'beach' ? 'beach' : 'table', place: p.id, placeName: p.name, date: tb.date, time: tb.time, party: n, note: str(b.note, 1000), status: 'confirmed', options: [], table: tb.id, ...(tb.zone ? { zone: tb.zone } : {}), spend: tb.spend, cutoff: tb.cutoff, detail: tb.note, at: now(), updatedAt: now() };
    await s.set(rKey(m.id, rid), r); await s.del('clubWatch/' + m.id + '~' + p.id + '~' + tb.date); await say(s, m.id, 'me', m.name, t('Table booked: ', 'Masa ayırttım: ') + label(r) + (r.note ? '\n' + r.note : ''), { req: rid }, { fyi: true }); tell('Masa ayrıldı · ' + m.name, label(r)); return json({ ok: true, id: rid });
  }
  if (b.action === 'watch') {
    const p = (await places(s)).find((x) => x.id === b.place); if (!p || !isDay(b.date) || b.date < istToday()) return fail(400, 'Bad request'); const k = 'clubWatch/' + m.id + '~' + p.id + '~' + b.date;
    if (await s.get(k)) { await s.del(k); return json({ ok: true, on: false }); } if ((await all('clubWatch/' + m.id + '~')).length >= 30) return fail(409, t('You are waiting for many tables already.', 'Zaten çok sayıda masa bekliyorsun.'));
    await s.set(k, { memberId: m.id, place: p.id, date: b.date, party: int(b.party, 0, 100, 0), at: now() }); return json({ ok: true, on: true });
  }
  if (b.action === 'change') { // another day, hour or number of people for something confirmed: the concierge answers, the old one stands until then
    const r = await s.get(rKey(m.id, str(b.req, 40).replace(/[^A-Za-z0-9_-]/g, '') || '-')); if (!r || r.status !== 'confirmed' || r.date < istToday()) return fail(404, t('Request not found.', 'İstek bulunamadı.'));
    const x = { date: isDay(b.date) ? b.date : r.date, time: isTime(b.time) ? b.time : r.time, party: int(b.party, 1, 100, r.party || 1), note: str(b.note, 600) }; if (x.date < istToday()) return fail(400, t('Please choose a day from today on.', 'Lütfen bugün ya da sonrası için bir gün seç.')); if (x.date === r.date && x.time === r.time && x.party === r.party && !x.note) return fail(400, t('Nothing has changed.', 'Bir şey değişmedi.'));
    r.change = { ...x, at: now() }; r.updatedAt = now(); await s.set(rKey(m.id, r.id), r); await say(s, m.id, 'me', m.name, t('Can we change it: ', 'Değiştirebilir miyiz: ') + r.placeName + ' → ' + label({ ...r, ...x, placeName: '' }) + (x.note ? '\n' + x.note : ''), { req: r.id }); tell('Değişiklik isteği · ' + m.name, label({ ...r, ...x })); return json({ ok: true });
  }
  if (b.action === 'choose' || b.action === 'drop') {
    const r = await s.get(rKey(m.id, str(b.req, 40).replace(/[^A-Za-z0-9_-]/g, '') || '-')); if (!r) return fail(404, t('Request not found.', 'İstek bulunamadı.'));
    if (b.action === 'choose') { const o = r.status === 'options' && r.options.find((x) => x.id === b.option); if (!o) return fail(409, t('This option is no longer open.', 'Bu seçenek artık açık değil.')); r.status = 'chosen'; r.chosen = o.id; await say(s, m.id, 'me', m.name, t('I choose: ', 'Seçimim: ') + o.title, { req: r.id }); tell('Seçenek seçildi · ' + m.name, o.title); }
    else { if (!OPEN.concat('confirmed').includes(r.status)) return fail(409, t('This request is already closed.', 'Bu istek zaten kapalı.')); if (r.table && Date.now() > whenOf(r) - (r.cutoff || 0) * 36e5) return fail(409, t('It is too late to cancel here. Please write to us.', 'Buradan iptal için geç oldu. Lütfen bize yaz.')); const untouched = r.status === 'new'; r.status = 'cancelled'; delete r.change; const tb = await freeSeat(s, r); if (tb && !past(tb)) await tellWatchers(s, tb, set, origin); await say(s, m.id, 'me', m.name, t('Please cancel: ', 'İptal: ') + label(r), { req: r.id }, { fyi: untouched }); if (untouched) await settle(s, m.id, r.id); tell('İstek iptal edildi · ' + m.name, label(r)); }
    r.updatedAt = now(); await s.set(rKey(m.id, r.id), r); return json({ ok: true });
  }
  return null;
}

// nothing is owed any more: HQ said so, or the request it was about is gone or taken on
async function settle(s, mid, req) { const d = await deskOf(s, mid); if (!owes(d) || (req && d.askReq !== req)) return; d.inAt = heardAt(d); d.askAt = ''; d.askReq = ''; d.nag = 0; if (!req) d.hqAt = now(); await s.set(dKey(mid), d); }

/* ---------- HQ ---------- */
export async function deskAdmin(req, parts, url, s, set, me, member) { // /club/desk[/<member>[/message | /requests/<id>]] · /club/places[/<id>]
  const m = req.method, [, a, x, y, z] = parts;
  if (a === 'places') {
    if (m === 'GET') return json({ places: await places(s, true), cities: AREAS, cats: CATS });
    const b = await body(req), old = x ? (await places(s, true)).find((p) => p.id === x) : null; if (x && !old) return fail(404, 'Mekân bulunamadı.');
    if (m === 'DELETE') { if (!old.added) return fail(409, 'Başlangıç rehberindeki mekân silinmez; gizleyebilirsiniz.'); await s.del('clubPlace/' + x); return json({ ok: true, name: old.name }); }
    const n = { ...(old || {}), name: str(b.name, 120), city: AREAS[b.city] ? b.city : '', area: str(b.area, 60), cat: CATS[b.cat] ? b.cat : '', sub: str(b.sub, 80), note: str(b.note, 400), price: int(b.price, 0, 4, 0), hidden: b.hidden === true, photo: b.photo === undefined ? (old && old.photo) || '' : str(b.photo, 60).replace(/[^A-Za-z0-9_-]/g, '') };
    if (b.fresh !== undefined) n.freshAt = b.fresh === true ? (old && old.freshAt) || now() : ''; // new in town: goes into the next monthly letter
    if (!n.name || !n.city || !n.cat || !AREAS[n.city].areas[n.area]) return fail(400, 'Ad, şehir, bölge ve tür gerekli.');
    const g = String(b.geo || '').trim(), c = /^(-?\d{1,2}(?:\.\d+)?)\s*[,;]\s*(-?\d{1,3}(?:\.\d+)?)$/.exec(g); delete n.lat; delete n.lng;
    if (g && !c) return fail(400, 'Konumu “41.0432, 29.0321” biçiminde girin (Google Haritalar’da noktaya sağ tıklayınca kopyalanır).');
    if (c) { const mid0 = AREAS[n.city].at; if (Math.abs(+c[1] - mid0[1]) > 1 || Math.abs(+c[2] - mid0[0]) > 1) return fail(400, 'Bu konum seçilen şehirde değil.'); n.lat = +c[1]; n.lng = +c[2]; }
    if (!old) { n.id = slugify(n.name).slice(0, 50) + '-' + token(4).toLowerCase().replace(/[^a-z0-9]/g, 'x'); }
    delete n.added; await s.set('clubPlace/' + n.id, n); return json({ place: n }, old ? 200 : 201);
  }
  if (a === 'tables') {
    if (m === 'GET') return json({ tables: (await tablesOpen(s)).map((t) => ({ ...t, seats: t.seats.map((q) => ({ name: q.name, party: q.party, memberId: q.memberId })) })), waiting: (await all('clubWatch/')).filter((w) => w.date >= istToday()).map((w) => ({ place: w.place, date: w.date })) });
    if (m === 'DELETE') { const t = await s.get('clubTable/' + str(x, 40)); if (!t) return fail(404, 'Masa bulunamadı.'); if ((await seatsOf(s, t.id)).length) return fail(409, 'Bu masayı ayırtan üye var. Önce üyenin isteğinden değiştirin.'); await s.del('clubTable/' + t.id); return json({ ok: true }); }
    const b = await body(req), p = (await places(s, true)).find((q) => q.id === b.place), ts = [...new Set(String(b.times || '').split(/[,\s]+/).filter(Boolean).map((q) => q.replace('.', ':').padStart(5, '0')))], lo = int(b.min, 1, 50, 2), hi = int(b.max, 1, 50, 4);
    if (!p) return fail(400, 'Mekân seçin.'); if (!isDay(b.date) || b.date < istToday()) return fail(400, 'Bugün ya da sonrası için bir gün seçin.'); if (!ts.length || ts.length > 12 || !ts.every(isTime)) return fail(400, 'Saatleri 20:00, 21:30 biçiminde yazın.'); if (hi < lo) return fail(400, 'En çok kişi, en az kişiden küçük olamaz.');
    let told = 0; for (const time of ts) { const t = { id: id(), place: p.id, ...(AREAS[p.city].zone ? { zone: AREAS[p.city].zone } : {}), date: b.date, time, min: lo, max: hi, count: int(b.count, 1, 50, 1), spend: int(b.spend, 0, 10000000, 0), cutoff: int(b.cutoff, 0, 168, 6), note: str(b.note, 300), at: now(), by: me.name }; await s.set('clubTable/' + t.id, t); told += await tellWatchers(s, t, set, url.origin); }
    return json({ ok: true, added: ts.length, told, name: p.name }, 201);
  }
  if (!x && m === 'GET') {
    const [ds, rs, ms] = await Promise.all([all('clubDesk/'), all('clubReq/'), all('clubMember/')]), names = Object.fromEntries(ms.map((u) => [u.id, u]));
    const mine = {}; rs.forEach((r) => { (mine[r.memberId] = mine[r.memberId] || []).push(r); });
    return json({ threads: ds.filter((d) => d.lastAt && names[d.memberId] && !names[d.memberId].erasedAt).map((d) => { const u = names[d.memberId], q = (mine[d.memberId] || []).filter(turnOf), by = (k) => q.filter((r) => turnOf(r) === k), hq = by('hq'), ask = owes(d), since = [ask].concat(hq.map((r) => (r.change ? r.change.at : r.updatedAt || r.at))).filter(Boolean).sort()[0] || '';
      return { id: d.memberId, name: u.name, no: u.no, lastAt: d.lastAt, lastText: d.lastText, lastBy: d.lastBy, unread: unreadHq(d), open: q.length, turn: since ? 'hq' : by('work').length ? 'work' : by('member').length ? 'member' : '', since, reqs: q.sort((x1, y1) => x1.date.localeCompare(y1.date)).slice(0, 3).map((r) => ({ kind: r.kind, name: r.placeName || KINDS[r.kind], date: r.date, time: r.time, party: r.party, turn: turnOf(r) })) }; }).sort((p, q) => q.lastAt.localeCompare(p.lastAt)) });
  }
  const u = await member(x); if (!u) return fail(404, 'Üye bulunamadı.');
  const full = async () => { const [chat, reqs, d] = await Promise.all([chatOf(s, u.id), reqsOf(u.id), deskOf(s, u.id)]); return json({ seen: d.meAt || '', told: d.told || null, waiting: owes(d), member: { lang: u.lang === 'tr' ? 'tr' : 'en', id: u.id, name: u.name, no: u.no, phone: u.phone, email: u.email, about: u.about || {}, saved: (await places(s, true)).filter((p) => (u.saved || []).includes(p.id)).map((p) => p.name), concierge: u.concierge || '' }, chat, requests: reqs.map((r) => ({ ...r, turn: turnOf(r), info: infoRows(r) })), kinds: KINDS }); };
  if (!y && m === 'GET') { const d = await deskOf(s, u.id); if (unreadHq(d)) { d.hqAt = now(); await s.set(dKey(u.id), d); } return full(); }
  const b = await body(req), who = u.concierge || set.desk.person || me.name;
  if (y === 'person' && m === 'PUT') { const c = await member(u.id); c.concierge = str(b.person, 60); await s.set('clubMember/' + c.id, c); u.concierge = c.concierge; return full(); }
  if (y === 'done' && m === 'POST') { await settle(s, u.id); return full(); }
  if (y === 'message' && m === 'POST') { const text = str(b.text, 2000); if (!text) return fail(400, 'Mesaj boş.'); await say(s, u.id, 'hq', who, text); await tellMember(s, u, set, url.origin); return full(); }
  if (y === 'requests' && z && m === 'PUT') {
    const r = await s.get(rKey(u.id, z)); if (!r) return fail(404, 'İstek bulunamadı.'); if (r.status === 'cancelled') return fail(409, 'Üye bu isteği iptal etti.');
    const tr = u.lang === 'tr', t = (en, k) => (tr ? k : en);
    if (b.status === 'working') { r.status = 'working'; }
    else if (b.status === 'options') {
      const os = (Array.isArray(b.options) ? b.options : []).slice(0, 5).map((o) => ({ id: token(6), title: str(o && o.title, 120), detail: str(o && o.detail, 400), price: str(o && o.price, 60) })).filter((o) => o.title); if (!os.length) return fail(400, 'En az bir seçenek yazın.');
      const o0 = await freeSeat(s, r); if (o0) { delete r.table; delete r.spend; } delete r.change; r.status = 'options'; r.options = os; r.chosen = ''; await say(s, u.id, 'hq', who, t('Your options are ready: ', 'Seçeneklerin hazır: ') + os.map((o) => o.title).join(', '), { req: r.id });
    } else if (b.status === 'confirmed') {
      const pay = b.pay ? https(b.pay) : ''; if (b.pay && !pay) return fail(400, 'Ödeme linki https:// ile başlamalı.'); if (b.date && !isDay(b.date)) return fail(400, 'Tarih geçersiz.'); if (b.time && !isTime(b.time)) return fail(400, 'Saat geçersiz.');
      if (r.table && ((b.date && b.date !== r.date) || (b.time && b.time !== r.time))) { await freeSeat(s, r); delete r.table; } delete r.change; if (int(b.party, 0, 100, 0)) r.party = int(b.party, 0, 100, 0); // moved to another hour: the held table is free again
      Object.assign(r, { status: 'confirmed', detail: str(b.detail, 600), pay, date: b.date || r.date, time: b.time || r.time }); if (b.placeName) r.placeName = str(b.placeName, 120);
      await say(s, u.id, 'hq', who, t('Confirmed: ', 'Onaylandı: ') + [r.placeName, r.date.split('-').reverse().join('.'), r.time].filter(Boolean).join(' · ') + (r.detail ? '\n' + r.detail : ''), { req: r.id });
    } else if (b.status === 'declined') { if (r.change && b.keep === true) { delete r.change; r.updatedAt = now(); await s.set(rKey(u.id, r.id), r); await say(s, u.id, 'hq', who, str(b.detail, 600) || t('We could not change it. The first one stands.', 'Değiştiremedik. İlk hali geçerli.'), { req: r.id }); await tellMember(s, u, set, url.origin, true); return full(); } await freeSeat(s, r); delete r.table; delete r.change; r.status = 'declined'; r.detail = str(b.detail, 600); await say(s, u.id, 'hq', who, r.detail || t('We could not arrange this one.', 'Bunu ayarlayamadık.'), { req: r.id }); }
    else return fail(400, 'Geçersiz durum.');
    r.updatedAt = now(); await s.set(rKey(u.id, r.id), r); if (b.status === 'working') await settle(s, u.id, r.id); else await tellMember(s, u, set, url.origin, true); return full();
  }
  return fail(404, 'Bulunamadı.');
}

/* ---------- KVKK ---------- */
export const deskExport = async (s, mid) => ({ conversation: (await chatOf(s, mid)).map((c) => ({ at: c.at, by: c.by === 'me' ? 'member' : 'concierge', text: c.text })), requests: (await reqsOf(mid)).map((r) => reqView(r)) });
export async function deskErase(s, mid) { for (const r of await reqsOf(mid)) if (r.table) await freeSeat(s, r); for (const k of await s.list('clubWatch/' + mid + '~')) await s.del(k); for (const p of ['clubChat/', 'clubReq/']) await pool(await s.list(p + mid + '/'), 16, (k) => s.del(k)); await s.del(dKey(mid)); }
