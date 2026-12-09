// Workspaces (tenants). More Life is the default workspace; every venue that buys HQ gets one of its own: its own store,
// its own sign-in, its own name, logo and colour, its own WhatsApp / payment / e-mail accounts.
// The platform store (see platformStore) only holds the list of workspaces and how a request finds its workspace.
import crypto from 'node:crypto';
import { scope, tenantRec, isDefaultTenant, DEFAULT_TENANT, platformStore, isLive } from './store.mjs';

export const PRODUCT = () => (process.env.HQ_PRODUCT_NAME || 'Kernel').trim();

/* ---------- modules ---------- */
// What a workspace can have switched on. `screens` are the HQ menu entries, `api` the first part of /api/hq/<…> it guards.
export const MODULES = {
  rsvp: { label: 'Davetler & RSVP', text: 'Davet linki, başvuru onayı, QR giriş kartı, kapıda check-in.', core: true, screens: ['rsvp', 'kapi'], api: [] },
  crm: { label: 'CRM & kitleler', text: 'Misafir veritabanı, etiketler, kitleler, CSV içe aktarma.', screens: ['crm'], api: ['contacts', 'contacts.csv', 'audiences'] },
  whatsapp: { label: 'WhatsApp', text: 'Kendi WhatsApp hattından davet, giriş kartı ve gelen mesajlar.', screens: ['mesajlar'], api: ['inbox'] },
  tickets: { label: 'Bilet satışı', text: 'Kendi sayfasında bilet ve masa satışı, promoter, indirim kodu, kâr/zarar.', screens: ['satislar'], api: ['tickets', 'pnl'] },
  tables: { label: 'Masa planı & talepler', text: 'Kat planı, masa seçme linki, masa talepleri ve onayı.', screens: ['talepler'], api: ['enquiries'] },
  tasks: { label: 'Görevler', text: 'Ekip içi yapılacaklar.', screens: ['gorevler'], api: ['tasks'] },
  booking: { label: 'Booking', text: 'Sanatçı anlaşmaları, ödeme takvimi, rider ve sözleşme dosyaları.', screens: ['booking'], api: ['bookings'] },
  marketing: { label: 'Kampanya linkleri', text: 'UTM linkleri ve kaynak bazlı başvuru sayıları.', screens: ['marketing'], api: ['utm', 'marketing'] },
  venues: { label: 'Mekân portalı', text: 'Dış mekânlara verilen misafir listesi linki (organizatörler için).', screens: ['mekanlar'], api: [] },
  site: { label: 'Mekân sitesi (ücretli ek)', text: 'Kendi adresinizde tek sayfalık site: tanıtım, etkinlikler, menü, galeri, adres ve rezervasyon. Mekân talep eder, ödeme alınınca açılır.', screens: [], api: ['venue-site'] },
  health: { label: 'Sağlık', text: 'Site, etkinlikler, misafirler ve WhatsApp için durum göstergesi ve öneriler.', screens: ['saglik'], api: ['health'] },
  website: { label: 'Web sitesi & SEO', text: 'Ana sayfa içeriği ve SEO ayarları (yalnızca kendi sitesi HQ’ya bağlı olanlar).', screens: ['website', 'seo'], api: ['site', 'seo'] }
};
export const DEFAULT_MODULES = { rsvp: true, crm: true, whatsapp: true, tickets: true, tables: true, tasks: true, site: false, health: true, booking: false, marketing: false, venues: false, website: false };
export function moduleOn(key) { const r = tenantRec(); return !r || !!(r.modules && r.modules[key]) || !!(MODULES[key] && MODULES[key].core); }
const SCREEN_MODULE = Object.fromEntries(Object.entries(MODULES).flatMap(([k, m]) => m.screens.map((s) => [s, k])));
const API_MODULE = Object.fromEntries(Object.entries(MODULES).flatMap(([k, m]) => m.api.map((a) => [a, k])));
export const screenOn = (screen) => !SCREEN_MODULE[screen] || moduleOn(SCREEN_MODULE[screen]);
export const apiOff = (first) => (API_MODULE[first] && !moduleOn(API_MODULE[first]) ? MODULES[API_MODULE[first]].label : '');

/* ---------- brand ---------- */
const hex = (v) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v.toLowerCase() : '');
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const dark = (h, k) => rgb(h).map((c) => Math.round(c * k));
export const cleanName = (v) => String(v == null ? '' : v).replace(/[<>"'`\\$]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
export function brand() {
  const r = tenantRec();
  if (!r) return { custom: false, name: 'More Life', lower: 'more life', logo: '/img/logo.svg', host: 'morelife.events', email: 'info@morelife.events', accent: '' };
  const b = r.brand || {};
  return { custom: true, name: r.name, lower: r.name.toLocaleLowerCase('en'), logo: '/api/public/brand/logo?v=' + (b.logoId || (hex(b.accent) || 'x').slice(1) + encodeURIComponent(r.name.slice(0, 1))), host: (cookieMode() && scope().host) || tenantHost(r) || scope().host || '', email: r.notifyEmail || (r.owner && r.owner.email) || '', accent: hex(b.accent), city: b.city || '' };
}
// Goes into the <head> of every page a workspace serves: its colours and its name for the page scripts.
export function headSnippet() {
  const b = brand(); if (!b.custom) return '';
  const a = b.accent, css = a ? '<style>:root{--acc:' + a + ';--acc2:rgb(' + dark(a, 0.55) + ');--accent-rgb:' + rgb(a) + ';--glow-rgb:' + dark(a, 0.4) + ';--ox-rgb:' + dark(a, 0.55) + '}</style>' : '';
  return '<script>window.BRAND=' + JSON.stringify({ name: b.name, logo: b.logo, product: PRODUCT() }).replace(/</g, '\\u003c') + ';</script><link rel="icon" href="' + b.logo + '">' + css;
}
export const withHead = (html) => { const h = headSnippet(); return h && html.includes('</head>') ? html.replace('</head>', () => h + '</head>') : html; };
// A static page template (HQ app, sign-in, door, guest pages) in the workspace's name. Only templates go through here:
// they hold no records, so a guest's or an event's own text is never rewritten.
export function tpl(html) {
  const b = brand(); if (!b.custom) return html;
  const origin = scope().origin && cookieMode() ? scope().origin : b.host ? 'https://' + b.host : '';
  return html.replace(/(["'(=])\/?img\/logo\.svg/g, (m, q) => q + b.logo)
    .replace(/https:\/\/(www\.)?morelife\.events/g, () => origin).replace(/[a-z]+@morelife\.events/g, () => b.email || '').replace(/morelife\.events/g, () => b.host)
    .replace(/href="\/#privacy"/g, 'href="/privacy"').replace(/More Life/g, () => b.name).replace(/more life/g, () => b.lower);
}
export async function brandLogo(s) {
  const r = tenantRec(), b = (r && r.brand) || {};
  if (!r) return new Response(null, { status: 302, headers: { location: '/img/logo.svg' } });
  const img = b.logoId && await s.getBin('images/' + b.logoId);
  if (img) return new Response(img.buf, { headers: { 'content-type': img.type, 'cache-control': 'public, max-age=31536000, immutable' } });
  const a = hex(b.accent) || '#E0705F', ch = (r.name.trim()[0] || 'H').toLocaleUpperCase('tr').replace(/[<&]/g, '');
  return new Response('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="31" fill="' + a + '"/><text x="32" y="43" text-anchor="middle" font-family="Georgia,serif" font-size="32" fill="#0E0B0A">' + ch + '</text></svg>', { headers: { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=300' } });
}

/* ---------- a workspace's own accounts ---------- */
// More Life's keys stay in the environment variables, as before. A venue types its own keys into HQ; they are kept
// encrypted in its own store (config/integrations), never returned by any route and never copied into a backup.
export const INTEGRATION_KEYS = ['BIRD_ACCESS_KEY', 'BIRD_WORKSPACE_ID', 'BIRD_CHANNEL_ID', 'BIRD_WEBHOOK_SECRET', 'IYZICO_API_KEY', 'IYZICO_SECRET_KEY', 'IYZICO_BASE_URL', 'RESEND_API_KEY', 'EMAIL_FROM', 'GA4_MEASUREMENT_ID'];
const bareAddress = (v) => { const m = String(v || '').match(/<([^>]+)>/); return (m ? m[1] : String(v || '')).trim(); };
export function conf(k) {
  const sc = scope();
  if (sc.tenant === DEFAULT_TENANT) return process.env[k] || '';
  const own = sc.secrets || {}, r = sc.rec || {};
  if (own[k]) return own[k];
  if (k === 'EMAIL_API_URL' || k === 'BIRD_API_URL') return process.env[k] || '';
  // E-mail works from the first minute: until the venue connects its own sender, mail goes out through the platform's
  // account under the venue's name, with replies going to the venue.
  if (k === 'RESEND_API_KEY') return own.EMAIL_FROM ? '' : process.env.RESEND_API_KEY || '';
  if (k === 'EMAIL_FROM') return own.RESEND_API_KEY ? '' : bareAddress(process.env.PLATFORM_EMAIL_FROM || process.env.EMAIL_FROM);
  if (k === 'EMAIL_FROM_NAME') return r.senderName || r.name || '';
  if (k === 'HQ_NOTIFY_EMAIL') return r.notifyEmail || (r.owner && r.owner.email) || '';
  return '';
}
export const ownSender = () => { const o = scope().secrets || {}; return !!(o.RESEND_API_KEY && o.EMAIL_FROM); };

let encKey = null;
export function setSecretsKey(secret) { encKey = crypto.createHash('sha256').update('hq-integrations:' + (process.env.HQ_SECRETS_KEY || secret)).digest(); }
function seal(obj) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', encKey, iv), data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return { v: 1, iv: iv.toString('base64url'), tag: c.getAuthTag().toString('base64url'), data: data.toString('base64url') };
}
function unseal(rec) {
  if (!rec || !rec.data || !encKey) return {};
  try { const d = crypto.createDecipheriv('aes-256-gcm', encKey, Buffer.from(rec.iv, 'base64url')); d.setAuthTag(Buffer.from(rec.tag, 'base64url')); return JSON.parse(Buffer.concat([d.update(Buffer.from(rec.data, 'base64url')), d.final()]).toString('utf8')); }
  catch { return {}; } // the signing key changed: the venue types its keys again
}
export async function loadSecrets(s) { if (!isDefaultTenant()) scope().secrets = unseal(await s.get('config/integrations')); }
export async function saveSecrets(s, patch) {
  const cur = unseal(await s.get('config/integrations'));
  for (const k of INTEGRATION_KEYS) if (k in patch) { const v = String(patch[k] == null ? '' : patch[k]).trim().slice(0, 400); if (v) cur[k] = v; else delete cur[k]; }
  await s.set('config/integrations', { ...seal(cur), at: new Date().toISOString() });
  scope().secrets = cur;
}
const mask = (v) => (v ? '••••' + String(v).slice(-4) : '');
export function integrationsView() {
  const o = scope().secrets || {};
  return {
    whatsapp: { connected: !!(o.BIRD_ACCESS_KEY && o.BIRD_WORKSPACE_ID), accessKey: mask(o.BIRD_ACCESS_KEY), workspaceId: o.BIRD_WORKSPACE_ID || '', channelId: o.BIRD_CHANNEL_ID || '' },
    iyzico: { connected: !!(o.IYZICO_API_KEY && o.IYZICO_SECRET_KEY), apiKey: mask(o.IYZICO_API_KEY), live: !!o.IYZICO_BASE_URL && !/sandbox/.test(o.IYZICO_BASE_URL) },
    email: { own: ownSender(), from: o.EMAIL_FROM || '', apiKey: mask(o.RESEND_API_KEY), shared: !ownSender() && !!(conf('RESEND_API_KEY') && conf('EMAIL_FROM')) },
    ga4: o.GA4_MEASUREMENT_ID || ''
  };
}

/* ---------- finding the workspace of a request ---------- */
const T = 'tenants/', memo = new Map(), MEMO_MS = 30000;
export const cleanHost = (h) => String(h || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/:\d+$/, '').slice(0, 120);
// Every venue answers on <short name>.morelife.events unless HQ_BASE_DOMAIN names another domain.
export const baseDomain = () => cleanHost(process.env.HQ_BASE_DOMAIN || 'morelife.events');
export const hostOk = (h) => /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(h);
export const forgetTenants = () => memo.clear();
export async function tenantById(id) { return id ? (await platformStore()).get(T + id) : null; }
async function cached(key, read) {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < MEMO_MS) return hit.v;
  const v = await read(); memo.set(key, { at: Date.now(), v }); return v;
}
const cookieOf = (req, name) => { const m = (req.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)')); return m ? decodeURIComponent(m[1]) : ''; };
// A workspace is found by the address the request came to: one of its own hosts, or <slug>.<HQ_BASE_DOMAIN>.
// On previews and local runs, which have a single address, a cookie set by /w/<slug> or by the onboarding link picks it.
export async function resolveTenant(req, url) {
  const ps = await platformStore(), host = cleanHost(url.host), base = baseDomain();
  const bySlug = (slug) => cached('s:' + slug, async () => { const ref = await ps.get('tslug/' + slug); return ref ? ref.id : ''; });
  const home = process.env.URL ? cleanHost(process.env.URL) : '';
  let id = '';
  if (host !== home) {
    id = await cached('h:' + host, async () => { const ref = await ps.get('thost/' + host); return ref ? ref.id : ''; });
    if (!id && base && host.endsWith('.' + base)) id = await bySlug(host.slice(0, -base.length - 1));
  }
  let viaCookie = false;
  if (!id && cookieMode()) { const slug = cookieOf(req, 'hq_w'); if (/^[a-z0-9-]{2,40}$/.test(slug)) { id = await bySlug(slug); viaCookie = !!id; } }
  const rec = id ? await cached('t:' + id, () => ps.get(T + id)) : null;
  return rec ? { id: rec.id, rec, viaCookie } : { id: DEFAULT_TENANT, rec: null };
}
export const cookieMode = () => !isLive() || !!process.env.HQ_LOCAL_STORE;
export const workspaceCookie = (slug) => 'hq_w=' + (slug || '') + '; Path=/; SameSite=Lax; Max-Age=' + (slug ? 30 * 86400 : 0);
export const tenantHost = (rec) => (rec.hosts && rec.hosts[0]) || (baseDomain() ? rec.slug + '.' + baseDomain() : '');
// Where a workspace's links point: its own address, or — on a preview, which has one address for everything — that address.
export const primaryUrl = (rec, origin) => (cookieMode() && origin ? origin : tenantHost(rec) ? 'https://' + tenantHost(rec) : origin || '');
export { cookieOf };
