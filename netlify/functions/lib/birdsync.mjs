// CRM → Bird contacts. Everyone added to the CRM is also a contact in Bird, matched by phone number.
//
//   at once   a request that wrote a new CRM person hands them to Bird as it ends (syncTouched). A big import hands over
//             the first few and leaves the rest in a queue (birdq/<contact id>) that the scheduled run empties.
//   at night  at 00:00 Istanbul time everyone added to the CRM in the last 24 hours is put to Bird again by phone number;
//             whoever is not there yet is added. What the run did is kept (birdruns/<start>) and shown in CRM → Bird.
//   failures  a person who could not be added (number not valid, Bird refused, Bird unreachable) is kept in
//             birdfail/<contact id> until they are added or the note is dismissed; Özet shows a warning while any exist.
//
// The only request this file ever makes to Bird is "create or update a contact by identifier":
//   PATCH /workspaces/<workspace>/contacts/identifiers/phonenumber/+<E.164 digits>
// which creates the contact when the number is new (201) and updates the existing one when it is not (200). It sends
// no message, puts nobody on a list (lists start Bird's journeys) and never deletes: there is no DELETE in this file.
// Nothing that names a person is kept here: records hold the CRM id, and names and numbers are read from the card when shown.
import { pool, deployCtx, scheduledHere, allContacts, takeTouched } from './store.mjs';
import { now, str, intlPhone, istNow } from './util.mjs';
import { hash } from './auth.mjs';

const API = () => (process.env.BIRD_API_URL || 'https://api.bird.com').replace(/\/$/, '');
export const birdConnected = () => !!(process.env.BIRD_ACCESS_KEY && process.env.BIRD_WORKSPACE_ID);
// Live site only (and the local test server): a preview deploy holds test people, who do not belong in Bird.
export const birdOn = () => birdConnected() && ['production', 'local'].includes(deployCtx());

const NOW_MAX = 20;      // people handed to Bird while the request that added them ends; the rest wait in the queue
const TRIES = 6;         // automatic retries of a call Bird did not answer properly; after that the nightly run still tries
const KEEP_RUNS = 120;   // nightly and manual runs kept in the log
const LIST_MAX = 500;    // ids kept per list in one run's record
const INVALID = 'Telefon numarası geçersiz: ülke kodu eksik ya da numara hatalı (+90… biçimine çevrilemedi).';

/* ---------- one person ---------- */
// The name as Bird keeps it. A card saved without a name carries its e-mail as the name; those go without one.
function nameAttrs(c) {
  const w = /@/.test(c.name || '') ? [] : String(c.name || '').trim().split(/\s+/).filter(Boolean);
  if (!w.length) return {};
  return w.length > 1 ? { firstName: w.slice(0, -1).join(' '), lastName: w[w.length - 1] } : { firstName: w[0] };
}
// plain: the number goes into the address as it is (+90…), the way Bird's own examples write it. Bird reads a
// percent-encoded plus (%2B) as part of the number and refuses it ("identifier failed validation").
async function patch(phone, payload, plain = true) {
  try {
    const r = await fetch(API() + '/workspaces/' + process.env.BIRD_WORKSPACE_ID + '/contacts/identifiers/phonenumber/' + (plain ? phone : encodeURIComponent(phone)), { method: 'PATCH', headers: { authorization: 'AccessKey ' + process.env.BIRD_ACCESS_KEY, 'content-type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(8000) });
    return { status: r.status, j: await r.json().catch(() => ({})) };
  } catch (e) { return { status: 0, j: { message: /abort|timeout/i.test(String(e && e.name) + String(e && e.message)) ? 'Bird yanıt vermedi (zaman aşımı).' : 'Bird’e ulaşılamadı: ' + String((e && e.message) || e) } }; }
}
// → { st: 'created' | 'updated', birdId } or { st: 'failed', code: 'api', reason, retry }
async function upsert(c, phone) {
  const attributes = nameAttrs(c), body = (mail) => ({ ...(Object.keys(attributes).length ? { attributes } : {}), ...(mail ? { addIdentifiers: [{ key: 'emailaddress', value: c.email }] } : {}) });
  let r = await patch(phone, body(!!c.email));
  if (r.status === 422 && /identifier/i.test(JSON.stringify(r.j)) && !c.email) { const enc = await patch(phone, body(false), false); if (enc.status === 200 || enc.status === 201) r = enc; }
  // the e-mail already belongs to another contact in Bird, or Bird does not take it: the person is still added by phone
  if (c.email && [409, 422].includes(r.status)) { const again = await patch(phone, body(false)); if (again.status === 200 || again.status === 201) r = again; }
  if (r.status === 201 || r.status === 200) return { st: r.status === 201 ? 'created' : 'updated', birdId: str(r.j && r.j.id, 80) };
  const msg = str((r.j && (r.j.message || r.j.code || (r.j.errors && JSON.stringify(r.j.errors)))) || '', 200);
  return { st: 'failed', code: 'api', reason: ('Bird hatası' + (r.status ? ' (HTTP ' + r.status + ')' : '') + (msg ? ': ' + msg : '')).slice(0, 240), retry: r.status === 0 || r.status === 429 || r.status >= 500 };
}

// Puts one CRM person to Bird and keeps what happened. force: ask Bird even when this number was already handed over.
// → { st: 'created' | 'updated' | 'same' | 'nophone' | 'gone' | 'failed', code?, reason? }
export async function syncOne(s, cid, { force = false } = {}) {
  const c = await s.get('contacts/' + cid);
  if (!c) { await Promise.all([s.del('birdq/' + cid), s.del('birdfail/' + cid)]); return { st: 'gone' }; }
  const raw = str(c.phone, 40), phone = intlPhone(raw), q = await s.get('birdq/' + cid);
  if (!raw) { if (q) await s.del('birdq/' + cid); if (await s.get('birdfail/' + cid)) await s.del('birdfail/' + cid); return { st: 'nophone' }; }
  if (!phone) { if (q) await s.del('birdq/' + cid); await s.set('birdfail/' + cid, { code: 'invalid', reason: INVALID, at: now() }); return { st: 'failed', code: 'invalid', reason: INVALID }; }
  const rec = await s.get('birdsync/c/' + cid), p = hash('bird:' + phone);
  if (!force && rec && rec.p === p) { if (q) await s.del('birdq/' + cid); return { st: 'same' }; }
  const r = await upsert(c, phone);
  if (r.st === 'failed') {
    const tries = ((q && q.tries) || 0) + 1;
    await s.set('birdfail/' + cid, { code: 'api', reason: r.reason, at: now() });
    if (r.retry && tries < TRIES) await s.set('birdq/' + cid, { at: (q && q.at) || now(), tries }); else if (q) await s.del('birdq/' + cid);
    return r;
  }
  await s.set('birdsync/c/' + cid, { p, birdId: r.birdId, how: r.st, at: now() });
  if (q) await s.del('birdq/' + cid);
  if (await s.get('birdfail/' + cid)) await s.del('birdfail/' + cid);
  return r;
}

/* ---------- at once: the people a request has just written ---------- */
// Only people added since the link was switched on are handed over here; an old card that is merely edited is left alone.
async function sinceOf(s) {
  let m = await s.get('birdsync/meta');
  if (!m) { await s.create('birdsync/meta', { since: new Date(Date.now() - 10 * 60 * 1000).toISOString() }); m = await s.get('birdsync/meta'); }
  return (m && m.since) || now();
}
async function noteRecent(s, rows) { // the last additions made at once, for the log screen
  if (!rows.length) return;
  const cur = (await s.get('birdsync/recent')) || { rows: [] };
  await s.set('birdsync/recent', { rows: rows.concat(cur.rows).slice(0, 30) });
}
// entries: [[contact id, createdAt]] as the store noticed them during the request
export async function syncTouched(s, entries) {
  if (!birdOn() || !entries.length) return { n: 0 };
  const since = await sinceOf(s), ids = [...new Set(entries.filter(([, at]) => at && at >= since).map(([cid]) => cid))];
  if (!ids.length) return { n: 0 };
  const tail = ids.slice(NOW_MAX);
  await pool(tail, 16, async (cid) => { if (!(await s.get('birdq/' + cid))) await s.set('birdq/' + cid, { at: now(), tries: 0 }); });
  const out = [], seen = [];
  await pool(ids.slice(0, NOW_MAX), 4, async (cid) => { const r = await syncOne(s, cid); out.push(r.st); if (r.st === 'created' || r.st === 'updated' || r.st === 'failed') seen.push({ id: cid, how: r.st, at: now() }); });
  await noteRecent(s, seen);
  return { n: ids.length, queued: tail.length, out };
}
// Called as a request ends (api.mjs). Returns a promise when there is something to hand over, null otherwise.
export function afterRequest(s) {
  const entries = takeTouched();
  if (!entries.length || !birdOn()) return null;
  return syncTouched(s, entries).catch((err) => { console.error('bird sync', err); });
}

/* ---------- the queue: a big import's remainder, and calls Bird did not answer ---------- */
export async function processQueue(s, { deadline }) {
  if (!birdOn()) return { off: true };
  const keys = await s.list('birdq/'), seen = []; let done = 0;
  await pool(keys, 4, async (k) => {
    if (Date.now() > deadline) return;
    const cid = k.slice('birdq/'.length), r = await syncOne(s, cid); done += 1;
    if (r.st === 'created' || r.st === 'updated') seen.push({ id: cid, how: r.st, at: now() });
  });
  await noteRecent(s, seen);
  return { waiting: keys.length, done };
}

/* ---------- the nightly check ---------- */
const istDay = () => istNow().slice(0, 10);
const dayStart = (day) => new Date(day + 'T00:00:00+03:00').toISOString(); // midnight in Istanbul, as the UTC stamp records carry
const runKey = (r) => 'birdruns/' + r.startedAt;
function newRun(kind, from, to, ids, by, day) {
  return { kind, day: day || istDay(), from, to, startedAt: now(), finishedAt: '', by: by || '', total: ids.length, pending: ids, checked: 0, existed: 0, added: [], failed: [], nophone: 0 };
}
async function inWindow(from, to) { return (await allContacts()).filter((c) => c.createdAt && c.createdAt >= from && c.createdAt < to).map((c) => c.id); }
// Works through a run's people until done or out of time; the record is saved as it goes, so the next tick carries on.
async function work(s, run, deadline) {
  while (run.pending.length && Date.now() < deadline) {
    const batch = run.pending.slice(0, 12);
    const res = await pool(batch, 4, async (cid) => ({ cid, r: birdOn() ? await syncOne(s, cid, { force: true }) : { st: 'failed', code: 'api', reason: 'Bird bağlı değil (BIRD_ACCESS_KEY / BIRD_WORKSPACE_ID).' } }));
    for (const { cid, r } of res) {
      if (r.st === 'gone') { run.total -= 1; continue; }
      run.checked += 1;
      if (r.st === 'created') { if (run.added.length < LIST_MAX) run.added.push(cid); run.addedN = (run.addedN || 0) + 1; }
      else if (r.st === 'updated' || r.st === 'same') run.existed += 1;
      else if (r.st === 'nophone') run.nophone += 1;
      else { if (run.failed.length < LIST_MAX) run.failed.push({ id: cid, code: r.code, reason: r.reason }); run.failedN = (run.failedN || 0) + 1; }
    }
    run.pending = run.pending.slice(batch.length);
    await s.set(runKey(run), run);
  }
  if (!run.pending.length && !run.finishedAt) { run.finishedAt = now(); await s.set(runKey(run), run); }
  return run;
}
async function openRun(s) { // the newest run, if it still has people to look at
  const keys = (await s.list('birdruns/')).sort(), last = keys.length ? await s.get(keys[keys.length - 1]) : null;
  for (const k of keys.slice(0, Math.max(0, keys.length - KEEP_RUNS))) await s.del(k);
  return last && !last.finishedAt ? last : null;
}
// The scheduled run, every five minutes on the live site: the queue first, then a run in progress, and at the first tick
// after 00:00 Istanbul time the night's run. A tick that was missed is made up for until 06:00; after that the day is skipped.
// clock: the Istanbul wall-clock time to go by (YYYY-MM-DDTHH:MM); tests pass one, the scheduled run uses the real one.
export async function tick(s, { budget = 18000, clock = istNow() } = {}) {
  const deadline = Date.now() + budget, out = { queue: await processQueue(s, { deadline }) };
  let run = await openRun(s);
  const day = clock.slice(0, 10);
  if (!run && clock.slice(11, 13) < '06' && await s.create('birdnight/' + day, { at: now() })) {
    const to = dayStart(day), from = new Date(Date.parse(to) - 864e5).toISOString();
    run = newRun('night', from, to, await inWindow(from, to), '', day); await s.set(runKey(run), run);
    for (const k of await s.list('birdnight/')) if (k.slice('birdnight/'.length) < new Date(Date.parse(day) - 14 * 864e5).toISOString().slice(0, 10)) await s.del(k);
  }
  if (run) { run = await work(s, run, deadline); out.run = { kind: run.kind, day: run.day, total: run.total, left: run.pending.length, added: run.addedN || 0, failed: run.failedN || 0 }; }
  return out;
}
// "Şimdi çalıştır" in HQ: the same check, for the 24 hours up to this moment.
export async function runNow(s, by) {
  if (await openRun(s)) return { busy: true };
  const to = now(), from = new Date(Date.now() - 864e5).toISOString();
  const run = newRun('manual', from, to, await inWindow(from, new Date(Date.now() + 1000).toISOString()), by); await s.set(runKey(run), run);
  return { run: await work(s, run, Date.now() + 15000) };
}

/* ---------- what HQ shows ---------- */
const card = (byId, cid) => { const c = byId.get(cid); return c ? { id: cid, name: c.name || '', phone: c.phone || '' } : { id: cid, name: 'Silinmiş kişi', phone: '', gone: true }; };
async function failures(s, byId) {
  const out = [];
  for (const k of await s.list('birdfail/')) {
    const cid = k.slice('birdfail/'.length), f = await s.get(k); if (!f) continue;
    if (!byId.has(cid) && !(await s.get('contacts/' + cid))) { await s.del(k); await s.del('birdq/' + cid); continue; } // the person was deleted from the CRM
    out.push({ ...card(byId, cid), code: f.code, reason: f.reason, at: f.at, retrying: !!(await s.get('birdq/' + cid)) });
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : -1));
}
export async function birdLog(s) {
  const byId = new Map((await allContacts()).map((c) => [c.id, c])), keys = (await s.list('birdruns/')).sort().reverse().slice(0, 40);
  const runs = (await pool(keys, 8, (k) => s.get(k))).filter(Boolean).map((r) => ({ kind: r.kind, day: r.day, from: r.from, to: r.to, startedAt: r.startedAt, finishedAt: r.finishedAt, by: r.by, total: r.total, left: r.pending.length, checked: r.checked, existed: r.existed, nophone: r.nophone, addedN: r.addedN || 0, failedN: r.failedN || 0, added: r.added.slice(0, 100).map((cid) => card(byId, cid)), failed: r.failed.slice(0, 100).map((f) => ({ ...card(byId, f.id), code: f.code, reason: f.reason })) }));
  const recent = (((await s.get('birdsync/recent')) || {}).rows || []).map((x) => ({ ...card(byId, x.id), how: x.how, at: x.at }));
  return { connected: birdConnected(), on: birdOn(), scheduled: scheduledHere(), since: ((await s.get('birdsync/meta')) || {}).since || '', queue: (await s.list('birdq/')).length, failures: await failures(s, byId), runs, recent };
}
// For Özet (health.mjs): people who could not be added, and a nightly check that stopped running.
export async function birdProblems(s) {
  const out = [], n = (await s.list('birdfail/')).length;
  if (n) out.push({ code: 'bird-sync', tone: 'warn', icon: 'users', title: n + ' kişi Bird’e eklenemedi', sub: 'CRM’e eklenen bu kişiler Bird kişi listesine girmedi: numara geçersiz olabilir ya da Bird hata vermiş olabilir. Sebebi kayıtta yazıyor.', nav: 'view=crm&tab=bird', go: 'Kaydı gör' });
  if (scheduledHere() && birdConnected()) {
    const m = await s.get('birdsync/meta'), keys = (await s.list('birdruns/')).sort().reverse();
    let lastNight = ''; for (const k of keys.slice(0, 10)) { const r = await s.get(k); if (r && r.kind === 'night') { lastNight = r.startedAt; break; } }
    const ref = lastNight || (m && m.since) || '';
    if (ref && Date.now() - Date.parse(ref) > 36 * 3600 * 1000) out.push({ code: 'bird-night', tone: 'warn', icon: 'users', title: 'Bird gece kontrolü ' + Math.floor((Date.now() - Date.parse(ref)) / 3600000) + ' saattir çalışmadı', sub: 'Her gece 00:00’da son 24 saatte CRM’e eklenenler Bird ile karşılaştırılır. “Şimdi çalıştır” ile elle başlatabilirsiniz.', nav: 'view=crm&tab=bird', go: 'Bird senkronu' });
  }
  return out;
}
// Admin routes under /api/hq/contacts/bird: the log, a run now, another try for the people who failed, dismissing a note.
export async function birdRoute(req, parts, s, me) {
  const m = req.method, { json, fail, body } = await import('./util.mjs');
  if (!parts[2] && m === 'GET') return json(await birdLog(s));
  if (parts[2] === 'run' && m === 'POST') {
    if (!birdOn()) return fail(400, birdConnected() ? 'Bird senkronu yalnızca canlı sitede çalışır.' : 'Bird bağlı değil: BIRD_ACCESS_KEY ve BIRD_WORKSPACE_ID tanımlı olmalı.');
    const r = await runNow(s, (me && me.name) || ''); if (r.busy) return fail(409, 'Bir kontrol zaten sürüyor; bittiğinde yeniden deneyin.');
    return json({ ok: true, total: r.run.total, left: r.run.pending.length, added: r.run.addedN || 0, failed: r.run.failedN || 0, log: await birdLog(s) });
  }
  if (parts[2] === 'retry' && m === 'POST') {
    if (!birdOn()) return fail(400, 'Bird senkronu bu ortamda kapalı.');
    const ids = (await s.list('birdfail/')).map((k) => k.slice('birdfail/'.length)).slice(0, 60), seen = []; let ok = 0;
    await pool(ids, 4, async (cid) => { const r = await syncOne(s, cid, { force: true }); if (r.st === 'created' || r.st === 'updated') { ok += 1; seen.push({ id: cid, how: r.st, at: now() }); } });
    await noteRecent(s, seen);
    return json({ ok: true, tried: ids.length, added: ok, log: await birdLog(s) });
  }
  if (parts[2] === 'dismiss' && m === 'POST') {
    const b = await body(req), cid = str(b.id, 40); if (!cid) return fail(400, 'Kişi seçilmedi.');
    await s.del('birdfail/' + cid); await s.del('birdq/' + cid);
    return json({ ok: true, log: await birdLog(s) });
  }
  return fail(404, 'Bulunamadı.');
}
