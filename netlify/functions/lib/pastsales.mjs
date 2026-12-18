// Past ticket sales: what an event sold before HQ sold tickets itself (on Weeztix, or another platform's report), entered
// by hand so the record lives in HQ. One record per event (`pastsales/<eventId>`): where the figures come from, the
// currency, the platform's cut and one line per ticket type and price. HQ reads it only in its own screens (Biletler,
// Kâr/Zarar, the events list) for the people who see money; it is never shown on the site and does not touch HQ's own sale.
import { id } from './auth.mjs';
import { json, fail, now, str, body } from './util.mjs';
import { CURRENCIES } from './tickets.mjs';

const r2 = (n) => Math.round(n * 100) / 100;
export const MAX_PAST_LINES = 120;

// A number as people type it or paste it from a spreadsheet: 2500, "2.500", "2.500,00 ₺", "6363.36", "6.363,36", "2,500.50".
// With both separators the last one is the decimal; with one alone, three digits after it mean a thousands separator.
export function amount(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let t = String(v == null ? '' : v).replace(/[^\d.,-]/g, '');
  if (!t || t === '-') return null;
  const dot = t.lastIndexOf('.'), com = t.lastIndexOf(',');
  if (dot > -1 && com > -1) t = dot > com ? t.replace(/,/g, '') : t.replace(/\./g, '').replace(',', '.');
  else if (com > -1) t = /^-?\d{1,3}(,\d{3})+$/.test(t) ? t.replace(/,/g, '') : t.replace(',', '.');
  else if (dot > -1 && /^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  const n = parseFloat(t);
  return Number.isFinite(n) ? n : null;
}
// 2025-07-26 or 26.07.2025 → 2025-07-26; anything else → ''
export function day(v) {
  const t = str(v, 20), m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(t), iso = m ? m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0') : t;
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && new Date(iso + 'T00:00:00Z').toISOString().slice(0, 10) === iso ? iso : '';
}

// Totals of one record: every ticket, the paid ones and the free ones (price 0: imported tickets, invitations), revenue.
export function pastSummary(rec) {
  if (!rec || !Array.isArray(rec.lines) || !rec.lines.length) return null;
  let tickets = 0, paid = 0, free = 0, revenue = 0, min = null, max = null;
  for (const l of rec.lines) {
    tickets += l.qty;
    if (l.price > 0) { paid += l.qty; revenue += l.price * l.qty; min = min == null ? l.price : Math.min(min, l.price); max = max == null ? l.price : Math.max(max, l.price); } else free += l.qty;
  }
  revenue = r2(revenue);
  const fee = rec.fee != null && rec.fee > 0 ? rec.fee : null;
  return { tickets, paid, free, revenue, currency: rec.currency || 'TRY', source: rec.source || '', fee, net: fee != null ? r2(revenue - fee) : null, avg: paid ? r2(revenue / paid) : null, min, max, lines: rec.lines.length };
}
export async function pastOf(s, eventId) { return (await s.get('pastsales/' + eventId)) || null; }

// One line from a form or a pasted row. `prev` is the line being edited (absent fields keep their value).
function shapeLine(b, prev) {
  const l = { ...prev };
  if ('name' in b) l.name = str(b.name, 80);
  if ('price' in b) { const p = amount(b.price); l.price = p == null || p < 0 || p >= 1e8 ? NaN : r2(p); }
  if ('qty' in b) { const q = amount(b.qty); l.qty = q == null || q < 1 || q > 1e6 || q % 1 ? NaN : q; }
  if ('first' in b) { if (str(b.first) && !day(b.first)) return { error: 'İlk satış tarihi geçersiz.' }; l.first = day(b.first); }
  if ('last' in b) { if (str(b.last) && !day(b.last)) return { error: 'Son satış tarihi geçersiz.' }; l.last = day(b.last); }
  if ('note' in b) l.note = str(b.note, 200);
  if (!l.name) return { error: 'Bilet tipini yazın.' };
  if (!Number.isFinite(l.price)) return { error: 'Fiyat geçersiz (ücretsiz bilet için 0 yazın).' };
  if (!Number.isFinite(l.qty)) return { error: 'Adet 1 ya da daha fazla bir tam sayı olmalı.' };
  if (l.first && l.last && l.first > l.last) return { error: 'İlk satış tarihi son satıştan sonra olamaz.' };
  return { line: l };
}

export async function pastSalesRoute(req, parts, s, me) {
  const m = req.method, e = await s.get('events/' + str(parts[1], 40));
  if (!e) return fail(404, 'Etkinlik bulunamadı.');
  const key = 'pastsales/' + e.id, had = await s.get(key);
  const rec = { source: '', currency: 'TRY', fee: null, note: '', lines: [], ...(had || {}) };
  const save = () => s.set(key, { ...rec, updatedAt: now(), by: me.name });
  const view = () => ({ event: { id: e.id, title: e.title, date: e.date, venue: e.venue }, source: rec.source, currency: rec.currency, fee: rec.fee, note: rec.note, lines: rec.lines, summary: pastSummary(rec), currencies: CURRENCIES, updatedAt: rec.updatedAt || (had && had.updatedAt) || '', by: rec.by || '' });

  if (!parts[2] && m === 'GET') return json(view());
  if (!parts[2] && m === 'PUT') { // where the figures come from, their currency, the platform's cut and a note
    const b = await body(req);
    if ('source' in b) rec.source = str(b.source, 60);
    if ('currency' in b) { if (!CURRENCIES.includes(b.currency)) return fail(400, 'Para birimi geçersiz.'); rec.currency = b.currency; }
    if ('fee' in b) { if (b.fee === '' || b.fee == null) rec.fee = null; else { const f = amount(b.fee); if (f == null || f < 0 || f >= 1e9) return fail(400, 'Platform kesintisi geçersiz.'); rec.fee = f ? r2(f) : null; } }
    if ('note' in b) rec.note = str(b.note, 500);
    await save(); return json({ ok: true, settings: true, eventTitle: e.title, sales: view() });
  }
  if (!parts[2] && m === 'DELETE') { // every line and setting of this event, at once
    if (!had) return fail(404, 'Bu etkinlikte geçmiş satış kaydı yok.');
    await s.del(key); return json({ ok: true, removedAll: (had.lines || []).length, eventTitle: e.title });
  }
  if (parts[2] === 'lines') {
    if (!parts[3] && m === 'POST') { // one line, or many at once (`lines`: rows pasted from a spreadsheet); all or nothing
      const b = await body(req), many = Array.isArray(b.lines), rows = many ? b.lines : [b];
      if (!rows.length) return fail(400, 'Eklenecek satır yok.');
      if (rec.lines.length + rows.length > MAX_PAST_LINES) return fail(400, 'Bir etkinlikte en fazla ' + MAX_PAST_LINES + ' satır olabilir.');
      const added = [];
      for (let i = 0; i < rows.length; i++) {
        const r = shapeLine(rows[i] && typeof rows[i] === 'object' ? rows[i] : {}, { id: id(), name: '', price: NaN, qty: NaN, first: '', last: '', note: '', at: now(), by: me.name });
        if (r.error) return fail(400, (many ? (i + 1) + '. satır: ' : '') + r.error, { row: i + 1 });
        added.push(r.line);
      }
      if ('source' in b && !rec.source) rec.source = str(b.source, 60);
      if ('currency' in b && CURRENCIES.includes(b.currency) && !rec.lines.length) rec.currency = b.currency;
      rec.lines.push(...added); await save();
      return json({ added, eventTitle: e.title, sales: view() }, 201);
    }
    const i = rec.lines.findIndex((l) => l.id === str(parts[3], 40));
    if (i < 0) return fail(404, 'Satır bulunamadı.');
    if (m === 'PUT') { const r = shapeLine(await body(req), rec.lines[i]); if (r.error) return fail(400, r.error); rec.lines[i] = r.line; await save(); return json({ line: r.line, eventTitle: e.title, sales: view() }); }
    if (m === 'DELETE') { const [l] = rec.lines.splice(i, 1); await save(); return json({ ok: true, removed: l, eventTitle: e.title, sales: view() }); }
  }
  return fail(404, 'Bulunamadı.');
}
