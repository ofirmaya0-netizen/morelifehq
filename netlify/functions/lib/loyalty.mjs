// Membership by attendance: a night counts when a pass (bought ticket or approved RSVP) was scanned at the door.
// Levels open access (early tickets, waitlist and door priority, a yearly +1, merch and tables), never discounts.
import { all, pool } from './store.mjs';
import { json, fail, body, str, now } from './util.mjs';

const DEFAULTS = { enabled: false, months: 12, levels: [
  { name: 'Member', nights: 1, early: false, priority: false, plusOne: false, extras: false },
  { name: 'Regular', nights: 4, early: true, priority: true, plusOne: false, extras: false },
  { name: 'Inner Circle', nights: 8, early: true, priority: true, plusOne: true, extras: true }] };
const norm = (e) => String(e || '').trim().toLowerCase();
export const loyaltySettings = async (s) => { const x = (await s.get('settings/loyalty')) || {}; return { ...DEFAULTS, ...x, levels: Array.isArray(x.levels) && x.levels.length ? x.levels : DEFAULTS.levels }; };

// Everyone who walked in, by e-mail: the nights (one per event) inside the window. Kept for five minutes, since the door changes it all night.
async function index(s, set, fresh) {
  const cached = !fresh && await s.get('loyalty/index');
  if (cached && cached.months === set.months && Date.now() - Date.parse(cached.at) < 3e5) return cached.by;
  const since = new Date(Date.now() - set.months * 30.44 * 864e5).toISOString(), by = {};
  const add = (email, name, ev, at) => { const k = norm(email); if (!k || !at || at < since) return; const m = by[k] || (by[k] = { name: '', nights: {} }); if (!m.nights[ev.id] || at < m.nights[ev.id]) m.nights[ev.id] = at; if (name && !m.name) m.name = name; };
  // the events are read side by side and added up in order
  for (const { ev, ts, rs, os } of await pool(await all('events/'), 6, async (ev) => { const [ts, rs, os] = await Promise.all(['tickets/', 'rsvps/', 'orders/'].map((p) => all(p + ev.id + '/'))); return { ev, ts, rs, os }; })) {
    for (const t of ts) if (t.checkedInAt && !t.addon) add(t.email, '', ev, t.checkedInAt);
    for (const r of rs) if (r.checkedInAt) add(r.email, r.name, ev, r.checkedInAt);
    for (const o of os) { const k = norm(o.buyer && o.buyer.email); if (by[k] && !by[k].name) by[k].name = o.buyer.name || ''; }
  }
  await s.set('loyalty/index', { at: now(), months: set.months, by });
  return by;
}
// The door just let someone in (or took a check-in back): the kept index follows at once, without a full recount on every scan.
export async function noteNight(s, email, eventId, at, undo) {
  const c = await s.get('loyalty/index'), k = norm(email); if (!c || !k) return;
  if (undo) { await s.del('loyalty/index'); return; }
  const m = c.by[k] || (c.by[k] = { name: '', nights: {} }); if (!m.nights[eventId]) { m.nights[eventId] = at; await s.set('loyalty/index', c); }
}
const levelFor = (set, nights) => { let i = -1; set.levels.forEach((l, n) => { if (nights >= l.nights) i = n; }); return i; };
const view = (set, m) => { const nights = m ? Object.keys(m.nights).length : 0, i = levelFor(set, nights), lv = i >= 0 ? set.levels[i] : null, nx = set.levels[i + 1] || null;
  return { nights, level: i + 1, name: lv ? lv.name : '', early: !!(lv && lv.early), priority: !!(lv && lv.priority), plusOne: !!(lv && lv.plusOne), extras: !!(lv && lv.extras), next: nx ? { name: nx.name, need: nx.nights - nights } : null }; };

// What one person has earned; null while the programme is off or the e-mail is empty.
export async function memberOf(s, email) {
  const set = await loyaltySettings(s); if (!set.enabled || !norm(email)) return null;
  return view(set, (await index(s, set))[norm(email)]);
}
// For the member's page: where they stand and what every level opens. `anyway`: also while the programme is off (a preview).
export async function levelOf(s, email, anyway) {
  const set = await loyaltySettings(s); if (!(set.enabled || anyway) || !norm(email)) return null;
  return { ...view(set, (await index(s, set))[norm(email)]), months: set.months, levels: set.levels.map((l) => ({ name: l.name, nights: l.nights, early: !!l.early, priority: !!l.priority, plusOne: !!l.plusOne, extras: !!l.extras })) };
}
// For sorting a waitlist: the level of each e-mail whose level gives priority, 0 for everyone else.
export async function priorityOf(s) {
  const set = await loyaltySettings(s); if (!set.enabled) return () => 0;
  const by = await index(s, set); return (email) => { const v = view(set, by[norm(email)]); return v.priority ? v.level : 0; };
}

export async function loyaltyAdmin(req, parts, s, me) {
  const m = req.method, set = await loyaltySettings(s);
  if (m === 'GET') {
    const by = await index(s, set, true), members = Object.keys(by).map((email) => { const v = view(set, by[email]), dates = Object.values(by[email].nights).sort(); return { email, name: by[email].name, nights: v.nights, level: v.level, levelName: v.name, last: dates[dates.length - 1] || '', plusOne: v.plusOne }; })
      .filter((x) => x.level > 0).sort((a, b) => b.nights - a.nights || b.last.localeCompare(a.last));
    return json({ settings: set, members, counts: set.levels.map((l, i) => members.filter((x) => x.level === i + 1).length) });
  }
  if (m === 'PUT' && parts[1] === 'settings') {
    if (!['owner', 'manager'].includes(me.role)) return fail(403, 'Bu işlem için yetkiniz yok.');
    const b = await body(req), months = Math.round(+b.months || 12);
    if (months < 1 || months > 60) return fail(400, 'Dönem 1 ile 60 ay arasında olmalı.');
    const levels = (Array.isArray(b.levels) ? b.levels : []).slice(0, 5).map((l) => ({ name: str(l.name, 40).trim(), nights: Math.round(+l.nights || 0), early: l.early === true, priority: l.priority === true, plusOne: l.plusOne === true, extras: l.extras === true }));
    if (!levels.length || levels.some((l) => !l.name || l.nights < 1)) return fail(400, 'Her seviyenin bir adı ve en az 1 gece eşiği olmalı.');
    if (levels.some((l, i) => i && l.nights <= levels[i - 1].nights)) return fail(400, 'Seviyelerin gece eşikleri artarak gitmeli.');
    const n = { enabled: b.enabled === true, months, levels }; await s.set('settings/loyalty', n); await s.del('loyalty/index');
    return json({ settings: n });
  }
  return fail(404, 'Bulunamadı');
}
