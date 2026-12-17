// The KDV inside a price, shown to the buyer before payment, on the order page and in the order e-mail.
// Worked out the way the invoice works it out (invoices.mjs withTax): line by line, to the kuruş, so the figure the buyer
// sees before paying is the figure on the e-Arşiv invoice. Prices are always KDV-inclusive; nothing here adds tax on top.
const r2 = (n) => Math.round(n * 100) / 100;

// The KDV in one line total that already includes it.
export const vatIn = (gross, rate) => { const g = r2(gross); return rate > 0 && g > 0 ? r2(g - r2(g / (1 + rate / 100))) : 0; };

// lines: [{ gross (line total with KDV), rate }] → { total, parts: [{ rate, amount }] }, one part per rate, highest rate first.
// A 0 % line carries no KDV and gives no part, so an exempt sale shows only "all taxes included".
export function vatOf(lines) {
  const by = new Map();
  for (const l of lines) if (l.rate > 0 && l.gross > 0) by.set(l.rate, r2((by.get(l.rate) || 0) + vatIn(l.gross, l.rate)));
  const parts = [...by.entries()].sort((a, b) => b[0] - a[0]).map(([rate, amount]) => ({ rate, amount }));
  return { total: r2(parts.reduce((n, p) => n + p.amount, 0)), parts };
}

// What an order charges now, as KDV: each line at the ticket rate (what is paid online of it: a deposit, or the whole price),
// the service fee at the fee rate. rates: the invoicing settings ({ ticketVat, feeVat }).
export function orderVat(o, rates) {
  const lines = (o.items || []).map((it) => ({ gross: r2((it.unitPay != null ? it.unitPay : it.unitNet) * it.qty), rate: rates.ticketVat }));
  if (o.fee > 0) lines.push({ gross: o.fee, rate: rates.feeVat });
  return vatOf(lines);
}

// "KDV %20: ₺495" in Turkish or "VAT 20%: ₺495" in English, one per rate; money(n) formats an amount.
export const vatText = (v, money, tr) => v.parts.map((p) => (tr ? 'KDV %' + p.rate + ': ' : 'VAT ' + p.rate + '%: ') + money(p.amount)).join(' · ');
