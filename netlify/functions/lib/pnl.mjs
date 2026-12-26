// Profit and loss of one event. Ticket income comes from the event's own sales and artist fees from its bookings;
// everything else (bar share, sponsors, production, venue, travel…) is entered as lines. Those are lines of the Muhasebe ledger that
// name the event (books.mjs), so a cost is entered once; only an amount in a foreign currency without an invoice stays in this record.
// Everything is counted without VAT where there is an invoice: VAT is not income, and what was paid can be deducted. Amounts in other currencies
// count toward the result only once a rate to the event's reporting currency has been entered: HQ never guesses a rate.
import { all } from './store.mjs';
import { id } from './auth.mjs';
import { json, fail, now, str, body, istToday } from './util.mjs';
import { eventSales, CURRENCIES } from './tickets.mjs';
import { pastOf, pastSummary } from './pastsales.mjs';
import { CATS, lineInput } from './books.mjs';
import { invSettings } from './invoices.mjs';

const r2 = (n) => Math.round(n * 100) / 100;
const OUT = ['Satıştan iade'], PCATS = { income: CATS.income, expense: CATS.expense.filter((c) => !OUT.includes(c)) };
const WAS = { 'Prodüksiyon (ses, ışık, sahne)': 'Prodüksiyon', Pazarlama: 'Reklam', 'Bar / mekân payı': 'Mekân / bar payı', 'Masa / loca': 'Bilet ve masa' }; // names this screen used before it shared the ledger's
const num = (v) => { const n = r2(parseFloat(String(v == null ? '' : v).replace(/\s/g, '').replace(',', '.'))); return Number.isFinite(n) && n >= 0 && n < 1e9 ? n : null; };

// Cost per ticket and the break-even count, from the ticket income lines (HQ's own sale and any past sale) once each is in
// the reporting currency; a line still waiting for a rate leaves both out rather than guessing.
function perTicket(rows, expense) {
  const t = rows.filter((r) => r.auto === 'tickets' || r.auto === 'past');
  const tickets = t.reduce((n, r) => n + (r.paidTickets || 0), 0);
  if (!tickets || t.some((r) => r.inReport == null)) return null;
  const income = t.reduce((n, r) => n + r.inReport, 0);
  return { tickets, cost: r2(expense / tickets), breakEven: income > 0 ? Math.ceil(expense / (income / tickets)) : null };
}

// Lines of the ledger that name this event. An artist fee entered from Booking is left out: the booking itself is already a row here.
const ledgerOf = async (eventId) => (await all('ledger/')).filter((l) => l.eventId === eventId && l.status === 'ok' && !l.ref);
// One of them as a row: without the VAT that can be deducted (or was charged on top), in the currency it was agreed in.
function rowOf(l) {
  const net = l.noDoc ? l.gross : l.kind === 'income' ? l.net : r2(l.net + (l.dVat ? 0 : l.vat)), fx = l.cur && l.curAmount;
  return { id: l.id, kind: l.kind, category: l.category, label: l.label, amount: fx ? r2(l.curAmount * net / l.gross) : net, currency: fx ? l.cur : 'TRY', ...(fx ? { lira: net } : {}), settled: l.settled, note: l.note || '', date: l.date, ledger: true, inbox: l.source === 'uyumsoft', noDoc: !!l.noDoc, gross: l.gross, entered: fx ? l.curAmount : l.gross, vat: l.noDoc ? 0 : l.vat, vatRate: l.rate };
}

export async function pnlRoute(req, parts, s, me) {
  const m = req.method, e = await s.get('events/' + parts[1]); if (!e) return fail(404, 'Etkinlik bulunamadı.');
  const rec = { currency: '', rates: {}, lines: [], ...((await s.get('pnl/' + e.id)) || {}) }, save = () => s.set('pnl/' + e.id, { ...rec, updatedAt: now() });
  if (!parts[2] && m === 'GET') {
    const sales = await eventSales(s, e.id), past = pastSummary(await pastOf(s, e.id)), rows = [];
    const cur = rec.currency || (sales && sales.tickets && sales.currency) || (past && past.currency) || (sales && sales.currency) || 'TRY';
    const vs = await invSettings(s), inside = (p) => { const v = r2((p.net - p.fee) * vs.ticketVat / (100 + vs.ticketVat) + p.fee * vs.feeVat / (100 + vs.feeVat)); return { amount: r2(p.net - v), vat: v }; }, vat = { out: 0, in: 0 };
    const sold = (auto, label, p, more) => { const x = inside(p); if (sales.currency === 'TRY') vat.out += x.vat; rows.push({ auto, kind: 'income', category: auto === 'tables' ? 'Masa ödemesi' : 'Bilet satışı', label, amount: x.amount, gross: p.net, vat: x.vat, currency: sales.currency, settled: true, ...more }); };
    if (sales && (sales.tickets || sales.ticketParts.net)) sold('tickets', sales.tickets + ' bilet (iadeler düşülmüş, hizmet bedeli dahil)', sales.ticketParts, { paidTickets: sales.tickets });
    if (sales && sales.tables) sold('tables', sales.tables + ' masa ödemesi (depozito ya da tamamı)', sales.tableParts);
    // tickets sold before HQ sold them, as entered under Biletler → Geçmiş satış; the platform's cut is its own expense line
    if (past && past.revenue) rows.push({ auto: 'past', kind: 'income', category: 'Bilet satışı', label: past.paid.toLocaleString('tr-TR') + ' bilet' + (past.free ? ' + ' + past.free.toLocaleString('tr-TR') + ' ücretsiz' : '') + (past.source ? ' · ' + past.source : '') + ' (geçmiş satış, KDV ayrılmadı)', amount: past.revenue, currency: past.currency, settled: true, paidTickets: past.paid });
    if (past && past.fee) rows.push({ auto: 'pastFee', kind: 'expense', category: 'Ödeme komisyonu', label: (past.source || 'Bilet platformu') + ' kesintisi (geçmiş satış)', amount: past.fee, currency: past.currency, settled: true });
    for (const k of (await all('bookings/')).filter((b) => b.eventId === e.id && b.stage !== 'cancelled' && b.fee != null)) {
      const paid = r2((k.payments || []).filter((p) => p.paidAt && p.currency === k.currency).reduce((n, p) => n + p.amount, 0));
      rows.push({ auto: 'booking', bookingId: k.id, kind: 'expense', category: 'Sanatçı ücreti', label: k.artist + (k.agency ? ' · ' + k.agency : ''), amount: k.fee, currency: k.currency, settled: paid >= k.fee, paid, note: k.feeNote || '' });
    }
    for (const l of rec.lines) rows.push({ ...l, category: WAS[l.category] || l.category, noDoc: true });
    for (const l of await ledgerOf(e.id)) { const r = rowOf(l); if (!l.noDoc) { if (l.kind === 'income') vat.out += l.vat; else if (l.dVat) vat.in += l.vat; } rows.push(r); }
    const need = [...new Set(rows.filter((r) => !(r.lira && cur === 'TRY')).map((r) => r.currency).filter((c) => c !== cur))], missing = need.filter((c) => !(rec.rates[c] > 0));
    let income = 0, expense = 0, open = 0;
    for (const r of rows) { const rate = r.currency === cur ? 1 : rec.rates[r.currency]; r.inReport = r.lira && cur === 'TRY' ? r.lira : rate > 0 ? r2(r.amount * rate) : null; if (r.inReport == null) continue; if (r.kind === 'income') income += r.inReport; else { expense += r.inReport; if (r.settled === false) open += r.inReport - (r.paid ? r2(r.paid * rate) : 0); } }
    const own = me && me.role === 'owner'; if (!own) for (const r of rows) delete r.vat; // VAT is accounting: the owner's alone
    return json({ event: { id: e.id, title: e.title, date: e.date }, currency: cur, currencies: CURRENCIES, rates: rec.rates, need, missing, rows, categories: PCATS, rates2: [0, 1, 10, 20], today: istToday(), vat: own ? { out: r2(vat.out), in: r2(vat.in) } : { out: 0, in: 0 },
      totals: { income: r2(income), expense: r2(expense), net: r2(income - expense), margin: income > 0 ? Math.round((income - expense) / income * 100) : null, unpaid: r2(open), complete: !missing.length },
      perTicket: perTicket(rows, expense) });
  }
  if (!parts[2] && m === 'PUT') { // reporting currency and the rates used for this event
    const b = await body(req);
    if ('currency' in b) rec.currency = CURRENCIES.includes(b.currency) ? b.currency : '';
    if (b.rates && typeof b.rates === 'object') for (const c of CURRENCIES) if (c in b.rates) { if (b.rates[c] === '' || b.rates[c] == null) delete rec.rates[c]; else { const v = parseFloat(String(b.rates[c]).replace(',', '.')); if (!(v > 0) || v > 1e6) return fail(400, c + ' kuru geçersiz.'); rec.rates[c] = v; } }
    await save(); return json({ ok: true, eventTitle: e.title });
  }
  if (parts[2] === 'lines') {
    const old = rec.lines.find((l) => l.id === parts[3]), led = parts[3] && !old ? (await ledgerOf(e.id)).find((l) => l.id === parts[3]) : null, prev = old ? { ...old, noDoc: true } : led;
    if (parts[3] && !prev) return fail(404, 'Satır bulunamadı.');
    if (led && led.source === 'uyumsoft') return fail(409, 'Bu satır gelen bir faturadan; Muhasebe’den düzenlenir.');
    const drop = async () => { if (old) { rec.lines = rec.lines.filter((l) => l !== old); await save(); } else if (led) await s.del('ledger/' + led.id); };
    if (parts[3] && m === 'DELETE') { await drop(); return json({ ok: true, removed: prev, eventTitle: e.title }); }
    if (parts[3] ? m === 'PUT' : m === 'POST') {
      const b = await body(req), cur0 = prev ? (old ? old.currency : led.cur || 'TRY') : rec.currency || 'TRY', cur = 'currency' in b ? (CURRENCIES.includes(b.currency) ? b.currency : 'TRY') : cur0;
      const kind = prev ? prev.kind : b.kind === 'income' ? 'income' : 'expense', invoiced = 'invoiced' in b ? !!b.invoiced : !!prev && !prev.noDoc, cats = PCATS[kind], cat = 'category' in b ? WAS[b.category] || b.category : prev ? WAS[prev.category] || prev.category : '';
      const amount = 'amount' in b ? num(b.amount) : prev ? (old ? old.amount : led.curAmount || led.gross) : null, label = 'label' in b ? str(b.label, 160) : prev ? prev.label : '';
      if (!amount) return fail(400, 'Tutar geçersiz.'); if (!label) return fail(400, 'Satıra bir açıklama yazın.');
      const common = { label, category: cats.includes(cat) ? cat : cats[cats.length - 1], settled: 'settled' in b ? !!b.settled : !!(prev && prev.settled), note: 'note' in b ? str(b.note, 300) : (prev && prev.note) || '' }, date = 'date' in b && b.date ? str(b.date, 10) : (prev && prev.date) || istToday();
      if (cur !== 'TRY' && !invoiced) { // no invoice, no lira amount: it stays with the event, in its own currency
        if (!old && rec.lines.length >= 200) return fail(400, 'Bir etkinlikte en fazla 200 satır olabilir.');
        const l = { id: prev ? prev.id : id(), kind, ...common, amount, currency: cur, date, by: me.name, at: (prev && prev.at) || now() }; if (led) await drop();
        if (old) rec.lines[rec.lines.indexOf(old)] = l; else rec.lines.push(l); await save(); return json({ line: l, eventTitle: e.title }, prev ? 200 : 201);
      }
      const gross = cur === 'TRY' ? amount : 'tryAmount' in b ? num(b.tryAmount) : led ? led.gross : null; if (!gross) return fail(400, 'Faturalı döviz tutarının fatura günündeki ₺ karşılığını yazın.');
      const base = led || { id: old ? old.id : id(), source: '', status: 'ok', kind, doc: '', party: '', rate: 20, vatTyped: null, vat2: 0, stopaj: 0, dVat: true, dTax: true, abroad: false, by: me.name, at: (old && old.at) || now() };
      const r = lineInput({ ...common, date, gross, eventId: e.id, invoiced, ...('vatRate' in b ? { rate: b.vatRate, vat: '' } : {}) }, base); if (r.error) return fail(400, r.error);
      const l = { ...r.line, cur: cur === 'TRY' ? '' : cur, curAmount: cur === 'TRY' ? null : amount, updatedAt: now() }; await s.set('ledger/' + l.id, l); if (old) await drop();
      return json({ line: { ...rowOf(l), amount: rowOf(l).amount }, eventTitle: e.title }, prev ? 200 : 201);
    }
  }
  return fail(404, 'Bulunamadı.');
}
