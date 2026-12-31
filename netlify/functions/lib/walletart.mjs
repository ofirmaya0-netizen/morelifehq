// The pictures of the Wallet card, drawn here because every member has their own: the engraving made from their number
// (the same figure as rosette() in site/member.html) and the number itself. One ink on one paper, so a picture is a map of
// how much ink each point holds (0–255) and the PNG is that map with a 256-step palette.
import zlib from 'node:zlib';
import { LOGO, WORD, DIGITS } from './wallet-shapes.mjs';

const canvas = (w, h) => ({ w, h, a: new Uint8Array(w * h) });
// closed polygons, non-zero winding; four lines a pixel down, exact coverage across
function fill(c, polys, ink = 255) {
  const N = 4, edges = []; let top = c.h, end = 0;
  for (const p of polys) for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length, y0 = p[i + 1], y1 = p[j + 1]; if (y0 === y1) continue;
    edges.push(y0 < y1 ? [y0, y1, p[i], (p[j] - p[i]) / (y1 - y0), 1] : [y1, y0, p[j], (p[i] - p[j]) / (y0 - y1), -1]); top = Math.min(top, y0, y1); end = Math.max(end, y0, y1);
  }
  const row = new Float32Array(c.w);
  for (let y = Math.max(0, Math.floor(top)); y < Math.min(c.h, Math.ceil(end)); y++) {
    row.fill(0);
    for (let k = 0; k < N; k++) {
      const sy = y + (k + .5) / N, xs = edges.filter((e) => e[0] <= sy && sy < e[1]).map((e) => [e[2] + (sy - e[0]) * e[3], e[4]]).sort((a, b) => a[0] - b[0]); let wind = 0;
      for (let i = 0; i + 1 < xs.length; i++) {
        wind += xs[i][1]; if (!wind) continue; const a = Math.max(0, xs[i][0]), b = Math.min(c.w, xs[i + 1][0]);
        for (let x = Math.floor(a); x < b; x++) row[x] += (Math.min(x + 1, b) - Math.max(x, a)) / N;
      }
    }
    for (let x = 0; x < c.w; x++) if (row[x]) { const n = y * c.w + x; c.a[n] = Math.max(c.a[n], Math.round(Math.min(1, row[x]) * ink)); }
  }
}
function line(c, p, width, ink) { // a closed line of even width
  const r = width / 2;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length, x0 = p[i], y0 = p[i + 1], dx = p[j] - x0, dy = p[j + 1] - y0, l = dx * dx + dy * dy || 1;
    for (let y = Math.max(0, Math.floor(Math.min(y0, y0 + dy) - r - 1)); y <= Math.min(c.h - 1, Math.max(y0, y0 + dy) + r + 1); y++) for (let x = Math.max(0, Math.floor(Math.min(x0, x0 + dx) - r - 1)); x <= Math.min(c.w - 1, Math.max(x0, x0 + dx) + r + 1); x++) {
      const t = Math.max(0, Math.min(1, ((x + .5 - x0) * dx + (y + .5 - y0) * dy) / l)), v = r + .5 - Math.hypot(x + .5 - x0 - t * dx, y + .5 - y0 - t * dy); if (v <= 0) continue;
      const n = y * c.w + x, k = Math.round(Math.min(1, v) * ink); if (k > c.a[n]) c.a[n] = k;
    }
  }
}
const put = (polys, x, y, s) => polys.map((p) => p.map((v, i) => (i % 2 ? y : x) + v * s));
function text(c, font, str, x, y, size, tight = 0) { for (const ch of str) { const g = font[ch]; fill(c, put(g.p, x, y, size / 1000)); x += (g.w / 1000 + tight) * size; } return x; }
const wide = (font, str, size, tight) => [...str].reduce((n, ch) => n + (font[ch].w / 1000 + tight) * size, 0);
// size: how much of the picture a 400-point drawing takes; the centre is at cx, cy
function rosette(c, n, cx, cy, scale, width, ink) {
  const a = 5 + n % 7, k = 11 + (n * 13) % 9, q = .16 + (n * 5 % 7) / 60; let b = 3 + (n * 7) % 11; if (a === b) b += 1;
  for (let j = 0; j < 30; j++) { const p = [], R = 34 + j * 12.5; for (let i = 0; i < 260; i++) { const g = i / 260 * 2 * Math.PI, r = R * (1 + q * Math.sin(a * g + j * .16) + .09 * Math.sin(b * g - j * .21) + .035 * Math.sin(k * g)); p.push(cx + r * Math.cos(g) * scale, cy + r * Math.sin(g) * scale); } line(c, p, width, ink); }
}

// the engraving steps back around the number
function clear(c, x0, y0, x1, y1, soft) {
  for (let y = Math.max(0, Math.floor(y0 - soft)); y < Math.min(c.h, y1 + soft); y++) for (let x = Math.max(0, Math.floor(x0 - soft)); x < Math.min(c.w, x1 + soft); x++) { const t = Math.min(1, Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1)) / soft); c.a[y * c.w + x] *= .12 + .88 * t * t * (3 - 2 * t); }
}
function number(c, num, x, y, size, soft) { clear(c, x + soft * .3, y - size * .62 + soft * .3, x + wide(DIGITS, num, size, TIGHT) - soft * .3, y - soft * .3, soft); text(c, DIGITS, num, x, y, size, TIGHT); }

/* ---------- PNG ---------- */
const chunk = (type, data) => { const t = Buffer.concat([Buffer.from(type, 'latin1'), data]), o = Buffer.alloc(8); o.writeUInt32BE(data.length, 0); o.writeUInt32BE(crc(t), 4); return Buffer.concat([o.subarray(0, 4), t, o.subarray(4)]); };
const TABLE = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
export function crc(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
// paper: [r, g, b], or null for none (the logo lies on whatever is behind it)
function png(c, paper, ink) {
  const head = Buffer.alloc(13); head.writeUInt32BE(c.w, 0); head.writeUInt32BE(c.h, 4); head[8] = 8; head[9] = 3;
  const pal = Buffer.alloc(768), raw = Buffer.alloc((c.w + 1) * c.h); for (let v = 0; v < 256; v++) for (let k = 0; k < 3; k++) pal[v * 3 + k] = paper ? Math.round(paper[k] + (ink[k] - paper[k]) * v / 255) : ink[k];
  for (let y = 0; y < c.h; y++) raw.set(c.a.subarray(y * c.w, (y + 1) * c.w), y * (c.w + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('PLTE', pal), ...(paper ? [] : [chunk('tRNS', Buffer.from(Array.from({ length: 256 }, (_, v) => v)))]), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}

/* ---------- the card ---------- */
export const numberOf = (n) => String(n).padStart(3, '0');
const BIG = 118, TIGHT = -.045;
// Sizes are Apple's, in points: artwork 358 × 448 (iOS 27, the whole face; its lower half lies under the code and the name),
// strip 375 × 144 (before iOS 27), logos up to 126 × 30 and 160 × 50.
export function pictures(no, { paper, ink }) {
  const out = {}, num = numberOf(no);
  for (const z of [2, 3]) {
    const at = '@' + z + 'x.png', fit = (room) => Math.min(BIG, BIG * room / wide(DIGITS, num, BIG, TIGHT)) * z;
    const art = canvas(358 * z, 448 * z); rosette(art, no, 250 * z, 150 * z, .92 * z, .6 * z, 92); clear(art, 0, 0, art.w, 44 * z, 34 * z); number(art, num, 30 * z, 166 * z, fit(290), 34 * z); out['artwork' + at] = png(art, paper, ink);
    const strip = canvas(375 * z, 144 * z); rosette(strip, no, 268 * z, 72 * z, .8 * z, .6 * z, 92); number(strip, num, 14 * z, 112 * z, fit(330), 34 * z); out['strip' + at] = png(strip, paper, ink);
    for (const [name, w, h, m] of [['primaryLogo', 126, 30, 27], ['logo', 130, 50, 30]]) { const c = canvas(w * z, h * z); fill(c, put(LOGO, 0, (h - m * .964) / 2 * z, m * z / 1000)); text(c, WORD, 'more life', (m + 7) * z, (h / 2 + 6.2) * z, 18 * z, -.03); out[name + at] = png(c, null, ink); }
  }
  for (const [z, at] of [[1, '.png'], [2, '@2x.png'], [3, '@3x.png']]) { const c = canvas(38 * z, 38 * z); fill(c, put(LOGO, 6 * z, 6.5 * z, 26 * z / 1000)); out['icon' + at] = png(c, paper, ink); }
  return out;
}
// The top of the club's letters (clubletter.mjs), 568 × 400 at twice the size. The lower edge fades into the paper, because the
// cell under it carries on in the same colour. n: the member's number, or only a shape for somebody without one.
export function letterArt(n, { paper, ink }, numbered) {
  const z = 2, w = 568, h = numbered ? 400 : 380, c = canvas(w * z, h * z), num = numberOf(n), size = 210;
  rosette(c, n, (numbered ? 400 : 284) * z, 205 * z, 1.16 * z, .8 * z, numbered ? 110 : 170); clear(c, 0, 0, c.w, 66 * z, 44 * z);
  for (let y = c.h - 90 * z; y < c.h; y++) { const t = (c.h - y) / (90 * z), k = t * t * (3 - 2 * t); for (let x = 0; x < c.w; x++) c.a[y * c.w + x] *= k; }
  if (numbered) number(c, num, 32 * z, 292 * z, Math.min(size, size * 500 / wide(DIGITS, num, size, TIGHT)) * z, 40 * z);
  fill(c, put(LOGO, 34 * z, 32 * z, 38 * z / 1000)); text(c, WORD, 'more life', 82 * z, 58 * z, 25 * z, -.03); return png(c, paper, ink);
}
