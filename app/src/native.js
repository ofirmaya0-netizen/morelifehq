// Runs before every page of the app. The pages are the site's own (site/member.html, site/pass.html), copied in by build.mjs;
// this gives them what a phone has: the address of our server, a sign-in that stays, notifications, touch, sharing, and the
// last seen card when there is no signal at the door.
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { Preferences } from '@capacitor/preferences';
import { PushNotifications } from '@capacitor/push-notifications';
import { Share } from '@capacitor/share';
import { SplashScreen } from '@capacitor/splash-screen';

const HOME = __HOME__, native = Capacitor.isNativePlatform(), path = location.pathname, qs = new URLSearchParams(location.search);
const get = async (k) => (await Preferences.get({ key: k })).value || '', set = (k, v) => (v ? Preferences.set({ key: k, value: v }) : Preferences.remove({ key: k }));
const page = (t, x) => '/member.html?t=' + encodeURIComponent(t) + (x || '');
const tr = () => { try { const l = localStorage.getItem('ml-lang'); if (l) return l === 'tr'; } catch {} return /^tr/i.test(navigator.language); };

/* ---------- our server ---------- */
const raw = window.fetch.bind(window), KEEP = /^\/api\/public\/(club\/(me|guide|plus)|pass)\?/;
// addresses in an answer: pictures and pages come from the server, an entry pass opens inside the app, nothing is sold here
const fix = (v, k0) => { // a ticket's own address stays as it is: it is what its QR code says
  if (typeof v === 'string') return k0 === 'pass' && /^\/pass\?t=/.test(v) ? v.replace('/pass?', '/pass.html?') : /^\/(api|events)\//.test(v) ? HOME + v : v;
  if (Array.isArray(v)) return v.map((x) => fix(x)); if (v && typeof v === 'object') { const o = {}; for (const k in v) o[k] = fix(v[k], k); return o; } return v;
};
const answer = (j, st) => new Response(JSON.stringify(j), { status: st, headers: { 'content-type': 'application/json' } });
let bar = null;
function offline(on) {
  if (!on) { if (bar) bar.remove(); bar = null; return; } if (bar || !document.body) return;
  bar = document.createElement('p'); bar.className = 'app-off'; bar.setAttribute('role', 'status'); bar.textContent = tr() ? 'Bağlantı yok. Son görülen hali.' : 'No connection. This is the last we saw.'; document.body.appendChild(bar);
}
window.fetch = async (u, o) => {
  if (typeof u !== 'string' || !u.startsWith('/api/')) return raw(u, o);
  const keep = KEEP.test(u) && (!o || !o.method || o.method === 'GET'), key = 'ml-last:' + u.replace(/&o=[^&]*/, '');
  try {
    const r = await raw(HOME + u, o), txt = await r.text(); let j; try { j = JSON.parse(txt); } catch { throw new Error('unreadable'); }
    if (u.startsWith('/api/public/club/me?')) j.offer = null;
    j = fix(j); if (keep) { offline(false); try { if (r.ok) localStorage.setItem(key, JSON.stringify(j)); else if (r.status === 404) localStorage.removeItem(key); } catch {} }
    return answer(j, r.status);
  } catch (err) {
    let was = null; try { was = keep && localStorage.getItem(key); } catch {} if (!was) throw err; offline(true); return answer(JSON.parse(was), 200);
  }
};

/* ---------- the phone ---------- */
if (native) navigator.vibrate = (x) => { const n = Array.isArray(x) ? Math.max(...x) : x; Haptics.impact({ style: n > 12 ? ImpactStyle.Medium : ImpactStyle.Light }).catch(() => {}); return true; };
async function shareFile(a) { // a file made on the page: the calendar entry
  const text = await (await raw(a.href)).text(), f = await Filesystem.writeFile({ path: a.getAttribute('download'), data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
  await Share.share({ files: [f.uri] });
}
let shopping = false;
document.addEventListener('click', (e) => {
  const a = e.target.closest && e.target.closest('a[href]'); if (!a) return; const h = a.getAttribute('href');
  if (a.hasAttribute('download')) { if (native && h.startsWith('blob:')) { e.preventDefault(); shareFile(a).catch(() => {}); } return; }
  if (a.hasAttribute('data-buy')) { e.preventDefault(); shopping = true; window.open(new URL(h, HOME).href, '_blank'); return; } // tickets to real nights are bought on our site, in the phone's browser
  if (h === '/' || /^\/club(#login)?$/.test(h)) { e.preventDefault(); if (path !== '/member.html') location.replace('/'); else if (h !== '/') MLApp.signOut(); else window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  if (/^\/(?!pass\.html)/.test(h)) { e.preventDefault(); window.open(HOME + h, '_blank'); }
});

/* ---------- notifications ---------- */
async function phone(t) { // Apple's number for this phone goes to the member's record, on every start: it can change
  await PushNotifications.addListener('registration', async (x) => { await set('device', x.value); raw(HOME + '/api/public/club/me', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ t, action: 'device', token: x.value }) }).catch(() => {}); });
  await PushNotifications.addListener('registrationError', () => {});
  await PushNotifications.register();
}
if (native) {
  PushNotifications.addListener('pushNotificationActionPerformed', async (x) => { const n = x.notification.data || {}, t = await get('token'); if (t && n.go) location.replace(page(t, '&go=' + encodeURIComponent(n.go) + (n.e ? '&e=' + encodeURIComponent(n.e) : ''))); });
  // a link from one of our mails
  App.addListener('appUrlOpen', async (x) => { let u; try { u = new URL(x.url); } catch { return; } const t = u.searchParams.get('t'); if (u.origin !== HOME || !/^\/member\/?$/.test(u.pathname) || !/^[A-Za-z0-9_-]{20,60}$/.test(t || '')) return; await set('token', t); location.replace(page(t, u.searchParams.get('go') ? '&go=' + encodeURIComponent(u.searchParams.get('go')) + '&e=' + encodeURIComponent(u.searchParams.get('e') || '') : '')); });
  let left = 0; App.addListener('appStateChange', (x) => { if (!x.isActive) left = Date.now(); else if (left && (shopping || Date.now() - left > 20 * 60000) && path === '/member.html' && (shopping || !document.querySelector('dialog[open]'))) location.reload(); });
}

const MLApp = window.MLApp = {
  home: HOME, tr, ready: () => native && SplashScreen.hide().catch(() => {}),
  async start() { // → where the first page should go, or '' to sign in
    let t = __TOUR__ || (await get('token')); if (__TOUR__) await set('token', t);
    return t ? page(t) : '';
  },
  async signIn(t) { await set('token', t); },
  async askPush() { if (!native) return; const p = await PushNotifications.requestPermissions(); if (p.receive === 'granted') await phone(await get('token')); },
  open: async () => location.replace(page(await get('token'))),
  async signOut() {
    const t = await get('token'), dev = await get('device'); if (t && dev) await raw(HOME + '/api/public/club/me', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ t, action: 'device', token: dev, on: false }) }).catch(() => {});
    if (native) await PushNotifications.unregister().catch(() => {});
    await set('token', ''); await set('device', ''); try { Object.keys(localStorage).filter((k) => /^ml-(last|pass|hello)/.test(k)).forEach((k) => localStorage.removeItem(k)); } catch {}
    location.replace('/');
  }
};
document.addEventListener('DOMContentLoaded', () => {
  if (native && path !== '/' && path !== '/index.html') SplashScreen.hide().catch(() => {});
  if (path === '/member.html' && native && !__TOUR__) PushNotifications.checkPermissions().then((p) => p.receive === 'granted' && phone(qs.get('t'))).catch(() => {});
  if (path === '/pass.html') { const b = document.createElement('button'); b.type = 'button'; b.className = 'app-back'; b.textContent = tr() ? 'Kapat' : 'Close'; b.onclick = () => MLApp.open(); document.body.appendChild(b); }
  // only in the build that takes pictures of itself (ML_TOUR): one tab after another, the second round in English
  if (__TOUR__ && path === '/member.html') { const tabs = ['me', 'card', 'desk', 'map', 'nights']; let n = +(sessionStorage.getItem('tour') || 0); const go = () => { if (n === 5 && localStorage.getItem('ml-lang') !== 'en') { localStorage.setItem('ml-lang', 'en'); sessionStorage.setItem('tour', '5'); return location.reload(); } if (n === 10) { const k = Object.keys(localStorage).find((x) => x.includes('/club/me?')), e = k && JSON.parse(localStorage.getItem(k)).events.find((x) => x.pass); if (e) return location.assign(e.pass); } const b = document.querySelector('[data-tab="' + tabs[n % 5] + '"]'); if (b) { b.click(); n += 1; } setTimeout(go, 12000); }; setTimeout(go, 12000); }
});
