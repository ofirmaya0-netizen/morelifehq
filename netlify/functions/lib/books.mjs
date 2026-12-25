// Muhasebe: what the business owes the tax office and the SGK, on one screen (owner only). Sales come from the invoices HQ issues;
// costs come from the e-Faturas suppliers send to the Uyumsoft account and from lines entered by hand. tax.mjs does the arithmetic.
//   settings/tax        opening figures and choices
//   ledger/<id>         one income or expense line; a fetched invoice is 'uy-<ETTN>', so it is never added twice. With an eventId it
//                       is a line of that event's Kâr/Zarar as well (pnl.mjs), so nothing is entered twice. noDoc: there is no
//                       invoice for it: it counts in the event's profit, never in a tax figure
//   taxpaid/<key>       something paid: the key of the item, the day and the amount
import { all, pool, scheduledHere } from './store.mjs';
import { id } from './auth.mjs';
import { json, fail, now, str, body, csv, istToday, istNow, dateTr } from './util.mjs';
import { compute, addMonths, r2 } from './tax.mjs';
import { invSettings } from './invoices.mjs';
import * as U from './uyumsoft.mjs';
import { pushQueue } from './push.mjs';

export const CATS = { expense: ['Sanatçı ücreti', 'Mekân', 'Prodüksiyon', 'Reklam', 'Seyahat ve konaklama', 'Ekip ve güvenlik', 'Yazılım ve abonelik', 'Ödeme komisyonu', 'Ofis ve iletişim', 'Muhasebe ve hukuk', 'Vergi ve harç', 'Satıştan iade', 'Diğer gider'], income: ['Danışmanlık', 'Sponsorluk', 'Mekân / bar payı', 'Bilet ve masa', 'Kapı nakit', 'Diğer gelir'] };
const VAT_RATES = [0, 1, 10, 20];
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v, isMonth = (v) => /^20\d{2}-(0[1-9]|1[0-2])$/.test(v);
const num = (v) => { const t = String(v == null ? '' : v).replace(/\s/g, ''), n = r2(parseFloat(t.includes(',') || (typeof v === 'string' && /^\d{1,3}(\.\d{3})+$/.test(t)) ? t.replace(/\./g, '').replace(',', '.') : t)); return Number.isFinite(n) && n >= 0 && n < 1e10 ? n : null; };
const day = (iso) => new Date(Date.parse(iso) + 3 * 36e5).toISOString().slice(0, 10);

const DEFAULTS = { from: '', openVat: 0, openIncome: 0, openExpense: 0, openGecici: 0, openLoss: 0, bagkur: 0, young: false, youngFrom: 0, quarterly: false };
// Until the owner saves a first month, the books start with the first invoice HQ issued.
async function taxSettings(s, invoices) {
  const v = (await s.get('settings/tax')) || {}, first = invoices.filter((x) => x.status === 'issued').map((x) => day((x.p && x.p.sentAt) || x.issuedAt)).sort()[0];
  return { ...DEFAULTS, ...v, from: v.from || (first || istToday()).slice(0, 7), saved: !!v.from };
}

// Everything that counts, in lira. An invoice in another currency counts at the rate printed on it; one without a rate is left out and listed.
function movesOf(invoices, ledger) {
  const moves = [], noRate = [];
  for (const x of invoices) {
    if (x.status !== 'issued') continue;
    const f = x.currency === 'TRY' ? 1 : +x.rate || 0; if (!f) { noRate.push(x.number || x.orderNo); continue; }
    const base = { doc: x.number, party: x.buyer.name, label: x.event.title, orderNo: x.orderNo, source: 'hq' };
    moves.push({ ...base, id: 'inv:' + x.orderId + '~' + x.kind, date: day((x.p && x.p.sentAt) || x.issuedAt), kind: 'income', category: 'Bilet ve masa', net: r2(x.net * f), vat: r2(x.vat * f), vat2: 0, stopaj: 0, dVat: true, dTax: true });
    // a refund counts once the accountant has documented it: until then the tax on the sale is still owed
    (x.returns || []).forEach((r, i) => { if (r.done && x.total > 0) { const v = r2(x.vat * r.amount / x.total); moves.push({ ...base, id: 'ret:' + x.orderId + '~' + x.kind + ':' + i, date: day(r.doneAt || r.at), kind: 'expense', category: 'Satıştan iade', net: r2((r.amount - v) * f), vat: r2(v * f), vat2: 0, stopaj: 0, dVat: true, dTax: true }); } });
  }
  for (const l of ledger) if (l.status === 'ok' && !l.noDoc) moves.push({ ...l, vat2: l.vat2 || 0, stopaj: l.stopaj || 0 });
  return { moves, noRate };
}

async function books(s) {
  const [invoices, ledger, marks] = await Promise.all([all('invoices/'), all('ledger/'), all('taxpaid/')]), set = await taxSettings(s, invoices), today = istToday();
  const { moves, noRate } = movesOf(invoices, ledger), paid = Object.fromEntries(marks.map((p) => [p.key, p]));
  return { set, today, invoices, ledger, moves, noRate, ...compute(set, moves, paid, today) };
}

/* ---------- lines entered by hand ---------- */
export function lineInput(b, prev) {
  const l = { ...prev };
  if ('kind' in b && !prev.source) l.kind = b.kind === 'income' ? 'income' : 'expense';
  for (const [k, n] of [['label', 160], ['party', 120], ['doc', 40], ['note', 300]]) if (k in b) l[k] = str(b[k], n);
  if ('date' in b) { l.date = str(b.date, 10); if (!isDate(l.date)) return { error: 'Tarih geçersiz.' }; if (l.date > istToday()) return { error: 'İleri tarihli kayıt girilemez; belge tarihi gelince ekleyin.' }; }
  if ('category' in b) l.category = CATS[l.kind].includes(b.category) ? b.category : CATS[l.kind][CATS[l.kind].length - 1];
  if (l.source !== 'uyumsoft') { // the figures of a fetched invoice are the supplier's own
    if ('gross' in b) { l.gross = num(b.gross); if (!l.gross) return { error: 'Tutar geçersiz.' }; }
    if ('rate' in b) { l.rate = +b.rate; if (!VAT_RATES.includes(l.rate)) return { error: 'KDV oranı geçersiz.' }; }
    if ('vat' in b) { l.vatTyped = b.vat === '' || b.vat == null ? null : num(b.vat); if (b.vat !== '' && b.vat != null && l.vatTyped == null) return { error: 'KDV tutarı geçersiz.' }; }
    if (!l.gross) return { error: 'Tutar gerekli.' };
    l.vat = l.vatTyped != null ? l.vatTyped : r2(l.gross * (l.rate || 0) / (100 + (l.rate || 0)));
    if (l.vat >= l.gross) return { error: 'KDV tutarı toplamdan küçük olmalı.' };
    l.net = r2(l.gross - l.vat);
  }
  if ('eventId' in b) l.eventId = str(b.eventId, 40);
  if ('settled' in b) l.settled = !!b.settled;
  if ('invoiced' in b && l.source !== 'uyumsoft') { const was = l.noDoc; l.noDoc = !b.invoiced; if (was && !l.noDoc) l.dVat = l.dTax = true; }
  if (l.noDoc) { b = { ...b, stopaj: 0, abroad: false, dVat: false, dTax: false }; l.vat = 0; l.vatTyped = null; l.net = l.gross; }
  if ('stopaj' in b) { l.stopaj = b.stopaj === '' || b.stopaj == null ? 0 : num(b.stopaj); if (l.stopaj == null || l.stopaj >= l.net) return { error: 'Stopaj tutarı geçersiz.' }; }
  if ('abroad' in b) l.abroad = l.kind === 'expense' && !!b.abroad;
  if (l.abroad && l.vat) return { error: 'Yurt dışı hizmet seçiliyse KDV oranı %0 olmalı: KDV’yi satıcı değil siz beyan edersiniz.' };
  l.vat2 = l.abroad ? r2(l.net * 0.2) : 0;
  if ('dVat' in b) l.dVat = !!b.dVat;
  if ('dTax' in b) l.dTax = !!b.dTax;
  if (l.kind === 'income' && !l.noDoc) l.dVat = l.dTax = true;
  if (!l.date) return { error: 'Tarih gerekli.' };
  if (!l.label) return { error: 'Bir açıklama yazın.' };
  return { line: l };
}

/* ---------- e-Faturas suppliers sent ---------- */
const DEAD = ['Declined', 'Return', 'Canceled', 'EArchivedCanceled', 'Error'];
export async function pullInbox(s) {
  const st = (await s.get('config/uyumsoft')) || {}, conn = U.liveConn(st.ts), set = await taxSettings(s, await all('invoices/')), today = istToday();
  const back = new Date(Date.parse(today) - 100 * 864e5).toISOString().slice(0, 10), from = set.from + '-01' > back ? set.from + '-01' : back;
  let added = 0, seen = 0, more = false;
  const fresh = [];
  for (let page = 0; page < 4; page++) {
    const r = await U.inboxList(conn, { from, to: today, page });
    for (const x of r.items) {
      seen += 1; if (!x.id || DEAD.includes(x.status) || !isDate(x.date)) continue;
      const k = 'ledger/uy-' + x.id; if (await s.get(k)) continue;
      const f = x.currency === 'TRY' ? 1 : x.rate, back2 = x.tip === 'Return', ok = f > 0 && x.net >= 0 && x.vat >= 0 && (x.net > 0 || x.vat > 0);
      const line = { id: 'uy-' + x.id, source: 'uyumsoft', status: 'review', kind: 'expense', date: x.date, doc: x.number, party: x.party, vkn: x.vkn, label: x.party || x.number, category: back2 ? 'Satıştan iade' : 'Diğer gider', rate: null, net: ok ? r2(x.net * f) : 0, vat: ok ? r2(x.vat * f) : 0, gross: ok ? r2((x.net + x.vat) * f) : 0, vat2: 0, stopaj: 0, dVat: true, dTax: true, currency: x.currency,
        // what the supplier asks to be paid differs from net + VAT: withholding, special taxes or rounding the list doesn't break down
        flag: !ok ? 'Tutarı okunamadı; elle girin.' : Math.abs(x.payable - x.net - x.vat) > 1 ? 'Ödenecek tutar (' + x.payable + ' ' + x.currency + ') matrah + KDV’den farklı: tevkifat ya da özel vergi olabilir, faturaya bakın.' : back2 ? 'Müşteriden gelen iade faturası.' : '', by: 'Uyumsoft', at: now() };
      if (await s.create(k, line)) { added += 1; fresh.push(line); }
    }
    more = page + 1 < r.pages; if (!more) break;
  }
  // nothing in the period: say whether the months before it hold any, so an empty list can be trusted
  let earlier = null; if (!seen) { const r = await U.inboxList(conn, { from: back, to: today }); earlier = r.total == null ? r.items.length : r.total; }
  if (conn.switched) await s.set('config/uyumsoft', { ...((await s.get('config/uyumsoft')) || {}), ts: conn.ts });
  const rec = { at: now(), added, seen, more, earlier, error: '' }; await s.set('config/taxPull', rec);
  return { ...rec, fresh };
}
// From the five-minute invoice run: the inbox is read a few times a day.
export async function pullRun(s) {
  if (!U.uyEnv().ready || (await invSettings(s)).mode !== 'uyumsoft') return null;
  const last = (await s.get('config/taxPull')) || {}; if (last.at && Date.now() - Date.parse(last.at) < 6 * 36e5) return null;
  try {
    const r = await pullInbox(s);
    if (r.added) pushQueue({ kind: 'tax', title: r.added === 1 ? 'Yeni gider faturası' : r.added + ' yeni gider faturası', body: r.fresh.slice(0, 3).map((x) => x.party).join(', ') + ' · onayınızı bekliyor', url: '/hq?view=muhasebe&tab=defter' });
    return { added: r.added, seen: r.seen };
  } catch (err) { await s.set('config/taxPull', { ...last, at: now(), error: String(err.message || err).slice(0, 300) }); throw err; }
}

/* ---------- reminders ---------- */
const lira = (n) => new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
// Once a day after ten: seven days, two days and on the last day itself, and the day after it was missed.
export async function taxReminders(s, force) {
  if (!force && (!scheduledHere() || istNow().slice(11) < '10:00')) return null;
  const today = istToday(), k = 'config/taxPing'; if (((await s.get(k)) || {}).day === today) return null;
  await s.set(k, { day: today });
  const b = await books(s); let sent = 0;
  for (const x of b.items) {
    if (x.paid || x.running) continue;
    const left = Math.round((Date.parse(x.due) - Date.parse(today)) / 864e5); if (![7, 2, 0, -1].includes(left) || (!x.amount && !x.file)) continue;
    pushQueue({ kind: 'tax', title: x.label + ' · ' + (left > 0 ? left + ' gün kaldı' : left ? 'son gün geçti' : 'bugün son gün'), body: x.period + ' · ' + (x.amount ? lira(x.amount) + ' (tahmini)' : 'ödeme çıkmıyor, beyanname yine verilir') + ' · son gün ' + dateTr(x.due), url: '/hq?view=muhasebe' }); sent += 1;
  }
  return { sent };
}

// For the owner's Özet: what falls due within two weeks (or is late), and fetched invoices waiting for a yes.
export async function taxDue(s) {
  const b = await books(s), until = new Date(Date.parse(b.today) + 14 * 864e5).toISOString().slice(0, 10);
  return { items: b.items.filter((x) => !x.paid && !x.running && x.due <= until && (x.amount > 0 || x.file)).slice(0, 6).map((x) => ({ label: x.label, period: x.period, amount: x.amount, due: x.due })), review: b.ledger.filter((l) => l.status === 'review').length };
}

/* ---------- /api/hq/books ---------- */
export async function booksRoute(req, parts, url, s, me) {
  const m = req.method;
  if (!parts[1] && m === 'GET') {
    const b = await books(s), inv = await invSettings(s), wait = b.invoices.filter((x) => ['manual', 'queued', 'working', 'failed', 'check'].includes(x.status)), refs = new Set(b.ledger.map((l) => l.ref).filter(Boolean));
    const fees = []; // artist payments already made that are not in the books yet
    for (const k of await all('bookings/')) for (const p of k.payments || []) if (p.paidAt && day(p.paidAt.length > 10 ? p.paidAt : p.paidAt + 'T00:00:00+03:00') >= b.set.from + '-01' && !refs.has('bk:' + k.id + ':' + p.id)) fees.push({ ref: 'bk:' + k.id + ':' + p.id, artist: k.artist, label: p.label, amount: p.amount, currency: p.currency, date: p.paidAt.slice(0, 10) });
    const evs = (await all('events/')).map((e) => ({ id: e.id, title: e.title, date: e.date || '' })).sort((x, y) => y.date.localeCompare(x.date)), noDoc = b.ledger.filter((l) => l.status === 'ok' && l.noDoc).map((l) => ({ ...l, vat2: 0, stopaj: 0 }));
    // lines entered in an event's Kâr/Zarar before the two were one, and those still in a foreign currency without an invoice: shown, not counted
    for (const p of await pool(evs, 24, async (e) => ({ ...((await s.get('pnl/' + e.id)) || {}), eventId: e.id }))) for (const l of p.lines || []) noDoc.push({ id: 'pnl:' + l.id, source: 'pnl', kind: l.kind, date: l.date || day(l.at || now()), label: l.label, category: l.category, net: l.amount, gross: l.amount, vat: 0, vat2: 0, stopaj: 0, dVat: false, dTax: false, noDoc: true, note: l.note, currency: l.currency, eventId: p.eventId });
    const lines = b.moves.concat(noDoc).map((x) => ({ id: x.id, source: x.source || 'manual', status: 'ok', kind: x.kind, date: x.date, doc: x.doc || '', party: x.party || '', label: x.label || '', category: x.category || '', net: x.net, vat: x.vat, vat2: x.vat2, stopaj: x.stopaj, gross: x.gross != null ? x.gross : r2(x.net + x.vat), rate: x.rate, vatTyped: x.vatTyped, abroad: !!x.abroad, dVat: x.dVat, dTax: x.dTax, note: x.note || '', flag: x.flag || '', orderNo: x.orderNo || '', eventId: x.eventId || '', noDoc: !!x.noDoc, settled: x.settled, currency: x.source === 'pnl' ? x.currency : 'TRY' })).sort((x, y) => y.date.localeCompare(x.date));
    return json({ today: b.today, settings: b.set, categories: CATS, rates: VAT_RATES, events: evs, noDocIncome: noDoc.filter((x) => x.kind === 'income').length, items: b.items, vat: b.vat, years: b.years, setAside: b.setAside, late: b.late, next: b.next, lines,
      review: b.ledger.filter((l) => l.status === 'review').sort((x, y) => y.date.localeCompare(x.date)), ignored: b.ledger.filter((l) => l.status === 'ignored').length, fees,
      waiting: { n: wait.length, vat: r2(wait.filter((x) => x.currency === 'TRY').reduce((n, x) => n + x.vat, 0)) }, returns: b.invoices.filter((x) => x.status === 'issued' && (x.returns || []).some((r) => !r.done)).length, noRate: b.noRate,
      invoicing: { mode: inv.mode, door: inv.door, tables: inv.tables }, uyumsoft: { ready: U.uyEnv().ready, pull: (await s.get('config/taxPull')) || null } });
  }
  if (parts[1] === 'settings' && m === 'PUT') {
    const b = await body(req), n = { ...DEFAULTS, ...((await s.get('settings/tax')) || {}) };
    if ('from' in b) { n.from = str(b.from, 7); if (!isMonth(n.from) || n.from > istToday().slice(0, 7) || n.from < addMonths(istToday().slice(0, 7), -36)) return fail(400, 'Başlangıç ayı geçersiz.'); }
    for (const [k, l] of [['openVat', 'Devreden KDV'], ['openIncome', 'Önceki gelir'], ['openExpense', 'Önceki gider'], ['openGecici', 'Ödenen geçici vergi'], ['openLoss', 'Geçmiş yıl zararı'], ['bagkur', 'Bağ-Kur primi']]) if (k in b) { n[k] = b[k] === '' || b[k] == null ? 0 : num(b[k]); if (n[k] == null) return fail(400, l + ' geçersiz.'); }
    if ('quarterly' in b) n.quarterly = !!b.quarterly;
    if ('young' in b) n.young = !!b.young;
    if ('youngFrom' in b) n.youngFrom = parseInt(b.youngFrom, 10) || 0;
    if (n.young && !(n.youngFrom >= 2018 && n.youngFrom <= +istToday().slice(0, 4))) return fail(400, 'Genç girişimci istisnası için mükellefiyetin başladığı yılı girin.');
    if (!n.from) return fail(400, 'Başlangıç ayı gerekli.');
    await s.set('settings/tax', { ...n, updatedAt: now() }); return json({ ok: true });
  }
  if (parts[1] === 'paid' && m === 'POST') {
    const b = await body(req), key = str(b.key, 40), k = 'taxpaid/' + key.replace(/:/g, '~'); if (!/^[a-z0-9]+:[\d-]+$/.test(key)) return fail(400, 'Kalem geçersiz.');
    if (b.undo) { await s.del(k); return json({ ok: true, undone: true }); }
    const it = (await books(s)).items.find((x) => x.key === key); if (!it) return fail(404, 'Kalem bulunamadı.');
    if (it.running) return fail(409, 'Dönem henüz kapanmadı.');
    const amount = num(b.amount), on = str(b.on, 10); if (amount == null) return fail(400, 'Tutar geçersiz.'); if (!isDate(on) || on > istToday()) return fail(400, 'Ödeme tarihi geçersiz.');
    await s.set(k, { key, amount, on, by: me.name, at: now() }); return json({ ok: true, label: it.label + ' · ' + it.period });
  }
  if (parts[1] === 'pull' && m === 'POST') {
    if (!U.uyEnv().ready) return fail(409, 'Uyumsoft kullanıcısı tanımlı değil.');
    try { const { fresh, ...r } = await pullInbox(s); return json(r); } catch (err) { return fail(502, String(err.message || err)); }
  }
  if (parts[1] === 'export.csv' && m === 'GET') {
    const from = url.searchParams.get('from') || '', to = url.searchParams.get('to') || '9999', b = await books(s);
    const rows = b.moves.filter((x) => x.date.slice(0, 7) >= from && x.date.slice(0, 7) <= to).sort((x, y) => x.date.localeCompare(y.date)).map((x) => [x.date, x.kind === 'income' ? 'Gelir' : 'Gider', x.doc || '', x.party || '', x.vkn || '', x.label || '', x.category || '', x.net, x.vat, r2(x.net + x.vat), x.vat2 || '', x.stopaj || '', x.kind === 'income' ? '' : x.dVat ? 'Evet' : 'Hayır', x.kind === 'income' ? '' : x.dTax ? 'Evet' : 'Hayır', { hq: 'HQ satışı', uyumsoft: 'Gelen e-Fatura' }[x.source] || 'Elle', x.note || '']);
    return csv('defter-' + (from || 'tum') + '.csv', [['Tarih', 'Tür', 'Belge no', 'Karşı taraf', 'VKN / TCKN', 'Açıklama', 'Kategori', 'Matrah (TL)', 'KDV (TL)', 'Toplam (TL)', 'KDV-2 (TL)', 'Stopaj (TL)', 'KDV indirilir', 'Gider yazılır', 'Kaynak', 'Not']].concat(rows));
  }
  if (parts[1] === 'lines') {
    if (parts[2] === 'approve' && m === 'POST') {
      const ids = ((await body(req)).ids || []).slice(0, 400); let n = 0;
      for (const i of ids) { const l = await s.get('ledger/' + str(i, 80)); if (l && l.status === 'review' && l.gross > 0) { await s.set('ledger/' + l.id, { ...l, status: 'ok', okBy: me.name, okAt: now() }); n += 1; } }
      return json({ approved: n });
    }
    if (!parts[2] && m === 'POST') {
      const b = await body(req), ref = /^bk:[\w-]+:[\w-]+$/.test(b.ref || '') ? b.ref : '';
      if (ref && (await all('ledger/')).some((l) => l.ref === ref)) return fail(409, 'Bu ödeme zaten defterde.');
      const kind = b.kind === 'income' ? 'income' : 'expense', r = lineInput(b, { id: id(), source: '', status: 'ok', kind, date: '', doc: '', party: '', label: '', category: CATS[kind][CATS[kind].length - 1], gross: null, rate: 20, vatTyped: null, net: 0, vat: 0, vat2: 0, stopaj: 0, dVat: true, dTax: true, abroad: false, noDoc: false, settled: true, eventId: '', note: '', ...(ref ? { ref } : {}), by: me.name, at: now() });
      if (r.error) return fail(400, r.error);
      if (r.line.eventId && !(await s.get('events/' + r.line.eventId))) return fail(400, 'Etkinlik bulunamadı.');
      await s.set('ledger/' + r.line.id, r.line); return json({ line: r.line }, 201);
    }
    const l = parts[2] && /^[\w-]+$/.test(parts[2]) ? await s.get('ledger/' + parts[2]) : null; if (!l) return fail(404, 'Kayıt bulunamadı.');
    if (parts[3] === 'pdf' && m === 'GET') {
      if (l.source !== 'uyumsoft') return fail(404, 'PDF yok.');
      try { const pdf = await U.inboxPdf(U.liveConn(((await s.get('config/uyumsoft')) || {}).ts), l.id.slice(3)); return pdf ? new Response(pdf, { headers: { 'content-type': 'application/pdf', 'cache-control': 'no-store', 'content-disposition': 'inline; filename="fatura.pdf"' } }) : fail(404, 'PDF yok.'); } catch (err) { return fail(502, String(err.message || err)); }
    }
    if (m === 'PUT') {
      const b = await body(req);
      if (['ok', 'ignored', 'review'].includes(b.status) && l.source === 'uyumsoft') { if (b.status === 'ok' && !(l.gross > 0)) return fail(409, 'Tutarı okunamayan fatura onaylanamaz; elle gider olarak girin.'); l.status = b.status; }
      const r = lineInput(b, l); if (r.error) return fail(400, r.error);
      if ('eventId' in b && r.line.eventId && !(await s.get('events/' + r.line.eventId))) return fail(400, 'Etkinlik bulunamadı.');
      await s.set('ledger/' + l.id, { ...r.line, updatedAt: now(), updatedBy: me.name }); return json({ line: r.line });
    }
    if (m === 'DELETE') {
      if (l.source === 'uyumsoft') return fail(409, 'Gelen fatura silinmez; “İşletmeye ait değil” deyin.');
      await s.del('ledger/' + l.id); return json({ ok: true, removed: true });
    }
  }
  return fail(404, 'Bulunamadı.');
}
