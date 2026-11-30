// Booking check: 15 days before the show, one WhatsApp message per booking to the person who checks it (set in Ayarlar),
// saying where the deal, its logistics and its payments stand. Sent once per booking and show date.
import { all } from './store.mjs';
import { now, istNow, istToday, dateTr, intlPhone } from './util.mjs';
import { waStatus, waSettings, waSend } from './whatsapp.mjs';
import { advanceView } from './advance.mjs';

export const CHECK_DAYS = 15, CHECK_HOUR = 10; // nothing is sent before 10:00 Istanbul time
const daysTo = (d, td) => Math.round((Date.parse(d) - Date.parse(td)) / 864e5), minus = (d, n) => new Date(Date.parse(d) - n * 864e5).toISOString().slice(0, 10);
export const checkSetup = async (s) => { const set = await waSettings(s), c = set.checker || {}, t = set.bookingCheck || {}; return { set, name: c.name || '', phone: intlPhone(c.phone || ''), tpl: t, missing: [!waStatus().connected ? 'WhatsApp bağlantısı' : '', !intlPhone(c.phone || '') ? 'telefon numarası' : '', !(t.projectId && t.version) ? 'WhatsApp şablonu' : ''].filter(Boolean) }; };

// One line, no line breaks: WhatsApp refuses template variables that contain them.
export function checkStatus(k, stageLabel, td = istToday()) {
  const v = advanceView(k, td), ps = k.payments || [], open = ps.filter((p) => !p.paidAt), late = open.filter((p) => p.due && p.due < td).length;
  const lg = v.state === 'sent' ? 'day sheet gönderildi' : v.state === 'changed' ? 'day sheet güncel değil' : v.missing.length ? 'lojistikte ' + v.missing.length + ' eksik (' + v.missing.join(', ') + ')' : 'lojistik tamam, day sheet henüz gitmedi';
  const pay = !ps.length ? 'ödeme planı girilmedi' : !open.length ? 'ödemeler tamam' : open.length + ' ödeme bekliyor' + (late ? ' (' + late + ' gecikmiş)' : '');
  return [stageLabel, lg, pay, (k.files || []).some((f) => f.kind === 'contract') ? '' : 'kontrat dosyası yok'].filter(Boolean).join(' · ').replace(/\s+/g, ' ').slice(0, 400);
}
export const checkParams = (k, date, c, stageLabel, td = istToday()) => ({ name: (c.name || '').trim().split(/\s+/)[0] || 'Merhaba', artist: k.artist, date: [dateTr(date), [k.venue, k.city].filter(Boolean).join(', ')].filter(Boolean).join(' · '), days: String(Math.max(0, daysTo(date, td))), status: checkStatus(k, stageLabel, td), bookingId: k.id });
// The message as it reads with the template suggested in Ayarlar.
export const checkText = (p) => 'Merhaba ' + p.name + ', ' + p.artist + ' için ' + p.days + ' gün kaldı (' + p.date + '). Durum: ' + p.status + '. Uçuş, transfer, otel, saatler ve ödemeleri HQ’da kontrol eder misin?';

// state: sent · due (inside the window, goes on the next run) · scheduled (goes on `on`) · none (no date, cancelled or the show has passed) — `missing` lists what stops it
export function checkView(k, date, c, td = istToday()) {
  const n = k.checkNotice, sent = n && n.forDate === date ? n : null, on = date ? minus(date, CHECK_DAYS) : '';
  const state = sent ? 'sent' : !date || k.stage === 'cancelled' || date < td ? 'none' : on <= td ? 'due' : 'scheduled';
  return { state, on, sent, to: c.name, missing: state === 'sent' || state === 'none' ? [] : c.missing, error: !sent && k.checkError ? k.checkError : null };
}
export async function sendCheck(s, k, date, c, stageLabel, by) {
  const p = checkParams(k, date, c, stageLabel), r = await waSend(s, c.phone, c.tpl, p);
  const fresh = (await s.get('bookings/' + k.id)) || k;
  if (r.status === 'sent') { fresh.checkNotice = { at: r.at, forDate: date, to: c.name, days: p.days, status: p.status, by }; delete fresh.checkError; }
  else fresh.checkError = { at: now(), error: r.status === 'off' ? 'WhatsApp bağlı değil' : r.error || 'Gönderilemedi', fails: ((k.checkError && k.checkError.fails) || 0) + 1 };
  await s.set('bookings/' + fresh.id, fresh);
  return { res: r, booking: fresh, params: p };
}
// The scheduled run. A booking added inside the last 15 days gets its message on the next run after it is saved.
export async function runBookingChecks(s, stageLabel) {
  const out = { sent: 0, failed: 0 }, td = istToday();
  if (parseInt(istNow().slice(11, 13), 10) < CHECK_HOUR && !process.env.HQ_CHECK_ANY_HOUR) return out;
  const c = await checkSetup(s); if (c.missing.length) return out;
  for (const k of await all('bookings/')) {
    if (k.stage === 'cancelled') continue;
    const date = k.date || ((k.eventId && (await s.get('events/' + k.eventId))) || {}).date || '';
    if (checkView(k, date, c, td).state !== 'due' || ((k.checkError && k.checkError.fails) || 0) >= 3) continue;
    try { const d = await sendCheck(s, k, date, c, stageLabel(k.stage), 'Otomatik'); out[d.res.status === 'sent' ? 'sent' : 'failed'] += 1; } catch (err) { console.error('booking check', k.id, err); out.failed += 1; }
  }
  return out;
}
