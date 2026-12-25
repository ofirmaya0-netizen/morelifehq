// The tax arithmetic behind Muhasebe, for a sole trader (şahıs işletmesi) on the ordinary regime. Pure functions: movements in, what
// has to be declared and paid out. Nothing here reads the store. These are estimates to plan cash with; the figures that count are the
// ones on the returns the accountant files.
//
// Rules used: VAT return and payment by the 28th of the next month, reverse-charge VAT (2 No'lu) by the 25th, withholding by the 26th;
// provisional tax four times a year at 15%, cumulative, by the 17th of the second month after the quarter; annual income tax on the
// progressive scale in two instalments (end of March, end of July); Bağ-Kur by the end of the next month. A last day that falls on a
// weekend or a public holiday moves to the next working day.
export const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const PROVISIONAL = 15;

/* ---------- the scale (income other than wages) ---------- */
// GVK 103; the 2026 amounts are from Gelir Vergisi Genel Tebliği no. 332. A year without its own communiqué here is estimated from the
// last one with the announced revaluation rate, and marked so on the screen. Add the real 2027 scale once it is in the Resmî Gazete.
const RATES = [15, 20, 27, 35, 40];
const SCALE = { 2026: [190000, 400000, 1000000, 5300000] };
const REVALUED = { 2027: 1.2783 };
export function scaleOf(year) {
  if (SCALE[year]) return { limits: SCALE[year], estimated: false };
  const known = Object.keys(SCALE).map(Number).sort((a, b) => a - b), base = known.filter((y) => y < year).pop() || known[0];
  let f = 1; for (let y = base + 1; y <= year; y++) f *= REVALUED[y] || 1;
  return { limits: SCALE[base].map((n) => Math.round(n * f)), estimated: true };
}
export function incomeTax(base, year) {
  const { limits } = scaleOf(year); let tax = 0, from = 0;
  RATES.forEach((rate, i) => { const to = i < limits.length ? limits[i] : Infinity; if (base > from) tax += (Math.min(base, to) - from) * rate / 100; from = to; });
  return r2(tax);
}

/* ---------- dates ---------- */
const pad = (n) => String(n).padStart(2, '0');
export const addMonths = (ym, n) => { const [y, m] = ym.split('-').map(Number), t = y * 12 + m - 1 + n; return Math.floor(t / 12) + '-' + pad(t % 12 + 1); };
const lastDay = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
const FIXED = ['01-01', '04-23', '05-01', '05-19', '07-15', '08-30', '10-29'];
const FEASTS = new Set(['2027-03-09', '2027-03-10', '2027-03-11', '2027-05-16', '2027-05-17', '2027-05-18', '2027-05-19']); // Ramazan and Kurban, Diyanet's calendar
export function workday(date) {
  let d = date;
  for (;;) { const w = new Date(d + 'T00:00:00Z').getUTCDay(); if (w !== 0 && w !== 6 && !FIXED.includes(d.slice(5)) && !FEASTS.has(d)) return d; d = new Date(Date.parse(d + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10); }
}
const due = (ym, day) => workday(ym + '-' + pad(day === 'end' ? lastDay(ym) : day));
const MON = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
export const monthTr = (ym) => MON[+ym.slice(5) - 1] + ' ' + ym.slice(0, 4);

/* ---------- the calculation ---------- */
// moves: [{ date, kind: 'income' | 'expense', net, vat, vat2 (reverse-charge VAT), stopaj, dVat, dTax }] in lira. On an income line
// stopaj is what the customer withheld (set off against income tax); on an expense line it is what we withheld and have to pay over.
// dVat: the input VAT may be deducted; dTax: the cost may be deducted from profit (with the VAT that could not be).
// paid: { key: { on, amount } }.
export function compute(set, moves, paid, today) {
  const from = set.from, nowM = today.slice(0, 7), months = []; for (let m = from; m <= nowM; m = addMonths(m, 1)) months.push(m);
  const sum = (list, f) => r2(list.reduce((n, x) => n + (f(x) || 0), 0)), of = (kind) => (x) => x.kind === kind;
  const items = [];
  const add = (o) => { const p = paid[o.key]; items.push({ ...o, amount: r2(o.amount), paid: p || null, status: p ? 'paid' : o.running ? 'running' : o.due < today ? 'late' : 'open' }); };

  // VAT, month by month; what is left over is carried into the next
  const vat = []; let carry = r2(set.openVat || 0);
  for (const m of months) {
    const mv = moves.filter((x) => x.date.slice(0, 7) === m), inc = mv.filter(of('income')), exp = mv.filter(of('expense'));
    const out = sum(inc, (x) => x.vat), vat2 = sum(exp, (x) => x.vat2), input = r2(sum(exp.filter((x) => x.dVat), (x) => x.vat) + vat2), left = r2(out - input - carry);
    const row = { month: m, sales: sum(inc, (x) => x.net), out, input, vat2, carryIn: carry, pay: Math.max(0, left), carryOut: Math.max(0, r2(-left)), running: m === nowM, due: due(addMonths(m, 1), 28) };
    vat.push(row); carry = row.carryOut;
    add({ key: 'kdv:' + m, kind: 'kdv', label: 'KDV', period: monthTr(m), amount: row.pay, due: row.due, running: row.running, file: true });
    if (vat2) add({ key: 'kdv2:' + m, kind: 'kdv2', label: 'KDV-2 (yurt dışı hizmet)', period: monthTr(m), amount: vat2, due: due(addMonths(m, 1), 25), running: row.running, file: true });
    if (set.bagkur > 0) add({ key: 'bagkur:' + m, kind: 'bagkur', label: 'Bağ-Kur primi', period: monthTr(m), amount: set.bagkur, due: due(addMonths(m, 1), 'end'), running: false });
  }

  // tax withheld from others: monthly, or by quarter for those who file that way
  const held = {};
  for (const x of moves) if (x.kind === 'expense' && x.stopaj && x.date.slice(0, 7) >= from && x.date.slice(0, 7) <= nowM) { const m = x.date.slice(0, 7), end = set.quarterly ? m.slice(0, 5) + pad(Math.ceil(+m.slice(5) / 3) * 3) : m; held[end] = (held[end] || 0) + x.stopaj; }
  for (const m of Object.keys(held).sort()) add({ key: 'stopaj:' + m, kind: 'stopaj', label: 'Stopaj (muhtasar)', period: set.quarterly ? monthTr(addMonths(m, -2)).split(' ')[0] + '–' + monthTr(m) : monthTr(m), amount: held[m], due: due(addMonths(m, 1), 26), running: m >= nowM, file: true });

  // income tax, year by year
  const years = [], bagkurPaid = Object.entries(paid).filter(([k]) => k.startsWith('bagkur:')).map(([, p]) => p);
  for (let y = +from.slice(0, 4); y <= +nowM.slice(0, 4); y++) {
    const first = y === +from.slice(0, 4), scale = scaleOf(y), young = set.young && y >= set.youngFrom && y < set.youngFrom + 3 ? scale.limits[1] : 0;
    const upTo = (end) => {
      const mv = moves.filter((x) => x.date >= y + '-01-01' && x.date.slice(0, 7) >= from && x.date.slice(0, 7) <= end && x.date.slice(0, 7) <= nowM);
      const income = r2(sum(mv.filter(of('income')), (x) => x.net) + (first ? set.openIncome || 0 : 0));
      const expense = r2(sum(mv.filter((x) => x.kind === 'expense' && x.dTax), (x) => x.net + (x.dVat ? 0 : x.vat)) + (first ? set.openExpense || 0 : 0));
      const before = r2(income - expense), bag = Math.min(Math.max(0, before), r2(bagkurPaid.filter((p) => p.on.slice(0, 4) === String(y) && p.on.slice(0, 7) <= end).reduce((n, p) => n + p.amount, 0)));
      const profit = r2(before - bag), exempt = Math.min(Math.max(0, profit), young);
      return { income, expense, bagkur: bag, profit, exempt, loss: Math.min(Math.max(0, r2(profit - exempt)), first ? set.openLoss || 0 : 0), stopaj: sum(mv.filter(of('income')), (x) => x.stopaj) };
    };
    let assessed = first ? r2(set.openGecici || 0) : 0; const quarters = [];
    for (let q = 1; q <= 4; q++) {
      const end = y + '-' + pad(q * 3), start = addMonths(end, -2); if (end < from) continue; if (start > nowM) break;
      const c = upTo(end), base = Math.max(0, r2(c.profit - c.exempt - c.loss)), pay = Math.max(0, r2(base * PROVISIONAL / 100 - c.stopaj - assessed)), running = end >= nowM;
      quarters.push({ q, end, base, pay, due: due(addMonths(end, 2), 17), running }); assessed = r2(assessed + pay);
      add({ key: 'gecici:' + y + '-' + q, kind: 'gecici', label: 'Geçici vergi', period: y + ' · ' + q + '. dönem', amount: pay, due: due(addMonths(end, 2), 17), running, file: true });
    }
    const c = upTo(y + '-12'), base = Math.max(0, r2(c.profit - c.exempt - c.loss)), tax = incomeTax(base, y), rest = r2(tax - c.stopaj - assessed), running = y === +nowM.slice(0, 4), left = Math.max(0, rest), half = r2(left / 2);
    years.push({ year: y, ...c, base, tax, provisional: assessed, left, back: Math.max(0, r2(-rest)), running, scaleEstimated: scale.estimated, limits: scale.limits, young, quarters });
    add({ key: 'yillik:' + y + '-1', kind: 'yillik', label: 'Yıllık gelir vergisi', period: y + ' · 1. taksit', amount: r2(left - half), due: due((y + 1) + '-03', 'end'), running, file: true });
    if (left) add({ key: 'yillik:' + y + '-2', kind: 'yillik', label: 'Yıllık gelir vergisi', period: y + ' · 2. taksit', amount: half, due: due((y + 1) + '-07', 'end'), running });
  }
  items.sort((a, b) => a.due.localeCompare(b.due) || a.key.localeCompare(b.key));
  const open = items.filter((x) => x.status !== 'paid');
  return { items, vat, years, setAside: r2(open.reduce((n, x) => n + x.amount, 0)), late: r2(open.filter((x) => x.status === 'late').reduce((n, x) => n + x.amount, 0)), next: open.find((x) => x.amount > 0 && x.status !== 'late') || null };
}
