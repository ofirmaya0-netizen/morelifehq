// The members' concierge: a guide to places, and for every member a desk of their own — one conversation, requests with
// options to choose from, and the plan that comes out of them. Shown under the name set in HQ (white label).
//
// clubDesk/<member> { lastAt, lastText, lastBy, hqAt, meAt, mailAt }   what each side has read
// clubChat/<member>/<iso>~<id> { by: 'me' | 'hq', who, text, req? }     the conversation
// clubReq/<member>/<id>  { kind, place, placeName, date, time, party, note, status, options, chosen, detail, pay }
//   status: new → working → options → chosen → confirmed · declined (HQ) · cancelled (member)
// clubPlace/<id>  what HQ changed or added on top of the starting guide (club-guide.mjs)
import { all, pool } from './store.mjs';
import { id, token } from './auth.mjs';
import { json, fail, now, str, int, body, istToday, slugify } from './util.mjs';
import { GUIDE, AREAS, CATS } from './club-guide.mjs';
import { sendClub } from './email.mjs';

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
const placeView = (p) => ({ id: p.id, name: p.name, cat: p.cat, city: p.city, area: p.area, sub: p.sub || '', price: p.price || 0, note: p.note || '', photo: p.photo ? '/api/public/image/' + p.photo : '', ...(p.lat && p.lng ? { lat: p.lat, lng: p.lng } : {}) });
export const guideView = async (s) => ({ cities: AREAS, cats: CATS, places: (await places(s)).map(placeView) });

/* ---------- the conversation ---------- */
async function say(s, mid, by, who, text, extra) {
  const at = now(), m = { by, who, text, at, ...extra }; await s.set('clubChat/' + mid + '/' + at + '~' + id(), m);
  const d = await deskOf(s, mid); Object.assign(d, { lastAt: at, lastText: text.slice(0, 140), lastBy: by, [by === 'me' ? 'meAt' : 'hqAt']: at }); await s.set(dKey(mid), d); return d;
}
const chatOf = async (s, mid) => { const ks = (await s.list('clubChat/' + mid + '/')).sort().slice(-200); return (await pool(ks, 32, (k) => s.get(k))).filter(Boolean); };
const reqsOf = async (mid) => (await all('clubReq/' + mid + '/')).sort((a, b) => b.at.localeCompare(a.at));
// The member hears by e-mail when something waits for them: at once for options and a confirmation, at most twice an hour for messages.
async function tellMember(s, m, set, origin, at_once) {
  const d = await deskOf(s, m.id); if (!at_once && d.mailAt && Date.now() - Date.parse(d.mailAt) < 30 * 60000) return;
  const r = await sendClub('desk', m, { origin, name: set.name, desk: set.desk.name }); if (r.status === 'sent') { d.mailAt = now(); await s.set(dKey(m.id), d); }
}
const label = (r) => [KINDS[r.kind], r.placeName, r.date && r.date.split('-').reverse().slice(0, 2).join('.'), r.time, r.party ? r.party + ' kişi' : ''].filter(Boolean).join(' · ');
const reqView = (r) => ({ id: r.id, kind: r.kind, place: r.place, placeName: r.placeName, date: r.date, time: r.time, party: r.party, note: r.note, status: r.status, options: r.options || [], chosen: r.chosen || '', detail: r.detail || '', pay: r.status === 'confirmed' ? r.pay || '' : '', at: r.at });

/* ---------- the member ---------- */
export async function deskView(s, m, set, read) {
  const [chat, reqs, d] = await Promise.all([chatOf(s, m.id), reqsOf(m.id), deskOf(s, m.id)]);
  if (read && d.meAt < d.lastAt) { d.meAt = now(); await s.set(dKey(m.id), d); }
  return { name: set.desk.name, person: m.concierge || set.desk.person, hours: set.desk.hours, chat: chat.map((c) => ({ by: c.by, who: c.who, text: c.text, at: c.at })), requests: reqs.map(reqView) };
}
export const deskUnread = async (s, mid) => { const d = await s.get(dKey(mid)); return !!d && d.lastBy === 'hq' && d.meAt < d.lastAt; };
export const planOf = async (mid) => (await reqsOf(mid)).filter((r) => r.status === 'confirmed' && r.date && r.date >= istToday()).map(reqView);
// → a Response, or null when the action is not the concierge's
export async function deskAct(s, m, b, set, tr) {
  const t = (en, x) => (tr ? x : en), { pushClub } = await import('./push.mjs');
  if (b.action === 'ask') { const text = str(b.text, 2000); if (!text) return fail(400, t('Please write a message.', 'Lütfen bir mesaj yaz.')); await say(s, m.id, 'me', m.name, text); pushClub(set.desk.name + ' · ' + m.name, text); return json({ ok: true }); }
  if (b.action === 'request') {
    const p = b.place ? (await places(s)).find((x) => x.id === b.place) : null, r = { id: id(), memberId: m.id, kind: KINDS[b.kind] ? b.kind : 'other', place: p ? p.id : '', placeName: p ? p.name : str(b.placeName, 120), date: isDay(b.date) ? b.date : '', time: isTime(b.time) ? b.time : '', party: int(b.party, 0, 100, 0), note: str(b.note, 1000), status: 'new', options: [], at: now(), updatedAt: now() };
    if (!r.date || r.date < istToday()) return fail(400, t('Please choose a day from today on.', 'Lütfen bugün ya da sonrası için bir gün seç.'));
    if (!r.placeName && !r.note) return fail(400, t('Please tell us what you would like.', 'Lütfen ne istediğini yaz.'));
    if ((await reqsOf(m.id)).filter((x) => OPEN.includes(x.status)).length >= 20) return fail(409, t('You have many open requests. Please close one first.', 'Çok sayıda açık isteğin var. Önce birini kapat.'));
    await s.set(rKey(m.id, r.id), r); await say(s, m.id, 'me', m.name, label(r) + (r.note ? '\n' + r.note : ''), { req: r.id }); pushClub('Yeni istek · ' + m.name, label(r)); return json({ ok: true, id: r.id });
  }
  if (b.action === 'choose' || b.action === 'drop') {
    const r = await s.get(rKey(m.id, str(b.req, 40).replace(/[^A-Za-z0-9_-]/g, '') || '-')); if (!r) return fail(404, t('Request not found.', 'İstek bulunamadı.'));
    if (b.action === 'choose') { const o = r.status === 'options' && r.options.find((x) => x.id === b.option); if (!o) return fail(409, t('This option is no longer open.', 'Bu seçenek artık açık değil.')); r.status = 'chosen'; r.chosen = o.id; await say(s, m.id, 'me', m.name, t('I choose: ', 'Seçimim: ') + o.title, { req: r.id }); pushClub('Seçenek seçildi · ' + m.name, o.title); }
    else { if (!OPEN.concat('confirmed').includes(r.status)) return fail(409, t('This request is already closed.', 'Bu istek zaten kapalı.')); r.status = 'cancelled'; await say(s, m.id, 'me', m.name, t('Please cancel: ', 'İptal: ') + label(r), { req: r.id }); pushClub('İstek iptal edildi · ' + m.name, label(r)); }
    r.updatedAt = now(); await s.set(rKey(m.id, r.id), r); return json({ ok: true });
  }
  return null;
}

/* ---------- HQ ---------- */
export async function deskAdmin(req, parts, url, s, set, me, member) { // /club/desk[/<member>[/message | /requests/<id>]] · /club/places[/<id>]
  const m = req.method, [, a, x, y, z] = parts;
  if (a === 'places') {
    if (m === 'GET') return json({ places: await places(s, true), cities: AREAS, cats: CATS });
    const b = await body(req), old = x ? (await places(s, true)).find((p) => p.id === x) : null; if (x && !old) return fail(404, 'Mekân bulunamadı.');
    if (m === 'DELETE') { if (!old.added) return fail(409, 'Başlangıç rehberindeki mekân silinmez; gizleyebilirsiniz.'); await s.del('clubPlace/' + x); return json({ ok: true, name: old.name }); }
    const n = { ...(old || {}), name: str(b.name, 120), city: AREAS[b.city] ? b.city : '', area: str(b.area, 60), cat: CATS[b.cat] ? b.cat : '', sub: str(b.sub, 80), note: str(b.note, 400), price: int(b.price, 0, 4, 0), hidden: b.hidden === true, photo: b.photo === undefined ? (old && old.photo) || '' : str(b.photo, 60).replace(/[^A-Za-z0-9_-]/g, '') };
    if (!n.name || !n.city || !n.cat || !AREAS[n.city].areas[n.area]) return fail(400, 'Ad, şehir, bölge ve tür gerekli.');
    const g = String(b.geo || '').trim(), c = /^(-?\d{1,2}(?:\.\d+)?)\s*[,;]\s*(-?\d{1,3}(?:\.\d+)?)$/.exec(g); delete n.lat; delete n.lng;
    if (g && !c) return fail(400, 'Konumu “41.0432, 29.0321” biçiminde girin (Google Haritalar’da noktaya sağ tıklayınca kopyalanır).');
    if (c) { const mid0 = AREAS[n.city].at; if (Math.abs(+c[1] - mid0[1]) > 1 || Math.abs(+c[2] - mid0[0]) > 1) return fail(400, 'Bu konum seçilen şehirde değil.'); n.lat = +c[1]; n.lng = +c[2]; }
    if (!old) { n.id = slugify(n.name).slice(0, 50) + '-' + token(4).toLowerCase().replace(/[^a-z0-9]/g, 'x'); }
    delete n.added; await s.set('clubPlace/' + n.id, n); return json({ place: n }, old ? 200 : 201);
  }
  if (!x && m === 'GET') {
    const [ds, rs, ms] = await Promise.all([all('clubDesk/'), all('clubReq/'), all('clubMember/')]), names = Object.fromEntries(ms.map((u) => [u.id, u]));
    return json({ threads: ds.filter((d) => names[d.memberId] && !names[d.memberId].erasedAt).map((d) => ({ id: d.memberId, name: names[d.memberId].name, no: names[d.memberId].no, lastAt: d.lastAt, lastText: d.lastText, unread: d.lastBy === 'me' && d.hqAt < d.lastAt, open: rs.filter((r) => r.memberId === d.memberId && OPEN.includes(r.status)).length })).sort((p, q) => q.lastAt.localeCompare(p.lastAt)) });
  }
  const u = await member(x); if (!u) return fail(404, 'Üye bulunamadı.');
  const full = async () => { const [chat, reqs] = await Promise.all([chatOf(s, u.id), reqsOf(u.id)]); return json({ member: { id: u.id, name: u.name, no: u.no, phone: u.phone, email: u.email, about: u.about || {}, saved: (await places(s, true)).filter((p) => (u.saved || []).includes(p.id)).map((p) => p.name), concierge: u.concierge || '' }, chat, requests: reqs, kinds: KINDS }); };
  if (!y && m === 'GET') { const d = await deskOf(s, u.id); if (d.lastBy === 'me' && d.hqAt < d.lastAt) { d.hqAt = now(); await s.set(dKey(u.id), d); } return full(); }
  const b = await body(req), who = u.concierge || set.desk.person || me.name;
  if (y === 'person' && m === 'PUT') { const c = await member(u.id); c.concierge = str(b.person, 60); await s.set('clubMember/' + c.id, c); u.concierge = c.concierge; return full(); }
  if (y === 'message' && m === 'POST') { const text = str(b.text, 2000); if (!text) return fail(400, 'Mesaj boş.'); await say(s, u.id, 'hq', who, text); await tellMember(s, u, set, url.origin); return full(); }
  if (y === 'requests' && z && m === 'PUT') {
    const r = await s.get(rKey(u.id, z)); if (!r) return fail(404, 'İstek bulunamadı.'); if (r.status === 'cancelled') return fail(409, 'Üye bu isteği iptal etti.');
    const tr = u.lang === 'tr', t = (en, k) => (tr ? k : en);
    if (b.status === 'working') { r.status = 'working'; }
    else if (b.status === 'options') {
      const os = (Array.isArray(b.options) ? b.options : []).slice(0, 5).map((o) => ({ id: token(6), title: str(o && o.title, 120), detail: str(o && o.detail, 400), price: str(o && o.price, 60) })).filter((o) => o.title); if (!os.length) return fail(400, 'En az bir seçenek yazın.');
      r.status = 'options'; r.options = os; r.chosen = ''; await say(s, u.id, 'hq', who, t('Your options are ready: ', 'Seçeneklerin hazır: ') + os.map((o) => o.title).join(', '), { req: r.id });
    } else if (b.status === 'confirmed') {
      const pay = b.pay ? https(b.pay) : ''; if (b.pay && !pay) return fail(400, 'Ödeme linki https:// ile başlamalı.'); if (b.date && !isDay(b.date)) return fail(400, 'Tarih geçersiz.'); if (b.time && !isTime(b.time)) return fail(400, 'Saat geçersiz.');
      Object.assign(r, { status: 'confirmed', detail: str(b.detail, 600), pay, date: b.date || r.date, time: b.time || r.time }); if (b.placeName) r.placeName = str(b.placeName, 120);
      await say(s, u.id, 'hq', who, t('Confirmed: ', 'Onaylandı: ') + [r.placeName, r.date.split('-').reverse().join('.'), r.time].filter(Boolean).join(' · ') + (r.detail ? '\n' + r.detail : ''), { req: r.id });
    } else if (b.status === 'declined') { r.status = 'declined'; r.detail = str(b.detail, 600); await say(s, u.id, 'hq', who, r.detail || t('We could not arrange this one.', 'Bunu ayarlayamadık.'), { req: r.id }); }
    else return fail(400, 'Geçersiz durum.');
    r.updatedAt = now(); await s.set(rKey(u.id, r.id), r); if (b.status !== 'working') await tellMember(s, u, set, url.origin, true); return full();
  }
  return fail(404, 'Bulunamadı.');
}

/* ---------- KVKK ---------- */
export const deskExport = async (s, mid) => ({ conversation: (await chatOf(s, mid)).map((c) => ({ at: c.at, by: c.by === 'me' ? 'member' : 'concierge', text: c.text })), requests: (await reqsOf(mid)).map(reqView) });
export async function deskErase(s, mid) { for (const p of ['clubChat/', 'clubReq/']) await pool(await s.list(p + mid + '/'), 16, (k) => s.del(k)); await s.del(dKey(mid)); }
