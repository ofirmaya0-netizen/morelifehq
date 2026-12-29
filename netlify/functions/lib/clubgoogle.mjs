// Google Maps in the members' app: the map itself, and what Google knows about a place of the guide.
//
// GOOGLE_MAPS_KEY    opens the map in the page, so members' phones see it: limit it to "Maps JavaScript API" and give it a daily quota.
//                    (Not to websites: the page sends no referrer, and the iPhone app has no web address.)
// GOOGLE_PLACES_KEY  stays on the server: limit it to "Places API (New)".
// Without them the app keeps its own map and says nothing about hours or ratings.
//
// Google's rules, kept here: only its place id is stored for good; a position at most thirty days, and only for a Google map;
// hours, ratings and photographs are asked fresh every time and never written down; the source is named beside them.
//
// clubGid/<place>    { q, gid, at }          q: what was searched, so a renamed place is looked up again. gid '': not found in Turkish nor in English
// clubGeo/<place>    { gid, lat, lng, at }
// clubGuse/<month>~<kind>  { n }             a ceiling of our own, inside the free allowance
import { json, fail, now, str } from './util.mjs';
import { hash } from './auth.mjs';
import { pool } from './store.mjs';
import { AREAS } from './club-guide.mjs';

const HOST = () => process.env.GOOGLE_PLACES_HOST || 'https://places.googleapis.com', KEY = () => process.env.GOOGLE_PLACES_KEY || '';
export const mapKey = () => process.env.GOOGLE_MAPS_KEY || '';
export const placesOn = () => !!(KEY() && mapKey()); // what Google says about places belongs beside a Google map
const DAY = 864e5, CAP = { detail: 950, photo: 950, find: 4000, geo: 4000 };
const EL = Object.fromEntries('α a β v γ g δ d ε e ζ z η i θ th ι i κ k λ l μ m ν n ξ x ο o π p ρ r σ s ς s τ t υ y φ f χ ch ψ ps ω o'.split(' ').map((x, i, l) => [x, l[i + 1]]).filter((_, i) => i % 2 === 0)); // Google keeps some names in Greek letters
const flat = (x) => String(x || '').toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ου/g, 'ou').replace(/[α-ω]/g, (c) => EL[c] || c).replace(/ı/g, 'i').replace(/[^a-z0-9]+/g, ' ').trim();
const COMMON = new Set(['the', 'and', 've', 'hotel', 'otel', 'istanbul', 'bodrum', 'mykonos', 'athens', 'taverna', 'tavern', 'restaurant', 'restoran', 'bar', 'beach', 'club', 'cafe', 'lokanta', 'lokantasi', 'balik', 'meyhane', 'at', 'by', 'on', 'museum', 'muze', 'muzesi']);
// the same place, or merely one nearby? Every telling word of our name has to be in theirs
export const sameName = (ours, theirs) => { const b = new Set(flat(theirs).split(' ')), all = flat(ours).split(' '), w = all.filter((x) => x.length > 1 && !COMMON.has(x)), need = w.length ? w : all; const hit = need.filter((x) => b.has(x) || flat(theirs).replace(/ /g, '').includes(x)).length; return hit >= Math.ceil(need.length * .6); };

// of those that carry the name: the one nearby whose own name adds least, so that Acropolis is the hill and not the hotel with a view of it
const pick = (name, list, at) => {
  const ours = new Set(flat(name).split(' ')), more = (y) => flat(y.displayName.text).split(' ').filter((w) => w.length > 1 && !COMMON.has(w) && !ours.has(w)).length;
  const near = (y) => !at || !y.location || Math.hypot((y.location.longitude - at[0]) * 88, (y.location.latitude - at[1]) * 111) < 6;
  return list.filter((y) => y.displayName && sameName(name, y.displayName.text) && near(y)).map((y, n) => [more(y), n, y]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((z) => z[2])[0] || null;
};

async function spend(s, kind) { // counted before the call; a lost count under load only means a few calls more
  const k = 'clubGuse/' + now().slice(0, 7) + '~' + kind, c = (await s.get(k)) || { n: 0 }; if (c.n >= CAP[kind]) return false; await s.set(k, { n: c.n + 1 }); return true;
}
async function ask(path, mask, body) {
  const r = await fetch(HOST() + path, { method: body ? 'POST' : 'GET', headers: { 'X-Goog-Api-Key': KEY(), ...(mask ? { 'X-Goog-FieldMask': mask } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(5000) });
  if (!r.ok) { const e = new Error('google places ' + r.status); e.status = r.status; throw e; } return r.json();
}
const asked = (p) => { const c = AREAS[p.city]; return [p.name, p.area, c && (c.en || c.name)].filter(Boolean).join(', ') + ' · ' + (c && c.zone ? 'en' : 'tr'); };
async function gidOf(s, p) {
  const c = AREAS[p.city], q = [p.name, p.area, c && (c.en || c.name)].filter(Boolean).join(', '), k = 'clubGid/' + p.id, was = await s.get(k), langs = c && c.zone ? ['en', 'tr'] : ['tr', 'en'], as = q + ' · ' + langs[0];
  if (was && (was.q === as || (was.q === q && langs[0] === 'tr')) && was.v === 3 && (was.gid || Date.now() - Date.parse(was.at) < 30 * DAY)) return was.gid;
  if (!(await spend(s, 'find'))) return '';
  const at = p.lat ? [p.lng, p.lat] : c && (c.areas[p.area] || c.at); let x = null;
  for (const lang of langs) { // the guide says Basilica Cistern, Google in Turkish says Yerebatan Sarnıcı: a name not met in one language is tried in the other
    if (lang === langs[1] && !(await spend(s, 'find'))) return ''; // not looked up properly, so nothing is written down
    const j = await ask('/v1/places:searchText', 'places.id,places.displayName,places.location', { textQuery: q, languageCode: lang, pageSize: 10, ...(at ? { locationBias: { circle: { center: { latitude: at[1], longitude: at[0] }, radius: 4000 } } } : {}) });
    x = pick(p.name, j.places || [], at); if (x) break;
  }
  await s.set(k, { q: as, gid: x ? x.id : '', v: 3, at: now() });
  if (x && x.location) await s.set('clubGeo/' + p.id, { gid: x.id, lat: x.location.latitude, lng: x.location.longitude, v: 3, at: now() }); return x ? x.id : '';
}
// Positions for places we have none for, a few at a time so that opening the map never waits long. g: 1 — only for a Google map.
export async function pinsFrom(s, list) {
  if (!placesOn()) return list; let left = 24; const until = Date.now() + 3000, jobs = [], bare = list.filter((p) => !p.lat), geo = await pool(bare, 32, (p) => s.get('clubGeo/' + p.id)), gone = await pool(bare, 32, async (p, n) => { if (geo[n]) return false; const w = await s.get('clubGid/' + p.id); return !!w && w.v === 3 && !w.gid && w.q === asked(p) && Date.now() - Date.parse(w.at) < 30 * DAY; }); // looked for lately and not found: not again today
  for (const [n, p] of bare.entries()) {
    const g = geo[n]; if (g && g.v === 3 && Date.now() - Date.parse(g.at) < 29 * DAY) { Object.assign(p, { lat: g.lat, lng: g.lng, g: 1 }); continue; } if (g && left > 0) await s.del('clubGeo/' + p.id);
    if (gone[n]) continue; if (left-- > 0) jobs.push((async () => { try { const gid = await gidOf(s, p); let x = gid && await s.get('clubGeo/' + p.id); if (gid && !x && await spend(s, 'geo')) { const j = await ask('/v1/places/' + encodeURIComponent(gid), 'location'); if (j.location) { x = { gid, lat: j.location.latitude, lng: j.location.longitude, v: 3, at: now() }; await s.set('clubGeo/' + p.id, x); } } if (x && Date.now() < until) Object.assign(p, { lat: x.lat, lng: x.lng, g: 1 }); } catch (err) { console.error('clubgoogle', err.message); } })());
  }
  await Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, 3000))]); return list;
}
export async function placeInfo(s, m, p, lang, h) {
  if (!placesOn()) return json({ on: false }); if (!p) return fail(404, 'Not found'); if (await h.limited('clubplace/' + hash(m.id), 80, 3600)) return fail(429, 'Too many requests.');
  try {
    const gid = await gidOf(s, p); if (!gid || !(await spend(s, 'detail'))) return json({ on: false });
    const j = await ask('/v1/places/' + encodeURIComponent(gid) + '?languageCode=' + (lang === 'tr' ? 'tr' : 'en'), 'id,rating,userRatingCount,businessStatus,currentOpeningHours.openNow,currentOpeningHours.weekdayDescriptions,regularOpeningHours.weekdayDescriptions,internationalPhoneNumber,websiteUri,googleMapsUri,photos');
    const web = (u) => (/^https?:\/\//.test(u || '') ? u : ''), H = j.currentOpeningHours || {}; let photo = null; const f = (j.photos || [])[0];
    if (f && !p.photo && await spend(s, 'photo')) try { const u = await ask('/v1/' + f.name.split('/').map(encodeURIComponent).join('/') + '/media?maxWidthPx=1200&skipHttpRedirect=true'); const a = (f.authorAttributions || [])[0] || {}; photo = { url: web(u.photoUri), by: str(a.displayName, 80), link: web(String(a.uri || '').replace(/^\/\//, 'https://')) }; } catch (err) { console.error('clubgoogle photo', err.message); }
    return json({ on: true, gid, rating: j.rating || 0, count: j.userRatingCount || 0, open: typeof H.openNow === 'boolean' ? H.openNow : null, week: H.weekdayDescriptions || (j.regularOpeningHours || {}).weekdayDescriptions || [], closed: j.businessStatus === 'CLOSED_PERMANENTLY' ? 'for good' : j.businessStatus === 'CLOSED_TEMPORARILY' ? 'for now' : '', phone: str(j.internationalPhoneNumber, 30), web: web(j.websiteUri), maps: web(j.googleMapsUri), photo: photo && photo.url ? photo : null });
  } catch (err) { console.error('clubgoogle', err.message); if (err.status === 404) await s.del('clubGid/' + p.id); return json({ on: false }); } // an old id: looked up again next time
}

