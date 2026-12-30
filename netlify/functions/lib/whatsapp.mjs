// WhatsApp through Bird's Channels API. Active only when BIRD_ACCESS_KEY and BIRD_WORKSPACE_ID are set.
// Business-initiated messages must use a template Meta has approved; nothing is recorded as sent unless Bird accepted it.
import { normPhone, dateEn, str, now, noVenue } from './util.mjs';
import { hash, id } from './auth.mjs';
import { all, pool } from './store.mjs';
const API = () => (process.env.BIRD_API_URL || 'https://api.bird.com').replace(/\/$/, '');
const WS = () => process.env.BIRD_WORKSPACE_ID;
export const waStatus = () => ({ connected: !!(process.env.BIRD_ACCESS_KEY && WS()), missing: ['BIRD_ACCESS_KEY', 'BIRD_WORKSPACE_ID'].filter((k) => !process.env[k]) });
// Lines: the workspace can hold more than one WhatsApp number. 'main' is the More Life line every event used so far;
// 'private' is the second line (More Life Inner Circle) for private events. An event says which line its messages
// leave from (events/<id>.waLine); the second line can carry its own template ids, and falls back to the main ones.
export const TPL_KEYS = ['pass', 'invite', 'table', 'tableOk', 'guestNames', 'guestsChanged', 'ticketOk', 'bottles', 'tablePay', 'tableSuggest', 'tableRemind'];
const T0 = { projectId: '', version: '', locale: 'en' }, tplOk = (x) => !!(x && x.projectId && x.version);
export const lineOf = (e) => (e && e.waLine === 'private' ? 'private' : 'main');
export const lineName = (set, line) => (line === 'private' ? set.lines.private.name || 'Inner Circle' : 'More Life');
export const lineReady = (set, line) => line !== 'private' || !!set.lines.private.channelId;
export const tplFor = (set, key, line) => { const o = line === 'private' ? set.lines.private.tpl[key] : null; return tplOk(o) ? o : set[key]; };
export const LINE_OFF = 'Bu etkinlik Inner Circle hattından gönderiyor, ama hattın kanalı Ayarlar → WhatsApp’ta seçili değil.';
const DEFAULTS = { channelId: '', pass: { projectId: '', version: '', locale: 'en', qr: false }, invite: { projectId: '', version: '', locale: 'en' }, table: { projectId: '', version: '', locale: 'en' }, tableOk: { projectId: '', version: '', locale: 'en' }, guestNames: { projectId: '', version: '', locale: 'en' }, guestsChanged: { projectId: '', version: '', locale: 'en' }, ticketOk: { projectId: '', version: '', locale: 'en' }, bottles: { projectId: '', version: '', locale: 'en' }, tablePay: { projectId: '', version: '', locale: 'en' }, tableSuggest: { projectId: '', version: '', locale: 'en' }, tableRemind: { projectId: '', version: '', locale: 'en' } };
export const waSettings = async (s) => {
  const v = (await s.get('settings/whatsapp')) || {}, pl = (v.lines && v.lines.private) || {}, pt = pl.tpl || {}, tpl = {};
  for (const k of TPL_KEYS) tpl[k] = { ...T0, ...(k === 'pass' ? { qr: false } : {}), ...(pt[k] || {}) };
  return { ...base(v), lines: { private: { channelId: pl.channelId || '', name: pl.name || 'More Life Inner Circle', tpl } } };
};
const base = (v) => { return { ...DEFAULTS, ...v, pass: { ...DEFAULTS.pass, ...(v.pass || {}) }, invite: { ...DEFAULTS.invite, ...(v.invite || {}) }, table: { ...DEFAULTS.table, ...(v.table || {}) }, tableOk: { ...DEFAULTS.tableOk, ...(v.tableOk || {}) }, guestNames: { ...DEFAULTS.guestNames, ...(v.guestNames || {}) }, guestsChanged: { ...DEFAULTS.guestsChanged, ...(v.guestsChanged || {}) }, ticketOk: { ...DEFAULTS.ticketOk, ...(v.ticketOk || {}) }, bottles: { ...DEFAULTS.bottles, ...(v.bottles || {}) }, tablePay: { ...DEFAULTS.tablePay, ...(v.tablePay || {}) }, tableSuggest: { ...DEFAULTS.tableSuggest, ...(v.tableSuggest || {}) }, tableRemind: { ...DEFAULTS.tableRemind, ...(v.tableRemind || {}) } }; };

export async function waCall(path, method, body) {
  const r = await fetch(API() + '/workspaces/' + WS() + path, { method, headers: { authorization: 'AccessKey ' + process.env.BIRD_ACCESS_KEY, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(String(j.message || j.code || (j.errors && JSON.stringify(j.errors)) || 'HTTP ' + r.status).slice(0, 240));
  return j;
}
export async function waChannels() { const j = await waCall('/channels?limit=100', 'GET'); return (j.results || []).filter((c) => /whatsapp/i.test(c.platformId || '')).map((c) => ({ id: c.id, name: c.name, status: c.status, identifier: c.identifier || '' })); }
export async function channelId(s, line) {
  const set = await waSettings(s), other = set.lines.private.channelId;
  if (line === 'private') { if (!other) throw new Error(LINE_OFF); return other; }
  if (process.env.BIRD_CHANNEL_ID) return process.env.BIRD_CHANNEL_ID;
  if (set.channelId) return set.channelId;
  const list = (await waChannels()).filter((c) => c.id !== other); if (!list.length) throw new Error('Bird’de WhatsApp kanalı bulunamadı.');
  set.channelId = list[0].id; await s.set('settings/whatsapp', set); return set.channelId;
}
// tpl: { projectId, version, locale }; params: { key: value } matching the template's variable names; line: which number sends;
// track: { ev, kind, rid | cid | qid } — the event the message belongs to and what it was, so its delivery can be followed (see below)
export async function waSend(s, to, tpl, params, line, track) {
  if (!waStatus().connected) return { status: 'off' };
  const phone = normPhone(to);
  if (!/^\+\d{8,15}$/.test(phone)) return { status: 'failed', at: new Date().toISOString(), error: 'Telefon numarası uluslararası biçimde değil (+90…).' };
  if (!tpl || !tpl.projectId || !tpl.version) return { status: 'failed', at: new Date().toISOString(), error: 'WhatsApp şablonu Ayarlar’da tanımlı değil.' };
  try {
    const j = await waCall('/channels/' + (await channelId(s, line)) + '/messages', 'POST', { receiver: { contacts: [{ identifierValue: phone, identifierKey: 'phonenumber' }] },
      template: { projectId: tpl.projectId, version: tpl.version, locale: tpl.locale || 'en', parameters: Object.entries(params || {}).map(([key, value]) => ({ type: 'string', key, value: String(value == null ? '' : value) })) } });
    const at = new Date().toISOString();
    try { await waRecordOut(s, phone, { birdId: String(j.id || ''), at, kind: 'template', line, text: tplText(await waSettings(s), tpl, params) }); } catch (e) { console.error('wa log', e); }
    if (track && track.ev && j.id) { try { await queueCheck(s, { id: String(j.id), line: line === 'private' ? 'private' : 'main', at, ...track }); } catch (e) { console.error('wa track', e); } }
    return { status: 'sent', at, id: String(j.id || ''), state: String(j.status || 'accepted') };
  } catch (e) { return { status: 'failed', at: new Date().toISOString(), error: String(e.message || e) }; }
}
// qrUrl: set when the pass template has an image header (variable `qr`); WhatsApp then shows the entry QR in the message itself.
export const passParams = (e, r, qrUrl) => ({ name: r.name.split(' ')[0], event: e.title, date: [dateEn(e.date), e.time].filter(Boolean).join(' · '), venue: [e.venue, e.city].filter(Boolean).join(', '), token: r.passToken, ...(qrUrl ? { qr: qrUrl } : {}) });
export const passQrUrl = (origin, token) => origin + '/api/public/pass-qr/' + token + '.png';
// The template and line an event's message uses: { tpl, line }.
export const evTpl = async (s, e, key) => { const line = lineOf(e); return { line, tpl: tplFor(await waSettings(s), key, line) }; };
export const sendPassWa = async (s, e, r, origin) => { const { tpl, line } = await evTpl(s, e, 'pass'); return waSend(s, r.phone, tpl, passParams(e, r, tpl.qr && origin ? passQrUrl(origin, r.passToken) : ''), line, { ev: e.id, kind: 'pass', rid: r.id }); };
// Table link (/tables?e=<event id>) for a guest of the event. The keys must match the variable names of the template in Bird.
export const tableParams = (e, r) => ({ name: r.name.split(' ')[0], event: e.title, eventId: e.id });
// Asks an approved guest who is bringing people for their names. Template variables: name, event, guests (how many they bring).
// The answer is an ordinary WhatsApp reply; it arrives in HQ → Mesajlar.
export const guestNamesParams = (e, r) => ({ name: r.name.trim().split(/\s+/)[0], event: e.title, guests: String(Math.max(1, (r.guests || 1) - 1)) });
export const guestNamesText = (p) => 'Hi ' + p.name + ', you are confirmed for ' + p.event + ' with ' + p.guests + (p.guests === '1' ? ' guest' : ' guests') + '.\n\nCould you send us the full name of ' + (p.guests === '1' ? 'your guest' : 'each guest') + '? Just reply to this message.';
export const sendGuestNamesWa = async (s, e, r) => { const { tpl, line } = await evTpl(s, e, 'guestNames'); return waSend(s, r.phone, tpl, guestNamesParams(e, r), line, { ev: e.id, kind: 'names', rid: r.id }); };
// Tells an approved guest that the size of their party was changed by the host. Template variables: name, event, total
// (everybody, the guest included).
export const guestsChangedParams = (e, r) => ({ name: r.name.trim().split(/\s+/)[0], event: e.title, total: String(r.guests || 1) });
export const guestsChangedText = (p) => 'Hi ' + p.name + ', an update for ' + p.event + ': your entry is now confirmed for a party of ' + p.total + ', including you.\n\nYour QR code stays the same and covers everyone with you.';
export const sendGuestsChangedWa = async (s, e, r) => { const { tpl, line } = await evTpl(s, e, 'guestsChanged'); return waSend(s, r.phone, tpl, guestsChangedParams(e, r), line, { ev: e.id, kind: 'guests', rid: r.id }); };
export const sendTableWa = async (s, e, r) => { const { tpl, line } = await evTpl(s, e, 'table'); return waSend(s, r.phone, tpl, tableParams(e, r), line, { ev: e.id, kind: 'table', rid: r.id }); };
// The same code the pass page draws: scanning it at the door opens /pass?t=… and checks the guest in.
export async function passQrPng(origin, token) { const { default: QR } = await import('qrcode'); return QR.toBuffer(origin + '/pass?t=' + token, { type: 'png', width: 720, margin: 4, errorCorrectionLevel: 'M' }); }
// What the invitation message will say for this event. The wording mirrors the template submitted to Meta;
// only the cover, title, date line, promo line and first name change per event.
export const invitePreview = (e, r) => ({ image: e.wideImageId || e.imageId || '', wide: !!e.wideImageId, title: e.title, line: [dateEn(e.date), e.time, [noVenue(e).venue, noVenue(e).city].filter(Boolean).join(', ')].filter(Boolean).join(' · '), promo: e.waPromo || '', name: r.name.split(' ')[0], button: 'Request your place', footer: 'Reply STOP to opt out' });
// Variables of the invitation template. The keys must match the variable names of the template in Bird.
// A contact saved without a name carries its e-mail as the name; greet those without one.
export const greetName = (c) => (/@/.test(c.name || '') ? '' : String(c.name || '').trim().split(/\s+/)[0]);
export const inviteParams = (e, c, origin, token) => { const p = invitePreview(e, { name: greetName(c) || 'Hi' }); return { name: p.name, title: p.title, line: p.line, promo: p.promo, image: p.image ? origin + '/api/public/image/' + p.image : '', token }; };

// A ticket request confirmed (tickets sold on request): the person's own link to buy. Template variables: name, event, line
// (date · place as the page shows it), until (when the link stops working), token (the button opens /invite?t={{token}}).
export const ticketOkParams = (e, r, until) => ({ name: r.name.trim().split(/\s+/)[0], event: e.title, line: [dateEn(e.date), e.time, [noVenue(e).venue, noVenue(e).city].filter(Boolean).join(', ')].filter(Boolean).join(' · '), until, token: r.grant.token });
// The message as the guest reads it; the WhatsApp wording mirrors the template submitted to Meta.
export const ticketOkText = (p) => 'Hi ' + p.name + ', you are confirmed for ' + p.event + '.\n' + (p.line ? p.line + '\n' : '') + '\nBuy your tickets with your private link below. It is yours alone and works until ' + p.until + ', Istanbul time.';
// Bottles ahead: asks whoever holds a table what they will drink, with their own link to choose (/bottles?t={{token}}).
// Template variables: name, event, min (what the table starts at: a spend such as ₺100,000, or a number of bottles), token.
// t: the table as lib/bottles.mjs lists it ({ name, min }), o: its order record (holds the link's key).
export const bottlesParams = (e, t, o) => ({ name: String(t.name || '').trim().split(/\s+/)[0], event: e.title, min: String(t.minText != null ? t.minText : t.min), token: o.token });
// The message as the guest reads it; the WhatsApp wording mirrors the template submitted to Meta.
export const bottlesText = (p) => 'Hi ' + p.name + ', getting a table for ' + p.event + ' was the hard part. Done 🥂\n\nNow the easy part: choose your bottles from the link below, minimum ' + p.min + ', and they will be on ice when you walk in 🧊';
// Table confirmation: the variables of the "table confirmed" template in Bird, and the same words for the e-mail.
// q: the table request, e: the event as the public sees it (or null), c: what was confirmed, { area, party }.
export const confirmParams = (q, e, c) => ({ name: q.name.trim().split(/\s+/)[0], event: e ? e.title : '', line: e ? [dateEn(e.date), e.time, [e.venue, e.city].filter(Boolean).join(', ')].filter(Boolean).join(' · ') : '', table: (c.area === 'backstage' ? 'Backstage table' : 'Table') + ' for ' + c.party, under: q.name.trim() });
// The message as the guest reads it. The WhatsApp wording mirrors the template submitted to Meta.
export const confirmText = (p) => 'Hi ' + p.name + ', your table is confirmed.\n\n' + (p.event ? p.event + '\n' + (p.line ? p.line + '\n' : '') + '\n' : '') + p.table + ', under ' + p.under + '.\nGive your name at the door.';

// HQ's answer to a table request that still needs something from the guest (lib/tableoffer.mjs): the table is approved and is
// paid with their own link, or another table is suggested. The button of both templates opens /table-offer?t={{token}}.
// tablePay: name, event, line, table, amount, until, token · tableSuggest: name, event, line, asked, table (with its price), until, token
// p.deposit: the amount is a deposit, not the price of the table, and every message says so (in the templates: '₺5,000 deposit').
// tableRemind: the same variables as tablePay. It goes when the link of the same table is sent again (p.remind), never the first message twice.
export const tableOfferText = (p) => p.remind ? tableRemindText(p) : 'Hi ' + p.name + ', ' + (p.asked ? p.asked + ' is not available for ' + p.event + ', but we have another table for you.' : 'your table for ' + p.event + ' is approved.') + '\n' + (p.line ? p.line + '\n' : '') + '\n' + p.table + (p.amount && !p.deposit ? ' · ' + p.amount : '') + '\n' + (p.amount && p.deposit ? 'Deposit: ' + p.amount + ', deducted from your bill on the night.\n' : '') +
  (p.asked ? 'See where it is and ' + (p.amount && p.deposit ? 'pay the deposit' : 'take it') + ' with your own link below, by ' + p.until + ' Istanbul time.' : 'Pay ' + (p.amount && p.deposit ? 'the deposit ' : '') + 'with your own link below by ' + p.until + ' Istanbul time and it is yours.');

const tableRemindText = (p) => 'Hi ' + p.name + ', a quick reminder: your table for ' + p.event + ' is still waiting for you.\n' + (p.line ? p.line + '\n' : '') + '\n' + p.table + (p.amount && !p.deposit ? ' · ' + p.amount : '') + '\n' + (p.amount && p.deposit ? 'Deposit: ' + p.amount + ', deducted from your bill on the night.\n' : '') +
  (p.amount ? 'Pay ' + (p.deposit ? 'the deposit ' : '') + 'with your own link below by ' + p.until + ' Istanbul time to keep it.' : 'Confirm it with your own link below by ' + p.until + ' Istanbul time to keep it.');

// What a sent template says, in one line, for the conversation in HQ → Mesajlar. The full wording lives in Bird / Meta.
export function tplText(set, tpl, params) {
  const p = params || {}, is = (k) => [set[k], set.lines.private.tpl[k]].some((x) => !!(x && x.projectId && tpl && x.projectId === tpl.projectId)), label = is('invite') ? 'Davet' : is('pass') ? 'Giriş kartı' : is('table') ? 'Masa linki' : is('tableOk') ? 'Masa onayı' : is('guestNames') ? 'Misafir isimleri soruldu' : is('guestsChanged') ? 'Misafir sayısı değişikliği bildirildi' : is('ticketOk') ? 'Bilet talebi onayı' : is('bottles') ? 'Şişe seçimi soruldu' : is('tablePay') ? 'Masa ödeme linki' : is('tableSuggest') ? 'Masa önerisi' : is('tableRemind') ? 'Masa ödeme hatırlatması' : 'Şablon mesajı';
  const main = [p.title || p.event, p.line || p.date, p.venue, p.table, p.min ? 'min ' + p.min : ''].filter(Boolean);
  const rest = main.length ? main : Object.entries(p).filter(([k, v]) => !['token', 'image', 'name', 'eventId'].includes(k) && v && !/^https?:/.test(String(v))).map(([, v]) => String(v));
  return (label + (rest.length ? ': ' + rest.join(' · ') : '')).slice(0, 600);
}
// Keeps a message sent from a line with its number's conversation on that line. A number that has never written has no
// conversation in the list yet; its messages wait here and appear as history when it first writes.
// One conversation per number and line: the same person can write to More Life and to Inner Circle.
export const waThreadKey = (phone, line) => hash((line === 'private' ? 'private:' : '') + phone).slice(0, 24);
export async function waRecordOut(s, phone, m) {
  if (!/^\+\d{8,15}$/.test(phone) || (m.birdId && !(await s.create('waseen/' + hash(m.birdId), { at: now() })))) return false;
  const k = waThreadKey(phone, m.line), at = m.at || now(), msg = { dir: 'out', at, kind: m.kind || 'text', text: str(m.text, 4000), birdId: m.birdId || '', ...(m.by ? { by: m.by } : {}) };
  await s.set('wamsgs/' + k + '/' + at + '~' + id(), msg);
  const t = await s.get('wathreads/' + k);
  if (t && at > (t.lastAt || '')) { Object.assign(t, { lastAt: at, lastText: msg.text.slice(0, 160), lastDir: 'out' }, m.read ? { readAt: at } : {}); await s.set('wathreads/' + k, t); }
  return msg;
}

/* ---------- delivery: did the message reach the phone? ---------- */
// Bird answers a send with "accepted"; whether WhatsApp then delivered it, the person read it or it failed comes later.
// Each message sent for an event is queued (wapend/<message id>) and the scheduled run asks Bird about it now and then:
// often in the first two hours, hourly for a day, then every six hours up to three days. What Bird says is kept per event
// in one record (wadlv/<event id>: message id → state), which the guest list and the invitation tracking read.
const MIN = 60 * 1000, HR = 60 * MIN;
const DLV = { accepted: 'accepted', pending: 'accepted', processing: 'accepted', scheduled: 'accepted', sending: 'accepted', sent: 'sent', delivered: 'delivered', read: 'read',
  sending_failed: 'failed', delivery_failed: 'failed', failed: 'failed', rejected: 'failed', undeliverable: 'failed', skipped: 'failed', deleted: 'failed', expired: 'failed' };
const RANK = { accepted: 0, sent: 1, delivered: 2, read: 3, failed: 4 };
export const dlvOf = (status) => DLV[String(status || '').toLowerCase()] || '';
export const reasonOf = (p) => str((p && (p.reason || (p.failure && (p.failure.description || p.failure.message || p.failure.code)) || (p.error && (p.error.description || p.error.message || p.error.code)) || p.statusReason)) || '', 200);
// WhatsApp's reasons, in words HQ can act on; anything else is shown as Bird gave it.
export function reasonTr(t) {
  const x = String(t || '');
  if (/131026|undeliverable|not a whatsapp|not on whatsapp|unable to deliver/i.test(x)) return 'Numara WhatsApp kullanmıyor ya da mesajı alamıyor.';
  if (/131049|ecosystem|healthy/i.test(x)) return 'WhatsApp, kişiye gelen pazarlama mesajı sınırı yüzünden teslim etmedi. Bir gün sonra yeniden deneyin.';
  if (/131050|stopped|opted.?out|marketing messages/i.test(x)) return 'Kişi bu hattan pazarlama mesajı almayı kapatmış.';
  if (/131047|re-?engagement|24.?hour/i.test(x)) return '24 saatlik yanıt penceresi kapalı; şablonla gönderilmeli.';
  if (/131056|pair rate|too many/i.test(x)) return 'Aynı kişiye kısa sürede çok mesaj gitti; biraz sonra yeniden deneyin.';
  if (/1320\d\d|template/i.test(x)) return 'Şablon sorunu: ' + x;
  return x || 'WhatsApp mesajı teslim edemedi.';
}
const FINAL = (st) => st === 'read' || st === 'failed';
async function queueCheck(s, m) { await s.set('wapend/' + m.id, { ...m, n: 0, err: 0, last: '' }); }
export const deliveries = async (s, ev) => (await s.get('wadlv/' + ev)) || { m: {} };

// Asks Bird about queued messages that are due a look. ev: only that event's; force: look now at anything not looked at
// in the last minute (the button in HQ). Returns how many were asked about and how many of that event are still due.
export async function checkDeliveries(s, { ev = '', limit = 60, force = false } = {}) {
  if (!waStatus().connected) return { checked: 0, left: 0 };
  const t0 = Date.now(), recs = (await pool(await s.list('wapend/'), 16, (k) => s.get(k))).filter((p) => p && p.id && (!ev || p.ev === ev));
  const due = (p) => {
    const since = p.last ? t0 - Date.parse(p.last) : Infinity;
    if (force) return since > MIN;
    const age = t0 - Date.parse(p.at); return since >= (age < 2 * HR ? 10 * MIN : age < 24 * HR ? HR : 6 * HR);
  };
  const todo = recs.filter(due).sort((a, b) => (a.last || '').localeCompare(b.last || '') || (a.at || '').localeCompare(b.at || '')).slice(0, limit);
  const chans = {}, chan = (line) => (chans[line] = chans[line] || channelId(s, line)), got = {};
  let checked = 0;
  await pool(todo, 4, async (p) => {
    let st = '', why = '';
    try {
      const path = '/channels/' + (await chan(p.line)) + '/messages/' + encodeURIComponent(p.id), j = await waCall(path, 'GET');
      st = dlvOf(j.status); if (st === 'failed') why = reasonOf(j);
      // WhatsApp's read receipt arrives as an interaction on the message; its status stays "delivered" (or "sent")
      if (st === 'delivered' || st === 'sent') { try { const it = await waCall(path + '/interactions', 'GET'); if ((it.results || []).some((x) => /^(read|opened)$/i.test(String(x.type || '')))) st = 'read'; } catch {} }
      checked += 1;
    }
    catch (e) { p.err = (p.err || 0) + 1; }
    const age = t0 - Date.parse(p.at), at = new Date().toISOString();
    if (st) { (got[p.ev] = got[p.ev] || []).push({ id: p.id, v: { s: st, t: at, k: p.kind, ...(why ? { e: why } : {}), ...(p.cid ? { c: p.cid } : {}), ...(p.rid ? { r: p.rid } : {}), ...(p.qid ? { q: p.qid } : {}) } }); p.state = st; }
    p.n = (p.n || 0) + 1; p.last = at;
    // done: nothing more will happen (read or failed), a delivered one stopped being read after a day, or Bird never answered
    p.done = FINAL(st) || (p.state === 'delivered' && age > 24 * HR) || age > 72 * HR || p.err >= 4;
  });
  // one write per event, merged into what is there now; a state never goes back (read stays read)
  for (const [e, list] of Object.entries(got)) {
    const d = await deliveries(s, e);
    for (const x of list) { const prev = d.m[x.id]; if (!prev || RANK[x.v.s] >= RANK[prev.s]) d.m[x.id] = x.v; }
    d.at = new Date().toISOString(); await s.set('wadlv/' + e, d);
  }
  await pool(todo, 8, (p) => (p.done ? s.del('wapend/' + p.id) : s.set('wapend/' + p.id, p)));
  return { checked, left: recs.filter((p) => !todo.includes(p) && due(p)).length };
}

// Messages sent before HQ followed deliveries are queued once per event: entry passes, table links, guest-name questions,
// party-size updates, personal invitations and table confirmations that Bird accepted.
export async function seedDeliveries(s, e, again) {
  const d = await deliveries(s, e.id); if (d.seeded && !again) return 0;
  const line = lineOf(e), have = new Set(await s.list('wapend/')), out = [];
  const add = (x, kind, ref) => { if (x && x.status === 'sent' && x.id && !(d.m[x.id] && FINAL(d.m[x.id].s)) && !have.has('wapend/' + x.id) && !out.some((o) => o.id === x.id)) out.push({ id: String(x.id), line, at: x.at || now(), ev: e.id, kind, ...ref }); };
  for (const r of await all('rsvps/' + e.id + '/')) { add(r.wa, 'pass', { rid: r.id }); add(r.tableWa, 'table', { rid: r.id }); add(r.namesWa, 'names', { rid: r.id }); add(r.guestsWa, 'guests', { rid: r.id }); for (const x of Object.values(r.notices || {})) add(x, 'notice', { rid: r.id }); }
  const inv = (await s.list('sent/' + e.id + '/c-')).filter((k) => k.endsWith('/invite-wa')), marks = await pool(inv, 16, (k) => s.get(k));
  marks.forEach((x, i) => { if (x && x.id) add({ status: 'sent', id: x.id, at: x.at }, 'invite', { cid: inv[i].split('/')[2].slice(2) }); });
  for (const q of (await all('enquiries/')).filter((q) => q.eventId === e.id && q.table && q.table.wa)) add(q.table.wa, 'tableOk', { qid: q.id });
  for (const q of (await all('enquiries/')).filter((q) => q.eventId === e.id && q.offer && q.offer.wa)) add(q.offer.wa, 'tableOffer', { qid: q.id });
  await pool(out, 16, (m) => queueCheck(s, m));
  if (!d.seeded) { d.seeded = now(); await s.set('wadlv/' + e.id, d); }
  return out.length;
}
// The scheduled run: events from yesterday on get their older messages queued once, then whatever is due is looked at.
export async function deliveryRun(s, today) {
  if (!waStatus().connected) return { off: true };
  let seeded = 0;
  const evs = (await all('events/')).filter((e) => e.status === 'published' && (!e.date || (e.endDate || e.date) >= today));
  for (const e of evs) { const d = await deliveries(s, e.id); if (!d.seeded) { seeded += await seedDeliveries(s, e); if (seeded > 300) break; } }
  return { seeded, ...(await checkDeliveries(s, { limit: 60 })) };
}
