// HQ's own health: what would quietly stop working without anyone noticing. Shown at the top of Özet to the owner and
// managers, and e-mailed to the owner by the scheduled run (at most once a day per problem).
//   backup      the nightly backup did not run for 36 hours (live site only)
//   cron        the scheduled run stopped, or one of its steps failed (live site only)
//   mail / wa   e-mail or WhatsApp is not connected; wa-hook: incoming WhatsApp messages do not reach HQ
//   wa-failed   WhatsApp messages of a coming event that never reached the phone (see whatsapp.mjs, deliveries)
//   bird-sync   people added to the CRM who could not be added to Bird's contacts; bird-night: the nightly check stopped
import { all, pool, scheduledHere } from './store.mjs';
import { now, istToday } from './util.mjs';
import { waStatus, deliveries } from './whatsapp.mjs';
import { emailStatus, sendHealthMail } from './email.mjs';
import { hookStatus } from './inbox.mjs';
import { lastAuto } from './backup.mjs';

const HR = 3600 * 1000;
const STEP = { automation: 'hatırlatmalar ve teşekkürler', baskets: 'bilet sepetleri', waitlist: 'bekleme listesi', rate: 'sayaç temizliği', deliveries: 'WhatsApp teslim kontrolü', backup: 'gece yedeği', mail: 'haftalık yedek e-postası', alerts: 'uyarı e-postası', bird: 'Bird kişi senkronu' };
const trTime = (iso) => new Date(iso).toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });

// What the scheduled run did last: when, and which steps failed. Written at the end of every run.
export const cronBeat = (s, errors, ms) => s.set('health/cron', { at: now(), ms, errors });

// events, rsvps: what the caller already read (Özet reads every event's requests anyway); read here otherwise.
export async function problems(s, { events, rsvps } = {}) {
  const td = istToday(), evs = events || (await all('events/')), out = [];
  // checks that need nothing from each other run side by side; the list keeps its order
  const late = Promise.all([import('./birdsync.mjs').then((m) => m.birdProblems(s)).catch((err) => { console.error('bird health', err); return []; }), import('./invoices.mjs').then((m) => m.invoiceProblems(s)).catch((err) => { console.error('invoice health', err); return []; })]);
  const coming = evs.filter((e) => e.status === 'published' && (!e.date || (e.endDate || e.date) >= td));
  if (scheduledHere()) {
    const la = await lastAuto(), age = la ? Date.now() - Date.parse(la.at) : Infinity;
    if (age > 36 * HR) out.push({ code: 'backup', tone: 'bad', icon: 'db', title: la ? 'Otomatik yedek ' + Math.floor(age / HR) + ' saattir alınmadı' : 'Otomatik yedek henüz hiç alınmadı', sub: la ? 'Son yedek ' + trTime(la.at) + '. Her gece alınması gerekiyor; “Şimdi yedekle” ile hemen alabilirsiniz.' : 'Her gece kendiliğinden alınması gerekiyor.', nav: 'view=yedekler', go: 'Yedekler' });
    const beat = await s.get('health/cron'), ago = beat ? Date.now() - Date.parse(beat.at) : 0;
    if (beat && ago > 75 * 60 * 1000) out.push({ code: 'cron', tone: 'bad', icon: 'info', title: 'Otomatik işler ' + (ago > 2 * HR ? Math.floor(ago / HR) + ' saattir' : Math.floor(ago / 60000) + ' dakikadır') + ' çalışmadı', sub: 'Hatırlatmalar, bekleme listesi teklifleri, WhatsApp teslim kontrolü ve gece yedeği bu işle çalışır.' });
    else if (beat && beat.errors && beat.errors.length) out.push({ code: 'cron-error', tone: 'warn', icon: 'info', title: 'Otomatik işlerde hata: ' + beat.errors.map((x) => STEP[x.step] || x.step).join(', '), sub: String(beat.errors[0].msg || '').slice(0, 160) });
  }
  if (!emailStatus().connected) out.push({ code: 'mail', tone: 'warn', icon: 'mail', title: 'E-posta servisi bağlı değil', sub: 'Giriş kartları, hatırlatmalar ve talep bildirimleri e-postayla gitmiyor.', nav: 'view=ayarlar', go: 'Ayarlar' });
  if (!waStatus().connected) { if (coming.length) out.push({ code: 'wa', tone: 'warn', icon: 'chat', title: 'WhatsApp bağlı değil', sub: 'Giriş kartları ve davetler WhatsApp’tan gitmiyor.', nav: 'view=ayarlar', go: 'Ayarlar' }); }
  else {
    if (!(await hookStatus(s)).connected) out.push({ code: 'wa-hook', tone: 'warn', icon: 'chat', title: 'Gelen WhatsApp mesajları HQ’ya düşmüyor', sub: 'Bird bağlantısı kurulu değil; misafirlerin yanıtları yalnızca Bird’de görünür.', nav: 'view=mesajlar', go: 'Gelen kutusu' });
    for (const got of await pool(coming, 8, async (e) => {
      const out = [];
      // people, not messages: a guest whose pass and table link both failed is one guest. Counted like the guest list's
      // "WhatsApp ulaşmadı" filter: a message Bird refused at once, or one WhatsApp later reported as not delivered.
      const d = await deliveries(s, e.id), rs = (rsvps && rsvps.get(e.id)) || (await all('rsvps/' + e.id + '/'));
      const bad = (x) => x && (x.status === 'failed' || (x.id && d.m[x.id] && d.m[x.id].s === 'failed'));
      const guests = rs.filter((r) => ['wa', 'tableWa', 'namesWa', 'guestsWa'].some((k) => bad(r[k]))).length;
      const inv = new Set(Object.values(d.m).filter((x) => x.s === 'failed' && x.k === 'invite').map((x) => x.c)).size;
      if (guests) out.push({ code: 'wa-failed-' + e.id, tone: 'warn', icon: 'chat', title: e.title + ': ' + guests + ' misafire WhatsApp mesajı ulaşmadı', sub: 'Numara yanlış olabilir ya da kişi WhatsApp kullanmıyor olabilir. Giriş kartı e-postayla da gider.', nav: 'view=etkinlik&id=' + e.id + '&tab=basvurular&durum=wafail', go: 'Kişileri gör' });
      if (inv) out.push({ code: 'wa-invite-' + e.id, tone: 'info', icon: 'chat', title: e.title + ': ' + inv + ' WhatsApp daveti ulaşmadı', sub: 'Davet takibinde kim olduğunu görebilir, e-postayla ya da elle iletebilirsiniz.', nav: 'view=etkinlik&id=' + e.id + '&tab=mesajlar', go: 'Davet takibi' });
      return out;
    })) out.push(...got);
  }
  const [bird, inv] = await late; out.push(...bird, ...inv.map((p) => ({ ...p, owner: true }))); // invoices: shown to the owner only
  return out;
}

// Titles and subtitles are plain text; the screen and the e-mail escape them.
// From the scheduled run: e-mails the owner the problems not reported yet today. Old marks are cleared after a week.
export async function alertProblems(s, origin) {
  const to = process.env.HQ_NOTIFY_EMAIL || process.env.HQ_ADMIN_EMAIL;
  if (!scheduledHere() || !to || !emailStatus().connected) return { sent: 0 };
  const day = istToday(), week = new Date(Date.parse(day) - 7 * 864e5).toISOString().slice(0, 10);
  for (const k of await s.list('health/alerted/')) if (k.split('/')[2] < week) await s.del(k);
  const fresh = [];
  for (const p of await problems(s)) if (await s.create('health/alerted/' + day + '/' + p.code, { at: now() })) fresh.push(p);
  if (!fresh.length) return { sent: 0 };
  const r = await sendHealthMail(to, fresh, origin);
  return { sent: fresh.length, status: r.status };
}

// From the scheduled run: the same problems to the owner's phone (push.mjs), each once a day, whether or not e-mail is
// connected. Kept apart from the e-mail's own marks, so neither hides a problem from the other.
export async function pushProblems(s) {
  if (!scheduledHere()) return { pushed: 0 };
  const day = istToday(), week = new Date(Date.parse(day) - 7 * 864e5).toISOString().slice(0, 10);
  for (const k of await s.list('health/pushed/')) if (k.split('/')[2] < week) await s.del(k);
  const fresh = [];
  for (const p of await problems(s)) if (p.tone !== 'info' && await s.create('health/pushed/' + day + '/' + p.code, { at: now() })) fresh.push(p);
  if (fresh.length) { const { pushSystem } = await import('./push.mjs'); pushSystem(fresh); }
  return { pushed: fresh.length };
}
