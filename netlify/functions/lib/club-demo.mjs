// The club to look around in, on a preview deploy only (its data is apart from the live site's): /api/public/club/demo opens the
// club there, copies the nights that are on morelife.events right now, and leads to a member's page. Production never answers it.
// Nothing is invented: no sample nights, members, tables, requests or letters. What HQ has not made yet is simply empty.
import { all } from './store.mjs';
import { id, token } from './auth.mjs';
import { istToday, now, str } from './util.mjs';
import { eventInput } from './model.mjs';
const LIVE = () => process.env.CLUB_LIVE_HOST || 'https://morelife.events', V = 6;
const add = (n) => new Date(Date.parse(istToday()) + n * 864e5).toISOString().slice(0, 10);

// earlier previews were filled with samples; all of that goes
async function sweep(s) {
  const gone = async (p) => { for (const k of await s.list(p)) await s.del(k); }, ORNEK = /örnek/i;
  for (const e of await all('events/')) if (ORNEK.test(e.title) || /^ornek-/.test(e.slug || '')) { for (const p of ['rsvps/', 'tickets/', 'orders/', 'ttypes/', 'clubSlot/', 'clubShot/', 'clubMark/', 'clubHi/']) await gone(p + e.id + '/'); for (const p of ['clubEvent/', 'clubNight/', 'tshop/', 'events/']) await s.del(p + e.id); if (e.slug) await s.del('slugs/' + e.slug); }
  for (const m of await all('clubMember/')) if (m.lastName === 'Örnek' || m.name === 'Örnek Üye' || m.preview) { for (const p of ['clubChat/', 'clubReq/', 'clubWatch/']) await gone(p + m.id); for (const k of ['clubDesk/' + m.id, m.token && 'clubTok/' + m.token, m.card && 'passes/' + m.card, 'clubMember/' + m.id]) if (k) await s.del(k); }
  for (const t of await all('clubTable/')) if (t.by === 'örnek') { await gone('clubSeat/' + t.id + '/'); await s.del('clubTable/' + t.id); }
  for (const n of await all('clubNews/')) if (n.by === 'örnek') await s.del('clubNews/' + n.month);
  for (const k of ['clubPlace/ornek-yeni-mekan', 'settings/clubDemoSale', 'settings/clubDemoNights2']) await s.del(k);
}
// the nights of the live site, coming and past, with their artwork; tickets and the event page stay on the live site
async function mirror(s) {
  const get = (u) => fetch(LIVE() + u, { signal: AbortSignal.timeout(6000) }), r = await get('/api/public/events?scope=all&sale=1'); if (!r.ok) return; const seen = new Set();
  for (const g of (await r.json()).events || []) {
    if (!g.slug || !g.date) continue; const eid = 'live-' + g.slug, old = await s.get('events/' + eid), src = /^\/api\/public\/image\/([A-Za-z0-9_-]+)$/.exec(g.image || ''); seen.add(eid); let imageId = '';
    if (src) { imageId = src[1]; if (!(await s.getBin('images/' + imageId))) { try { const i = await get(g.image); if (i.ok) await s.setBin('images/' + imageId, Buffer.from(await i.arrayBuffer()), i.headers.get('content-type') || 'image/jpeg'); else imageId = ''; } catch { imageId = ''; } } }
    const page = LIVE() + '/events/' + g.slug + '?utm_source=club&utm_medium=app', z = g.sale;
    const e = { ...eventInput({ ...g, visibility: 'public' }, { visibility: 'public' }).event, imageId, eventStatus: g.eventStatus, id: eid, status: 'published', slug: g.slug, inviteToken: (old || {}).inviteToken || token(24), createdAt: (old || {}).createdAt || now(), updatedAt: now(), publishedAt: (old || {}).publishedAt || now(),
      mirror: { url: page, sale: z && ['on', 'soon', 'soldout'].includes(z.state) ? { state: z.state, currency: str(z.currency, 3), from: z.from, early: '', opens: z.opens || '', url: page } : null } };
    e.live = { ...e, live: undefined }; await s.set('events/' + eid, e); await s.set('slugs/' + g.slug, { id: eid });
  }
  for (const e of await all('events/')) if (/^live-/.test(e.id) && !seen.has(e.id)) await s.del('events/' + e.id); // taken off the live site
}
export async function clubDemo(s, set) {
  await s.set('settings/club', { ...set, enabled: true, desk: { ...set.desk, on: true } });
  const st = (await s.get('settings/clubDemo')) || {}; if (st.v !== V) await sweep(s);
  if (st.v !== V || Date.now() - Date.parse(st.at) > 10 * 60000) { let at = now(); try { await mirror(s); } catch (err) { console.error('club preview', err.message); at = new Date(0).toISOString(); } await s.set('settings/clubDemo', { at, v: V }); }
  const t = token(24), mid = id(), card = token(18);
  for (const m of await all('clubMember/')) if (m.preview && Date.now() - Date.parse(m.at) > 7 * 864e5) { await s.del('clubTok/' + m.token); await s.del('passes/' + m.card); await s.del('clubMember/' + m.id); }
  await s.set('clubMember/' + mid, { id: mid, preview: true, name: 'Ofir Maya', firstName: 'Ofir', lastName: 'Maya', seen: false, email: 'onizleme-' + mid.toLowerCase().replace(/[^a-z0-9]/g, '') + '@example.com', phone: '', birthDate: '', status: 'approved', lang: 'tr', token: t, card, no: 1, founding: true, periods: [{ from: istToday(), to: add(364), plan: 'm12', orderId: 'preview', entries: set.entries.m12, paid: 0, at: now() }], entries: [], at: now(), updatedAt: now(), about: {}, saved: [] });
  await s.set('clubTok/' + t, { id: mid }); await s.set('passes/' + card, { club: mid });
  return '/member?t=' + t;
}
