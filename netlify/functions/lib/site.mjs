// A venue's own website and the "health" of its presence. The site is one page on the venue's address: who they are,
// what is coming up, menu, gallery, where and when, and a way to book. It is written from HQ (settings/site) and served
// with its search tags in the first response. Health reads what HQ already knows — the site's content, visits, how fast
// messages are answered, how many approved guests turn up — and says what to fix first.
import { all, pool, tenantRec } from './store.mjs';
import { json, fail, now, str, esc, body, istToday, dateEn, isBot } from './util.mjs';
import { brand, moduleOn } from './tenant.mjs';
import { id } from './auth.mjs';
import { SITE_URL, live, isListed } from './model.mjs';
import { guestStats } from './insights.mjs';

const KEY = 'settings/site', TEXT = { tagline: 120, about: 1500, address: 200, mapUrl: 400, hours: 600, phone: 30, whatsapp: 30, instagram: 60, reserveLabel: 40, reserveUrl: 400, menu: 8000, seoTitle: 70, seoDescription: 170 };
const BLANK = { tagline: '', about: '', heroId: '', address: '', mapUrl: '', hours: '', phone: '', whatsapp: '', instagram: '', reserve: 'whatsapp', reserveLabel: '', reserveUrl: '', menu: '', gallery: [], seoTitle: '', seoDescription: '', published: false, updatedAt: '' };
export const siteOf = async (s) => ({ ...BLANK, ...((await s.get(KEY)) || {}) });
const httpUrl = (v) => { try { const u = new URL(v); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch { return ''; } };
// "# Kokteyller" starts a section; "Negroni | gin, campari, vermut | 450 TL" is an item.
export function parseMenu(text) {
  const out = []; let cur = null;
  for (const raw of String(text || '').split('\n')) { const l = raw.trim(); if (!l) continue; if (l.startsWith('#')) { cur = { title: l.replace(/^#+\s*/, '').slice(0, 60), items: [] }; out.push(cur); continue; } if (!cur) { cur = { title: '', items: [] }; out.push(cur); } const p = l.replace(/^[-•]\s*/, '').split('|').map((x) => x.trim()); if (cur.items.length < 80) cur.items.push({ name: (p[0] || '').slice(0, 80), text: (p.length > 2 ? p[1] : '').slice(0, 160), price: (p.length > 2 ? p[2] : p[1] || '').slice(0, 30) }); }
  return out.slice(0, 20);
}
export async function siteRoute(req, s, me) {
  const rec = tenantRec(), m = req.method;
  if (!rec) return fail(404, 'Bulunamadı.');
  if (m === 'GET') return json({ site: await siteOf(s), url: SITE_URL() + '/', name: rec.name });
  if (m !== 'PUT') return fail(405, 'Desteklenmiyor.');
  if (!['owner', 'manager'].includes(me.role)) return fail(403, 'Siteyi yalnızca sahip ve yöneticiler düzenler.');
  const b = await body(req), cur = await siteOf(s);
  for (const f of Object.keys(TEXT)) if (f in b) cur[f] = String(b[f] == null ? '' : b[f]).replace(/\r/g, '').trim().slice(0, TEXT[f]);
  for (const f of ['mapUrl', 'reserveUrl']) if (cur[f] && !httpUrl(cur[f])) return fail(400, (f === 'mapUrl' ? 'Harita' : 'Rezervasyon') + ' bağlantısı https:// ile başlayan bir adres olmalı.');
  cur.instagram = cur.instagram.replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//, '').replace(/[/?].*$/, '');
  if (cur.instagram && !/^[\w.]{1,30}$/.test(cur.instagram)) return fail(400, 'Instagram kullanıcı adı geçersiz.');
  for (const f of ['phone', 'whatsapp']) cur[f] = cur[f].replace(/[^\d+ ]/g, '');
  if ('reserve' in b) cur.reserve = ['whatsapp', 'tables', 'link', 'off'].includes(b.reserve) ? b.reserve : 'off';
  if ('heroId' in b) { const h = str(b.heroId, 40); if (h && !(await s.getBin('images/' + h))) return fail(400, 'Kapak görseli bulunamadı; yeniden yükleyin.'); cur.heroId = h; }
  if ('gallery' in b) { const g = [...new Set((Array.isArray(b.gallery) ? b.gallery : []).map((x) => str(x, 40)).filter(Boolean))].slice(0, 12), ok = []; for (const g1 of g) if (await s.getBin('images/' + g1)) ok.push(g1); cur.gallery = ok; }
  if ('published' in b) cur.published = !!b.published;
  cur.updatedAt = now(); cur.by = me.name; await s.set(KEY, cur);
  return json({ site: cur, url: SITE_URL() + '/', name: rec.name });
}

/* ---------- the page ---------- */
const wa = (n) => 'https://wa.me/' + String(n).replace(/[^\d]/g, '');
export async function venueSite(s, req, events, preview) {
  const b = brand(), st = await siteOf(s), origin = SITE_URL(), on = moduleOn('site') && (st.published || preview), city = b.city || '';
  if (on && !preview && req && !isBot(req.headers.get('user-agent'))) await s.set('sitehits/' + istToday() + '/' + id(), {}); // a visit; no personal data
  const title = (on && st.seoTitle) || b.name + (city ? ' — ' + city : ''), desc = (on && (st.seoDescription || st.tagline || st.about.slice(0, 160))) || 'Events, guest list and tickets at ' + b.name + '.';
  const hero = on && st.heroId ? origin + '/api/public/image/' + st.heroId : '', menu = on ? parseMenu(st.menu) : [];
  const book = !on || st.reserve === 'off' ? '' : st.reserve === 'link' && st.reserveUrl ? st.reserveUrl : st.reserve === 'tables' ? '/tables' : st.whatsapp ? wa(st.whatsapp) : '';
  const ld = { '@context': 'https://schema.org', '@type': menu.length ? 'BarOrPub' : 'NightClub', name: b.name, url: origin + '/', ...(hero ? { image: hero } : {}), ...(on && st.address ? { address: { '@type': 'PostalAddress', streetAddress: st.address, ...(city ? { addressLocality: city } : {}) } } : {}), ...(on && st.phone ? { telephone: st.phone } : {}), ...(on && st.instagram ? { sameAs: ['https://www.instagram.com/' + st.instagram + '/'] } : {}) };
  const sec = (idn, eye, inner) => '<section id="' + idn + '"><p class="eye">' + eye + '</p>' + inner + '</section>';
  const evs = events.length ? sec('events', 'Coming up', '<div class="evs">' + events.map((e) => '<a class="ev" href="/events/' + esc(e.slug) + '">' + (e.imageId ? '<img src="/api/public/image/' + esc(e.imageId) + '" alt="" loading="lazy">' : '<span class="ph"></span>') + '<span class="d">' + esc(dateEn(e.date)) + (e.time ? ' · ' + esc(e.time) : '') + '</span><b>' + esc(e.title) + '</b></a>').join('') + '</div>') : '';
  const html = '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>' + esc(title) + '</title>\n<meta name="description" content="' + esc(desc) + '">\n<link rel="canonical" href="' + esc(origin) + '/">\n' + (preview ? '<meta name="robots" content="noindex">\n' : '') +
    '<meta property="og:type" content="website">\n<meta property="og:site_name" content="' + esc(b.name) + '">\n<meta property="og:title" content="' + esc(title) + '">\n<meta property="og:description" content="' + esc(desc) + '">\n<meta property="og:url" content="' + esc(origin) + '/">\n' + (hero ? '<meta property="og:image" content="' + esc(hero) + '">\n<meta name="twitter:card" content="summary_large_image">\n' : '') +
    '<script type="application/ld+json">' + JSON.stringify(ld).replace(/</g, '\\u003c') + '</script>\n<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Inter+Tight:wght@400;500;600&display=swap">\n<style>' + CSS + '</style>\n</head>\n<body>\n' +
    '<header class="top"><a class="logo" href="/"><img src="' + b.logo + '" alt="">' + esc(b.lower) + '</a><nav>' + (events.length ? '<a href="#events">Events</a>' : '') + (menu.length ? '<a href="#menu">Menu</a>' : '') + (on && st.gallery.length ? '<a href="#gallery">Gallery</a>' : '') + (on && (st.address || st.hours) ? '<a href="#visit">Visit</a>' : '') + (book ? '<a class="cta" href="' + esc(book) + '"' + (/^https/.test(book) ? ' target="_blank" rel="noopener"' : '') + '>' + esc((on && st.reserveLabel) || 'Book a table') + '</a>' : '') + '</nav></header>\n' +
    '<div class="hero' + (hero ? ' img' : '') + '"' + (hero ? ' style="background-image:linear-gradient(180deg,rgba(12,10,9,.25),rgba(12,10,9,.92)),url(' + esc(hero) + ')"' : '') + '><h1>' + esc(b.name) + '<i>.</i></h1>' + (on && st.tagline ? '<p>' + esc(st.tagline) + '</p>' : '') + '</div>\n<main>' +
    (on && st.about ? sec('about', 'About', '<p class="about">' + esc(st.about).replace(/\n/g, '<br>') + '</p>') : '') + evs +
    (menu.length ? sec('menu', 'Menu', '<div class="menu">' + menu.map((g) => '<div>' + (g.title ? '<h3>' + esc(g.title) + '</h3>' : '') + g.items.map((i) => '<div class="mi"><div><b>' + esc(i.name) + '</b>' + (i.text ? '<span>' + esc(i.text) + '</span>' : '') + '</div>' + (i.price ? '<em>' + esc(i.price) + '</em>' : '') + '</div>').join('') + '</div>').join('') + '</div>') : '') +
    (on && st.gallery.length ? sec('gallery', 'Gallery', '<div class="gal">' + st.gallery.map((g) => '<img src="/api/public/image/' + esc(g) + '" alt="' + esc(b.name) + '" loading="lazy">').join('') + '</div>') : '') +
    (on && (st.address || st.hours || st.phone || st.instagram) ? sec('visit', 'Visit', '<div class="visit">' + (st.address ? '<div><h3>Address</h3><p>' + esc(st.address) + '</p>' + (st.mapUrl ? '<a href="' + esc(st.mapUrl) + '" target="_blank" rel="noopener">Open in maps</a>' : '') + '</div>' : '') + (st.hours ? '<div><h3>Hours</h3><p>' + esc(st.hours).replace(/\n/g, '<br>') + '</p></div>' : '') + (st.phone || st.whatsapp || st.instagram ? '<div><h3>Contact</h3><p>' + [st.phone ? '<a href="tel:' + esc(st.phone.replace(/\s/g, '')) + '">' + esc(st.phone) + '</a>' : '', st.whatsapp ? '<a href="' + wa(st.whatsapp) + '" target="_blank" rel="noopener">WhatsApp</a>' : '', st.instagram ? '<a href="https://www.instagram.com/' + esc(st.instagram) + '/" target="_blank" rel="noopener">@' + esc(st.instagram) + '</a>' : ''].filter(Boolean).join('<br>') + '</p></div>' : '') + '</div>') : '') +
    (!on && !events.length ? '<section><p class="about">No public events at the moment.</p></section>' : '') + '</main>\n<footer>' + esc(b.name) + (city ? ' · ' + esc(city) : '') + '</footer>\n</body>\n</html>';
  return html;
}
const CSS = ':root{--bg:#0C0A09;--ink:#F3EEE6;--mute:#B9B0A6;--dim:#857C74;--line:rgba(243,238,230,.14);--accent-rgb:224,112,95;--accent:rgb(var(--accent-rgb))}*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.6 "Inter Tight",system-ui,sans-serif;-webkit-font-smoothing:antialiased}a{color:inherit}' +
  '.top{position:sticky;top:0;z-index:5;display:flex;justify-content:space-between;align-items:center;gap:16px;padding:14px clamp(16px,4vw,48px);background:rgba(12,10,9,.78);backdrop-filter:blur(12px);border-bottom:1px solid var(--line)}.logo{display:flex;align-items:center;gap:10px;text-decoration:none;font-weight:500;letter-spacing:-.02em;font-size:19px}.logo img{width:32px;height:32px;border-radius:8px;object-fit:contain}.top nav{display:flex;align-items:center;gap:clamp(12px,2.4vw,26px);font-size:15px}.top nav a{text-decoration:none;color:var(--mute)}.top nav a:hover{color:var(--ink)}.top nav .cta{color:#0E0B0A;background:var(--accent);padding:9px 16px;border-radius:999px;font-weight:600}' +
  '.hero{min-height:min(78vh,720px);display:flex;flex-direction:column;justify-content:flex-end;padding:clamp(24px,6vw,80px) clamp(16px,4vw,48px);background:radial-gradient(ellipse 80% 70% at 50% 0%,rgba(var(--accent-rgb),.42),transparent 70%);background-size:cover;background-position:center}.hero h1{margin:0;font-size:clamp(56px,13vw,180px);line-height:.92;font-weight:500;letter-spacing:-.055em}.hero h1 i{font-family:"Instrument Serif",Georgia,serif;font-weight:400;color:var(--accent)}.hero p{margin:18px 0 0;font-size:clamp(18px,2.4vw,26px);color:var(--mute);max-width:32ch}' +
  'main{max-width:1120px;margin:0 auto;padding:0 clamp(16px,4vw,48px)}section{padding:clamp(48px,8vw,96px) 0;border-top:1px solid var(--line)}.eye{margin:0 0 22px;font-size:12px;letter-spacing:.18em;text-transform:uppercase;color:var(--dim)}.about{margin:0;font-size:clamp(20px,2.6vw,30px);line-height:1.4;letter-spacing:-.01em;max-width:30em}' +
  '.evs{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:18px}.ev{display:flex;flex-direction:column;gap:8px;text-decoration:none}.ev img,.ev .ph{width:100%;aspect-ratio:4/5;object-fit:cover;border-radius:18px;background:linear-gradient(150deg,rgba(var(--accent-rgb),.7),rgba(var(--accent-rgb),.12) 70%)}.ev .d{font-size:13px;color:var(--mute);margin-top:4px}.ev b{font-size:20px;font-weight:500;letter-spacing:-.02em;line-height:1.2}' +
  '.menu{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:40px 56px}.menu h3,.visit h3{margin:0 0 14px;font:400 italic 26px "Instrument Serif",Georgia,serif;color:var(--accent)}.mi{display:flex;justify-content:space-between;gap:18px;padding:12px 0;border-bottom:1px solid var(--line)}.mi b{display:block;font-weight:500}.mi span{display:block;font-size:14.5px;color:var(--mute)}.mi em{font-style:normal;white-space:nowrap;color:var(--mute)}' +
  '.gal{columns:3 240px;column-gap:14px}.gal img{width:100%;margin:0 0 14px;border-radius:16px;display:block}.visit{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:36px}.visit p{margin:0 0 8px;color:var(--mute)}footer{padding:40px clamp(16px,4vw,48px);border-top:1px solid var(--line);color:var(--dim);font-size:14px;text-align:center}@media (max-width:640px){.top nav a:not(.cta){display:none}}';

/* ---------- health ---------- */
const day = (n) => new Date(Date.parse(istToday()) + n * 864e5).toISOString().slice(0, 10);
export async function healthRoute(s) {
  const rec = tenantRec(), checks = [], add = (group, key, level, title, text, go) => checks.push({ group, key, level, title, text, go: go || '' });
  // site
  if (rec && moduleOn('site')) {
    const st = await siteOf(s), menu = parseMenu(st.menu), miss = [!st.heroId && 'kapak görseli', !st.tagline && 'slogan', !st.about && 'tanıtım yazısı', !st.address && 'adres', !st.hours && 'çalışma saatleri', !menu.length && 'menü', st.gallery.length < 3 && 'en az 3 galeri görseli'].filter(Boolean);
    if (!st.published) add('Site', 'site-live', 'bad', 'Site yayında değil', 'Adresinize giren kişi yalnızca etkinlik listesini görüyor. İçeriği girip yayınlayın.', 'view=site');
    else add('Site', 'site-live', miss.length > 2 ? 'warn' : miss.length ? 'warn' : 'ok', miss.length ? 'Sitede eksikler var' : 'Site içeriği tam', miss.length ? 'Eksik: ' + miss.join(', ') + '.' : 'Kapak, tanıtım, adres, saatler, menü ve galeri girilmiş.', 'view=site');
    if (st.published) { const d = st.seoDescription || st.tagline || st.about; add('Site', 'site-seo', !d ? 'bad' : d.length < 60 ? 'warn' : 'ok', !d ? 'Arama açıklaması yok' : d.length < 60 ? 'Arama açıklaması kısa' : 'Arama açıklaması uygun', !d ? 'Google sonucunda adınızın altında çıkacak cümleyi yazın.' : d.length < 60 ? 'Açıklama ' + d.length + ' karakter; 120-160 karakter arası en iyi sonucu verir.' : 'Google sonucunda görünecek açıklama hazır.', 'view=site'); }
    const hk = await s.list('sitehits/'), w1 = hk.filter((k) => k.split('/')[1] >= day(-6)).length, w0 = hk.filter((k) => { const d = k.split('/')[1]; return d >= day(-13) && d < day(-6); }).length;
    if (st.published) add('Site', 'site-visits', w1 === 0 ? 'warn' : w0 && w1 < w0 * 0.7 ? 'warn' : 'ok', 'Son 7 gün ' + w1 + ' ziyaret', w1 === 0 ? 'Siteye henüz giren olmamış. Adresi Instagram profilinize ve Google işletme kaydınıza ekleyin.' : w0 ? 'Önceki 7 gün ' + w0 + ' ziyaret.' + (w1 < w0 * 0.7 ? ' Düşüş var.' : '') : 'Karşılaştırma için bir hafta daha veri gerekiyor.', '');
    if (st.published && !st.instagram) add('Site', 'site-ig', 'warn', 'Instagram hesabı sitede yok', 'Kullanıcı adınızı ekleyin; arama motorları siteyi hesabınızla eşleştirir.', 'view=site');
  }
  // events
  const td = istToday(), evs = await all('events/'), up = evs.filter((e) => e.status === 'published' && (e.date || '') >= td), noImg = up.filter((e) => !(live(e) || e).imageId);
  add('Etkinlikler', 'ev-up', up.length ? 'ok' : 'warn', up.length ? up.length + ' yaklaşan etkinlik yayında' : 'Yayında yaklaşan etkinlik yok', up.length ? 'Takvim dolu görünüyor.' : 'Site ve davet linkleri boş görünür; sıradaki geceyi yayınlayın.', 'view=etkinlikler');
  if (noImg.length) add('Etkinlikler', 'ev-img', 'warn', noImg.length + ' etkinliğin görseli yok', 'Görselsiz davet ve paylaşım linkleri çok daha az tıklanır: ' + noImg.slice(0, 3).map((e) => e.title).join(', ') + '.', 'view=etkinlikler');
  // guests
  let stale = 0; for (const e of up.slice(0, 20)) for (const r of await all('rsvps/' + e.id + '/')) if (r.status === 'pending' && Date.now() - Date.parse(r.createdAt) > 864e5) stale += 1;
  add('Misafirler', 'rsvp-stale', stale > 10 ? 'bad' : stale ? 'warn' : 'ok', stale ? stale + ' başvuru bir günden uzun süredir bekliyor' : 'Bekleyen eski başvuru yok', stale ? 'Geç yanıtlanan misafir başka plan yapar; onaylayın ya da bekleme listesine alın.' : 'Başvurular zamanında yanıtlanıyor.', 'view=rsvp');
  const gs = await guestStats(s);
  if (gs.basis >= 20) add('Misafirler', 'show-rate', gs.showRate < 0.6 ? 'bad' : gs.showRate < 0.75 ? 'warn' : 'ok', 'Onaylıların %' + Math.round(gs.showRate * 100) + '’i geliyor', gs.showRate < 0.75 ? 'Gelmeyenler listesine bakın; tekrar edenleri onaylamadan önce düşünün, etkinlik günü hatırlatma mesajını açık tutun.' : 'Gelme oranı sağlıklı.', '');
  // CRM
  if (moduleOn('crm')) { const cs = await s.list('contacts/'); add('Misafirler', 'crm', cs.length < 50 ? 'warn' : 'ok', cs.length + ' kişi CRM’de', cs.length < 50 ? 'Elinizdeki misafir listesini CSV olarak içe aktarın; davetleri kitlelere gönderirsiniz.' : 'Davet gönderebileceğiniz bir kitle var.', 'view=crm'); }
  // WhatsApp: how fast guests get an answer
  if (moduleOn('whatsapp')) {
    const ths = (await pool(await s.list('wathreads/'), 16, (k) => s.get(k))).filter(Boolean), since = new Date(Date.now() - 30 * 864e5).toISOString();
    const open = ths.filter((t) => t.lastDir === 'in' && t.lastInAt && Date.now() - Date.parse(t.lastInAt) > 3600e3 && Date.now() - Date.parse(t.lastInAt) < 864e5).length;
    if (!ths.length) add('WhatsApp', 'wa', 'warn', 'WhatsApp’tan gelen mesaj yok', 'Hat bağlı değilse Ayarlar’dan bağlayın; bağlıysa numaranızı sitenize ve profilinize ekleyin.', 'view=ayarlar&sec=connect');
    else {
      const gaps = [];
      await pool(ths.filter((t) => (t.lastAt || '') >= since).slice(0, 60), 8, async (t) => { if (!t.key) return; const ks = (await s.list('wamsgs/' + t.key + '/')).sort(); let wait = ''; for (const k of ks) { const m = await s.get(k); if (!m || m.kind === 'template') continue; if (m.dir === 'in') { if (!wait) wait = m.at; } else if (wait) { gaps.push(Date.parse(m.at) - Date.parse(wait)); wait = ''; } } });
      const med = gaps.length ? gaps.sort((a, b) => a - b)[Math.floor(gaps.length / 2)] / 60000 : null;
      if (med != null) add('WhatsApp', 'wa-speed', med > 120 ? 'bad' : med > 30 ? 'warn' : 'ok', 'Mesajlara ortanca yanıt süresi ' + (med < 60 ? Math.round(med) + ' dk' : Math.round(med / 6) / 10 + ' saat'), med > 30 ? 'Misafir yanıtı ilk yarım saatte bekler. Mesajlar ekranını gün içinde açık tutun.' : 'Misafirler hızlı yanıt alıyor.', 'view=mesajlar');
      add('WhatsApp', 'wa-open', open > 3 ? 'bad' : open ? 'warn' : 'ok', open ? open + ' konuşma bir saatten uzun süredir yanıtsız' : 'Yanıt bekleyen konuşma yok', open ? '24 saat dolmadan yanıtlayın; sonra yalnızca şablon mesaj gönderilebilir.' : 'Gelen kutusu temiz.', 'view=mesajlar');
    }
  }
  const w = { ok: 1, warn: 0.5, bad: 0 }, score = checks.length ? Math.round(checks.reduce((n, c) => n + w[c.level], 0) / checks.length * 100) : 0;
  return json({ score, checks, url: rec ? SITE_URL() + '/' : '', next: checks.filter((c) => c.level !== 'ok').sort((a, b) => w[a.level] - w[b.level]).slice(0, 3) });
}
