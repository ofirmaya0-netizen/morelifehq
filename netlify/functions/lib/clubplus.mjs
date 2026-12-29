// What the member's page brings together from the rest of HQ, and three things of its own:
// a table picked on the floor plan (venue.mjs, tableoffer.mjs), its bottles (bottles.mjs) and its people (tableguests.mjs),
// the level (loyalty.mjs), what friends brought (earn.mjs), a ticket put in somebody else's name (tickets.mjs);
// then the next night by vote, and the recordings of past nights. Asked for on its own (/club/plus), after the page is there.
//
// clubPoll/<id>            { id, q, note, options: [{ id, name, note }], target, closes (day), on, at }
// clubVote/<poll>/<member> { memberId, name, opt, sure, at }   sure: "I will buy a ticket if this one happens"; no money moves
// clubOpen/<event>/<k>     { k, qid, by, places, note, share, at }   a member's table with places for other members; k stands for the table
// clubJoin/<event>/<k>/<member> { memberId, note, status: asked | yes | no, rsvpId, at }   the holder says yes, then they are at the table
// clubSet/<id>             { id, title, artist, date, minutes, url, at }   a private or unlisted link where the recording lives
import { all, pool } from './store.mjs';
import { id, hash } from './auth.mjs';
import { json, fail, now, str, int, body, normEmail, istToday } from './util.mjs';
import { live, isListed } from './model.mjs';
import { planFor } from './venue.mjs';
import { offerState } from './tableoffer.mjs';
import { tableUrl, tableRoom, seatMember, unseatMember } from './tableguests.mjs';
import { bottleLink } from './bottles.mjs';
import { levelOf } from './loyalty.mjs';
import { earnOf, buyerEarn, guestEarn } from './earn.mjs';
import { shareUrl } from './invites.mjs';
import { transfersOpen } from './tickets.mjs';
import { evCfg, stateOf } from './club.mjs';
import { endsAt, opensAt, hiTag } from './clubnight.mjs';
import { sendClub } from './email.mjs';
import { tellPhones, apart } from './clubapp.mjs';

const key = (x) => str(x, 40).replace(/[^A-Za-z0-9_-]/g, ''), dayOk = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !Number.isNaN(Date.parse(d)), H = 36e5;
const mineQ = (m) => (q) => q.kind === 'table' && q.eventId && normEmail(q.email || '') === m.email;

/* ---------- the member's table at each night ---------- */
// asked → HQ has it · offer → approved, to be paid or accepted · late → its time ran out · part → friends are paying · done → theirs
async function seatView(s, q, e0) {
  const st = q.table ? 'done' : q.cancelled || q.status === 'done' ? '' : offerState(q) || 'asked', o = q.offer; if (!st || st === 'closed') return null;
  const out = { state: { open: 'offer', declined: 'asked' }[st] || st, label: q.pickLabel || (q.table && (q.table.label || q.table.table)) || '', party: (q.table && q.table.party) || q.party || 1, at: q.createdAt, can: !q.table && !o && !q.split };
  if (o && ['offer', 'late'].includes(out.state)) Object.assign(out, { amount: o.amount || 0, currency: o.currency || 'TRY', until: o.until, suggested: !!o.suggested, url: '/table-offer?t=' + o.token });
  if (out.state === 'part' && q.split) Object.assign(out, { paid: q.split.paid, of: q.split.n, url: '/split?t=' + q.split.key });
  if (out.state === 'done') { const k = 'q-' + q.id, [g, b] = await Promise.all([tableUrl(s, e0, k), bottleLink(s, e0, k)]); Object.assign(out, { guests: g ? g.split('t=')[1] : '', bottles: b }); }
  return out;
}

/* ---------- places at a member's table ---------- */
const openKey = (qid) => hash('open|' + qid).slice(0, 20), face = (x) => ({ name: (x.firstName || x.name.split(' ')[0]) + (x.lastName ? ' ' + x.lastName[0].toLocaleUpperCase('tr') + '.' : ''), photo: x.photo ? '/api/public/image/' + x.photo : '', line: (x.about || {}).line || '' });
const joinsOf = (eid, k) => all('clubJoin/' + eid + '/' + k + '/');
// Who joined counts only while they are still at the table: the holder can take them off, a table can be cancelled.
async function openState(s, e0, o) { const room = await tableRoom(s, e0, 'q-' + o.qid); if (!room) return null; const js = await joinsOf(e0.id, o.k), there = new Set(room.people.map((r) => r.id)), joined = js.filter((j) => j.status === 'yes' && there.has(j.rsvpId)); return { room, js, joined, left: Math.max(0, Math.min(o.places - joined.length, room.max - room.count)) }; }
async function openTables(s, m, evs, seats) {
  const out = {}, rows = (await all('clubOpen/')).filter((o) => evs.some((x) => x.e0.id === o.eventId)); if (!rows.length) return out; const ms = new Map((await all('clubMember/')).filter((x) => !x.erasedAt).map((x) => [x.id, x]));
  await pool(rows, 6, async (o) => {
    const { e0, e } = evs.find((x) => x.e0.id === o.eventId), host = ms.get(o.by); if (!host) return; const st = await openState(s, e0, o); if (!st) return;
    if (o.by === m.id) { if (seats[e0.id]) seats[e0.id].open = { places: o.places, left: st.left, note: o.note, share: o.share, asks: st.js.filter((j) => j.status === 'asked' && ms.get(j.memberId)).sort((a, b) => a.at.localeCompare(b.at)).map((j) => ({ who: hiTag(e0.id, j.memberId), note: j.note, ...face(ms.get(j.memberId)) })) }; return; }
    const j = st.js.find((x) => x.memberId === m.id), r = j && j.status === 'yes' ? st.room.people.find((x) => x.id === j.rsvpId) : null, mine = j ? (j.status === 'yes' ? (r ? 'yes' : '') : j.status) : '';
    if (apart(m, host) || (mine !== 'yes' && (stateOf(host) !== 'active' || !st.left || Date.now() >= opensAt(e)))) return;
    (out[e0.id] = out[e0.id] || []).push({ k: o.k, ...face(host), label: st.room.label, people: st.room.count, left: st.left, note: o.note, share: o.share, mine, ...(r ? { pass: '/pass?t=' + r.passToken, in: !!r.checkedInAt } : {}) });
  });
  for (const k of Object.keys(out)) out[k].sort((a, b) => (b.mine === 'yes') - (a.mine === 'yes') || b.left - a.left); return out;
}
const JOINS = ['openseat', 'join', 'joinoff', 'joinyes', 'joinno'];
async function joinAct(s, m, b, t, tr, e0, e, origin, set) {
  const eid = e0.id, late = Date.now() >= opensAt(e) || e.eventStatus === 'cancelled', myQ = async () => (await all('enquiries/')).filter(mineQ(m)).find((q) => q.eventId === eid && q.table && !q.cancelled), mem = (x) => s.get('clubMember/' + x);
  if (b.action === 'openseat') {
    const q = await myQ(), k = q && openKey(q.id), key0 = 'clubOpen/' + eid + '/' + k, room = q && await tableRoom(s, e0, 'q-' + q.id); if (!room) return fail(409, t('This opens once your table is confirmed.', 'Masan onaylanınca açılır.'));
    const n = int(b.places, 0, 40, 0), old = await s.get(key0); if (!n) { await s.del(key0); for (const j of await joinsOf(eid, k)) if (j.status === 'asked') { await s.set('clubJoin/' + eid + '/' + k + '/' + j.memberId, { ...j, status: 'no' }); } return json({ ok: true }); }
    if (late) return fail(409, t('This night has already started.', 'Bu gece başladı.')); const joined = old ? (await openState(s, e0, old)).joined.length : 0; if (n - joined > room.max - room.count) return fail(400, t('Your table has room for ' + (room.max - room.count) + ' more.', 'Masanda ' + (room.max - room.count) + ' kişilik yer var.'));
    await s.set(key0, { k, qid: q.id, eventId: eid, by: m.id, places: n, note: str(b.note, 160), share: str(b.share, 60), at: (old || {}).at || now() }); return json({ ok: true });
  }
  if (b.action === 'joinyes' || b.action === 'joinno') {
    const q = await myQ(), k = q && openKey(q.id), o = q && await s.get('clubOpen/' + eid + '/' + k), j = o && (await joinsOf(eid, k)).find((x) => hiTag(eid, x.memberId) === b.who && x.status === 'asked'), u = j && await mem(j.memberId), jk = j && 'clubJoin/' + eid + '/' + k + '/' + j.memberId; if (!u || u.erasedAt) return fail(404, t('This request is gone.', 'Bu istek artık yok.'));
    if (b.action === 'joinno') { await s.set(jk, { ...j, status: 'no' }); return json({ ok: true }); }
    if (late) return fail(409, t('This night has already started.', 'Bu gece başladı.')); if (stateOf(u) !== 'active') return fail(409, t('This membership is no longer active.', 'Bu üyelik artık aktif değil.')); const st = await openState(s, e0, o); if (!st || !st.left) return fail(409, t('Your table is full.', 'Masan doldu.'));
    const p = u.preview ? { ...u, phone: '+905550000001', birthDate: '1995-01-01', gender: 'female' } : u, r = await seatMember(s, e0, st.room, { name: p.name, firstName: p.firstName, lastName: p.lastName, email: p.email, phone: p.phone, birthDate: p.birthDate, gender: p.gender }, m.name, origin);
    if (r.error) return fail(409, r.error === 'other' ? t('They are already at another table.', 'Bu kişi artık başka bir masada.') : r.error === 'busy' ? t('Please try again.', 'Lütfen tekrar dene.') : r.error === 'no' ? t('This person cannot be added. Please write to us.', 'Bu kişi eklenemiyor. Lütfen bize yaz.') : t('Your table is full.', 'Masan doldu.'));
    await s.set(jk, { ...j, status: 'yes', rsvpId: r.r.id }); for (const x of await s.list('clubJoin/' + eid + '/')) if (x.endsWith('/' + u.id) && x !== jk) { const y = await s.get(x); if (y && y.status === 'asked') await s.del(x); }
    await tellPhones(s, u.id, { title: e.title, body: u.lang === 'tr' ? face(m).name + ' seni masasına aldı.' : face(m).name + ' has a place for you at the table.', go: 'nights', e: eid }); return json({ ok: true });
  }
  const k = key(b.k) || '-', o = await s.get('clubOpen/' + eid + '/' + k), jk = 'clubJoin/' + eid + '/' + k + '/' + m.id, j = await s.get(jk);
  if (b.action === 'joinoff') { // taking it back, or leaving the table
    if (!j) return fail(404, 'Not found'); if (j.status === 'yes') { const r = await s.get('rsvps/' + eid + '/' + j.rsvpId); if (r && r.checkedInAt) return fail(409, t('You are already inside.', 'Zaten içeridesin.')); if (r && r.tbl && !r.tbl.host && o && r.tbl.key === 'q-' + o.qid) { await unseatMember(s, eid, r); await tellPhones(s, o.by, { title: e.title, body: face(m).name + (((await mem(o.by)) || {}).lang === 'tr' ? ' masadan ayrıldı.' : ' left the table.'), go: 'nights', e: eid }); } } await s.del(jk); return json({ ok: true });
  }
  const host = o && await mem(o.by), st = host && !host.erasedAt && o.by !== m.id && !apart(m, host) && stateOf(host) === 'active' ? await openState(s, e0, o) : null; if (!st || late || !(await evCfg(s, eid, e0)).on) return fail(404, t('This table is no longer open.', 'Bu masa artık açık değil.'));
  if (j && j.status === 'no') return fail(409, t('This table is not open to you.', 'Bu masaya katılamıyorsun.')); if (j && j.status === 'asked') return json({ ok: true }); if (!st.left) return fail(409, t('The places are taken.', 'Yerler doldu.')); if (await myQ() || (await s.list('clubJoin/' + eid + '/')).length && (await pool((await s.list('clubJoin/' + eid + '/')).filter((x) => x.endsWith('/' + m.id) && x !== jk), 6, (x) => s.get(x))).filter((x) => x && x.status === 'asked').length >= 3) return fail(409, t('You have a table, or already asked three.', 'Bu gece için masan var ya da zaten üç masaya sordun.'));
  await s.set(jk, { memberId: m.id, note: str(b.note, 160), status: 'asked', at: now() }); await tellPhones(s, host.id, { title: e.title, body: host.lang === 'tr' ? face(m).name + ' masana katılmak istiyor.' : face(m).name + ' would like to join your table.', go: 'nights', e: eid });
  if (!(j && j.status) && host.email && !host.preview) await sendClub('join', host, { origin, name: set.name, desk: face(m).name + ', ' + e.title }); return json({ ok: true });
}

/* ---------- the next night, by vote ---------- */
const pollOver = (p) => !p.on || (!!p.closes && p.closes < istToday());
function pollView(p, votes, mid) {
  const over = pollOver(p), mine = votes.find((v) => v.memberId === mid), show = over || !!mine, n = (o) => votes.filter((v) => v.opt === o).length, sure = (o) => votes.filter((v) => v.opt === o && v.sure).length, top = Math.max(0, ...p.options.map((o) => n(o.id)));
  // the numbers stay hidden until the member has said theirs, so nobody votes with the crowd
  return { id: p.id, q: p.q, note: p.note || '', closes: p.closes || '', over, target: p.target || 0, total: votes.length, mine: mine ? { opt: mine.opt, sure: !!mine.sure } : null, options: p.options.map((o) => ({ ...o, ...(show ? { n: n(o.id), sure: sure(o.id), ...(over && top && n(o.id) === top ? { won: true } : {}) } : {}) })) };
}
const pollsFor = async (s, mid) => pool((await all('clubPoll/')).filter((p) => p.on || (p.closedAt && Date.now() - Date.parse(p.closedAt) < 21 * 24 * H)).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6), 6, async (p) => pollView(p, await all('clubVote/' + p.id + '/'), mid));

/* ---------- recordings ---------- */
// A player for the services a private link can live on; anything else opens in the browser.
export function playerOf(url) {
  let u; try { u = new URL(url); } catch { return ''; } const h = u.hostname.replace(/^(www|m|on)\./, '');
  if (h === 'soundcloud.com') return 'https://w.soundcloud.com/player/?visual=false&show_comments=false&hide_related=true&color=%23143029&url=' + encodeURIComponent(u.href);
  if (h === 'mixcloud.com') return 'https://player-widget.mixcloud.com/widget/iframe/?hide_cover=1&feed=' + encodeURIComponent(u.pathname);
  const y = h === 'youtu.be' ? u.pathname.slice(1) : h === 'youtube.com' ? u.searchParams.get('v') || (/^\/(live|embed)\/([\w-]+)/.exec(u.pathname) || [])[2] : ''; return y && /^[\w-]{6,20}$/.test(y) ? 'https://www.youtube-nocookie.com/embed/' + y + '?playsinline=1' : '';
}
const setView = (x) => ({ id: x.id, title: x.title, artist: x.artist || '', date: x.date || '', minutes: x.minutes || 0, url: x.url, player: playerOf(x.url) });

/* ---------- what friends brought ---------- */
async function earnView(s, m, evs) { // only nights HQ switched it on for
  const out = (await pool(evs, 6, async ({ e0, e }) => {
    const set = await earnOf(s, e0.id); if (!set.guest.on || !(set.guest.fixed > 0 || set.guest.pct > 0)) return null;
    const over = endsAt(e) <= Date.now(), row = { id: e0.id, title: e.title, date: e.date, over, pct: set.guest.pct || 0, fixed: set.guest.fixed || 0, max: set.guest.max || 0, door: set.guest.pct > 0 ? set.basis === 'checkin' : true, currency: ((await s.get('tshop/' + e0.id)) || {}).currency || 'TRY', people: 0, in: 0, earned: 0, paid: 0, balance: 0, link: '' };
    const [orders, rsvps] = await Promise.all([all('orders/' + e0.id + '/'), all('rsvps/' + e0.id + '/')]); let held = false;
    const add = (x, link) => { held = true; if (x) for (const k of ['people', 'in', 'earned', 'paid', 'balance']) row[k] = Math.round((row[k] + x[k]) * 100) / 100; if (!row.link && !over && Date.now() < opensAt(e)) row.link = link || ''; };
    for (const o of orders) if (o.refCode && ['paid', 'partial'].includes(o.status) && o.buyer && normEmail(o.buyer.email || '') === m.email) add(await buyerEarn(s, e0, o, orders), isListed(e0) ? '/events/' + e.slug + '?ref=' + o.refCode : '');
    for (const r of rsvps) if (r.status === 'approved' && !r.plusOf && normEmail(r.email || '') === m.email) add(await guestEarn(s, e0, r), set.guest.fixed > 0 ? shareUrl(e0, r) || (isListed(e0) && r.refCode ? '/events/' + e.slug + '?ref=' + r.refCode : '') : '');
    return held ? row : over ? null : { ...row, start: true };
  })).filter(Boolean); return out.sort((a, b) => a.over - b.over || (a.over ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date))).slice(0, 12);
}

export async function plusView(s, m) {
  const evs = (await all('events/')).filter((e0) => !m.preview || e0.mirror).map((e0) => ({ e0, e: live(e0) })).filter((x) => x.e && x.e.date && x.e.eventStatus !== 'cancelled' && endsAt(x.e) > Date.now() - 120 * 24 * H), ahead = evs.filter((x) => endsAt(x.e) > Date.now());
  const qs = (await all('enquiries/')).filter(mineQ(m)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), seats = {}, plans = {};
  const [level, polls, sets, earn] = await Promise.all([levelOf(s, m.email, m.preview === true), pollsFor(s, m.id), all('clubSet/'), earnView(s, m, evs),
    pool(ahead, 8, async ({ e0, e }) => { for (const q of qs) if (q.eventId === e0.id && !seats[e0.id]) { const v = await seatView(s, q, e0); if (v) seats[e0.id] = v; } if (Date.now() < opensAt(e) && (await evCfg(s, e0.id, e0)).on && await planFor(s, e.venue)) plans[e0.id] = true; })]);
  const open = await openTables(s, m, ahead, seats);
  return json({ seats, plans, open, level, earn, polls, sets: sets.sort((a, b) => (b.date || b.at).localeCompare(a.date || a.at)).slice(0, 40).map(setView) }, 200, { 'cache-control': 'no-store' });
}

/* ---------- what a member does here ---------- */
// again(path, body): the same public form the site uses, so a member's request follows the same rules, stock and messages
export const PLUS_ACTS = ['table', 'tableoff', 'move', 'vote', ...JOINS];
export async function plusAct(s, m, b, tr, again, origin, set) {
  const t = (en, y) => (tr ? y : en), eid = key(b.event) || '-';
  if (b.action === 'vote') {
    const p = await s.get('clubPoll/' + (key(b.poll) || '-')); if (!p) return fail(404, t('This vote was not found.', 'Bu oylama bulunamadı.')); if (pollOver(p)) return fail(409, t('This vote is closed.', 'Bu oylama kapandı.'));
    if (!p.options.some((o) => o.id === b.opt)) return fail(400, t('Please choose one.', 'Lütfen birini seç.'));
    await s.set('clubVote/' + p.id + '/' + m.id, { memberId: m.id, name: m.name, opt: b.opt, sure: b.sure === true, at: now() }); return json({ ok: true, poll: pollView(p, await all('clubVote/' + p.id + '/'), m.id) });
  }
  const e0 = await s.get('events/' + eid), e = e0 && live(e0); if (!e) return fail(404, t('This night was not found.', 'Bu gece bulunamadı.'));
  if (JOINS.includes(b.action)) return joinAct(s, m, b, t, tr, e0, e, origin, set);
  if (b.action === 'table') {
    if (!(await evCfg(s, e0.id, e0)).on || e.eventStatus === 'cancelled' || Date.now() >= opensAt(e)) return fail(409, t('Tables for this night are closed.', 'Bu gecenin masaları kapandı.')); if (!key(b.table)) return fail(400, t('Please choose a table on the plan.', 'Lütfen plandan bir masa seç.'));
    const who = m.preview ? { phone: '+905550000000', birthDate: '1995-01-01', gender: 'male' } : m;
    const r = await again('enquiries', { kind: 'table', eventId: e0.id, tableId: str(b.table, 60), party: int(b.party, 1, 200, 0), name: m.name, firstName: m.firstName, lastName: m.lastName, email: m.email, phone: who.phone, birthDate: who.birthDate, gender: who.gender, message: 'Üye № ' + m.no + (str(b.note, 600) ? ': ' + str(b.note, 600) : ''), analyticsPath: '/member', lang: tr ? 'tr' : 'en' }), j = await r.json();
    if (r.ok) return json({ ok: true }); if (j.taken) return fail(409, t('That table has just been taken. Please choose another one.', 'Bu masa az önce alındı. Başka bir masa seç.'), { taken: true }); if (j.max) return fail(400, t('This table is for up to ' + j.max + ' people.', 'Bu masa en fazla ' + j.max + ' kişilik.'));
    return fail(r.status, r.status === 409 ? t('You already have a table request for this night.', 'Bu gece için zaten bir masa isteğin var.') : r.status === 429 ? t('Too many attempts. Please try again later.', 'Çok fazla deneme. Biraz sonra tekrar dene.') : tr ? 'Masa istenemedi. Bilgilerini kontrol edip tekrar dene ya da bize yaz.' : j.error);
  }
  if (b.action === 'tableoff') { // only before HQ has answered; after that it is a conversation
    const q = (await all('enquiries/')).filter(mineQ(m)).find((x) => x.eventId === e0.id && !x.table && !x.cancelled && x.status !== 'done' && !x.offer && !x.split); if (!q) return fail(409, t('We are already preparing this table. Please write to us.', 'Bu masa üzerinde çalışıyoruz. Lütfen bize yaz.'));
    q.cancelled = { at: now(), by: m.name + ' (üye)', was: 'pending' }; q.status = 'done'; q.updatedAt = now(); await s.set('enquiries/' + q.id, q);
    const { pushClub } = await import('./push.mjs'); pushClub('Masa isteğinden vazgeçti · ' + e.title, m.name + (q.pickLabel ? ' · ' + q.pickLabel : '')); return json({ ok: true });
  }
  if (b.action === 'move') { // the ticket's old code stops at once; the new holder gets their own by e-mail
    const x = await s.get('tickets/' + e0.id + '/' + (key(b.ticket) || '-')), o = x && await s.get('orders/' + e0.id + '/' + x.orderId); if (!x || normEmail(x.email || '') !== m.email || !o || !o.buyer || normEmail(o.buyer.email || '') !== m.email) return fail(404, t('This ticket was not found.', 'Bu bilet bulunamadı.'));
    const to = normEmail(b.email); if (to === m.email) return fail(400, t('Write the other person’s e-mail.', 'Bileti alacak kişinin e-postasını yaz.')); if (str(b.name, 120).split(/\s+/).length < 2 || !to) return fail(400, t('Please write their full name and e-mail.', 'Adını soyadını ve e-postasını yaz.'));
    const r = await again('ticket', { o: o.token, ticketId: x.id, name: str(b.name, 120), email: to }), j = await r.json(); if (!r.ok) return fail(r.status, r.status === 400 ? t('Please write their full name and a valid e-mail.', 'Adını soyadını ve geçerli bir e-posta yaz.') : r.status === 403 ? t('Tickets for this night can no longer change hands.', 'Bu gecenin biletleri artık devredilemiyor.') : tr ? 'Bu bilet şu an devredilemiyor.' : j.error);
    const u = (await all('clubMember/')).find((y) => !y.erasedAt && y.email === to); if (u) await tellPhones(s, u.id, { title: e.title, body: u.lang === 'tr' ? m.firstName + ' sana bir bilet verdi.' : m.firstName + ' gave you a ticket.', go: 'nights', e: e0.id }); return json({ ok: true, member: false });
  }
  return fail(400, 'Bad request');
}
export const canMove = async (s, e0, e, x, order) => !!order && x.status === 'valid' && !x.checkedInAt && !x.listed && !x.addon && transfersOpen(s, e0, e);

/* ---------- HQ: /club/polls[/<id>] · /club/sets[/<id>] ---------- */
export async function plusAdmin(req, parts, s) {
  const m = req.method, [, what, k0] = parts, k = key(k0), P = what === 'polls' ? 'clubPoll/' : 'clubSet/';
  const full = async (extra) => json(what === 'polls' ? { polls: await pool((await all(P)).sort((a, b) => b.at.localeCompare(a.at)), 6, async (p) => { const vs = await all('clubVote/' + p.id + '/'); return { ...pollView(p, vs, ''), on: p.on, options: p.options.map((o) => ({ ...o, n: vs.filter((v) => v.opt === o.id).length, sure: vs.filter((v) => v.opt === o.id && v.sure).map((v) => v.name) })) }; }), ...extra } : { sets: (await all(P)).sort((a, b) => (b.date || b.at).localeCompare(a.date || a.at)).map(setView), ...extra });
  if (m === 'GET') return full(); const old = k ? await s.get(P + k) : null; if (k && !old) return fail(404, 'Kayıt bulunamadı.');
  if (m === 'DELETE' && k) { await s.del(P + k); if (what === 'polls') for (const v of await s.list('clubVote/' + k + '/')) await s.del(v); return full({ name: old.q || old.title }); }
  if (!['POST', 'PUT'].includes(m) || (m === 'PUT') !== !!k) return fail(404, 'Bulunamadı.'); const b = await body(req);
  if (what === 'polls') {
    if (k && Object.keys(b).length === 1 && 'on' in b) { const p = { ...old, on: b.on === true, closedAt: b.on === true ? '' : now() }; if (p.on && p.closes && p.closes < istToday()) p.closes = ''; await s.set(P + k, p); return full({ name: p.q }); }
    const had = new Map((old ? old.options : []).map((o) => [o.name, o.id])), seen = new Set(), options = String(b.options || '').split('\n').map((l) => { const [name, ...note] = l.split('|'); return { name: str(name, 80).trim(), note: str(note.join('|'), 160).trim() }; }).filter((o) => o.name && !seen.has(o.name) && seen.add(o.name)).slice(0, 8).map((o) => ({ id: had.get(o.name) || id(), ...o }));
    if (!str(b.q, 120)) return fail(400, 'Soruyu yazın.'); if (options.length < 2) return fail(400, 'En az iki seçenek yazın, her satıra bir tane.'); if (b.closes && !dayOk(b.closes)) return fail(400, 'Kapanış günü geçersiz.');
    const p = { ...(old || { id: id(), at: now(), on: true }), q: str(b.q, 120), note: str(b.note, 300), options, target: int(b.target, 0, 5000, 0), closes: b.closes || '' }; await s.set(P + p.id, p); return full({ name: p.q });
  }
  let u; try { u = new URL(str(b.url, 600)); } catch { u = null; } if (!str(b.title, 120)) return fail(400, 'Setin adını yazın.'); if (!u || u.protocol !== 'https:') return fail(400, 'Kaydın https ile başlayan linkini yapıştırın.'); if (b.date && !dayOk(b.date)) return fail(400, 'Tarih geçersiz.');
  const x = { ...(old || { id: id(), at: now() }), title: str(b.title, 120), artist: str(b.artist, 120), date: b.date || '', minutes: int(b.minutes, 0, 1440, 0), url: u.href }; await s.set(P + x.id, x); return full({ name: x.title });
}

const votesOf = async (s, mid) => (await s.list('clubVote/')).filter((k) => k.endsWith('/' + mid)), asksOf = async (s, mid) => (await s.list('clubJoin/')).filter((k) => k.endsWith('/' + mid));
export const plusExport = async (s, mid) => ({ votes: (await pool(await votesOf(s, mid), 8, (k) => s.get(k))).filter(Boolean).map((v) => ({ at: v.at, choice: v.opt, wouldBuy: !!v.sure })), tablesOpened: (await all('clubOpen/')).filter((o) => o.by === mid).map((o) => ({ at: o.at, places: o.places, note: o.note, share: o.share })), tablesAsked: (await pool(await asksOf(s, mid), 8, (k) => s.get(k))).filter(Boolean).map((j) => ({ at: j.at, note: j.note, status: j.status })) });
export const plusErase = async (s, mid) => { for (const k of (await votesOf(s, mid)).concat(await asksOf(s, mid))) await s.del(k); for (const o of await all('clubOpen/')) if (o.by === mid) { await s.del('clubOpen/' + o.eventId + '/' + o.k); for (const k of await s.list('clubJoin/' + o.eventId + '/' + o.k + '/')) await s.del(k); } };
