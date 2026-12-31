// The member card in Apple Wallet: a signed file (.pkpass) made on request, nothing is kept.
//
// config/wallet  { key, cert, wwdr, passType, team, until, next?: { key, at } }   keys sealed (mfa.mjs); config/ never leaves the server
// The private key is made here and never shown: HQ hands out a request file, Apple answers it with a certificate, HQ takes that back.
// While a new request waits for its certificate the old one goes on signing.
//
// The card says only what does not change (number, name, first day, no end), because a card on a phone is not updated by us.
// Whether the membership is running is answered at the door, from the code.
import crypto from 'node:crypto';
import { json, fail, now, str, body } from './util.mjs';
import { seal, unseal } from './mfa.mjs';
import { hash } from './auth.mjs';
import { pictures, numberOf, crc } from './walletart.mjs';

const K = 'config/wallet', SITE = 'morelife.events', CA = () => process.env.APPLE_CA_URL || 'https://www.apple.com/certificateauthority';
// Ofir, 31 December 2026: dark green for the founding members alone, midnight navy for everyone after them (bone was "sıkıcı", a brighter navy "fazla mavi").
// Founding is written on the member when their number is given (seated in club.mjs) and stays through every renewal.
const LOOK = { founding: { paper: [20, 48, 41], ink: [236, 226, 196] }, member: { paper: [13, 22, 43], ink: [236, 226, 196] } };
export const lookOf = (m) => (m.founding ? LOOK.founding : LOOK.member);

/* ---------- DER, as much of it as a request and a signature need ---------- */
const der = (tag, ...parts) => { const b = Buffer.concat(parts), n = b.length, l = n < 128 ? [n] : n < 256 ? [0x81, n] : n < 65536 ? [0x82, n >> 8, n & 255] : [0x83, n >> 16, (n >> 8) & 255, n & 255]; return Buffer.concat([Buffer.from([tag, ...l]), b]); };
const seq = (...p) => der(0x30, ...p), set = (...p) => der(0x31, ...p), oct = (b) => der(0x04, b), nul = Buffer.from([5, 0]), utf = (t) => der(0x0c, Buffer.from(t, 'utf8'));
const oid = (t) => { const v = t.split('.').map(Number), o = [v[0] * 40 + v[1]]; for (const n of v.slice(2)) { const p = [n & 127]; for (let x = n >> 7; x; x >>= 7) p.unshift(128 | (x & 127)); o.push(...p); } return der(0x06, Buffer.from(o)); };
const int = (n) => der(0x02, Buffer.from([n]));
function read(b, at = 0) { let n = b[at + 1], p = at + 2; if (n & 128) { const k = n & 127; n = 0; for (let i = 0; i < k; i++) n = n * 256 + b[p++]; } return { tag: b[at], from: p, end: p + n, raw: b.subarray(at, p + n) }; }
const kids = (b, x) => { const out = []; for (let p = x.from; p < x.end;) { const k = read(b, p); out.push(k); p = k.end; } return out; };
// the issuer and the serial number, byte for byte as they stand in the certificate
function idOf(cert) { const b = cert.raw, t = kids(b, kids(b, read(b))[0]), k = t[0].tag === 0xa0 ? 1 : 0; return seq(t[k + 2].raw, t[k].raw); }
const SHA256 = seq(oid('2.16.840.1.101.3.4.2.1'), nul), RSA = oid('1.2.840.113549.1.1.1'), DATA = oid('1.2.840.113549.1.7.1');

function requestFor(key) {
  const name = seq(set(seq(oid('2.5.4.3'), utf('More Life Wallet')))), info = seq(int(0), name, crypto.createPublicKey(key).export({ type: 'spki', format: 'der' }), der(0xa0));
  const out = seq(info, seq(oid('1.2.840.113549.1.1.11'), nul), der(0x03, Buffer.from([0]), crypto.sign('sha256', info, key)));
  return '-----BEGIN CERTIFICATE REQUEST-----\n' + out.toString('base64').match(/.{1,64}/g).join('\n') + '\n-----END CERTIFICATE REQUEST-----\n';
}
// PKCS #7, detached: the content is not in it
function signed(content, { key, cert, wwdr }, at = new Date()) {
  const attr = (o, v) => seq(oid(o), set(v)), time = der(0x17, Buffer.from(at.toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z'));
  const attrs = [attr('1.2.840.113549.1.9.3', DATA), attr('1.2.840.113549.1.9.5', time), attr('1.2.840.113549.1.9.4', oct(crypto.createHash('sha256').update(content).digest()))].sort(Buffer.compare);
  const who = seq(int(1), idOf(cert), SHA256, der(0xa0, ...attrs), seq(RSA, nul), oct(crypto.sign('sha256', set(...attrs), key)));
  return seq(oid('1.2.840.113549.1.7.2'), der(0xa0, seq(int(1), set(SHA256), seq(DATA), der(0xa0, cert.raw, wwdr.raw), set(who))));
}
function zip(files) { // stored, not packed: the pictures are packed already
  const parts = [], dir = []; let at = 0;
  for (const [name, data] of Object.entries(files)) {
    const n = Buffer.from(name), h = Buffer.alloc(26); h.writeUInt16LE(20, 0); h.writeUInt16LE(0x21, 8); h.writeUInt32LE(crc(data), 10); h.writeUInt32LE(data.length, 14); h.writeUInt32LE(data.length, 18); h.writeUInt16LE(n.length, 22);
    const tail = Buffer.alloc(14); tail.writeUInt32LE(at, 10); // comment, disk and attributes: none
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), h, n, data); dir.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), h, tail, n); at += 30 + n.length + data.length;
  }
  const d = Buffer.concat(dir), end = Buffer.alloc(22), n = Object.keys(files).length; end.write('PK\x05\x06', 'latin1'); end.writeUInt16LE(n, 8); end.writeUInt16LE(n, 10); end.writeUInt32LE(d.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, d, end]);
}

/* ---------- the card ---------- */
const rgb = (c) => 'rgb(' + c.join(', ') + ')';
// m: { no, name, card, founding, of, life, since }; of: how many founding members there are
export function passJson(m, { passType, team, club, origin, tr }) {
  const S = (en, t) => (tr ? t : en), ink = rgb(lookOf(m).ink), code = { format: 'PKBarcodeFormatQR', message: origin + '/pass?t=' + m.card, messageEncoding: 'iso-8859-1' };
  const kind = m.founding ? S('Founding member', 'Kurucu üye') : S('Member', 'Üye'), [y, mo, d] = m.since.split('-').map(Number), day = new Date(Date.UTC(y, mo - 1, d)).toLocaleDateString(tr ? 'tr-TR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const top = m.founding && m.no <= m.of ? { key: 'top', label: kind, value: m.no + ' / ' + m.of } : { key: 'top', label: club, value: kind };
  const name = { key: 'name', label: S('Name', 'Ad'), value: m.name }, term = m.life ? { key: 'term', label: S('Valid', 'Süre'), value: S('No end date', 'Süresiz') } : { key: 'since', label: S('Member since', 'Başlangıç'), value: day };
  const back = [{ key: 'no', label: S('Member number', 'Üye numarası'), value: '№ ' + numberOf(m.no) }, { key: 'first', label: S('Member since', 'Üyelik başlangıcı'), value: day }, { key: 'how', label: S('At the door', 'Kapıda'), value: S('Show the code. It opens the nights you reserve while your membership is running. Without a reservation it uses one of your included nights, if there is a member place left.', 'Kodu göster. Üyeliğin sürdüğü sürece yerini ayırdığın geceleri açar. Yer ayırmadıysan ve üye yeri kaldıysa dahil gecelerinden birini kullanır.') }, { key: 'contact', label: S('Contact', 'İletişim'), value: 'info@morelife.events\nhttps://' + SITE }];
  return { formatVersion: 1, passTypeIdentifier: passType, teamIdentifier: team, serialNumber: hash('wallet:' + m.card).slice(0, 32), organizationName: 'More Life', description: club + ' · ' + kind, sharingProhibited: true,
    backgroundColor: rgb(lookOf(m).paper), foregroundColor: ink, labelColor: ink, barcodes: [code], barcode: code,
    // iOS 27 shows the first, older phones the second
    posterGeneric: { headerFields: [top], primaryFields: [{ key: 'name', value: m.name }, term], backFields: back },
    storeCard: { headerFields: [top], secondaryFields: [name, { ...term, textAlignment: 'PKTextAlignmentRight' }], backFields: back } };
}
const pem = async (s, r) => ({ key: crypto.createPrivateKey(await unseal(s, r.key)), cert: new crypto.X509Certificate(Buffer.from(r.cert, 'base64')), wwdr: new crypto.X509Certificate(Buffer.from(r.wwdr, 'base64')) });
const good = (r) => !!(r && r.cert && Date.parse(r.until) > Date.now());
export const walletReady = async (s) => good(await s.get(K));
export async function walletCard(s, m, { club, origin, tr }) {
  const r = await s.get(K); if (!good(r)) return fail(404, 'Not found');
  const files = { 'pass.json': Buffer.from(JSON.stringify(passJson(m, { passType: r.passType, team: r.team, club, origin, tr }))), ...pictures(m.no, lookOf(m)) };
  files['manifest.json'] = Buffer.from(JSON.stringify(Object.fromEntries(Object.entries(files).map(([n, b]) => [n, crypto.createHash('sha1').update(b).digest('hex')]))));
  files.signature = signed(files['manifest.json'], await pem(s, r));
  return new Response(zip(files), { headers: { 'content-type': 'application/vnd.apple.pkpass', 'content-disposition': 'inline; filename="more-life.pkpass"', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
}

/* ---------- HQ: the certificate ---------- */
const view = (r) => ({ ready: good(r), passType: (r && r.passType) || '', until: (r && r.until) || '', asked: !!(r && r.next), askedAt: r && r.next ? r.next.at : '' });
export async function walletAdmin(req, s, what) {
  if (!what && req.method === 'GET') return json(view(await s.get(K)));
  if (what === 'request' && req.method === 'POST') { // asking twice gives the same request, so a file already sent to Apple stays good
    const r = (await s.get(K)) || {}; let key;
    if (r.next) key = crypto.createPrivateKey(await unseal(s, r.next.key));
    else { key = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey; r.next = { key: await seal(s, key.export({ type: 'pkcs8', format: 'pem' })), at: now() }; await s.set(K, r); }
    return json({ ...view(r), file: requestFor(key) });
  }
  if (what === 'certificate' && req.method === 'POST') {
    const b = await body(req), r = await s.get(K); if (!r || !r.next) return fail(409, 'Önce istek dosyasını indirin.');
    let cert; try { cert = new crypto.X509Certificate(Buffer.from(str(b.file, 20000), 'base64')); } catch { return fail(400, 'Bu dosya bir sertifika değil. Apple’dan inen .cer dosyasını seçin.'); }
    const key = crypto.createPrivateKey(await unseal(s, r.next.key)); if (!cert.checkPrivateKey(key)) return fail(400, 'Bu sertifika buradan indirilen istek dosyasıyla yapılmamış. Apple’da son indirdiğiniz istek dosyasını yükleyin.');
    const of = (x, n) => ((x || '').split('\n').find((l) => l.startsWith(n + '=')) || '').slice(n.length + 1), passType = of(cert.subject, 'UID'), team = of(cert.subject, 'OU'), g = of(cert.issuer, 'OU');
    if (!/^pass\.[A-Za-z0-9.-]+$/.test(passType) || !team) return fail(400, 'Bu bir Wallet sertifikası değil. Apple’da tür olarak “Pass Type ID Certificate” seçin.');
    if (new Date(cert.validTo) <= new Date()) return fail(400, 'Bu sertifikanın süresi dolmuş.');
    // Apple's own certificate in between has to travel with every card; which one it is stands in ours
    let wwdr = null; try { const x = await fetch(CA() + '/AppleWWDRCA' + (/^G\d{1,2}$/.test(g) ? g : 'G4') + '.cer', { signal: AbortSignal.timeout(8000) }); if (x.ok) wwdr = new crypto.X509Certificate(Buffer.from(await x.arrayBuffer())); } catch (err) { console.error('wallet ca', err); }
    if (!wwdr) return fail(502, 'Apple’ın ara sertifikası alınamadı. Biraz sonra tekrar deneyin.');
    if (!cert.verify(wwdr.publicKey)) return fail(400, 'Bu sertifikayı Apple imzalamamış.');
    const n = { key: r.next.key, cert: cert.raw.toString('base64'), wwdr: wwdr.raw.toString('base64'), passType, team, until: new Date(cert.validTo).toISOString(), at: now() }; await s.set(K, n); return json(view(n));
  }
  return fail(404, 'Not found');
}
