// Team access: who may sign in to HQ, what each role may do, and the record of who did what.
// The owner comes from the environment variables and cannot be edited or removed here. Team members are records in the
// store; they choose their own password through a one-time link, so nobody else ever sees or types it.
import { session, sessionCookie, hashPassword, token, id, hash } from './auth.mjs';
import { json, fail, now, str, emailOk, normEmail, body } from './util.mjs';
import { all } from './store.mjs';
import { secondStep, mfaOf, mfaView, mfaRemove, renewRecovery, startMove, finishMove, confirmCode } from './mfa.mjs';
import { passkeysOf, registerOptions, registerFinish, passkeyRemove } from './passkey.mjs';

export const ROLES = {
  owner: { label: 'Sahip', text: 'Her şey: ekip, yedekler ve tüm kayıtlar.' },
  manager: { label: 'Yönetici', text: 'Ekip ve yedekler dışında her şey; booking ve ödemeler dahil.' },
  rsvp: { label: 'RSVP onayı', text: 'Başvuruları görür, onaylar ya da reddeder, giriş kartı gönderir ve check-in yapar.' },
  door: { label: 'Kapı', text: 'Yalnızca kapı: onaylı misafirlerin adını ve kişi sayısını görür.' },
  viewer: { label: 'Sadece görüntüleme', text: 'Etkinlik, başvuru, CRM ve raporları görür; hiçbir şeyi değiştiremez. Booking ve ödemeleri görmez.' }
};
const MEMBER_ROLES = ['manager', 'rsvp', 'door', 'viewer'];
const SETUP_HOURS = 72, MIN_PASSWORD = 10;

export const ownerUser = () => ({ id: 'owner', email: process.env.HQ_ADMIN_EMAIL.trim().toLowerCase(), name: str(process.env.HQ_ADMIN_NAME, 80) || 'Sahip', role: 'owner' });
// The owner with their session version (kept server-side; raising it signs the owner out on every device).
export async function ownerAccount(s) { const oa = (await s.get('config/ownerAuth')) || {}; return { ...ownerUser(), sv: oa.sv || 0 }; }

// The signed-in person, or null. A member who was removed, switched off or had their link renewed is signed out at once.
// `events` is the member's event access: null for every event, or the ids of the only events they may open.
export async function currentUser(req, s) {
  const p = session(req);
  if (!p) return null;
  if (p.uid === 'owner') { const o = await ownerAccount(s); return o.sv === p.v ? ownerUser() : null; }
  const u = await s.get('users/' + p.uid);
  if (!u || !u.active || !u.pass || u.email !== p.email || (u.sv || 0) !== p.v) return null;
  return { id: u.id, email: u.email, name: u.name, role: u.role, events: scopeOf(u) };
}
export async function findMember(s, email) {
  const e = normEmail(email), ref = e && await s.get('userEmail/' + hash(e));
  const u = ref && await s.get('users/' + ref.id);
  return u && u.email === e ? u : null;
}

// What a role may reach. Every admin route passes through here after the session check.
const HIDDEN_FROM_VIEWER = ['bookings', 'audit', 'pnl', 'pastsales', 'invoices', 'club']; // invoices carry buyers' tax numbers and payments; past sales are revenue
export function allowed(u, m, parts) {
  const a = parts[0], r = u.role;
  if (a === 'session' || a === 'me') return true;
  if (r === 'owner') return true;
  if (a === 'team' || a === 'backups' || a === 'keys' || a === 'books') return false; // books: the owner's own taxes
  if (r === 'manager') return true;
  if (r === 'viewer') return m === 'GET' && !HIDDEN_FROM_VIEWER.includes(a);
  if (a === 'summary') return m === 'GET';
  if (a === 'events') return m === 'GET' && parts.length <= 2;
  if (a === 'checkin') return m === 'POST';
  if (a === 'rsvps') return r === 'rsvp' ? true : m === 'GET' && parts.length === 2;
  if (a === 'rsvps.csv') return r === 'rsvp';
  return false;
}
// The screens each role gets in the menu (the server check above is what actually protects the data). A member limited to
// some events keeps only the screens that are about events; everything that spans all events (CRM, messages, booking,
// website, settings…) closes for them.
const SCOPED_SCREENS = { manager: ['ozet', 'etkinlikler', 'satislar', 'rsvp', 'kapi', 'talepler'], viewer: ['ozet', 'etkinlikler', 'satislar', 'rsvp', 'talepler'], rsvp: ['ozet', 'rsvp', 'kapi'], door: ['ozet', 'kapi'] };
export function screens(role, scoped) {
  if (scoped) return SCOPED_SCREENS[role] || ['ozet'];
  if (role === 'owner') return ['ozet', 'etkinlikler', 'satislar', 'booking', 'rsvp', 'kapi', 'crm', 'mesajlar', 'gidenler', 'talepler', 'muhasebe', 'gorevler', 'mekanlar', 'kulup', 'uyeler', 'website', 'seo', 'marketing', 'ekip', 'yedekler', 'ayarlar'];
  if (role === 'manager') return ['ozet', 'etkinlikler', 'satislar', 'booking', 'rsvp', 'kapi', 'crm', 'mesajlar', 'gidenler', 'talepler', 'muhasebe', 'gorevler', 'mekanlar', 'kulup', 'uyeler', 'website', 'seo', 'marketing', 'ekip', 'ayarlar'];
  if (role === 'viewer') return ['ozet', 'etkinlikler', 'satislar', 'rsvp', 'crm', 'mesajlar', 'gidenler', 'talepler', 'gorevler', 'mekanlar', 'uyeler', 'website', 'seo', 'marketing', 'ayarlar'];
  if (role === 'rsvp') return ['ozet', 'rsvp', 'kapi'];
  return ['ozet', 'kapi'];
}

/* ---------- event access ---------- */
// A member is given every event (null) or a list of events. The owner and access keys always reach every event.
const scopeOf = (u) => (u && Array.isArray(u.events) ? u.events : null);
export const scopedTo = (me) => (me && !me.viaKey && me.id !== 'owner' ? scopeOf(me) : null);
export const inScope = (me, eventId) => { const ev = scopedTo(me); return !ev || (!!eventId && ev.includes(String(eventId))); };
const OUT = 'Bu etkinliğe erişiminiz yok.', CLOSED = 'Bu bölüm yalnızca tüm etkinliklere erişimi olan ekip üyelerine açık.';
const peek = async (req) => { try { const b = await req.clone().json(); return b && typeof b === 'object' ? b : {}; } catch { return {}; } };
// Runs after allowed() for a member limited to some events: the request must be about one of their events. A route that is
// not named here is refused, so whatever is added to HQ later stays closed to them until it is placed here on purpose.
// Lists (events, Özet, ticket sales, table requests, tasks, SEO rows) are cut to their events where they are built.
export async function scopeGate(req, parts, url, s, me) {
  if (!scopedTo(me)) return null;
  const [a, p1, p2] = parts, m = req.method, ev = (eid) => (inScope(me, str(eid, 40)) ? null : OUT);
  if (a === 'session' || a === 'me' || a === 'summary') return null;
  if (a === 'invoices') return CLOSED; // invoices span every event
  if (a === 'events') {
    if (!p1) return m === 'GET' ? null : CLOSED; // a new event is made by someone who sees all events
    if (p2 === 'invite-send' || p2 === 'invite-links.csv') return CLOSED; // both draw on the CRM's audiences
    return ev(p1);
  }
  if (a === 'rsvps') return ev(p1);
  if (a === 'rsvps.csv') return ev(url.searchParams.get('event'));
  if (a === 'checkin') return ev((await peek(req)).eventId);
  if (a === 'tickets') {
    if (p1 === 'sales') return m === 'GET' ? null : CLOSED;
    if (p1 === 'settings' || p1 === 'webhooks') return CLOSED; // payment settings are the same for every event
    return ev(p1);
  }
  if (a === 'venue-links' && (p1 === 'plan' || p1 === 'notes' || p1 === 'ask')) return ev(m === 'GET' ? url.searchParams.get('event') : (await peek(req)).event);
  if (a === 'table-guests') return ev(p1);
  if (a === 'bottles') return ev(p1); // bottles ahead belong to one event
  if (a === 'enquiries') {
    if (!p1) return m === 'GET' ? null : CLOSED;
    const q = await s.get('enquiries/' + str(p1, 40)); return q ? ev(q.eventId) : null; // a missing one gets the route's own 404
  }
  if (a === 'tasks') {
    if (!p1) return m === 'GET' ? null : ev((await peek(req)).eventId);
    const t = await s.get('tasks/' + str(p1, 40)); if (!t) return null;
    if (ev(t.eventId)) return OUT;
    if (m === 'PUT') { const b = await peek(req); if ('eventId' in b && ev(b.eventId)) return OUT; }
    return null;
  }
  if (a === 'images') return m === 'POST' ? null : CLOSED; // cover images for the events they edit
  if (a === 'seo') return !p1 && m === 'GET' ? null : CLOSED;
  return CLOSED;
}
// The choice sent from the team screen: null (or "all") for every event, otherwise the chosen events, each of which must exist.
async function scopeInput(s, v) {
  if (v == null || v === 'all') return { events: null };
  if (!Array.isArray(v)) return { error: 'Etkinlik seçimi geçersiz.' };
  const ids = [...new Set(v.map((x) => str(x, 40)).filter(Boolean))];
  if (!ids.length) return { error: 'En az bir etkinlik seçin ya da “Tüm etkinlikler”i işaretleyin.' };
  if (ids.length > 300) return { error: 'En fazla 300 etkinlik seçilebilir.' };
  for (const x of ids) if (!(await s.get('events/' + x))) return { error: 'Seçilen etkinliklerden biri bulunamadı. Sayfayı yenileyip tekrar deneyin.' };
  return { events: ids };
}
// One line for the record of actions: "Tüm etkinlikler" or the titles of the chosen events.
async function scopeText(s, events) {
  if (!Array.isArray(events)) return 'Tüm etkinlikler';
  const ts = []; for (const x of events.slice(0, 4)) { const e = await s.get('events/' + x); if (e) ts.push(e.title); }
  return 'Yalnızca: ' + ts.join(', ') + (events.length > 4 ? ' +' + (events.length - 4) : '');
}

/* ---------- record of actions ---------- */
// Keys sort by time, so the newest page is read without opening the whole log.
export async function logAudit(s, who, action, target, detail) {
  const at = now();
  await s.set('audit/' + at + '~' + id(), { at, uid: who.id || '', name: who.name || '', email: who.email || '', role: who.role || '', action: str(action, 200), target: str(target, 300), detail: str(detail, 500) });
}
const DECISION = { approved: 'onayladı', rejected: 'reddetti', waitlist: 'bekleme listesine aldı', cancelled: 'iptal etti', pending: 'beklemeye aldı' };
// Turns a finished admin request into one line of the log. b: request body, j: response body.
export async function describe(s, parts, m, b, j) {
  const [a, p1, p2, p3] = parts, title = async (eid) => { const e = eid && await s.get('events/' + eid); return e ? e.title : ''; };
  const del = m === 'DELETE', put = m === 'PUT';
  if (a === 'events') {
    const t = (j.event && j.event.title) || await title(p1);
    if (!p1) return ['Etkinlik oluşturdu', t, ({ rsvp: 'RSVP', tickets: 'Biletli', request: 'Talep ile satış' }[j.kind] || '') + (j.types ? ' · ' + j.types + ' bilet türü' : '')];
    if (!p2) return ['Etkinliği düzenledi', t];
    if (p2 === 'publish') return ['Etkinliği yayınladı', t];
    if (p2 === 'status') return [b.status === 'archived' ? 'Etkinliği arşivledi' : 'Etkinliği taslağa aldı', t];
    if (p2 === 'door-link') return [b.close ? 'Kapı linkini kapattı' : 'Kapı linkini yeniledi', t];
    if (p2 === 'invite-token') return ['Davet linkini yeniledi', t];
    if (p2 === 'invite-send') { // sent in windows: one line for the whole send, written with its first window
      if (b.dryRun || parseInt(b.from, 10) > 0) return null;
      const au = await s.get('audiences/' + str(b.audienceId, 40));
      return ['Kitleye davet gönderdi', t, (au ? au.name + ' · ' : '') + [b.channels && b.channels.wa ? 'WhatsApp' : '', b.channels && b.channels.mail ? 'e-posta' : ''].filter(Boolean).join(' + ')];
    }
    return null;
  }
  if (a === 'rsvps') {
    const t = await title(p1);
    if (p2 === 'bulk') return b.dryRun ? null : [j.count + ' başvuruyu ' + (DECISION[b.decision] || b.decision), t, j.guests + ' kişi'];
    const who = (j.rsvp && j.rsvp.name) || '';
    if (p3 === 'decision') return ['Başvuruyu ' + (DECISION[b.decision] || b.decision), who, t];
    if (p3 === 'details') return ['Misafir bilgilerini düzenledi', who, t];
    if (p3 === 'send-table') return ['Masa linkini gönderdi', who, t];
    if (p3 === 'send-guest-names') return ['Misafir isimlerini WhatsApp’tan sordu', who, t];
    if (p3 === 'guest-names') return ['Misafir isimlerini kaydetti', who, t];
    if (p3 === 'list-hidden') return [b.hidden ? 'Sayfadaki listeden gizledi' : 'Sayfadaki listede yeniden gösterdi', who, t];
    if (p3 === 'guests') return ['Misafir sayısını değiştirdi', who, t + (j.rsvp ? ' · +' + ((j.was || 1) - 1) + ' → +' + ((j.rsvp.guests || 1) - 1) + (j.notified ? ' · misafire bildirildi' : '') : '')];
    if (p3 === 'send-pass') return ['Giriş kartını e-postayla gönderdi', who, t];
    if (p3 === 'send-pass-wa') return ['Giriş kartını WhatsApp’tan gönderdi', who, t];
    return null;
  }
  if (a === 'checkin') return b.undo && j.rsvp ? ['Girişi geri aldı', j.rsvp.name, await title(j.rsvp.eventId)] : null; // each entry is kept on the guest's own record
  if (a === 'club') {
    const who = (j.member && j.member.name) || '';
    if (p1 === 'nights') return p3 === 'shots' ? [m === 'DELETE' ? 'Gece albümünden fotoğraf sildi' : b.hidden ? 'Gece albümünden fotoğraf gizledi' : 'Bildirilen fotoğrafı geri açtı', j.title || ''] : p3 === 'lost' ? ['Kayıp eşya kaydını güncelledi', j.title || '', { found: 'bulundu', none: 'bulunamadı' }[b.status] || ''] : ['Gece albümü ve set listesi ayarını kaydetti', j.title || ''];
    if (p1 === 'polls') return [m === 'DELETE' ? 'Oylamayı sildi' : m === 'POST' ? 'Oylama açtı' : b.on === false ? 'Oylamayı kapattı' : b.on === true && !b.q ? 'Oylamayı yeniden açtı' : 'Oylamayı düzenledi', j.name || ''];
    if (p1 === 'sets') return [m === 'DELETE' ? 'Set kaydını sildi' : m === 'POST' ? 'Set kaydı ekledi' : 'Set kaydını düzenledi', j.name || ''];
    if (p1 === 'news') return p3 === 'test' ? ['Bülten denemesi gönderdi', j.name || '', j.to || ''] : p3 === 'send' ? (j.sent || !b.more ? ['Bülteni üyelere gönderdi', j.name || '', j.sent ? j.sent + ' e-posta' : ''] : null) : ['Bülten taslağını kaydetti', j.name || ''];
    if (p1 === 'tables') return [m === 'DELETE' ? 'Üyelere açık masayı kaldırdı' : 'Üyelere masa açtı', j.name || ''];
    if (p1 === 'places') return [m === 'DELETE' ? 'Rehberden mekân sildi' : 'Rehberde mekân kaydetti', j.name || (j.place && j.place.name) || ''];
    if (p1 === 'desk') return p3 === 'message' ? ['Üyeye concierge mesajı yazdı', who] : p3 === 'done' ? ['Concierge konuşmasını cevap gerekmiyor diye kapattı', who] : p3 === 'person' ? ['Üyenin concierge’ini belirledi', who, b.person || ''] : ['Concierge isteğini güncelledi', who, { working: 'ilgileniliyor', options: 'seçenek gönderildi', confirmed: 'onaylandı', declined: 'yapılamadı' }[b.status] || ''];
    if (p1 === 'review') return [b.on ? 'Apple inceleme hesabını açtı' : 'Apple inceleme hesabını kapattı', ''];
    if (p1 === 'wallet') return [p2 === 'request' ? 'Wallet istek dosyasını indirdi' : 'Wallet sertifikasını yükledi', j.passType || ''];
    if (p1 === 'settings') return ['Kulüp ayarlarını kaydetti', '', j.settings.enabled ? 'açık' : 'kapalı'];
    if (p1 === 'invites') return m === 'DELETE' ? ['Kulüp davetini sildi', j.name || ''] : ['Kulübe davet linki oluşturdu', '', (j.added || 0) + ' kişi'];
    if (p1 === 'events') return ['Etkinliğin kulüp ayarını kaydetti', j.event.title, j.event.on ? 'açık · ' + j.event.quota + ' üye yeri' : 'kapalı'];
    if (p1 === 'members' && !p2) return ['Kulübe ücretsiz üye ekledi', who];
    return { decision: [b.decision === 'approved' ? 'Kulüp başvurusunu onayladı' : 'Kulüp başvurusunu reddetti', who], mail: ['Üye linkini gönderdi', who], pause: [b.on ? 'Üyeliği dondurdu' : 'Üyeliği yeniden açtı', who], details: ['Üyenin doğum tarihini düzeltti', who], gift: [b.end ? 'Ücretsiz üyeliği bitirdi' : 'Ücretsiz üyelik verdi', who], refund: ['Üyelik ödemesini iade etti', who, b.amount + ' ₺'] }[p3] || null;
  }
  if (a === 'contacts') {
    if (p1 === 'duplicates') return null;
    if (p1 === 'bird') return p2 === 'run' ? ['Bird kişi kontrolünü elle çalıştırdı', '', (j.total || 0) + ' kişi kontrol edildi · ' + (j.added || 0) + ' eklendi' + (j.failed ? ' · ' + j.failed + ' eklenemedi' : '')] : p2 === 'retry' ? ['Bird’e eklenemeyenleri yeniden denedi', '', (j.added || 0) + ' / ' + (j.tried || 0) + ' eklendi'] : p2 === 'dismiss' ? ['Bird ekleme uyarısını kapattı', ''] : null;
    if (p1 === 'retag') return b.dryRun ? null : ['Şehir ve cinsiyet etiketlerini alanlara taşıdı', '', (j.done || 0) + ' kişi' + (j.plan ? ' · ' + j.plan.city + ' şehir, ' + j.plan.gender + ' cinsiyet' : '')];
    if (p1 === 'merge') return ['Kopya kişileri birleştirdi', (j.names || []).slice(0, 3).join(', ') + ((j.groups || 0) > 3 ? ' ve ' + (j.groups - 3) + ' kişi daha' : ''), (j.removed || 0) + ' kopya kart silindi'];
    if (p1 === 'delete') return ['Kişileri CRM’den sildi', '', (j.deleted || 0) + ' kişi' + (j.kept ? ' · izin kaydı olan ' + j.kept + ' kişi tutuldu' : '')];
    if (p1 === 'import') return b.commit ? [b.audienceId ? 'Kitleye liste yükledi' : 'CSV’den kişi aktardı', b.audienceId ? ((await s.get('audiences/' + str(b.audienceId, 40))) || {}).name || '' : '', (b.audienceId ? (j.added || 0) + ' kişi kitleye, ' : '') + j.created + ' yeni, ' + j.updated + ' güncellendi'] : null;
    if (p2 === 'consent') return [b.state === 'yes' ? 'Pazarlama iznini kaydetti' : 'Pazarlama iznini geri çekti', (j.contact && j.contact.name) || '', (b.state === 'yes' ? (b.channels || []).map((x) => (x === 'email' ? 'e-posta' : 'WhatsApp')).join(' + ') + ' · ' : '') + str(b.note, 160)];
    if (p2 === 'erase') return ['KVKK: kişinin verilerini sildi', 'Kişi #' + (j.ref || ''), j.done ? j.done.rsvps + ' başvuru, ' + j.done.enquiries + ' talep, ' + j.done.whatsapp + ' WhatsApp yazışması · ' + j.kept.orders + ' sipariş yasal süre için tutuldu' : '']; // the line never names the person
    return [put ? 'Kişiyi düzenledi' : 'Kişi ekledi', (j.contact && j.contact.name) || ''];
  }
  if (a === 'audiences') return p1 === 'preview' ? null : [del ? 'Kitleyi sildi' : put ? 'Kitleyi düzenledi' : 'Kitle oluşturdu', (j.audience && j.audience.name) || ''];
  if (a === 'tasks') return [del ? 'Görevi sildi' : put ? (b.status === 'done' ? 'Görevi bitirdi' : 'Görevi düzenledi') : 'Görev ekledi', (j.task && j.task.title) || ''];
  if (a === 'enquiries' && p2 === 'confirm' && j.offered) return [j.enquiry.offer.suggested ? 'Başka masa önerdi' : 'Masayı onayladı, ödeme linki gönderdi', j.enquiry.name, [j.enquiry.eventTitle, j.enquiry.pickLabel, j.enquiry.offer.amount ? j.enquiry.offer.amount + ' ' + j.enquiry.offer.currency : ''].filter(Boolean).join(' · ')];
  if (a === 'enquiries' && p2 === 'confirm') return b.dryRun || !j.enquiry ? null : ['Masayı onayladı', j.enquiry.name, [j.enquiry.eventTitle, j.enquiry.table.party + ' kişi', [j.enquiry.table.mail.status === 'sent' ? 'e-posta' : '', j.enquiry.table.wa.status === 'sent' ? 'WhatsApp' : ''].filter(Boolean).join(' + ')].filter(Boolean).join(' · ')];
  if (a === 'enquiries' && p2 === 'split-extend') return !j.enquiry ? null : ['Masa ödemesinin süresini uzattı', j.enquiry.name, [j.enquiry.eventTitle, j.enquiry.pickLabel].filter(Boolean).join(' · ')];
  if (a === 'enquiries' && p2 === 'cancel') return !j.enquiry ? null : [j.enquiry.cancelled.was === 'confirmed' ? 'Masayı iptal etti' : 'Masa talebini iptal etti', j.enquiry.name, [j.enquiry.eventTitle, j.enquiry.pickLabel, j.enquiry.cancelled.money ? (j.enquiry.cancelled.money.back ? j.enquiry.cancelled.money.back + ' ' + j.enquiry.cancelled.money.currency + ' iade edildi' : j.enquiry.cancelled.money.paid + ' ' + j.enquiry.cancelled.money.currency + ' iade edilmedi') : ''].filter(Boolean).join(' · ')];
  if (a === 'enquiries' && p2 === 'restore') return !j.enquiry ? null : ['Masa iptalini geri aldı', j.enquiry.name, [j.enquiry.eventTitle, j.enquiry.pickLabel].filter(Boolean).join(' · ')];
  if (a === 'enquiries') return ['Talebi güncelledi', (j.enquiry && j.enquiry.name) || '', b.status ? 'durum: ' + b.status : ''];
  if (a === 'site') return [p2 === 'publish' ? 'Ana sayfayı yayınladı' : p2 === 'rollback' ? 'Ana sayfayı önceki sürüme döndürdü' : 'Ana sayfa taslağını düzenledi', ''];
  if (a === 'seo') return ['SEO varsayılanlarını düzenledi', ''];
  if (a === 'utm') return [del ? 'Kampanya linkini sildi' : 'Kampanya linki oluşturdu', (j.link && j.link.name) || ''];
  if (a === 'inbox') return p1 === 'connect' ? [del ? 'WhatsApp gelen mesaj bağlantısını kaldırdı' : 'WhatsApp gelen mesajlarını bağladı', ''] : p2 === 'reply' ? ['WhatsApp mesajını yanıtladı', (j.thread && (j.thread.name || j.thread.phone)) || ''] : p1 === 'import' && !b.pageToken && b.direction !== 'outgoing' ? ['Geçmiş WhatsApp mesajlarını yükledi', ''] : null;
  if (a === 'whatsapp') return [p1 === 'test' ? 'WhatsApp test mesajı gönderdi' : b.lines ? 'WhatsApp hat ayarlarını düzenledi' : 'WhatsApp şablonlarını düzenledi', ''];
  if (a === 'automation') return ['Otomasyonu elle çalıştırdı', ''];
  if (a === 'import-site-events') return ['Geçmiş etkinlikleri aktardı', '', j.created + ' etkinlik'];
  if (a === 'bookings') {
    const t = (j.booking && j.booking.artist) || '';
    if (!p1) return ['Booking oluşturdu', t];
    if (p2 === 'payments') { const pay = j.payment || {}; return [del ? 'Ödeme satırını sildi' : !p3 ? 'Ödeme satırı ekledi' : 'paid' in b ? (b.paid ? 'Ödemeyi ödendi işaretledi' : 'Ödeme işaretini geri aldı') : 'Ödeme satırını düzenledi', t, [pay.label, pay.amount != null ? pay.amount + ' ' + pay.currency : ''].filter(Boolean).join(' · ')]; }
    if (p2 === 'files') return [del ? 'Dosyayı sildi' : 'Dosya yükledi', t, (j.file && j.file.name) || ''];
    if (del) return ['Booking’i sildi', (j.deleted && j.deleted.artist) || ''];
    return [j.stageChanged ? 'Booking durumunu değiştirdi' : 'Booking’i düzenledi', t, j.stageChanged ? j.stageChanged : ''];
  }
  if (a === 'keys') {
    const k = j.key || j.deleted || {};
    if (!p1) return ['Erişim anahtarı oluşturdu', k.name || '', k.roleLabel || ''];
    if (del) return ['Erişim anahtarını sildi', k.name || ''];
    return ['active' in b ? (b.active ? 'Erişim anahtarını açtı' : 'Erişim anahtarını kapattı') : 'Erişim anahtarını düzenledi', k.name || '', k.roleLabel || ''];
  }
  if (a === 'team') {
    const t = (j.member && j.member.name) || '';
    if (!p1) return ['Ekibe üye ekledi', t, j.member ? ROLES[j.member.role].label + ' · ' + await scopeText(s, j.member.events) : ''];
    if (p2 === 'link') return ['Şifre belirleme linki oluşturdu', t];
    if (p2 === 'mfa-reset') return ['Doğrulayıcısını sıfırladı', t, 'Bir sonraki girişte yeni doğrulayıcı kuracak; açık oturumları kapandı.'];
    if (del) return ['Ekip üyesini sildi', (j.deleted && j.deleted.name) || ''];
    if ('events' in b && !('role' in b) && !('active' in b) && j.member) return ['Etkinlik erişimini değiştirdi', t, await scopeText(s, j.member.events)];
    return ['Ekip üyesini düzenledi', t, j.member ? ROLES[j.member.role].label + ('events' in b ? ' · ' + await scopeText(s, j.member.events) : '') + (j.member.active ? '' : ' · erişim kapalı') : ''];
  }
  if (a === 'table-guests') return j.removed ? ['Masadan misafir çıkardı', j.eventTitle || '', j.removed] : ['Masaların kişi limitini kaydetti', j.eventTitle || '', (j.seats || []).reduce((n, x) => n + x.max, 0) + ' kişi'];
  if (a === 'bottles') {
    const tb = j.table ? j.table.name + (j.table.label ? ' · ' + j.table.label : '') : '';
    if (p2 === 'send') return b.dryRun ? null : ['Şişe seçimi mesajı gönderdi', j.eventTitle || '', j.sent + ' masa' + (j.failed ? ' · ' + j.failed + ' gönderilemedi' : '')];
    if (p2 === 'preset') return ['Hazır şişe menüsünü yükledi', j.eventTitle || '', j.preset ? j.preset.name : ''];
    if (p2 === 'tables') return ['Masanın şişe minimumunu değiştirdi', j.eventTitle || '', tb + (j.min != null ? ' → ' + j.min : ' → alanın minimumu')];
    if (p2 === 'orders') return [del ? 'Masanın şişe seçimini sildi' : 'Masanın şişe seçimini yazdı', j.eventTitle || '', tb + (j.bottles ? ' · ' + j.bottles + ' şişe' : '')];
    return ['Şişe ön siparişi ayarlarını kaydetti', j.eventTitle || '', j.settings ? (j.settings.on ? 'Açık' : 'Kapalı') + ' · ' + j.settings.items.length + ' şişe · backstage ' + j.settings.min.backstage + ', normal ' + j.settings.min.standard : ''];
  }
  if (a === 'venue-links' && p1 === 'ask') return !j.enquiry ? null : ['Elle eklenen masayı talebe çevirdi', j.enquiry.name, [j.eventTitle, j.enquiry.pickLabel].filter(Boolean).join(' · ')];
  if (a === 'venue-links' && p1 === 'plan') return [j.did === 'add' ? 'Masaya oturttu' : j.did === 'clear' ? 'Masayı boşalttı' : 'Masadan kaldırdı', j.eventTitle || '', [j.who, j.tableLabel].filter(Boolean).join(' → ')];
  if (a === 'venue-links' && p1 === 'notes' && (j.added || j.removed || j.edited)) return [j.added ? 'Elle masa ekledi' : j.edited ? 'Elle eklenen masayı düzenledi' : 'Elle eklenen masayı sildi', j.eventTitle || '', j.table ? j.table.name + (j.table.label ? ' · ' + j.table.label : '') + (j.table.people ? ' · ' + j.table.people + ' kişi' : '') : ''];
  if (a === 'venue-links' && p1 === 'notes') return [b.note ? 'Mekân için masa notu yazdı' : 'Mekân için masa notunu sildi', j.eventTitle || '', j.table ? j.table.name + (j.table.label ? ' · ' + j.table.label : '') : ''];
  if (a === 'venue-links' && typeof b.invite === 'boolean' && !b.close) return [b.invite ? 'Mekânın davet linkini açtı' : 'Mekânın davet linkini kapattı', j.venue || ''];
  if (a === 'venue-links' && typeof b.scan === 'boolean' && !b.close) return [b.scan ? 'Mekân portalında QR okumayı açtı' : 'Mekân portalında QR okumayı kapattı', j.venue || ''];
  if (a === 'venue-links') return [b.close ? 'Mekân portalı linkini kapattı' : j.renewed ? 'Mekân portalı linkini yeniledi' : 'Mekân portalı linki oluşturdu', j.venue || ''];
  if (a === 'backups') {
    if (!p1) return ['Yedek aldı', '', (j.backup && j.backup.total) + ' kayıt'];
    if (p2 === 'restore') return b.step === 'begin' ? ['Yedekten geri yüklemeyi başlattı', p1] : b.step === 'finish' ? ['Yedekten geri yükleme tamamlandı', p1] : null;
    return null;
  }
  if (a === 'invoices') {
    const no = (j.invoice && (j.invoice.number || j.invoice.orderNo)) || '';
    if (p1 === 'settings') return ['Fatura ayarlarını düzenledi', '', b.mode != null ? 'yöntem: ' + ({ off: 'kapalı', manual: 'muhasebeci', parasut: 'Paraşüt' }[j.settings && j.settings.mode] || '') : ''];
    if (p1 === 'parasut') return p2 === 'connect' ? null : p2 === 'disconnect' ? ['Paraşüt bağlantısını kaldırdı', '', ''] : null;
    if (p1 === 'backfill') return ['Geçmiş siparişleri faturaya ekledi', '', j.added + ' fatura · ' + str(b.from, 10) + ' sonrası'];
    if (p1 === 'move') return ['Bekleyen faturaları taşıdı', '', j.moved + ' fatura'];
    if (p1 === 'run') return null;
    if (p2 === 'mark') return ['Faturayı kesildi olarak işaretledi', no, ''];
    if (p2 === 'retry') return ['Faturayı yeniden sıraya aldı', no, ''];
    if (p2 === 'returned') return ['İadenin belgelendiğini işaretledi', no, ''];
    if (p2 === 'reissue') return ['Faturayı iptal edip yeniden kesime aldı', no, ''];
    if (p2 === 'send') return ['Faturayı alıcıya gönderdi', no, ''];
    return null;
  }
  if (a === 'tickets') {
    const t = j.eventTitle || await title(p1);
    if (p1 === 'webhooks') return p3 === 'test' ? null : [del ? 'Webhook sildi' : put ? 'Webhook ayarını değiştirdi' : 'Webhook ekledi', '', (j.hook && j.hook.url) || ''];
    if (p2 === 'message') return b.dryRun || parseInt(b.from, 10) > 0 ? null : ['Bilet sahiplerine mesaj gönderdi', t, str(b.subject, 100) + ' · ' + j.total + ' kişi'];
    if (p2 === 'map') return ['Masa planını kaydetti', t, (j.map ? j.map.tables.length : 0) + ' masa'];
    if (p1 === 'settings' && p2 === 'iyzico-check') return null; // only looks, changes nothing
    if (p1 === 'settings') return ['Bilet satış ayarlarını düzenledi', '', b.provider != null ? 'sağlayıcı: ' + (b.provider || 'yok') : ''];
    if (p2 === 'shop') return ['enabled' in b ? (b.enabled ? 'Bilet satışını açtı' : 'Bilet satışını kapattı') : 'request' in b ? (b.request ? 'Talep ile satışı açtı' : 'Talep ile satışı kapattı') : 'Bilet satış ayarını düzenledi', t];
    if (p2 === 'requests') { // tickets sold on request: confirmed, private link made by hand, sent again, declined, reopened
      const q = j.request || {}, sent = q.grant ? [q.grant.wa && q.grant.wa.status === 'sent' ? 'WhatsApp' : '', q.grant.mail && q.grant.mail.status === 'sent' ? 'e-posta' : ''].filter(Boolean).join(' + ') : '';
      const what = !p3 ? 'Özel bilet linki oluşturdu' : parts[4] === 'approve' ? 'Bilet talebini onayladı' : parts[4] === 'resend' ? 'Özel bilet linkini yeniden gönderdi' : parts[4] === 'decline' ? (q.grant ? 'Özel bilet linkini iptal etti' : 'Bilet talebini reddetti') : parts[4] === 'reopen' ? 'Bilet talebini geri aldı' : '';
      return what ? [what, q.name || '', [t, q.grant && parts[4] !== 'decline' ? q.grant.qty + ' bilet' : '', sent].filter(Boolean).join(' · ')] : null;
    }
    if (p2 === 'types') return [del ? 'Bilet türünü sildi' : put ? 'Bilet türünü düzenledi' : 'Bilet türü ekledi', t, j.type ? j.type.name + ' · ' + j.type.price + (j.type.stock ? ' · stok ' + j.type.stock : '') : ''];
    if (p2 === 'earn') return p3 === 'payouts' ? [del ? 'Getir & kazan ödemesini sildi' : 'Getir & kazan ödemesi girdi', t, j.payout ? j.payout.name + ' · ' + j.payout.amount + ' ' + j.payout.currency : ''] : ['Getir & kazan ayarını düzenledi', t, j.settings ? (j.settings.guest.on ? 'misafir kazancı açık' : 'misafir kazancı kapalı') + ' · hak ediş ' + (j.settings.basis === 'checkin' ? 'girişte' : 'satışta') : ''];
    if (p2 === 'promoters') return [del ? 'Promoteri sildi' : put ? 'Promoteri düzenledi' : 'Promoter ekledi', t, j.promoter ? j.promoter.name + ' · ' + j.promoter.code : ''];
    if (p2 === 'codes') return [del ? 'Kodu sildi' : put ? 'Kodu düzenledi' : 'Kod oluşturdu', t, j.code ? j.code.code : ''];
    if (p2 === 'orders') {
      const o = j.order || {}, who = (o.buyer && o.buyer.name) || '';
      if (!p3) return [o.channel === 'boxoffice' ? 'Kapıda bilet sattı' : 'Davetiye bileti verdi', who, t + ' · ' + (o.items || []).map((i) => i.qty + '× ' + i.name).join(', ') + (o.total ? ' · ' + o.total + ' ' + o.currency : '')];
      if (parts[4] === 'refund') return ['Bilet iadesi yaptı', who, t + ' · ' + o.no + ' · ' + j.refund.tickets + ' bilet · ' + j.refund.amount + ' ' + j.refund.currency];
      if (parts[4] === 'resend') return ['Biletleri yeniden gönderdi', who, t + ' · ' + o.no];
      if (parts[4] === 'collect') return ['Kalan tutarı kapıda tahsil etti', who, t + ' · ' + o.no + ' · ' + o.collected.amount + ' ' + o.currency];
    }
    return null;
  }
  if (a === 'books') return p1 === 'pull' ? null : [p1 === 'settings' ? 'Muhasebe ayarlarını düzenledi' : p1 === 'paid' ? (j.undone ? 'Vergi ödemesi işaretini kaldırdı' : 'Vergi ödemesi işaretledi') : j.removed ? 'Muhasebe kaydını sildi' : j.approved != null ? 'Gelen faturaları onayladı' : 'Muhasebe kaydı girdi', '', '']; // no figures: managers read this log too
  if (a === 'pnl') return [j.removed ? 'Kâr/zarar satırını sildi' : j.line ? 'Kâr/zarar satırı kaydetti' : 'Kâr/zarar ayarını düzenledi', j.eventTitle || await title(p1), j.line ? j.line.label + ' · ' + j.line.amount + ' ' + j.line.currency : j.removed ? j.removed.label : ''];
  if (a === 'pastsales') {
    const ln = (l) => l.name + ' · ' + l.qty + ' × ' + l.price + ' ' + ((j.sales && j.sales.currency) || '');
    if (j.removedAll != null) return ['Geçmiş satış kaydını sildi', j.eventTitle || await title(p1), j.removedAll + ' satır'];
    if (j.removed) return ['Geçmiş satış satırını sildi', j.eventTitle || await title(p1), ln(j.removed)];
    if (j.added) return ['Geçmiş satış ekledi', j.eventTitle || await title(p1), j.added.length === 1 ? ln(j.added[0]) : j.added.length + ' satır · ' + j.added.reduce((n, l) => n + l.qty, 0) + ' bilet'];
    if (j.line) return ['Geçmiş satış satırını düzenledi', j.eventTitle || await title(p1), ln(j.line)];
    return ['Geçmiş satış bilgisini düzenledi', j.eventTitle || await title(p1), j.sales ? [j.sales.source, j.sales.currency, j.sales.fee != null ? 'kesinti ' + j.sales.fee : ''].filter(Boolean).join(' · ') : ''];
  }
  if (a === 'me' && p1 === 'passkey') return p2 === 'options' ? null : del ? ['Parmak iziyle girişten bir cihazı kaldırdı', j.name || ''] : ['Parmak iziyle giriş için cihaz ekledi', (j.passkey && j.passkey.name) || ''];
  if (a === 'me') return p1 === 'recovery' ? ['Kurtarma kodlarını yeniledi', ''] : p1 === 'authenticator' && p2 === 'confirm' ? ['Doğrulayıcıyı yeni telefona taşıdı', ''] : p1 === 'signout-others' ? ['Diğer cihazlardaki oturumları kapattı', ''] : null;
  if (a === 'images') return null;
  return [m + ' ' + parts.join('/'), ''];
}
export async function auditRoute(url, s) {
  const limit = 80, before = str(url.searchParams.get('before'), 80), uid = str(url.searchParams.get('uid'), 40);
  let keys = (await s.list('audit/')).sort().reverse();
  if (before) keys = keys.filter((k) => k < before);
  const out = []; let last = '';
  for (const k of keys) { // newest first; with a person filter this walks further back until a page is full
    const r = await s.get(k); last = k;
    if (r && (!uid || r.uid === uid)) out.push(r);
    if (out.length >= limit) break;
  }
  return json({ entries: out, next: out.length >= limit && last !== keys[keys.length - 1] ? last : null });
}

/* ---------- members ---------- */
const view = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, events: scopeOf(u), active: !!u.active, hasPassword: !!u.pass, createdAt: u.createdAt, lastLoginAt: u.lastLoginAt || '', linkExpiresAt: u.setup && Date.parse(u.setup.expiresAt) > Date.now() ? u.setup.expiresAt : '' });
// The events a member can be given, for the picker on the team screen: newest first, archived ones marked.
async function eventChoices() {
  return (await all('events/')).map((e) => ({ id: e.id, title: e.title, date: e.date || '', endDate: e.endDate || '', venue: (e.live || e).venue || e.venue || '', status: e.status, visibility: e.visibility || 'public' }))
    .sort((a, b) => (b.date || '9').localeCompare(a.date || '9') || a.title.localeCompare(b.title, 'tr'));
}
async function newLink(s, u) { // one link at a time: the previous one stops working
  if (u.setup && u.setup.token) await s.del('setup/' + u.setup.token);
  u.setup = { token: token(24), expiresAt: new Date(Date.now() + SETUP_HOURS * 3600 * 1000).toISOString() };
  await s.set('setup/' + u.setup.token, { uid: u.id });
  return '/hq?kur=' + u.setup.token;
}
export async function teamRoute(req, parts, s) {
  const m = req.method;
  if (!parts[1] && m === 'GET') {
    const us = []; for (const k of await s.list('users/')) { const u = await s.get(k); if (u) us.push({ ...view(u), mfa: mfaView(await mfaOf(s, u.id)) }); }
    return json({ owner: { ...ownerUser(), roleLabel: ROLES.owner.label, mfa: mfaView(await mfaOf(s, 'owner')) }, members: us.sort((a, b) => a.name.localeCompare(b.name, 'tr')), roles: MEMBER_ROLES.map((k) => ({ key: k, ...ROLES[k] })), linkHours: SETUP_HOURS, eventChoices: await eventChoices() });
  }
  if (!parts[1] && m === 'POST') {
    const b = await body(req), u = { id: id(), name: str(b.name, 80), email: normEmail(b.email), role: MEMBER_ROLES.includes(b.role) ? b.role : '', events: null, active: true, pass: null, sv: 0, createdAt: now(), updatedAt: now() };
    if (!u.name || !emailOk(u.email)) return fail(400, 'Ad ve geçerli bir e-posta gerekli.');
    if (!u.role) return fail(400, 'Bir rol seçin.');
    const sc = await scopeInput(s, b.events); if (sc.error) return fail(400, sc.error); u.events = sc.events;
    if (u.email === ownerUser().email) return fail(409, 'Bu e-posta HQ sahibine ait.');
    if (!(await s.create('userEmail/' + hash(u.email), { id: u.id }))) return fail(409, 'Bu e-postayla bir ekip üyesi zaten var.');
    const link = await newLink(s, u); await s.set('users/' + u.id, u);
    return json({ member: view(u), setupUrl: link }, 201);
  }
  const u = await s.get('users/' + parts[1]); if (!u) return fail(404, 'Ekip üyesi bulunamadı.');
  // A member who lost their phone: the authenticator is removed and every session of theirs ends; at their next sign-in
  // they set up a new one. Their password stays as it is.
  if (parts[2] === 'mfa-reset' && m === 'POST') {
    await mfaRemove(s, u.id); u.sv = (u.sv || 0) + 1; u.updatedAt = now(); await s.set('users/' + u.id, u);
    return json({ member: { ...view(u), mfa: mfaView(null) } });
  }
  if (parts[2] === 'link' && m === 'POST') { // also the way to reset a forgotten password: every open session of theirs ends
    u.sv = (u.sv || 0) + 1; u.pass = null; u.updatedAt = now();
    const link = await newLink(s, u); await s.set('users/' + u.id, u);
    return json({ member: view(u), setupUrl: link });
  }
  if (!parts[2] && m === 'PUT') {
    const b = await body(req);
    if ('name' in b) { u.name = str(b.name, 80); if (!u.name) return fail(400, 'Ad boş olamaz.'); }
    if ('role' in b) { if (!MEMBER_ROLES.includes(b.role)) return fail(400, 'Geçersiz rol.'); u.role = b.role; }
    if ('events' in b) { const sc = await scopeInput(s, b.events); if (sc.error) return fail(400, sc.error); u.events = sc.events; } // applies from their next request
    if ('active' in b) { u.active = !!b.active; if (!u.active) u.sv = (u.sv || 0) + 1; }
    u.updatedAt = now(); await s.set('users/' + u.id, u);
    return json({ member: view(u) });
  }
  if (!parts[2] && m === 'DELETE') {
    if (u.setup && u.setup.token) await s.del('setup/' + u.setup.token);
    await s.del('userEmail/' + hash(u.email)); await s.del('users/' + u.id); await mfaRemove(s, u.id);
    for (const k of await s.list('push/' + u.id + '/')) await s.del(k); await s.del('pushPrefs/' + u.id); // their phones stop hearing from HQ (push.mjs)
    return json({ ok: true, deleted: { name: u.name } });
  }
  return fail(404, 'Bulunamadı.');
}

// The one-time link: shows whose account it is, then stores the password that person chose. Signing in still takes the
// authenticator step (set up here the first time), exactly as at the sign-in page.
export async function setupRoute(req, url, s) {
  const b = req.method === 'POST' ? await body(req) : {}, t = str(req.method === 'POST' ? b.t : url.searchParams.get('t'), 60);
  const ref = t && await s.get('setup/' + t), u = ref && await s.get('users/' + ref.uid);
  if (!u || !u.active || !u.setup || u.setup.token !== t || Date.parse(u.setup.expiresAt) < Date.now()) return fail(404, 'Bu link geçerli değil ya da süresi dolmuş. Yeni bir link isteyin.');
  if (req.method === 'GET') return json({ name: u.name, email: u.email, role: ROLES[u.role].label, minLength: MIN_PASSWORD });
  if (req.method !== 'POST') return fail(405, 'Desteklenmiyor.');
  const pw = String(b.password || '');
  if (pw.length < MIN_PASSWORD) return fail(400, 'Şifre en az ' + MIN_PASSWORD + ' karakter olmalı.');
  if (pw.length > 200) return fail(400, 'Şifre çok uzun.');
  await s.del('setup/' + t);
  u.pass = hashPassword(pw); u.setup = null; u.sv = (u.sv || 0) + 1; u.updatedAt = now();
  await s.set('users/' + u.id, u);
  await logAudit(s, { id: u.id, name: u.name, email: u.email, role: u.role }, 'Şifresini belirledi', '');
  return json(await secondStep(s, u));
}

// The signed-in person's own account: password (members), two-step sign-in, and signing out other devices.
export async function meRoute(req, parts, s, me) {
  const m = req.method, [, p1, p2] = parts;
  // two-step sign-in: state, new recovery codes, moving to a new phone
  if (p1 === 'security' && m === 'GET') {
    const v = mfaView(await mfaOf(s, me.id));
    return json({ mfa: v, passkeys: await passkeysOf(s, me.id), owner: me.id === 'owner', resetVar: me.id === 'owner' ? 'HQ_2FA_RESET' : '' });
  }
  // sign-in with a fingerprint (passkey): adding a device asks for a current authenticator code, removing one does not
  if (p1 === 'passkey' && p2 === 'options' && m === 'POST') {
    const c = await confirmCode(s, me.id, (await body(req)).code); if (c.error) return fail(400, c.error);
    const r = await registerOptions(s, req, me); return r.error ? fail(400, r.error) : json(r);
  }
  if (p1 === 'passkey' && !p2 && m === 'POST') { const r = await registerFinish(s, req, me, await body(req)); return r.error ? fail(400, r.error) : json(r, 201); }
  if (p1 === 'passkey' && p2 && m === 'DELETE') { const r = await passkeyRemove(s, me.id, str(p2, 20)); return r.error ? fail(404, r.error) : json(r); }
  if (p1 === 'recovery' && m === 'POST') { const r = await renewRecovery(s, me.id, (await body(req)).code); return r.error ? fail(400, r.error) : json(r); }
  if (p1 === 'authenticator' && !p2 && m === 'POST') { const r = await startMove(s, me, (await body(req)).code); return r.error ? fail(400, r.error) : json(r); }
  if (p1 === 'authenticator' && p2 === 'confirm' && m === 'POST') { const b = await body(req), r = await finishMove(s, me, b.ticket, b.code); return r.error ? fail(r.restart ? 409 : 400, r.error, { restart: !!r.restart }) : json(r); }
  // every other device signs out; this one gets a fresh session
  if (p1 === 'signout-others' && m === 'POST') {
    if (me.id === 'owner') { const oa = (await s.get('config/ownerAuth')) || {}; oa.sv = (oa.sv || 0) + 1; await s.set('config/ownerAuth', oa); return json({ ok: true }, 200, { 'set-cookie': sessionCookie(req, { id: 'owner', sv: oa.sv }) }); }
    const u = await s.get('users/' + me.id); if (!u) return fail(404, 'Bulunamadı.');
    u.sv = (u.sv || 0) + 1; u.updatedAt = now(); await s.set('users/' + u.id, u);
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie(req, u) });
  }
  // a member changes their own password; other devices are signed out, this one stays in
  if (p1 !== 'password' || m !== 'POST') return fail(404, 'Bulunamadı.');
  if (me.id === 'owner') return fail(400, 'Sahip şifresi Netlify’daki HQ_ADMIN_PASSWORD değişkeninden değiştirilir.');
  const { verifyPassword } = await import('./auth.mjs');
  const b = await body(req), u = await s.get('users/' + me.id), pw = String(b.next || '');
  if (!u || !verifyPassword(b.current, u.pass)) return fail(400, 'Mevcut şifre hatalı.');
  if (pw.length < MIN_PASSWORD || pw.length > 200) return fail(400, 'Yeni şifre en az ' + MIN_PASSWORD + ' karakter olmalı.');
  u.pass = hashPassword(pw); u.sv = (u.sv || 0) + 1; u.updatedAt = now(); await s.set('users/' + u.id, u);
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie(req, u) });
}
