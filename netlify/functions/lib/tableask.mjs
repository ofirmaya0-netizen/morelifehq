// A table added by hand in HQ (`vtables/`, key m-…) has nobody who asked for it, so there was nothing to send a payment
// link from. Here it becomes a table request like any other: same name, party, place on the plan, note, bottles and guest
// list, now under the key q-<request id>. The table stays on hold for them. Nothing is sent and nobody is told: HQ sends
// the link from the request, where the exact message is shown first (tableoffer.mjs).
// GET venue-links/ask?event&key → who it is, with the phone and e-mail of their CRM card when exactly one card has the name
// POST venue-links/ask { event, key, phone, email } → the request
import { all, allContacts } from './store.mjs';
import { id, hash } from './auth.mjs';
import { json, fail, now, str, body, emailOk, normEmail, normPhone, intlPhone } from './util.mjs';
import { live } from './model.mjs';
import { fillCard } from './person.mjs';
import { pickState, seating } from './venue.mjs';
import { scopedTo } from './team.mjs';

const fold = (n) => str(n, 120).toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();

export async function tableAsk(req, s, url, me) {
  const m = req.method; if (m !== 'GET' && m !== 'POST') return fail(405, 'Method not allowed');
  const b = m === 'POST' ? await body(req) : null, get = (k) => str(b ? b[k] : url.searchParams.get(k), 60).replace(/[^A-Za-z0-9_-]/g, '');
  const e0 = await s.get('events/' + get('event')); if (!e0) return fail(404, 'Etkinlik bulunamadı.');
  const key = get('key'), t = /^m-/.test(key) ? await s.get('vtables/' + e0.id + '/' + key.slice(2)) : null;
  if (!t) return fail(404, 'Elle eklenmiş böyle bir masa yok.');
  const e = live(e0) || e0, rec = (await s.get('vassign/' + e0.id)) || { tables: {} }, st = await pickState(s, e0);
  const at = Object.keys(rec.tables || {}).find((k) => (rec.tables[k] || []).some((x) => x.id === key)), tbl = (st && at && st.plan.shapes.find((x) => x.k === 'table' && x.id === at)) || null;
  if (m === 'GET') {
    // the CRM is not for a member limited to some events
    const same = scopedTo(me) || me.role === 'viewer' ? [] : (await allContacts()).filter((c) => fold(c.name) === fold(t.name)), c = same.length === 1 ? same[0] : null;
    return json({ name: t.name, people: t.people, table: tbl ? tbl.label : t.label || '', phone: t.phone || (c && c.phone) || '', email: (c && c.email) || '', crm: !!c });
  }
  const phone = str(b.phone, 40) ? intlPhone(b.phone) : '', email = normEmail(b.email);
  if (str(b.phone, 40) && !phone) return fail(400, 'Telefon ülke koduyla yazılmalı, örneğin +90 532 123 45 67.');
  if (email && !emailOk(email)) return fail(400, 'Geçerli bir e-posta girin.');
  if (!phone && !email) return fail(400, 'Linkin gideceği bir telefon ya da e-posta yazın.');
  if (tbl && (st.holds.some((h) => h.pick === tbl.id) || st.pend.some((p) => p.q.pick === tbl.id) || (rec.tables[at] || []).some((x) => x.type === 'table' && x.id !== key))) return fail(409, tbl.label + ' için başka bir rezervasyon daha var. Önce onu başka bir masaya alın.');
  const lock = 'splitLock/ask-' + t.id, held = await s.get(lock); if (held && Date.now() - Date.parse(held.at) > 60000) await s.del(lock);
  if (!(await s.create(lock, { at: now() }))) return fail(409, 'Bu masa için talep şu anda oluşturuluyor.');
  try {
    if (!(await s.get('vtables/' + e0.id + '/' + t.id))) return fail(404, 'Bu masa artık elle eklenenler arasında değil.');
    const hit = (email && await s.get('contactEmail/' + hash(email))) || (phone && await s.get('contactPhone/' + hash(normPhone(phone)))) || null;
    const q = { id: id(), kind: 'table', brief: false, kindLabel: 'Masa talebi', name: t.name, email, phone, party: t.people || 1, area: t.area === 'backstage' ? 'backstage' : 'standard', eventId: e0.id, eventTitle: e.title, consent: false, path: '', message: '', via: 'hq', status: 'new', note: 'Elle eklenen masadan oluşturuldu' + (me && me.name ? ' · ' + me.name : ''), ...(tbl ? { pick: tbl.id, pickLabel: tbl.label } : {}), ...(hit ? { contactId: hit.id } : {}), createdAt: now(), updatedAt: now() }, to = 'q-' + q.id;
    await s.set('enquiries/' + q.id, q); // first the request, which holds the table; only then the hand-added one goes
    if (hit) await fillCard(s, hit.id, { phone, email }, { soft: true });
    const move = async (p, extra) => { const r = await s.get(p + e0.id + '/' + key); if (!r) return; await s.set(p + e0.id + '/' + to, { ...r, key: to }); for (const [k, v] of extra ? extra(r) : []) await s.set(k, v); await s.del(p + e0.id + '/' + key); };
    await move('vnotes/');
    await move('border/', (r) => (r.token ? [['btok/' + r.token, { eventId: e0.id, key: to }]] : []));
    await move('tguest/', (r) => [['ttok/' + r.token, { eventId: e0.id, key: to, host: true }], ['ttok/' + r.join, { eventId: e0.id, key: to }]]);
    for (const r of (await all('rsvps/' + e0.id + '/')).filter((x) => x.tbl && x.tbl.key === key)) { r.tbl.key = to; await s.set('rsvps/' + e0.id + '/' + r.id, r); }
    await seating(s, e0.id, async () => {
      const v = await s.get('vassign/' + e0.id); if (!v || !v.tables) return;
      for (const k of Object.keys(v.tables)) { v.tables[k] = (v.tables[k] || []).filter((x) => x.id !== key); if (!v.tables[k].length) delete v.tables[k]; }
      v.updatedAt = now(); v.by = (me && me.name) || ''; await s.set('vassign/' + e0.id, v);
    });
    await s.del('vtables/' + e0.id + '/' + t.id);
    return json({ enquiry: q, asked: true, eventTitle: e.title }, 201);
  } finally { await s.del(lock); }
}
