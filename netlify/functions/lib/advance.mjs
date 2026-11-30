// Advance (lojistik) for a booking: flights, transfers, hotel, show-day times and contacts, plus the day sheet PDF.
// When everything on the checklist is filled in, the day sheet goes to the artist and their manager by e-mail by itself.
import { createHash } from 'node:crypto';
import { all } from './store.mjs';
import { id } from './auth.mjs';
import { json, fail, now, str, emailOk, normEmail, body, istToday, dateEn } from './util.mjs';
import { emailStatus, sendDaySheet } from './email.mjs';
import { daySheetPdf, sheetFileName } from './daysheet.mjs';

export const QUIET_MS = 10 * 60 * 1000; // wait this long after the last change, so a typo can still be fixed before anything is sent
const TEXT = { managerName: 120, managerPhone: 40, party: 600, venueAddress: 200, note: 1500, hotelName: 160, hotelAddress: 200, hotelConf: 60, hotelRoom: 120, contactName: 120, contactPhone: 40 };
const TIMES = ['soundcheck', 'doors', 'setStart', 'setEnd'], DATES = ['hotelCheckIn', 'hotelCheckOut'], FLAGS = ['skipFlights', 'skipHotel', 'skipTransfers', 'auto'];
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v), isTime = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const blank = () => ({ artistEmail: '', managerName: '', managerEmail: '', managerPhone: '', cc: [], party: '', venueAddress: '', note: '', hotelName: '', hotelAddress: '', hotelCheckIn: '', hotelCheckOut: '', hotelConf: '', hotelRoom: '',
  soundcheck: '', doors: '', setStart: '', setEnd: '', contactName: '', contactPhone: '', skipFlights: false, skipHotel: false, skipTransfers: false, auto: true, flights: [], transfers: [], sent: [], hash: '', changedAt: '' });
const adv = (k) => ({ ...blank(), ...(k.adv || {}) });

function input(b, a) {
  for (const f of Object.keys(TEXT)) if (f in b) a[f] = f === 'party' || f === 'note' ? String(b[f] == null ? '' : b[f]).trim().slice(0, TEXT[f]) : str(b[f], TEXT[f]);
  for (const f of ['artistEmail', 'managerEmail']) if (f in b) { a[f] = normEmail(b[f]); if (a[f] && !emailOk(a[f])) return 'E-posta adresi geçersiz: ' + a[f]; }
  if ('cc' in b) { a.cc = [...new Set(String(b.cc || '').split(/[\s,;]+/).map(normEmail).filter(Boolean))].slice(0, 5); const bad = a.cc.find((x) => !emailOk(x)); if (bad) return 'Kopya adresi geçersiz: ' + bad; }
  for (const f of TIMES) if (f in b) { a[f] = str(b[f], 5); if (a[f] && !isTime(a[f])) return 'Saat geçersiz.'; }
  for (const f of DATES) if (f in b) { a[f] = str(b[f], 10); if (a[f] && !isDate(a[f])) return 'Tarih geçersiz.'; }
  if (a.hotelCheckIn && a.hotelCheckOut && a.hotelCheckOut < a.hotelCheckIn) return 'Otel çıkış tarihi girişten önce olamaz.';
  for (const f of FLAGS) if (f in b) a[f] = !!b[f];
  return '';
}
function flightInput(b, f) {
  if ('dir' in b) f.dir = b.dir === 'out' ? 'out' : 'in';
  for (const [k, n] of [['passenger', 160], ['airline', 80], ['no', 12], ['from', 60], ['to', 60], ['pnr', 20]]) if (k in b) f[k] = str(b[k], n);
  f.no = f.no.toUpperCase(); f.pnr = f.pnr.toUpperCase();
  for (const k of ['from', 'to']) if (/^[a-z]{3}$/i.test(f[k])) f[k] = f[k].toUpperCase();
  if ('date' in b) f.date = str(b.date, 10);
  for (const k of ['dep', 'arr']) if (k in b) f[k] = str(b[k], 5);
  if (!f.no || !f.from || !f.to) return 'Uçuş numarası, kalkış ve varış gerekli.';
  if (!isDate(f.date)) return 'Uçuş tarihi gerekli.';
  if (!isTime(f.dep) || (f.arr && !isTime(f.arr))) return 'Kalkış saati gerekli (varış saati boş kalabilir).';
  return '';
}
function transferInput(b, t) {
  for (const [k, n] of [['from', 160], ['to', 160], ['driver', 120], ['phone', 40], ['vehicle', 80]]) if (k in b) t[k] = str(b[k], n);
  if ('date' in b) t.date = str(b.date, 10);
  if ('time' in b) t.time = str(b.time, 5);
  if (!t.from || !t.to) return 'Nereden ve nereye gerekli.';
  if (!isDate(t.date) || !isTime(t.time)) return 'Transfer tarihi ve saati gerekli.';
  return '';
}

// Only what is printed on the sheet counts: a change here means the copy the artist has is out of date.
function hashOf(k, a) {
  const pick = { artist: k.artist, date: k.date, venue: k.venue, city: k.city };
  for (const f of [...Object.keys(TEXT), ...TIMES, ...DATES, 'skipFlights', 'skipHotel', 'skipTransfers']) pick[f] = a[f];
  pick.flights = a.flights.map((f) => [f.dir, f.passenger, f.airline, f.no, f.from, f.to, f.date, f.dep, f.arr, f.pnr]); pick.transfers = a.transfers.map((t) => [t.date, t.time, t.from, t.to, t.driver, t.phone, t.vehicle]);
  return createHash('sha256').update(JSON.stringify(pick)).digest('hex').slice(0, 24);
}
// Called on every booking save: notes when the sheet's content last changed (a new date or venue on the deal counts too).
export function touchAdvance(k) {
  if (!k.adv) return;
  const h = hashOf(k, adv(k));
  if (k.adv.hash !== h) { k.adv.hash = h; k.adv.changedAt = now(); k.adv.fails = 0; delete k.adv.lastError; }
}
const CHECKS = [
  ['recipient', 'Sanatçı ya da menajer e-postası', (k, a) => !!(a.artistEmail || a.managerEmail)],
  ['show', 'Gösteri tarihi ve mekân', (k) => !!(k.date && k.venue)],
  ['flightIn', 'Geliş uçuşu', (k, a) => a.skipFlights || a.flights.some((f) => f.dir === 'in')],
  ['flightOut', 'Dönüş uçuşu', (k, a) => a.skipFlights || a.flights.some((f) => f.dir === 'out')],
  ['transfer', 'Transfer', (k, a) => a.skipTransfers || a.transfers.length > 0],
  ['hotel', 'Otel (ad, giriş, çıkış)', (k, a) => a.skipHotel || !!(a.hotelName && a.hotelCheckIn && a.hotelCheckOut)],
  ['set', 'Set saati (başlangıç ve bitiş)', (k, a) => !!(a.setStart && a.setEnd)],
  ['contact', 'Sahadaki sorumlu (ad ve telefon)', (k, a) => !!(a.contactName && a.contactPhone)],
];
const recipients = (a) => { const to = [...new Set([a.artistEmail, a.managerEmail].filter(Boolean))]; return { to, cc: a.cc.filter((x) => !to.includes(x)) }; };

// state: none (nothing entered yet) · incomplete · queued (complete; goes out by itself) · ready (complete, but will not go by itself: see `hold`) · sent · changed (edited since it was sent)
export function advanceView(k, td = istToday()) {
  const a = adv(k), started = !!k.adv, checks = CHECKS.map(([key, label, test]) => ({ key, label, ok: !!test(k, a) })), missing = checks.filter((c) => !c.ok), ready = !missing.length;
  const last = a.sent[a.sent.length - 1] || null, hash = started ? hashOf(k, a) : '', mail = emailStatus().connected;
  const hold = !a.auto ? 'off' : !mail ? 'email' : ['offer', 'cancelled'].includes(k.stage) ? 'stage' : k.date && k.date < td ? 'past' : (a.fails || 0) >= 3 ? 'failed' : '';
  const state = !started ? 'none' : last ? (last.hash === hash ? 'sent' : 'changed') : !ready ? 'incomplete' : hold ? 'ready' : 'queued';
  const { hash: _h, fails: _f, sending: _s, ...fields } = a;
  return { ...fields, sent: a.sent.slice(-6), checks, missing: missing.map((c) => c.label), ready, state, hold, emailOn: mail, lastSent: last, recipients: recipients(a),
    dueAt: state === 'queued' && a.changedAt ? new Date(Date.parse(a.changedAt) + QUIET_MS).toISOString() : '' };
}

async function deliver(s, k, by) {
  const a = adv(k), r = recipients(a), version = a.sent.length + 1, hash = hashOf(k, a);
  const pdf = await daySheetPdf(k, version, dateEn(istToday()));
  const res = await sendDaySheet(k, a, r, { filename: sheetFileName(k), content: pdf.toString('base64') }, version > 1);
  const fresh = (await s.get('bookings/' + k.id)) || k, fa = adv(fresh); // re-read: the PDF and the provider call take a moment
  if (res.status === 'sent') { fa.sent = fa.sent.concat({ at: res.at, to: r.to, cc: r.cc, hash, version, by, mailId: res.id || '' }).slice(-30); fa.fails = 0; delete fa.lastError; }
  else { fa.fails = (fa.fails || 0) + 1; fa.lastError = { at: now(), error: res.status === 'off' ? 'E-posta bağlı değil' : res.error || 'Gönderilemedi' }; }
  delete fa.sending; fresh.adv = fa; fresh.updatedAt = now(); await s.set('bookings/' + fresh.id, fresh);
  return { res, booking: fresh, version, to: r.to, cc: r.cc };
}
// The scheduled run: complete sheets that have been left alone for a few minutes go out, once.
export async function runDaySheets(s) {
  const out = { sent: 0, failed: 0 }, td = istToday();
  for (const k of await all('bookings/')) {
    if (!k.adv) continue;
    const v = advanceView(k, td); if (v.state !== 'queued' || Date.now() < Date.parse(v.dueAt)) continue;
    if (k.adv.sending && Date.now() - Date.parse(k.adv.sending) < 5 * 60 * 1000) continue; // another run has it
    k.adv.sending = now(); await s.set('bookings/' + k.id, k);
    try { const d = await deliver(s, k, 'Otomatik'); out[d.res.status === 'sent' ? 'sent' : 'failed'] += 1; } catch (err) { console.error('day sheet', k.id, err); out.failed += 1; }
  }
  return out;
}
// Bookings whose show is near and whose sheet has not gone out (or is out of date), for the Özet screen.
export function logisticsAlert(k, td, until) {
  if (['offer', 'cancelled'].includes(k.stage) || !k.date || k.date < td || k.date > until) return null;
  const v = advanceView(k, td); if (v.state === 'sent' || v.state === 'queued') return null;
  return { bookingId: k.id, artist: k.artist, date: k.date, state: v.state, missing: v.missing.length };
}

// /bookings/<id>/advance…  `view` builds the full booking answer, `save` writes the record (and re-stamps the hash).
export async function advanceRoute(req, parts, s, me, k, save, view) {
  const m = req.method, a = adv(k), put = async (extra = {}, status = 200) => { k.adv = a; await save(k); return json({ booking: view(k), ...extra }, status); };
  if (!parts[3]) {
    if (m !== 'PUT') return fail(404, 'Bulunamadı.');
    const err = input(await body(req), a); if (err) return fail(400, err);
    return put();
  }
  if (parts[3] === 'flights' || parts[3] === 'transfers') {
    const flights = parts[3] === 'flights', list = flights ? a.flights : a.transfers, check = flights ? flightInput : transferInput;
    if (!parts[4] && m === 'POST') {
      const row = flights ? { id: id(), dir: 'in', passenger: '', airline: '', no: '', from: '', to: '', date: '', dep: '', arr: '', pnr: '' } : { id: id(), date: '', time: '', from: '', to: '', driver: '', phone: '', vehicle: '' };
      const err = check(await body(req), row); if (err) return fail(400, err);
      if (list.length >= 30) return fail(400, 'En fazla 30 satır eklenebilir.');
      list.push(row); return put({ [flights ? 'flight' : 'transfer']: row }, 201);
    }
    const i = list.findIndex((x) => x.id === parts[4]); if (i < 0) return fail(404, 'Satır bulunamadı.');
    if (m === 'PUT') { const row = { ...list[i] }, err = check(await body(req), row); if (err) return fail(400, err); list[i] = row; return put({ [flights ? 'flight' : 'transfer']: row }); }
    if (m === 'DELETE') { const [row] = list.splice(i, 1); return put({ [flights ? 'flight' : 'transfer']: row }); }
  }
  if (parts[3] === 'daysheet.pdf' && m === 'GET') { // the same file the artist receives; always a download, never rendered in the HQ origin
    if (!k.adv) return fail(404, 'Henüz lojistik bilgisi girilmedi.');
    const pdf = await daySheetPdf(k, a.sent.length + 1, dateEn(istToday()));
    return new Response(pdf, { headers: { 'content-type': 'application/pdf', 'content-disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(sheetFileName(k)), 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' } });
  }
  if (parts[3] === 'send' && m === 'POST') {
    const v = advanceView(k);
    if (!v.ready) return fail(400, 'Day sheet henüz tamam değil. Eksik: ' + v.missing.join(', ') + '.');
    if (!v.emailOn) return fail(400, 'E-posta bağlı değil; day sheet gönderilemez.');
    if (v.state === 'sent') return fail(409, 'Bu day sheet zaten gönderildi; o günden beri değişiklik yok.');
    if (k.adv.sending && Date.now() - Date.parse(k.adv.sending) < 60 * 1000) return fail(409, 'Day sheet şu anda gönderiliyor.');
    k.adv.sending = now(); await s.set('bookings/' + k.id, k);
    const d = await deliver(s, k, me.name);
    if (d.res.status !== 'sent') return fail(502, 'Day sheet gönderilemedi: ' + (d.res.error || 'e-posta sağlayıcısı kabul etmedi') + '.', { booking: view(d.booking) });
    return json({ booking: view(d.booking), sent: { to: d.to, cc: d.cc, version: d.version } });
  }
  return fail(404, 'Bulunamadı.');
}
