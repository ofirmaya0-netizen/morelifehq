// Incoming WhatsApp messages. Bird posts every message sent to a More Life line to /api/public/wa-hook; each one is
// checked against the signing key, stored once and shown in HQ → Mesajlar, where it can be answered inside WhatsApp's
// 24-hour window. The signing key is made by the server when the hook is connected and never leaves it.
// Each line (More Life, Inner Circle) has its own subscription and key; a conversation belongs to the line it came in on.
import crypto from 'node:crypto';
import { json, fail, now, str, normPhone, body } from './util.mjs';
import { hash, id } from './auth.mjs';
import { all, pool } from './store.mjs';
import { waStatus, waCall, waChannels, channelId, waSettings, tplText, waRecordOut, waThreadKey, lineName, dlvOf, reasonOf, reasonTr } from './whatsapp.mjs';
import { consentOf, applyConsent } from './kvkk.mjs';

const CFG = (line) => 'config/waHook' + (line === 'private' ? '-private' : ''), LINE = (v) => (v === 'private' ? 'private' : 'main'), WINDOW = 24 * 3600 * 1000, MAX_BODY = 256 * 1024;
const OPT_OUT = /^\s*(stop|unsubscribe|dur|durdur)\s*[.!]?\s*$/i;
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b);
const hookKeys = async (s) => [{ line: 'main', key: process.env.BIRD_WEBHOOK_SECRET || ((await s.get(CFG('main'))) || {}).key || '' }, { line: 'private', key: ((await s.get(CFG('private'))) || {}).key || '' }].filter((x) => x.key);
// The main line's state as before, plus the second line's: set (a channel is chosen in Ayarlar) and connected.
export async function hookStatus(s) {
  const c = (await s.get(CFG('main'))) || {}, p = (await s.get(CFG('private'))) || {}, set = await waSettings(s), manual = !c.id && !!process.env.BIRD_WEBHOOK_SECRET;
  return { connected: !!(c.id || process.env.BIRD_WEBHOOK_SECRET), url: c.url || '', at: c.at || '', manual, private: { set: !!set.lines.private.channelId, name: lineName(set, 'private'), connected: !!p.id && p.channelId === set.lines.private.channelId, at: p.at || '' } };
}

// Bird's Channels API signs: timestamp \n request URL \n sha256(body), HMAC-SHA256 with the subscription's signing key.
function signedChannels(raw, h, urls, key) {
  const sig = h.get('messagebird-signature'), ts = h.get('messagebird-request-timestamp');
  if (!sig || !ts) return false;
  const got = Buffer.from(sig, 'base64'), sum = crypto.createHash('sha256').update(raw).digest();
  return urls.some((u) => same(crypto.createHmac('sha256', key).update(Buffer.concat([Buffer.from(ts + '\n' + u + '\n'), sum])).digest(), got));
}
// Bird's newer webhooks (a whsec_ secret) sign: id.timestamp.body, and are refused when older than five minutes.
function signedStandard(raw, h, key) {
  const wid = h.get('webhook-id'), ts = h.get('webhook-timestamp'), sig = h.get('webhook-signature');
  if (!wid || !ts || !sig || !/^whsec_/.test(key) || !(Math.abs(Date.now() / 1000 - Number(ts)) <= 300)) return false;
  const exp = crypto.createHmac('sha256', Buffer.from(key.slice(6), 'base64')).update(Buffer.concat([Buffer.from(wid + '.' + ts + '.'), raw])).digest();
  return sig.split(' ').filter((x) => x.startsWith('v1,')).some((x) => same(exp, Buffer.from(x.slice(3), 'base64')));
}

const KIND = { image: 'Görsel', file: 'Dosya', document: 'Dosya', audio: 'Ses kaydı', video: 'Video', sticker: 'Çıkartma', location: 'Konum', contact_cards: 'Kişi kartı', list: 'Liste yanıtı' };
// One shape for both of Bird's payloads: { birdId, phone, name, at, kind, text } or null when it is not an incoming message.
export function parseInbound(j) {
  if (j && j.event === 'whatsapp.inbound' && j.payload) {
    const p = j.payload, c = (p.sender && p.sender.contact) || {}, b = p.body || {}, kind = str(b.type, 20) || 'text', part = b[kind] || {};
    const text = str((b.text && b.text.text) || part.text || part.caption || '', 4000);
    return { birdId: str(p.id, 80), phone: normPhone(c.identifierValue), name: str((c.annotations && c.annotations.name) || '', 120), at: p.createdAt, kind, text, channelId: str(p.channelId, 80) };
  }
  if (j && j.type === 'whatsapp.received' && j.data) {
    const d = j.data, f = d.from || {}, kind = ['text', 'image', 'video', 'audio', 'document', 'sticker', 'location', 'contact_cards'].find((k) => d[k]) || (d.interactive_reply ? 'text' : 'unsupported');
    const ir = d.interactive_reply && (d.interactive_reply.button || d.interactive_reply.list), part = d[kind] || {};
    return { birdId: str(d.whatsapp_id, 80), phone: normPhone(f.phone_number), name: str(f.display_name || '', 120), at: j.timestamp, kind, text: str((ir && ir.text) || part.body || part.caption || part.name || '', 4000) };
  }
  return null;
}
const threadKey = waThreadKey;
// A message the line sent, as Bird lists it: a reply typed in Bird's Inbox, or a template (shown by what it was about).
export function parseOutbound(p, set) {
  const c = (((p.receiver || {}).contacts) || [])[0] || {}, b = p.body || {}, kind = str(b.type, 20) || 'text', part = b[kind] || {}, tp = p.template;
  const said = str((b.text && b.text.text) || part.text || part.caption || '', 4000);
  const text = said || (tp ? tplText(set, tp, Object.fromEntries((Array.isArray(tp.parameters) ? tp.parameters : []).map((x) => [str(x.key, 40), str(x.value, 300)]))) : '');
  return { birdId: str(p.id, 80), phone: normPhone(c.identifierValue), at: iso(p.createdAt), kind: tp ? 'template' : kind, text };
}
const iso = (t) => { const ms = Date.parse(t || ''); return ms && ms <= Date.now() + 60000 ? new Date(ms).toISOString() : now(); };

export async function waHook(req, s, url) {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  const keys = await hookKeys(s);
  if (!keys.length) return fail(503, 'Not connected');
  const raw = Buffer.from(await req.arrayBuffer());
  if (raw.length > MAX_BODY) return fail(413, 'Too large');
  const cfg = (await s.get(CFG('main'))) || {}, urls = [...new Set([req.url, url.origin + url.pathname, cfg.url].filter(Boolean))];
  const hit = keys.find((k) => signedChannels(raw, req.headers, urls, k.key) || signedStandard(raw, req.headers, k.key));
  if (!hit) return fail(401, 'Bad signature');
  let j = null; try { j = JSON.parse(raw.toString('utf8')); } catch {}
  // The line is the one whose key signed the request; a message that names the other line's channel goes to that line.
  const m = parseInbound(j), other = (await waSettings(s)).lines.private.channelId, line = m && m.channelId && other ? (m.channelId === other ? 'private' : 'main') : hit.line;
  return json({ ok: true, stored: await storeInbound(s, m, false, line) }); // other events are acknowledged and dropped
}
// Stores one incoming message once. history: it comes from Bird's message list, so one older than the reply window arrives already read.
async function storeInbound(s, m, history, line) {
  if (!m || !m.birdId || !/^\+\d{8,15}$/.test(m.phone)) return false;
  if (!(await s.create('waseen/' + hash(m.birdId), { at: now() }))) return false; // Bird delivers at least once
  const k = threadKey(m.phone, line), at = iso(m.at), hit = await s.get('contactPhone/' + hash(m.phone)), c = hit && await s.get('contacts/' + hit.id);
  const stop = m.kind === 'text' && OPT_OUT.test(m.text);
  await s.set('wamsgs/' + k + '/' + at + '~' + id(), { dir: 'in', at, kind: m.kind, text: m.text, birdId: m.birdId });
  const t = (await s.get('wathreads/' + k)) || { key: k, phone: m.phone, createdAt: now(), readAt: '', ...(line === 'private' ? { line } : {}) };
  Object.assign(t, { name: m.name || t.name || '', contactId: c ? c.id : '', lastAt: at > (t.lastAt || '') ? at : t.lastAt, lastInAt: at > (t.lastInAt || '') ? at : t.lastInAt });
  if (t.lastAt === at) { t.lastText = preview(m); t.lastDir = 'in'; }
  if (history && Date.now() - Date.parse(at) > WINDOW && at > (t.readAt || '')) t.readAt = at;
  if (stop && at > (t.optOut || '')) t.optOut = at;
  await s.set('wathreads/' + k, t);
  if (!history) (await import('./push.mjs')).pushMessage(t, preview(m)); // a message that has just arrived; ones read back from Bird's history are not news
  // "Reply STOP to opt out" is the promise in the invitation's footer: the permission is withdrawn (kept in the consent record)
  // and the contact is never sent an invitation again.
  if (stop && c && consentOf(c).state !== 'no') { applyConsent(c, { granted: false, source: 'WhatsApp STOP yanıtı' }); await s.set('contacts/' + c.id, c); }
  return true;
}
// One page of the channel's messages from Bird, incoming or sent; the screen asks page by page until there is no next page.
async function importPage(s, pageToken, out, line) {
  const j = await waCall('/channels/' + (await channelId(s, line)) + '/messages?direction=' + (out ? 'outgoing' : 'incoming') + '&limit=' + (out ? 50 : 25) + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''), 'GET');
  let stored = 0; const rows = Array.isArray(j.results) ? j.results : [], set = out ? await waSettings(s) : null;
  for (const p of rows) {
    const dir = p.direction || (out ? 'outgoing' : 'incoming');
    if (out ? dir === 'outgoing' && ['accepted', 'processing', 'sent', 'delivered', 'read', ''].includes(str(p.status, 30)) && await storeOut(s, { ...parseOutbound(p, set), line }) : dir === 'incoming' && await storeInbound(s, parseInbound({ event: 'whatsapp.inbound', payload: p }), true, line)) stored += 1;
  }
  return { read: rows.length, stored, nextPageToken: str(j.nextPageToken, 600) };
}
const storeOut = async (s, m) => !!(m.birdId && (m.text || m.kind !== 'text') && await waRecordOut(s, m.phone, m));
const preview = (m) => (m.kind === 'text' || !KIND[m.kind] ? m.text || (m.kind === 'text' ? '' : '[' + (KIND[m.kind] || 'Desteklenmeyen mesaj') + ']') : '[' + KIND[m.kind] + ']' + (m.text ? ' ' + m.text : '')).slice(0, 160);
const unread = (t) => !!t.lastInAt && t.lastInAt > (t.readAt || '');
export const unreadThreads = async () => (await all('wathreads/')).filter(unread).length;

export async function connect(s, origin, me, line) {
  const cfg = CFG(line), url = origin + '/api/public/wa-hook', prev = (await s.get(cfg)) || {}, key = crypto.randomBytes(32).toString('base64');
  if (prev.id) { try { await waCall('/webhook-subscriptions/' + prev.id, 'DELETE'); } catch {} }
  const ch = await channelId(s, line);
  await s.set(cfg, { key, url, at: '', id: '' }); // the key is in place before Bird can send the first message
  let j; try { j = await waCall('/webhook-subscriptions', 'POST', { service: 'channels', event: 'whatsapp.inbound', url, signingKey: key, eventFilters: [{ key: 'channelId', value: ch }] }); }
  catch (e) { await s.del(cfg); throw e; }
  await s.set(cfg, { key, url, id: str(j.id, 80), channelId: ch, at: now(), by: (me && me.name) || '' });
}
// Removes a line's subscription at Bird and its key here. Messages already stored stay.
export async function disconnect(s, line) { const c = (await s.get(CFG(line))) || {}; if (c.id) await waCall('/webhook-subscriptions/' + c.id, 'DELETE'); await s.del(CFG(line)); }

/* ---------- Gidenler: every message a line sent, as Bird lists it, with where it stands ---------- */
// Read straight from Bird, so it holds what HQ sent and also what left from Bird itself (Flows, campaigns, Bird's Inbox).
// WhatsApp's read receipt is not in the list: it is an interaction on the message, asked for once per message and kept
// (wastate/<message>), within a few seconds per page; a message not asked about yet shows as delivered until the next look.
const READ_BUDGET = 6000, READ_AGE = 14 * 24 * 3600 * 1000;
async function sentPage(s, line, pageToken) {
  const set = await waSettings(s);
  if (line === 'private' && !set.lines.private.channelId) return { line, off: true, rows: [], nextPageToken: '' };
  const ch = await channelId(s, line), t0 = Date.now();
  const j = await waCall('/channels/' + ch + '/messages?direction=outgoing&limit=50' + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''), 'GET');
  const list = (Array.isArray(j.results) ? j.results : []).filter((p) => (p.direction || 'outgoing') === 'outgoing' && p.id);
  const rows = await pool(list, 12, async (p) => {
    const m = parseOutbound(p, set), ok = /^\+\d{8,15}$/.test(m.phone), hit = ok && await s.get('contactPhone/' + hash(m.phone)), c = hit && await s.get('contacts/' + hit.id), th = !c && ok && await s.get('wathreads/' + waThreadKey(m.phone, line));
    let st = dlvOf(p.status) || 'accepted';
    if (st === 'sent' || st === 'delivered') { const k = await s.get('wastate/' + hash(m.birdId)); if (k && k.s === 'read') st = 'read'; }
    return { id: m.birdId, line, at: m.at, phone: m.phone || str((((p.receiver || {}).contacts || [])[0] || {}).identifierValue, 40), name: c ? c.name : (th && th.name) || '', contactId: c ? c.id : '', kind: m.kind, text: m.text, st, raw: str(p.status, 30), ...(st === 'failed' ? { why: reasonTr(reasonOf(p)) } : {}) };
  });
  const ask = rows.filter((r) => (r.st === 'sent' || r.st === 'delivered') && t0 - Date.parse(r.at) < READ_AGE);
  await pool(ask, 8, async (r) => {
    if (Date.now() - t0 > READ_BUDGET) return;
    try { const it = await waCall('/channels/' + ch + '/messages/' + encodeURIComponent(r.id) + '/interactions', 'GET'); if ((it.results || []).some((x) => /^(read|opened)$/i.test(String(x.type || '')))) { r.st = 'read'; await s.set('wastate/' + hash(r.id), { s: 'read', at: now() }); } } catch {}
  });
  return { line, rows, nextPageToken: str(j.nextPageToken, 600) };
}
// The two lines by name and number, for the screen's heading and filter.
async function sentLines(s) {
  const set = await waSettings(s), main = await channelId(s, 'main'), other = set.lines.private.channelId; let chs = [];
  try { chs = await waChannels(); } catch {}
  const num = (id) => (chs.find((c) => c.id === id) || {}).identifier || '';
  return { main: { name: lineName(set, 'main'), number: num(main) }, private: { name: lineName(set, 'private'), number: other ? num(other) : '', set: !!other } };
}

export async function inboxRoute(req, parts, url, s, me) {
  const m = req.method;
  if (parts[1] === 'sent' && m === 'GET') {
    if (!waStatus().connected) return json({ whatsapp: waStatus(), rows: [], nextPageToken: '' });
    const line = LINE(url.searchParams.get('line')), tok = str(url.searchParams.get('pageToken'), 600);
    try { return json({ whatsapp: waStatus(), ...(await sentPage(s, line, tok)), ...(tok ? {} : { lines: await sentLines(s) }) }); } catch (e) { return fail(502, 'Bird mesaj listesini vermedi: ' + String(e.message || e)); }
  }
  if (!parts[1] && m === 'GET') {
    const names = new Map(); const ts = (await all('wathreads/')).sort((a, b) => (b.lastAt || '').localeCompare(a.lastAt || ''));
    for (const t of ts) if (t.contactId && !names.has(t.contactId)) { const c = await s.get('contacts/' + t.contactId); names.set(t.contactId, c ? c.name : ''); }
    const set = await waSettings(s);
    return json({ whatsapp: waStatus(), hook: await hookStatus(s), hookUrl: url.origin + '/api/public/wa-hook', lines: { main: lineName(set, 'main'), private: lineName(set, 'private') }, threads: ts.map((t) => ({ ...t, line: LINE(t.line), contactName: names.get(t.contactId) || '', unread: unread(t) })) });
  }
  if (parts[1] === 'connect') {
    if (!waStatus().connected) return fail(409, 'WhatsApp bağlı değil.');
    // POST { line: 'private' } connects only the second line; without it the main line is connected, and the second one too when its channel is set.
    if (m === 'POST') { const only = (await body(req)).line === 'private', st = await hookStatus(s); try { if (!only) await connect(s, url.origin, me, 'main'); if (st.private.set && (only || !st.private.connected)) await connect(s, url.origin, me, 'private'); else if (only) return fail(409, 'Inner Circle hattının kanalı Ayarlar → WhatsApp’ta seçili değil.'); } catch (e) { return fail(502, 'Bird bağlantıyı kabul etmedi: ' + String(e.message || e)); } return json({ hook: await hookStatus(s) }); }
    if (m === 'DELETE') { try { await disconnect(s, 'private'); await disconnect(s, 'main'); } catch (e) { return fail(502, 'Bird bağlantıyı kaldırmadı: ' + String(e.message || e)); } return json({ hook: await hookStatus(s) }); }
    return fail(404, 'Bulunamadı.');
  }
  if (parts[1] === 'import' && m === 'POST') {
    if (!waStatus().connected) return fail(409, 'WhatsApp bağlı değil.');
    try { const b = await body(req); return json(await importPage(s, str(b.pageToken, 600), b.direction === 'outgoing', LINE(b.line))); } catch (e) { return fail(502, 'Bird mesaj listesini vermedi: ' + String(e.message || e)); }
  }
  const k = str(parts[1], 40).replace(/[^a-f0-9]/g, ''), t = k && await s.get('wathreads/' + k);
  if (!t) return fail(404, 'Konuşma bulunamadı.');
  const open = !!t.lastInAt && Date.now() - Date.parse(t.lastInAt) < WINDOW, line = LINE(t.line);
  if (!parts[2] && m === 'GET') {
    const c = t.contactId && await s.get('contacts/' + t.contactId);
    return json({ thread: { ...t, line, lineName: lineName(await waSettings(s), line), contactName: c ? c.name : '', unread: unread(t) }, messages: (await all('wamsgs/' + k + '/')).sort((a, b) => a.at.localeCompare(b.at)), canReply: open && waStatus().connected, windowEnds: t.lastInAt ? new Date(Date.parse(t.lastInAt) + WINDOW).toISOString() : '' });
  }
  if (parts[2] === 'read' && m === 'POST') { t.readAt = now(); await s.set('wathreads/' + k, t); return json({ ok: true }); }
  if (parts[2] === 'reply' && m === 'POST') {
    const text = str((await body(req)).text, 4000);
    if (!text) return fail(400, 'Mesaj boş.');
    if (!waStatus().connected) return fail(409, 'WhatsApp bağlı değil.');
    if (!open) return fail(409, 'Bu kişinin son mesajının üzerinden 24 saat geçti. WhatsApp bu süreden sonra yalnızca onaylı şablon mesajına izin verir.');
    let j; try { j = await waCall('/channels/' + (await channelId(s, line)) + '/messages', 'POST', { receiver: { contacts: [{ identifierValue: t.phone, identifierKey: 'phonenumber' }] }, body: { type: 'text', text: { text } } }); }
    catch (e) { return fail(502, 'WhatsApp gönderilemedi: ' + String(e.message || e)); }
    const msg = await waRecordOut(s, t.phone, { birdId: str(j.id, 80), at: now(), text, by: me.name, read: true, line });
    return json({ message: msg, thread: await s.get('wathreads/' + k) });
  }
  return fail(404, 'Bulunamadı.');
}
