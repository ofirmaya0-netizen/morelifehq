// The day sheet: one PDF with everything the artist and their manager need for the show day.
// Written in English because it goes to artists and agencies abroad; HQ itself stays Turkish.
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { INTER_REGULAR, INTER_SEMIBOLD } from './daysheet-font.mjs';
import { dateEn } from './util.mjs';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const dayEn = (d) => (d ? DAYS[new Date(d + 'T12:00:00Z').getUTCDay()] : '');
const shortDate = (d) => (d ? dayEn(d).slice(0, 3) + ' ' + dateEn(d).replace(/ \d{4}$/, '').replace(/^(\d+) (\w{3})\w*/, '$1 $2') : '');
export const flightsOf = (a, dir) => (a.flights || []).filter((f) => f.dir === dir).sort((x, y) => (x.date + x.dep).localeCompare(y.date + y.dep));
export const transfersOf = (a) => (a.transfers || []).slice().sort((x, y) => (x.date + x.time).localeCompare(y.date + y.time));

// What the sheet says, as plain rows. The PDF, the e-mail summary and the tests all read this one shape.
export function sheetModel(k) {
  const a = k.adv || {}, sections = [];
  const sched = [['Soundcheck', a.soundcheck], ['Doors', a.doors], ['Set', a.setStart ? a.setStart + (a.setEnd ? ' – ' + a.setEnd : '') : '']].filter((x) => x[1]);
  if (sched.length) sections.push({ title: 'Schedule', rows: sched.map((x) => ({ left: x[1], main: x[0] })) });
  if (!a.skipFlights) for (const [dir, title] of [['in', 'Arrival'], ['out', 'Departure']]) {
    const fs = flightsOf(a, dir);
    if (fs.length) sections.push({ title, rows: fs.map((f) => ({ left: shortDate(f.date), main: [f.no, f.airline].filter(Boolean).join(' · '), lines: [f.from + ' ' + f.dep + '  →  ' + f.to + (f.arr ? ' ' + f.arr : ''), [f.passenger, f.pnr ? 'Booking ref ' + f.pnr : ''].filter(Boolean).join(' · ')].filter(Boolean) })) });
  }
  if (!a.skipTransfers && (a.transfers || []).length) sections.push({ title: 'Ground transport', rows: transfersOf(a).map((t) => ({ left: shortDate(t.date) + '\n' + t.time, main: t.from + '  →  ' + t.to, lines: [[t.driver ? 'Driver ' + t.driver : '', t.phone, t.vehicle].filter(Boolean).join(' · ')].filter(Boolean) })) });
  if (!a.skipHotel && a.hotelName) sections.push({ title: 'Hotel', rows: [{ left: '', main: a.hotelName, lines: [a.hotelAddress, [a.hotelCheckIn ? 'Check-in ' + shortDate(a.hotelCheckIn) : '', a.hotelCheckOut ? 'Check-out ' + shortDate(a.hotelCheckOut) : ''].filter(Boolean).join(' · '), [a.hotelRoom, a.hotelConf ? 'Confirmation ' + a.hotelConf : ''].filter(Boolean).join(' · ')].filter(Boolean) }] });
  if (a.party) sections.push({ title: 'Travel party', rows: [{ left: '', main: '', lines: a.party.split(/\n+/).filter(Boolean) }] });
  if (a.contactName || a.contactPhone) sections.push({ title: 'On the day', rows: [{ left: '', main: a.contactName || '', lines: [a.contactPhone, 'More Life'].filter(Boolean) }] });
  if (a.note) sections.push({ title: 'Notes', rows: [{ left: '', main: '', lines: a.note.split(/\n/) }] });
  return { artist: k.artist, when: [dayEn(k.date), dateEn(k.date)].filter(Boolean).join(' '), where: [k.venue, k.city].filter(Boolean).join(', '), address: a.venueAddress || '', sections };
}

export const sheetFileName = (k) => 'Day sheet - ' + (String(k.artist || '').normalize('NFKD').replace(/[^\x20-\x7E]/g, '').replace(/[^A-Za-z0-9 ._-]/g, '').trim() || 'artist') + (k.date ? ' - ' + k.date : '') + '.pdf';

export async function daySheetPdf(k, version = 1, sentOn = '') {
  const m = sheetModel(k), doc = await PDFDocument.create(); doc.registerFontkit(fontkit);
  const reg = await doc.embedFont(Buffer.from(INTER_REGULAR, 'base64')), bold = await doc.embedFont(Buffer.from(INTER_SEMIBOLD, 'base64'));
  doc.setTitle('Day sheet — ' + m.artist); doc.setAuthor('More Life'); doc.setCreator('More Life HQ');
  const W = 595.28, H = 841.89, M = 54, COL = 96, ink = rgb(0.07, 0.06, 0.05), mute = rgb(0.45, 0.42, 0.4), line = rgb(0.86, 0.84, 0.81);
  const have = new Set(reg.getCharacterSet()), clean = (s) => Array.from(String(s == null ? '' : s).replace(/\s+/g, ' ')).map((c) => (have.has(c.codePointAt(0)) ? c : '?')).join('');
  let pg, y;
  const foot = () => { pg.drawText('More Life · morelife.events', { x: M, y: 34, size: 8, font: reg, color: mute }); const v = 'Version ' + version + (sentOn ? ' · ' + sentOn : ''); pg.drawText(v, { x: W - M - reg.widthOfTextAtSize(v, 8), y: 34, size: 8, font: reg, color: mute }); };
  const newPage = () => { pg = doc.addPage([W, H]); y = H - M; foot(); };
  const need = (h) => { if (y - h < 62) newPage(); };
  const wrap = (text, font, size, width) => { const out = []; let cur = ''; for (const w of clean(text).split(' ')) { const t = cur ? cur + ' ' + w : w; if (cur && font.widthOfTextAtSize(t, size) > width) { out.push(cur); cur = w; } else cur = t; } if (cur) out.push(cur); return out; };
  const spaced = (text, x, yy, size, font, color, gap) => { let cx = x; for (const ch of clean(text)) { pg.drawText(ch, { x: cx, y: yy, size, font, color }); cx += font.widthOfTextAtSize(ch, size) + gap; } };
  const para = (text, x, width, size, font, color, lead) => { for (const l of wrap(text, font, size, width)) { need(lead); pg.drawText(l, { x, y: y - size, size, font, color }); y -= lead; } };

  newPage();
  spaced('MORE LIFE', M, y - 9, 9, bold, ink, 2.2); const ds = 'DAY SHEET'; spaced(ds, W - M - bold.widthOfTextAtSize(ds, 9) - 2.2 * (ds.length - 1), y - 9, 9, bold, mute, 2.2);
  y -= 46;
  para(m.artist, M, W - 2 * M, 30, bold, ink, 36); y -= 4;
  if (m.when) para(m.when, M, W - 2 * M, 12, reg, ink, 17);
  if (m.where) para(m.where, M, W - 2 * M, 12, reg, ink, 17);
  if (m.address) para(m.address, M, W - 2 * M, 10, reg, mute, 15);
  y -= 14;
  for (const sec of m.sections) {
    need(70); pg.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: line }); y -= 20;
    spaced(sec.title.toUpperCase(), M, y - 8, 8, bold, mute, 1.4); y -= 22;
    for (const r of sec.rows) {
      const lefts = String(r.left || '').split('\n').filter(Boolean), x = M + COL, width = W - M - x, mains = r.main ? wrap(r.main, bold, 11, width) : [];
      need(Math.max(lefts.length, mains.length || 1) * 16 + 4);
      const top = y; lefts.forEach((l, i) => pg.drawText(clean(l), { x: M, y: top - 11 - i * 15, size: 10, font: reg, color: mute }));
      for (const l of mains) { pg.drawText(l, { x, y: y - 11, size: 11, font: bold, color: ink }); y -= 16; }
      for (const l of r.lines || []) para(l, x, width, 10, reg, ink, 15);
      y = Math.min(y, top - lefts.length * 15) - 10;
    }
    y -= 6;
  }
  return Buffer.from(await doc.save());
}
