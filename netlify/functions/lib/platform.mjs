// The platform side of HQ: the list of venue workspaces, their onboarding, and what the platform owner may do with them.
// The platform owner is More Life's owner (HQ_ADMIN_EMAIL). He creates a workspace, sends the venue its onboarding link,
// switches modules on and off, suspends a workspace, looks into it read-only and can take a full export of its records.
// Every look and every export is written into the venue's own record of actions, where its owner can read it.
import crypto from 'node:crypto';
import { platformStore, storeFor, storeName, inTenant, scope, tenantRec, isLive, pool } from './store.mjs';
import { hashPassword, sessionCookie, token, id, hash, signValue, sameValue } from './auth.mjs';
import { logAudit, platformOwner } from './team.mjs';
import { migrate } from './migrations.mjs';
import { json, fail, now, str, emailOk, normEmail, body, slugify, esc, istToday } from './util.mjs';
import { MODULES, DEFAULT_MODULES, PRODUCT, cleanName, cleanHost, baseDomain, hostOk, forgetTenants, tenantById, integrationsView, saveSecrets, loadSecrets, cookieMode, cookieOf, primaryUrl, brand, moduleOn, conf } from './tenant.mjs';
import { waChannels, waStatus } from './whatsapp.mjs';
import { twofaRoute } from './twofa.mjs';
import { backupStore } from './store.mjs';
import { newBilling, startTrial, billingAdminView, billingAdminPatch, mrr } from './billing.mjs';
import { emailStatus, sendTest, sendReport } from './email.mjs';

const T = 'tenants/', ONBOARD_DAYS = 14, MIN_PASSWORD = 10, OBS_TTL = 2 * 3600;
const STATUS = { invited: 'Davet edildi', onboarding: 'Kurulumda', active: 'Aktif', suspended: 'Askıda' };
const STEPS = ['account', 'venue', 'connect', 'team', 'event'];
// The venue's own website is a paid extra: the venue asks for it from HQ, the platform owner takes the payment and opens it.
export const SITE_PRICE = () => Math.max(0, parseFloat(process.env.SITE_PRICE || '500') || 0);
const SITE_CURRENCY = () => (['USD', 'EUR', 'TRY'].includes(process.env.SITE_CURRENCY) ? process.env.SITE_CURRENCY : 'USD');
const siteOffer = (rec) => ({ on: !!(rec.modules && rec.modules.site), price: rec.siteRequest && rec.siteRequest.price != null ? rec.siteRequest.price : SITE_PRICE(), currency: (rec.siteRequest && rec.siteRequest.currency) || SITE_CURRENCY(), request: rec.siteRequest ? { status: rec.siteRequest.status, at: rec.siteRequest.at, by: rec.siteRequest.by, note: rec.siteRequest.note || '', doneAt: rec.siteRequest.doneAt || '' } : null });

const modulesIn = (m, base) => Object.fromEntries(Object.keys(MODULES).map((k) => [k, MODULES[k].core ? true : m && k in m ? !!m[k] : !!(base || DEFAULT_MODULES)[k]]));
const moduleList = (rec) => Object.entries(MODULES).map(([key, m]) => ({ key, label: m.label, text: m.text, core: !!m.core, on: !!(m.core || (rec.modules && rec.modules[key])) }));
export async function saveTenant(rec) { rec.updatedAt = now(); await (await platformStore()).set(T + rec.id, rec); forgetTenants(); if (scope().rec && scope().rec.id === rec.id) scope().rec = rec; return rec; }
const inWorkspace = (rec, fn) => inTenant(rec.id, rec, async () => { const s = await storeFor(rec.id); await migrate(s, storeName(rec.id)); await loadSecrets(s); return fn(s); });
const onboardUrl = (rec, origin) => (rec.onboarding && rec.onboarding.token ? primaryUrl(rec, origin) + '/start?k=' + rec.onboarding.token : '');

/* ---------- what is still to do in a workspace ---------- */
export async function checklist(s, rec) {
  const [events, users, contacts] = await Promise.all([s.list('events/'), s.list('users/'), s.list('contacts/')]);
  let published = false;
  for (const k of events.slice(0, 40)) { const e = await s.get(k); if (e && e.status === 'published') { published = true; break; } }
  const iv = integrationsView(), b = rec.brand || {}, items = [
    { key: 'account', label: 'Sahip hesabı', done: !!(rec.owner && rec.owner.uid), go: '' },
    { key: 'brand', label: 'Logo ve renk', done: !!(b.logoId || b.accent), go: 'start:venue', hint: 'Misafir sayfaları ve e-postalar sizin kimliğinizle görünür.' },
    { key: 'event', label: 'İlk etkinlik', done: events.length > 0, go: 'view=etkinlikler', hint: 'Etkinliği oluşturun; davet linki ve kapı linki hazır gelir.' },
    { key: 'publish', label: 'Etkinliği yayınla', done: published, go: 'view=etkinlikler', hint: 'Yayınlayınca davet sayfası açılır.' },
    { key: 'team', label: 'Ekibi ekle', done: users.length > 1, go: 'view=ekip', hint: 'Kapı görevlisi, RSVP onayı, yönetici: herkes kendi şifresiyle girer.' }
  ];
  if (moduleOn('crm')) items.push({ key: 'contacts', label: 'Misafir listesini içe aktar', done: contacts.length > 0, go: 'view=crm', hint: 'Elinizdeki listeyi CSV olarak yükleyin.' });
  if (moduleOn('whatsapp')) items.push({ key: 'whatsapp', label: 'WhatsApp hattını bağla', done: iv.whatsapp.connected, go: 'start:connect', hint: 'Davetler ve giriş kartları kendi hattınızdan gider.' });
  if (moduleOn('tickets')) items.push({ key: 'iyzico', label: 'Ödeme hesabını bağla', done: iv.iyzico.connected, go: 'start:connect', hint: 'Bilet ve masa satışının parası doğrudan size yatar.' });
  return { items, done: items.filter((i) => i.done).length, total: items.length };
}

/* ---------- onboarding: the venue's first visit ---------- */
// The key in the link finds the workspace. Until the owner has chosen a password the key is the credential;
// after that the wizard works with the owner's own session.
export async function tenantOfOnboardKey(k) {
  const ps = await platformStore(), ref = /^[\w-]{20,60}$/.test(k || '') ? await ps.get('tonb/' + k) : null, rec = ref && await ps.get(T + ref.id);
  return rec && rec.onboarding && rec.onboarding.token === k ? rec : null;
}
export async function onboardRoute(req, url, s) {
  const rec = tenantRec(), m = req.method, b = m === 'POST' ? await body(req) : {}, k = str(m === 'POST' ? b.k : url.searchParams.get('k'), 60);
  if (!rec || !rec.onboarding || rec.onboarding.token !== k) return fail(404, 'Bu kurulum linki geçerli değil. Yeni bir link isteyin.');
  if (rec.status === 'suspended') return fail(403, 'Bu hesap şu an kapalı.');
  const hasAccount = !!(rec.owner && rec.owner.uid);
  if (!hasAccount && Date.parse(rec.onboarding.expiresAt) < Date.now()) return fail(410, 'Bu kurulum linkinin süresi doldu. Yeni bir link isteyin.');
  const terms = await termsOf();
  if (m === 'GET') return json({ venue: rec.name, ownerName: rec.owner.name, email: rec.owner.email, product: PRODUCT(), hasAccount, minLength: MIN_PASSWORD, modules: moduleList(rec).filter((x) => x.on), terms: terms.publishedAt ? { version: terms.version } : null });
  if (m !== 'POST') return fail(405, 'Desteklenmiyor.');
  if (hasAccount) return fail(409, 'Hesap zaten kurulmuş. E-posta ve şifrenizle giriş yapın.', { login: true });
  const pw = String(b.password || '');
  if (pw.length < MIN_PASSWORD) return fail(400, 'Şifre en az ' + MIN_PASSWORD + ' karakter olmalı.');
  if (pw.length > 200) return fail(400, 'Şifre çok uzun.');
  if (terms.publishedAt && b.accept !== true) return fail(400, 'Devam etmek için kullanım koşullarını kabul edin.');
  if (terms.publishedAt) rec.terms = { version: terms.version, at: now(), by: rec.owner.email };
  const u = { id: id(), name: str(b.name, 80) || rec.owner.name, email: rec.owner.email, role: 'owner', active: true, pass: hashPassword(pw), sv: 1, createdAt: now(), updatedAt: now(), lastLoginAt: now() };
  if (!(await s.create('userEmail/' + hash(u.email), { id: u.id }))) return fail(409, 'Hesap zaten kurulmuş. E-posta ve şifrenizle giriş yapın.', { login: true });
  await s.set('users/' + u.id, u);
  rec.owner = { ...rec.owner, name: u.name, uid: u.id }; rec.status = 'onboarding'; startTrial(rec);
  rec.onboarding = { ...rec.onboarding, startedAt: now(), steps: { ...(rec.onboarding.steps || {}), account: { state: 'done', at: now() } } };
  await saveTenant(rec);
  await logAudit(s, { id: u.id, name: u.name, email: u.email, role: 'owner' }, 'Hesabını kurdu', rec.name);
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie(req, u) });
}

/* ---------- /api/hq/workspace: the venue's own name, look, accounts and setup progress ---------- */
export async function workspaceRoute(req, parts, s, me) {
  const rec = tenantRec(), m = req.method;
  if (!rec) return m === 'GET' ? json({ isTenant: false }) : fail(404, 'Bulunamadı.');
  const owner = me.role === 'owner';
  const view = async () => ({ isTenant: true, product: PRODUCT(), canEdit: owner, workspace: { name: rec.name, slug: rec.slug, host: (rec.hosts && rec.hosts[0]) || '', city: (rec.brand && rec.brand.city) || '', capacity: (rec.brand && rec.brand.capacity) || 0, accent: (rec.brand && rec.brand.accent) || '', logoId: (rec.brand && rec.brand.logoId) || '', logo: brand().logo, notifyEmail: rec.notifyEmail || '', senderName: rec.senderName || '' },
    owner: { name: rec.owner.name, email: rec.owner.email }, siteOffer: siteOffer(rec), modules: moduleList(rec), integrations: integrationsView(), email: emailStatus().connected,
    onboarding: { steps: (rec.onboarding && rec.onboarding.steps) || {}, doneAt: (rec.onboarding && rec.onboarding.doneAt) || '' }, checklist: await checklist(s, rec) });
  if (!parts[1] && m === 'GET') return json(await view());
  if (!owner) return fail(403, 'Bu ayarları yalnızca hesap sahibi değiştirebilir.');
  const b = await body(req);
  if (!parts[1] && m === 'PUT') {
    const br = { ...(rec.brand || {}) };
    if ('name' in b) { const n = cleanName(b.name); if (n.length < 2) return fail(400, 'Mekân adı en az 2 karakter olmalı.'); rec.name = n; }
    if ('city' in b) br.city = str(b.city, 60);
    if ('capacity' in b) br.capacity = Math.max(0, Math.min(100000, parseInt(b.capacity, 10) || 0));
    if ('accent' in b) { if (b.accent && !/^#[0-9a-f]{6}$/i.test(b.accent)) return fail(400, 'Renk #RRGGBB biçiminde olmalı.'); br.accent = str(b.accent, 7).toLowerCase(); }
    if ('logoId' in b) { const lid = str(b.logoId, 40); if (lid && !(await s.getBin('images/' + lid))) return fail(400, 'Logo bulunamadı; yeniden yükleyin.'); br.logoId = lid; }
    if ('notifyEmail' in b) { const e = normEmail(b.notifyEmail); if (e && !emailOk(e)) return fail(400, 'Geçerli bir e-posta yazın.'); rec.notifyEmail = e; }
    if ('senderName' in b) rec.senderName = cleanName(b.senderName);
    rec.brand = br; await saveTenant(rec);
    return json(await view());
  }
  if (parts[1] === 'integrations' && m === 'PUT') {
    const p = {}, w = b.whatsapp, z = b.iyzico, e = b.email;
    if (w) { if (w.clear) Object.assign(p, { BIRD_ACCESS_KEY: '', BIRD_WORKSPACE_ID: '', BIRD_CHANNEL_ID: '' }); else { if (w.accessKey) p.BIRD_ACCESS_KEY = w.accessKey; if ('workspaceId' in w) p.BIRD_WORKSPACE_ID = w.workspaceId; if ('channelId' in w) p.BIRD_CHANNEL_ID = w.channelId; } }
    if (z) { if (z.clear) Object.assign(p, { IYZICO_API_KEY: '', IYZICO_SECRET_KEY: '', IYZICO_BASE_URL: '' }); else { if (z.apiKey) p.IYZICO_API_KEY = z.apiKey; if (z.secretKey) p.IYZICO_SECRET_KEY = z.secretKey; if ('live' in z) p.IYZICO_BASE_URL = z.live ? 'https://api.iyzipay.com' : 'https://sandbox-api.iyzipay.com'; } }
    if (e) { if (e.clear) Object.assign(p, { RESEND_API_KEY: '', EMAIL_FROM: '' }); else { if (e.apiKey) p.RESEND_API_KEY = e.apiKey; if ('from' in e) { const f = normEmail(e.from); if (f && !emailOk(f)) return fail(400, 'Gönderen adresi geçerli bir e-posta olmalı.'); p.EMAIL_FROM = f; } } }
    if ('ga4' in b) { if (b.ga4 && !/^G-[A-Z0-9]{4,}$/.test(b.ga4)) return fail(400, 'GA4 kimliği G-XXXXXXX biçiminde olmalı.'); p.GA4_MEASUREMENT_ID = b.ga4; }
    await saveSecrets(s, p);
    return json(await view());
  }
  if (parts[1] === 'integrations' && parts[2] === 'test' && m === 'POST') {
    if (b.which === 'whatsapp') {
      if (!waStatus().connected) return fail(400, 'Önce erişim anahtarını ve workspace kimliğini kaydedin.');
      try { const ch = await waChannels(); return json({ ok: true, text: ch.length ? ch.length + ' WhatsApp kanalı bulundu: ' + ch.map((c) => c.name || c.identifier).join(', ') : 'Bağlantı kuruldu ama bu hesapta WhatsApp kanalı yok.', channels: ch }); }
      catch (err) { return fail(502, 'Bird yanıt vermedi: ' + String(err.message || err).slice(0, 160)); }
    }
    if (b.which === 'email') {
      if (!emailStatus().connected) return fail(400, 'E-posta gönderimi henüz hazır değil.');
      const r = await sendTest(me.email); return r.status === 'sent' ? json({ ok: true, text: me.email + ' adresine deneme e-postası gönderildi.' }) : fail(502, 'Gönderilemedi: ' + (r.error || ''));
    }
    return fail(400, 'Bilinmeyen bağlantı.');
  }
  if (parts[1] === 'site-request' && m === 'POST') {
    if (rec.modules && rec.modules.site) return fail(409, 'Web siteniz zaten açık.');
    if (rec.siteRequest && rec.siteRequest.status === 'requested') return fail(409, 'Talebiniz alındı; sizinle iletişime geçilecek.');
    rec.siteRequest = { status: 'requested', at: now(), by: me.name, email: me.email, note: str(b.note, 500), price: SITE_PRICE(), currency: SITE_CURRENCY() };
    await saveTenant(rec);
    const to = process.env.HQ_NOTIFY_EMAIL || process.env.HQ_ADMIN_EMAIL;
    if (to) { try { await sendReport(to, 'Web sitesi talebi — ' + rec.name, '<h1 style="margin:0 0 12px;font-size:24px;font-weight:500">' + esc(rec.name) + ' web sitesi istiyor</h1><p style="margin:0 0 8px">' + esc(me.name) + ' · ' + esc(me.email) + '</p><p style="margin:0 0 8px">Ücret: ' + rec.siteRequest.price + ' ' + rec.siteRequest.currency + ' (tek sefer)</p>' + (rec.siteRequest.note ? '<p style="margin:0 0 8px;color:#C9C0B5">' + esc(rec.siteRequest.note) + '</p>' : '') + '<p style="margin:14px 0 0;color:#8F867D">Ödemeyi aldıktan sonra platform ekranında mekânı açıp “Ödeme alındı · siteyi aç”a basın.</p>', rec.name + ' web sitesi istiyor: ' + rec.siteRequest.price + ' ' + rec.siteRequest.currency); } catch (err) { console.error('site request mail', err); } }
    return json(await view());
  }
  if (parts[1] === 'onboarding' && m === 'POST') {
    const step = str(b.step, 20), ob = { steps: {}, ...(rec.onboarding || {}) };
    if (step === 'finish') { ob.doneAt = ob.doneAt || now(); if (rec.status !== 'suspended') rec.status = 'active'; }
    else if (STEPS.includes(step)) ob.steps = { ...ob.steps, [step]: { state: b.state === 'skipped' ? 'skipped' : 'done', at: now() } };
    else return fail(400, 'Bilinmeyen adım.');
    rec.onboarding = ob; await saveTenant(rec);
    return json(await view());
  }
  return fail(404, 'Bulunamadı.');
}

/* ---------- read-only look into a workspace ---------- */
const obsCookie = (v, maxAge) => 'hq_obs=' + v + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + maxAge;
export function observedTenant(req) {
  const v = cookieOf(req, 'hq_obs'), [tid, exp, sig] = v.split('.');
  return tid && exp && sig && +exp > Date.now() / 1000 && sameValue(sig, signValue('obs:' + tid + '.' + exp)) ? tid : '';
}
export const observerUser = (o) => ({ id: 'platform', email: o.email, name: PRODUCT() + ' platformu · ' + o.name, role: 'observer' });

/* ---------- /api/platform ---------- */
async function stats(rec) {
  return inWorkspace(rec, async (s) => {
    const [events, contacts, users, audit] = await Promise.all([s.list('events/'), s.list('contacts/'), s.list('users/'), s.list('audit/')]);
    const last = audit.sort().pop() || '';
    return { events: events.length, contacts: contacts.length, team: Math.max(0, users.length - 1), lastActivity: last ? last.slice(6, 30) : '', checklist: await checklist(s, rec) };
  });
}
const row = (rec, origin) => ({ id: rec.id, name: rec.name, slug: rec.slug, status: rec.status, statusLabel: STATUS[rec.status] || rec.status, hosts: rec.hosts || [], url: primaryUrl(rec, origin), owner: { name: rec.owner.name, email: rec.owner.email, hasAccount: !!rec.owner.uid }, modules: moduleList(rec), plan: rec.plan || '', note: rec.note || '', createdAt: rec.createdAt, site: siteOffer(rec), terms: rec.terms ? { version: rec.terms.version, at: rec.terms.at } : null, billing: billingAdminView(rec), logo: '', accent: (rec.brand && rec.brand.accent) || '', city: (rec.brand && rec.brand.city) || '',
  onboarding: { url: rec.owner.uid ? '' : onboardUrl(rec, origin), expiresAt: rec.onboarding ? rec.onboarding.expiresAt : '', expired: !rec.owner.uid && !!rec.onboarding && Date.parse(rec.onboarding.expiresAt) < Date.now(), steps: (rec.onboarding && rec.onboarding.steps) || {}, startedAt: (rec.onboarding && rec.onboarding.startedAt) || '', doneAt: (rec.onboarding && rec.onboarding.doneAt) || '' } });

async function setHosts(ps, rec, list) {
  const next = [...new Set((Array.isArray(list) ? list : String(list || '').split(/[\s,]+/)).map(cleanHost).filter(Boolean))].slice(0, 5);
  const bad = next.find((h) => !hostOk(h)); if (bad) return 'Geçersiz adres: ' + bad;
  const home = process.env.URL ? cleanHost(process.env.URL) : '';
  for (const h of next) { if (h === home || h === 'morelife.events' || h === 'www.morelife.events') return h + ' platformun kendi adresi.'; const ref = await ps.get('thost/' + h); if (ref && ref.id !== rec.id) return h + ' başka bir mekâna bağlı.'; }
  for (const h of rec.hosts || []) if (!next.includes(h)) await ps.del('thost/' + h);
  for (const h of next) await ps.set('thost/' + h, { id: rec.id });
  rec.hosts = next; return '';
}

export async function platformRoute(req, parts, url, owner) {
  const ps = await platformStore(), m = req.method, origin = url.origin;
  if (parts[0] === 'me' && m === 'GET') return json({ email: owner.email, name: owner.name, product: PRODUCT(), live: isLive(), cookieMode: cookieMode(), baseDomain: baseDomain(), home: url.host, modules: Object.entries(MODULES).map(([key, x]) => ({ key, label: x.label, text: x.text, core: !!x.core, on: !!(x.core || DEFAULT_MODULES[key]) })), observing: observedTenant(req) });
  if (parts[0] === '2fa') return twofaRoute(req, parts, await storeFor('morelife'), owner);
  if (parts[0] === 'terms') {
    if (m === 'GET') return json({ ...(await termsOf()), draft: TERMS_DRAFT });
    if (m !== 'PUT') return fail(405, 'Desteklenmiyor.');
    const b = await body(req), text = String(b.text || '').trim().slice(0, 30000), cur = await termsOf();
    if (text.length < 200) return fail(400, 'Metin çok kısa.');
    if (/\[[A-ZÇĞİÖŞÜ ]{3,}\]/.test(text)) return fail(400, 'Metinde doldurulmamış alanlar var (köşeli parantez içindekiler).');
    const rec = { text, version: cur.version + 1, publishedAt: now(), by: owner.email }; await ps.set('settings/terms', rec);
    return json({ ...rec, draft: TERMS_DRAFT });
  }
  if (parts[0] === 'observe') {
    if (m === 'DELETE') return json({ ok: true }, 200, { 'set-cookie': obsCookie('', 0) });
    if (m !== 'POST') return fail(405, 'Desteklenmiyor.');
    const rec = await tenantById(str((await body(req)).id, 40)); if (!rec) return fail(404, 'Mekân bulunamadı.');
    await inWorkspace(rec, (s) => logAudit(s, observerUser(owner), 'Salt okunur erişim açtı', rec.name, 'Platform sahibi paneli görüntüledi; değişiklik yapamaz.'));
    const exp = Math.floor(Date.now() / 1000) + OBS_TTL;
    return json({ ok: true, url: '/hq' }, 200, { 'set-cookie': obsCookie(rec.id + '.' + exp + '.' + signValue('obs:' + rec.id + '.' + exp), OBS_TTL) });
  }
  if (parts[0] !== 'tenants') return fail(404, 'Bulunamadı.');
  if (!parts[1] && m === 'GET') {
    const recs = (await pool(await ps.list(T), 16, (k) => ps.get(k))).filter(Boolean).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    const out = await pool(recs, 4, async (rec) => { let st = null; try { st = await stats(rec); } catch (err) { console.error('stats', rec.id, err); } return { ...row(rec, origin), stats: st }; });
    return json({ tenants: out, mrr: mrr(recs) });
  }
  if (!parts[1] && m === 'POST') {
    const b = await body(req), name = cleanName(b.name), slug = slugify(b.slug || name).slice(0, 40), email = normEmail(b.ownerEmail);
    if (name.length < 2) return fail(400, 'Mekân adını yazın.');
    if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(slug) || ['www', 'hq', 'api', 'app', 'platform', 'start', 'morelife', 'davet', 'mail', 'kernel', 'admin', 'shop', 'tickets'].includes(slug)) return fail(400, 'Kısa ad yalnızca küçük harf, rakam ve tire içerebilir.');
    if (!emailOk(email)) return fail(400, 'Mekân sahibinin e-postasını yazın.');
    const rec = { id: crypto.randomBytes(6).toString('hex'), slug, name, status: 'invited', modules: modulesIn(b.modules), hosts: [], brand: { accent: '', logoId: '', city: str(b.city, 60), capacity: 0 }, owner: { name: cleanName(b.ownerName) || name, email, uid: '' }, notifyEmail: '', senderName: '',
      plan: str(b.plan, 80), note: str(b.note, 500), onboarding: { token: token(24), expiresAt: new Date(Date.now() + ONBOARD_DAYS * 864e5).toISOString(), steps: {}, startedAt: '', doneAt: '' }, billing: newBilling(b), createdAt: now(), createdBy: owner.email };
    if (!cookieMode() && !baseDomain() && !str(b.hosts, 300)) return fail(400, 'Mekânın paneli hangi adreste açılacak? Bir alan adı yazın (ör. ' + slug + '.sizinalanadiniz.com).');
    if (!(await ps.create('tslug/' + slug, { id: rec.id }))) return fail(409, 'Bu kısa ad başka bir mekânda kullanılıyor.');
    const err = await setHosts(ps, rec, b.hosts); if (err) { await ps.del('tslug/' + slug); return fail(400, err); }
    if (!rec.hosts.length && baseDomain()) rec.hosts = []; // answered through <slug>.<HQ_BASE_DOMAIN>
    await ps.set('tonb/' + rec.onboarding.token, { id: rec.id }); await saveTenant(rec);
    return json({ tenant: row(rec, origin) }, 201);
  }
  const rec = await ps.get(T + parts[1]); if (!rec) return fail(404, 'Mekân bulunamadı.');
  if (!parts[2] && m === 'GET') {
    const detail = await inWorkspace(rec, async (s) => {
      const evs = (await pool(await s.list('events/'), 16, (k) => s.get(k))).filter(Boolean).sort((a, b) => ((a.date || '') < (b.date || '') ? 1 : -1)).slice(0, 12);
      const events = await pool(evs, 6, async (e) => ({ title: e.title, date: e.date || '', venue: e.venue || '', status: e.status, rsvps: (await s.list('rsvps/' + e.id + '/')).length, tickets: (await s.list('tickets/' + e.id + '/')).length }));
      const team = (await pool(await s.list('users/'), 16, (k) => s.get(k))).filter(Boolean).map((u) => ({ name: u.name, email: u.email, role: u.role, active: !!u.active, lastLoginAt: u.lastLoginAt || '' }));
      const keys = (await s.list('audit/')).sort().reverse().slice(0, 25), audit = (await pool(keys, 8, (k) => s.get(k))).filter(Boolean).map((a) => ({ at: a.at, name: a.name, role: a.role, action: a.action, target: a.target }));
      const iv = integrationsView();
      return { events, team, audit, integrations: { whatsapp: iv.whatsapp.connected, iyzico: iv.iyzico.connected, iyzicoLive: iv.iyzico.live, ownEmail: iv.email.own }, upcoming: evs.filter((e) => (e.date || '') >= istToday()).length };
    });
    return json({ tenant: { ...row(rec, origin), stats: await stats(rec) }, ...detail });
  }
  if (!parts[2] && m === 'PUT') {
    const b = await body(req);
    if ('name' in b) { const n = cleanName(b.name); if (n.length < 2) return fail(400, 'Mekân adı en az 2 karakter olmalı.'); rec.name = n; }
    if ('status' in b) { if (!['active', 'suspended'].includes(b.status)) return fail(400, 'Geçersiz durum.'); rec.status = b.status === 'suspended' ? 'suspended' : rec.owner.uid ? (rec.onboarding && rec.onboarding.doneAt ? 'active' : 'onboarding') : 'invited'; }
    if ('modules' in b) rec.modules = modulesIn(b.modules, rec.modules);
    if ('plan' in b) rec.plan = str(b.plan, 80);
    if ('note' in b) rec.note = str(b.note, 500);
    if ('hosts' in b) { const err = await setHosts(ps, rec, b.hosts); if (err) return fail(400, err); }
    if (b.site === 'open' || b.site === 'decline') { // the one-off website fee was taken (or the request is closed without it)
      const rq = rec.siteRequest || { at: now(), by: owner.name, price: SITE_PRICE(), currency: SITE_CURRENCY() };
      if (b.site === 'open') { rec.modules = { ...(rec.modules || {}), site: true }; rec.siteRequest = { ...rq, status: 'done', doneAt: now(), paid: b.paid !== false }; if (b.paid !== false && rq.price) { rec.billing = rec.billing || undefined; if (rec.billing) rec.billing.history = [{ at: now(), kind: 'paid', text: 'Web sitesi ücreti (tek sefer)', by: owner.name, amount: rq.price, currency: rq.currency }, ...(rec.billing.history || [])].slice(0, 60); } }
      else rec.siteRequest = { ...rq, status: 'declined', doneAt: now() };
    }
    if (b.billing && typeof b.billing === 'object') { const err = billingAdminPatch(rec, b.billing, owner.name); if (err) return fail(400, err); }
    if ('ownerEmail' in b || 'ownerName' in b) {
      if (rec.owner.uid) return fail(409, 'Sahip hesabını kurdu; e-postası artık buradan değişmez.');
      const e = 'ownerEmail' in b ? normEmail(b.ownerEmail) : rec.owner.email; if (!emailOk(e)) return fail(400, 'Geçerli bir e-posta yazın.');
      rec.owner = { ...rec.owner, email: e, name: 'ownerName' in b ? cleanName(b.ownerName) || rec.name : rec.owner.name };
    }
    await saveTenant(rec);
    return json({ tenant: row(rec, origin) });
  }
  // A venue that has left: every record it holds is deleted, then the venue itself. It must be suspended first and its
  // short name typed, and it is done in slices so a large venue never runs out of time; the screen repeats until `left` is 0.
  if (!parts[2] && m === 'DELETE') {
    const b = await body(req);
    if (rec.status !== 'suspended') return fail(409, 'Önce mekânı askıya alın.');
    if (String(b.confirm || '') !== rec.slug) return fail(400, 'Onay için mekânın kısa adını yazın: ' + rec.slug);
    const left = await inTenant(rec.id, rec, async () => {
      const st = await storeFor(rec.id), bs = await backupStore(), keys = await st.list(''), bk = await bs.list(''), cut = 400;
      await pool(keys.slice(0, cut), 32, (k) => (/^(images|files)\//.test(k) ? st.delBin(k) : st.del(k)));
      await pool(bk.slice(0, Math.max(0, cut - keys.length)), 32, (k) => bs.del(k));
      return Math.max(0, keys.length + bk.length - cut);
    });
    if (left > 0) return json({ ok: true, left });
    for (const h of rec.hosts || []) await ps.del('thost/' + h);
    if (rec.onboarding && rec.onboarding.token) await ps.del('tonb/' + rec.onboarding.token);
    await ps.del('tslug/' + rec.slug); await ps.del(T + rec.id); forgetTenants();
    await ps.set('deleted/' + now() + '~' + rec.id, { name: rec.name, slug: rec.slug, at: now(), by: owner.email }); // that it was deleted, and when; none of its data
    return json({ ok: true, left: 0, deleted: rec.name });
  }
  // A new onboarding link, or — once the owner has an account — a one-time link to choose a new password.
  if (parts[2] === 'link' && m === 'POST') {
    if (!rec.owner.uid) {
      if (rec.onboarding && rec.onboarding.token) await ps.del('tonb/' + rec.onboarding.token);
      rec.onboarding = { steps: {}, startedAt: '', doneAt: '', ...(rec.onboarding || {}), token: token(24), expiresAt: new Date(Date.now() + ONBOARD_DAYS * 864e5).toISOString() };
      await ps.set('tonb/' + rec.onboarding.token, { id: rec.id }); await saveTenant(rec);
      return json({ tenant: row(rec, origin), url: onboardUrl(rec, origin), kind: 'onboarding' });
    }
    const link = await inWorkspace(rec, async (s) => {
      const u = await s.get('users/' + rec.owner.uid); if (!u) return '';
      if (u.setup && u.setup.token) await s.del('setup/' + u.setup.token);
      u.sv = (u.sv || 0) + 1; u.pass = null; u.updatedAt = now(); u.setup = { token: token(24), expiresAt: new Date(Date.now() + 72 * 3600 * 1000).toISOString() };
      await s.set('setup/' + u.setup.token, { uid: u.id }); await s.set('users/' + u.id, u);
      await logAudit(s, observerUser(owner), 'Sahip için şifre belirleme linki oluşturdu', rec.name);
      return '/hq?kur=' + u.setup.token;
    });
    return link ? json({ tenant: row(rec, origin), url: primaryUrl(rec, origin) + link, kind: 'password' }) : fail(404, 'Sahip hesabı bulunamadı.');
  }
  // Everything the workspace holds, as one file. Keys, sessions and counters are left out, like in a backup.
  if (parts[2] === 'export' && m === 'GET') {
    const dump = await inWorkspace(rec, async (s) => {
      const keys = (await s.list('')).filter((k) => !/^(config|rate|cache|setup|hits|linkhits|images|files|waseen|sent)\//.test(k)), records = {};
      await pool(keys, 48, async (k) => { const v = await s.get(k); if (v == null) return; if (k.startsWith('users/')) { const { pass, setup, ...rest } = v; records[k] = rest; } else records[k] = v; });
      await logAudit(s, observerUser(owner), 'Tüm verinin dışa aktarımını aldı', rec.name, keys.length + ' kayıt');
      return { workspace: { id: rec.id, name: rec.name, slug: rec.slug }, exportedAt: now(), count: keys.length, records };
    });
    return new Response(JSON.stringify(dump), { headers: { 'content-type': 'application/json; charset=utf-8', 'content-disposition': 'attachment; filename="' + rec.slug + '-hq-' + istToday() + '.json"', 'cache-control': 'no-store' } });
  }
  return fail(404, 'Bulunamadı.');
}

/* ---------- small pages ---------- */
const shellPage = (title, inner) => '<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>' + esc(title) + '</title><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Inter+Tight:wght@400;500;600&display=swap"><link rel="stylesheet" href="/css/site.css"><link rel="stylesheet" href="/css/guest.css"></head><body><div class="g-wrap"><a class="g-logo" href="/"><img src="' + brand().logo + '" alt="">' + esc(brand().lower) + '</a><main class="g-card">' + inner + '</main></div></body></html>';
export const suspendedPage = () => shellPage(brand().name + ' HQ', '<h1 class="g-title">Hesap <span class="serif accent">askıda.</span></h1><p style="color:var(--mute)">Bu panel şu an kapalı. Yeniden açılması için ' + esc(PRODUCT()) + ' ekibiyle iletişime geçin.</p>');
// A venue's own front page: what is coming up, nothing else.
export function venueHome(events) {
  const list = events.length ? events.map((e) => '<a class="btn" style="justify-content:space-between;text-align:left;height:auto;padding:16px 18px" href="/events/' + esc(e.slug) + '"><span>' + esc(e.title) + '</span><span style="opacity:.7;font-weight:400">' + esc(e.date || '') + '</span></a>').join('') : '<p style="color:var(--mute)">No public events at the moment.</p>';
  return shellPage(brand().name, '<h1 class="g-title">Coming <span class="serif accent">up.</span></h1><div style="display:flex;flex-direction:column;gap:10px">' + list + '</div>');
}

/* ---------- terms of use and data processing: written by the platform owner, accepted by each venue's owner ---------- */
// Nothing is shown to a venue until the platform owner has published a text. The starting text below is a working
// draft to hand to a lawyer, not legal advice.
const TERMS_DRAFT = `1. Taraflar ve konu
Bu koşullar, [ŞİRKET UNVANI] ("Sağlayıcı") ile hizmeti kullanan işletme ("Mekân") arasındadır. Sağlayıcı, Mekân'a misafir listesi, davet, giriş kontrolü, müşteri kayıtları, masa ve bilet yönetimi için çevrim içi bir yazılım hizmeti ("Hizmet") sunar.

2. Hesap ve yetkili kişiler
Mekân, hesabı açan kişinin kendisini temsile yetkili olduğunu kabul eder. Ekip üyelerinin hesapları ve bu hesaplarla yapılan işlemler Mekân'ın sorumluluğundadır.

3. Ücret ve ödeme
Hizmet aylık abonelik ücretiyle sunulur. Ücret, deneme süresi ve ödeme yöntemi hesap ekranında gösterilir. Ödeme yapılmadığında, bildirilen ek sürenin sonunda yönetim paneli kapatılır; misafir sayfaları ve kapı girişi açık kalır. Ödenen dönemler için iade yapılmaz.

4. Mekân'ın kendi hesapları
WhatsApp mesajları Mekân'ın kendi iletişim hesabı üzerinden, bilet ve masa satışları Mekân'ın kendi ödeme kuruluşu hesabı üzerinden yürür. Bu hizmetlerin ücretleri, kuralları ve tahsil edilen tutarlar Mekân ile ilgili sağlayıcı arasındadır. Sağlayıcı tahsil edilen parayı tutmaz.

5. Kişisel veriler
Misafirlere ait kişisel veriler bakımından Mekân veri sorumlusu, Sağlayıcı veri işleyendir. Mekân; misafirlerini bilgilendirmek, gereken açık rızaları almak ve ticari ileti gönderimine ilişkin kurallara uymakla yükümlüdür. Sağlayıcı verileri yalnızca Hizmet'i sunmak için ve Mekân'ın talimatları doğrultusunda işler.

6. Sağlayıcı'nın erişimi
Sağlayıcı, destek vermek, sorun gidermek ve Hizmet'in güvenli çalıştığını denetlemek amacıyla Mekân'ın paneline salt okunur olarak erişebilir ve verilerin bir dışa aktarımını alabilir. Bu erişimlerin her biri Mekân'ın işlem kaydında görünür. Sağlayıcı bu verileri kendi pazarlaması için kullanmaz ve üçüncü kişilerle paylaşmaz.

7. Güvenlik ve yedekleme
Veriler her Mekân için ayrı tutulur. Mekân'ın bağladığı hesapların anahtarları şifreli saklanır. Günlük yedek alınır. Sağlayıcı, öğrendiği bir veri ihlalini gecikmeden Mekân'a bildirir.

8. Kullanım kuralları
Mekân, Hizmet'i hukuka aykırı içerik, istenmeyen toplu mesaj ya da üçüncü kişilerin haklarını ihlal eden amaçlarla kullanamaz. Bu durumda Sağlayıcı hesabı askıya alabilir.

9. Hizmetin sürekliliği
Sağlayıcı Hizmet'i kesintisiz sunmak için makul çabayı gösterir; planlı bakım ve üçüncü taraf sağlayıcılardan kaynaklanan kesintiler olabilir. Sağlayıcı'nın sorumluluğu, ilgili olaydan önceki on iki ayda Mekân'ın ödediği abonelik ücretiyle sınırlıdır.

10. Sona erme ve verilerin teslimi
Taraflardan her biri aboneliği dönem sonu itibarıyla sona erdirebilir. Sona erme hâlinde Mekân, verilerinin bir kopyasını isteyebilir; Sağlayıcı verileri [SÜRE] içinde siler.

11. Değişiklikler
Sağlayıcı bu koşulları değiştirdiğinde Mekân'a bildirir; değişiklik, bildirimden sonraki dönem başında yürürlüğe girer.

12. Uygulanacak hukuk
Bu koşullara Türkiye Cumhuriyeti hukuku uygulanır; uyuşmazlıklarda [ŞEHİR] mahkemeleri ve icra daireleri yetkilidir.`;
export async function termsOf() { const t = (await (await platformStore()).get('settings/terms')) || {}; return { text: t.text || '', version: t.version || 0, publishedAt: t.publishedAt || '' }; }
export async function termsPage() {
  const t = await termsOf();
  return shellPage(brand().name + ' HQ — Kullanım koşulları', '<h1 class="g-title" style="font-size:clamp(28px,6vw,40px)">Kullanım <span class="serif accent">koşulları.</span></h1>' + (t.publishedAt ? '<p style="color:var(--dim);font-size:13px">Sürüm ' + t.version + ' · ' + esc(t.publishedAt.slice(0, 10)) + '</p><div style="white-space:pre-wrap;line-height:1.6;color:var(--mute);font-size:15px">' + esc(t.text) + '</div>' : '<p style="color:var(--mute)">Koşullar henüz yayınlanmadı.</p>'));
}
// What a venue's guests are told about their details. A plain, general notice built from the venue's own name and
// contact address; the venue's lawyer should read it before it is relied on.
export function privacyPage() {
  const b = brand(), mail = b.email ? '<a href="mailto:' + esc(b.email) + '">' + esc(b.email) + '</a>' : 'the venue';
  const p = (h, t) => '<h2 style="font-size:18px;font-weight:600;margin:22px 0 6px">' + h + '</h2><p style="margin:0;color:var(--mute);font-size:15px;line-height:1.6">' + t + '</p>';
  return shellPage(b.name + ' — Privacy', '<h1 class="g-title" style="font-size:clamp(28px,6vw,40px)">Privacy <span class="serif accent">information.</span></h1>' +
    p('Who is responsible', esc(b.name) + ' decides how the details you give on these pages are used. You can reach us at ' + mail + '.') +
    p('What we keep', 'Your name, e-mail address and phone number, how many people you bring, anything you write in a request, and whether and when you came in. If you buy a ticket or a table, the order and its tickets. Card details are typed on the payment provider’s own page and never reach us.') +
    p('Why', 'To decide on and manage your place at an event, to send you your confirmation, entry pass and reminders, and to recognise you when you come again.') +
    p('Who else handles it', 'The software these pages run on (' + esc(PRODUCT()) + ') and the services that deliver our e-mails, WhatsApp messages and payments handle your details on our behalf, only to provide this service.') +
    p('How long', 'For as long as we keep our guest records, or until you ask us to delete yours.') +
    p('Your choices', 'Write to ' + mail + ' to see, correct or delete your details. Reply STOP to a WhatsApp message, or write to us, to stop receiving invitations.'));
}
export { STATUS as TENANT_STATUS };
