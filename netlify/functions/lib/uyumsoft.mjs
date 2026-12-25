// Uyumsoft e-Fatura / e-Arşiv through Uyumsoft's Integration SOAP service. The web-service user name and password go in a
// WS-Security header over HTTPS; they are Netlify environment variables and are never stored in HQ.
// HQ hands Uyumsoft an unsigned UBL-TR invoice. Uyumsoft gives it the next number of the account's series (or of the
// three-character series HQ names), signs it, delivers an e-Fatura to a buyer registered with GİB and reports an e-Arşiv
// invoice for everyone else. Every request here reads or creates; nothing changes HQ records (invoices.mjs does that).
import crypto from 'node:crypto';
import zlib from 'node:zlib';

export const LIVE_URL = 'https://edonusumapi.uyum.com.tr/Services/Integration';
export const TEST_URL = 'https://efatura-test.uyumsoft.com.tr/Services/Integration';
export const uyEnv = () => { const missing = ['UYUMSOFT_USERNAME', 'UYUMSOFT_PASSWORD'].filter((k) => !process.env[k]); return { ready: !missing.length, missing, url: process.env.UYUMSOFT_URL || LIVE_URL }; };
// ts: whether the security header carries a timestamp (Uyumsoft's policy asks for one; see call()).
export const liveConn = (ts) => ({ url: process.env.UYUMSOFT_URL || LIVE_URL, user: process.env.UYUMSOFT_USERNAME || '', pass: process.env.UYUMSOFT_PASSWORD || '', ts: ts !== false });
// Uyumsoft's public test account, which Uyumsoft publishes for integration tests: what is made there is not a real invoice.
export const testConn = () => ({ url: process.env.UYUMSOFT_TEST_URL || TEST_URL, user: 'Uyumsoft', pass: 'Uyumsoft', ts: true, test: true });

/* ---------- XML ---------- */
const NS_S = 'http://schemas.xmlsoap.org/soap/envelope/', NS_O = 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd';
const NS_U = 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd', PW = 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordText';
const CBC = 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2', CAC = 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2';
// eslint-disable-next-line no-control-regex
const esc = (v) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unesc = (v) => String(v || '').replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(/x/i.test(e[1]) ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] != null ? ENT[e] : m));
const attrsOf = (s) => { const o = {}; for (const m of String(s || '').matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) o[m[1].replace(/^[\w-]+:/, '')] = unesc(m[2] != null ? m[2] : m[3]); return o; };
// Elements by local name, whatever prefix the service puts on them. Fine for these answers, where an element of a given
// name is never nested inside another of the same name.
const reOf = (name, flags) => new RegExp('<(?:[\\w-]+:)?' + name + '(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</(?:[\\w-]+:)?' + name + '\\s*>)', flags);
const el = (x, name) => { const m = reOf(name).exec(x || ''); return m ? { attrs: attrsOf(m[1]), inner: m[2] || '' } : null; };
const els = (x, name) => [...String(x || '').matchAll(reOf(name, 'g'))].map((m) => ({ attrs: attrsOf(m[1]), inner: m[2] || '' }));
const text = (x, name) => { const e = el(x, name); return e ? unesc(e.inner.replace(/<[^>]+>/g, '')).trim() : ''; };
// Istanbul time (UTC+3 all year), which Uyumsoft reads dates without an offset in.
export const trTime = (d) => { const t = new Date(+new Date(d || Date.now()) + 3 * 3600 * 1000).toISOString(); return { date: t.slice(0, 10), time: t.slice(11, 19) }; };

/* ---------- the call ---------- */
const uerr = (msg, extra) => Object.assign(new Error(msg), extra);
const ACTION = (op) => (op === 'GetCustomerCreditInfo' ? 'http://tempuri.org/ICustomerServiceBase/' : 'http://tempuri.org/IIntegration/') + op;
const AUTH = /InvalidSecurity|FailedAuthentication|InvalidSecurityToken|SecurityTokenUnavailable|verifying security|Unauthori[sz]ed|kullanıcı adı|şifre|parola/i;
const CREDIT = /kontör|kontor|kredi|credit|bakiye|yetersiz/i, DUP = /daha önce|zaten|mevcut|already|duplicate|kullanılmış|kullanilmis/i;
function envelope(op, inner, conn, ts) {
  const t = new Date(), stamp = ts ? '<u:Timestamp u:Id="_0"><u:Created>' + t.toISOString() + '</u:Created><u:Expires>' + new Date(+t + 300000).toISOString() + '</u:Expires></u:Timestamp>' : '';
  return '<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="' + NS_S + '" xmlns:u="' + NS_U + '"><s:Header><o:Security s:mustUnderstand="1" xmlns:o="' + NS_O + '">' + stamp
    + '<o:UsernameToken u:Id="uuid-' + crypto.randomUUID() + '-1"><o:Username>' + esc(conn.user) + '</o:Username><o:Password Type="' + PW + '">' + esc(conn.pass) + '</o:Password></o:UsernameToken></o:Security></s:Header>'
    + '<s:Body><' + op + ' xmlns="http://tempuri.org/">' + inner + '</' + op + '></s:Body></s:Envelope>';
}
async function post(conn, op, inner, ms, ts) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(conn.url, { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'text/xml; charset=utf-8', soapaction: '"' + ACTION(op) + '"', accept: 'text/xml' }, body: envelope(op, inner, conn, ts) });
    return { status: r.status, x: await r.text() };
  } catch (err) { throw uerr(err.name === 'AbortError' ? 'Uyumsoft yanıt vermedi.' : 'Uyumsoft’a ulaşılamadı.', { offline: true, unknown: true }); }
  finally { clearTimeout(timer); }
}
const faultOf = (x) => { const f = el(x, 'Fault'); return f ? { code: text(f.inner, 'faultcode') || text(f.inner, 'Value'), msg: text(f.inner, 'faultstring') || text(f.inner, 'Text') } : null; };
// One operation. Throws with offline (wait and try again), auth (the user name or password was refused), unknown (it
// may or may not have reached Uyumsoft) or refused (Uyumsoft answered no) set. Answers { ok, msg, attrs, inner }.
export async function call(conn, op, inner = '', ms = 8000) {
  if (!conn.user || !conn.pass) throw uerr('Uyumsoft kullanıcı adı ve şifresi tanımlı değil.', { auth: true, offline: true });
  let res = await post(conn, op, inner, ms, conn.ts), f = faultOf(res.x);
  if (f && AUTH.test(f.code + ' ' + f.msg)) {
    // The binding's policy asks for a timestamp beside the user name; set-ups that refuse one exist too. The other way is
    // tried once and remembered (the caller saves conn.ts when conn.switched is set).
    const again = await post(conn, op, inner, ms, !conn.ts), g = faultOf(again.x);
    if (!g && again.status < 500) { conn.ts = !conn.ts; conn.switched = true; res = again; f = null; } else f = g || f;
  }
  if (f) {
    if (AUTH.test(f.code + ' ' + f.msg)) throw uerr('Uyumsoft kullanıcı adı ya da şifresi kabul edilmedi.', { auth: true, offline: true });
    throw uerr('Uyumsoft: ' + (f.msg || f.code || 'bilinmeyen hata').slice(0, 300), { refused: true, credit: CREDIT.test(f.msg) });
  }
  const r = el(res.x, op + 'Result');
  if (!r) {
    if (res.status === 401 || res.status === 403) throw uerr('Uyumsoft isteği reddetti (HTTP ' + res.status + '). Kullanıcı yetkisini ya da IP kısıtlamasını Uyumsoft’a sorun.', { auth: true, offline: true });
    if (res.status === 404) throw uerr('Uyumsoft servis adresi bulunamadı (HTTP 404); UYUMSOFT_URL’i kontrol edin.', { offline: true });
    throw uerr('Uyumsoft beklenmeyen bir yanıt verdi' + (res.status !== 200 ? ' (HTTP ' + res.status + ')' : '') + '.', { offline: true, unknown: true });
  }
  return { ok: r.attrs.IsSucceded === 'true', msg: r.attrs.Message || '', attrs: r.attrs, inner: r.inner };
}
const need = (r, what) => { if (!r.ok) throw uerr('Uyumsoft: ' + (r.msg || what + ' yapılamadı.').slice(0, 300), { refused: true, credit: CREDIT.test(r.msg) }); return r; };

/* ---------- operations ---------- */
export async function testConnection(conn) { const r = need(await call(conn, 'TestConnection', '', 6000), 'Bağlantı denemesi'); return r.attrs.Value !== 'false'; }
// The company the account belongs to: the seller on every invoice.
export async function whoAmI(conn) {
  const r = need(await call(conn, 'WhoAmI', '', 7000), 'Hesap bilgisinin alınması'), c = el(r.inner, 'Customer'), sv = el(r.inner, 'Services'), u = el(r.inner, 'User');
  const t = (n) => (c ? text(c.inner, n) : '');
  return { id: t('VkTckNo'), type: t('TypeEnum'), name: t('Name'), surname: t('Surname'), title: t('Title'), taxOffice: t('TaxOffice'), mersis: t('MersisNo'), sicil: t('RegisterNumber'), web: t('WebSite'), phone: t('ContactPhone'), email: t('ContactEmail'),
    address: { room: t('AddressRoom'), street: [t('AddressStreetName'), t('AddressStreetName2')].filter(Boolean).join(' '), building: t('AddressBuildingName'), number: t('AddressBuildingNumber'), district: t('AddressSubDivisionName'), city: t('AddressCity'), zip: t('AddressPostalZone'), country: t('AddressCountry') },
    services: sv ? { earchive: sv.attrs.HasEarchive === 'true', einvoice: sv.attrs.HasEInvoice === 'true' } : null, user: u ? text(u.inner, 'Username') : '' };
}
export const sellerName = (s) => (s && (s.title || [s.name, s.surname].filter(Boolean).join(' '))) || '';
// Credits left (kontör), per product of the contract.
export async function credits(conn) {
  const r = need(await call(conn, 'GetCustomerCreditInfo', '', 6000), 'Kontör bilgisinin alınması');
  return els(r.inner, 'Value').map((v) => ({ product: text(v.inner, 'Product'), left: Math.round(+text(v.inner, 'Credits') || 0), buy: text(v.inner, 'IsNeedToBuy') === 'true', ends: text(v.inner, 'ContractEndDate').slice(0, 10), unit: text(v.inner, 'QuantityUnitEnum') })).filter((x) => x.product);
}
// Whether a tax number is registered for e-Fatura, and the receiving mailbox (alias) to address it to.
export async function isEInvoiceUser(conn, vkn) { return need(await call(conn, 'IsEInvoiceUser', '<vknTckn>' + esc(vkn) + '</vknTckn>', 6000), 'e-Fatura kaydı sorgusu').attrs.Value === 'true'; }
export async function receiverAlias(conn, vkn) {
  const r = need(await call(conn, 'GetUserAliasses', '<vknTckn>' + esc(vkn) + '</vknTckn>', 6000), 'Posta kutusu sorgusu');
  const list = els(r.inner, 'ReceiverboxAliases').map((a) => a.attrs).filter((a) => a.Alias && a.Enabled !== 'false' && !a.SystemDeleteDate);
  return ((list.find((a) => /defaultpk/i.test(a.Alias)) || list[0] || {}).Alias) || '';
}
// Sends one invoice (see invoiceInfo). → { id (ETTN), number, scenario ('eInvoice' | 'eArchive') }
export async function sendInvoice(conn, info) {
  const r = await call(conn, 'SendInvoice', '<invoices>' + info + '</invoices>', 9000), v = els(r.inner, 'Value')[0];
  if (!r.ok || !v || v.attrs.IsSucceded === 'false') { const msg = (v && v.attrs.Message) || r.msg || 'Fatura gönderilemedi.'; throw uerr('Uyumsoft: ' + msg.slice(0, 300), { refused: true, credit: CREDIT.test(msg), dup: DUP.test(msg) }); }
  return { id: v.attrs.Id || '', number: v.attrs.Number || '', scenario: v.attrs.InvoiceScenario || '' };
}
// After a send that ended without an answer: does Uyumsoft hold an invoice with this ETTN, and under which number?
// → { number } or null when it does not.
export async function findInvoice(conn, id) {
  let r; try { r = await call(conn, 'GetOutboxInvoice', '<invoiceId>' + esc(id) + '</invoiceId>', 8000); } catch (err) { if (err.refused) return null; throw err; }
  if (!r.ok) return null;
  const inv = el(r.inner, 'Invoice'), m = inv && /<(?:[\w-]+:)?ID(?:\s[^>]*)?>\s*([A-Z0-9]{3}20\d{11})\s*</.exec(inv.inner);
  return inv ? { number: m ? m[1] : '' } : null;
}
// Where an invoice stands. Uyumsoft's InvoiceStatus values: NotPrepared NotSend Draft Canceled Queued Processing
// SentToGib Approved WaitingForAprovement Declined Return EArchivedCanceled Error.
export async function invoiceStatus(conn, id) {
  const r = need(await call(conn, 'QueryOutboxInvoiceStatus', '<invoiceIds><string>' + esc(id) + '</string></invoiceIds>', 6000), 'Durum sorgusu'), v = els(r.inner, 'Value')[0];
  return v ? { status: v.attrs.Status || '', code: +v.attrs.StatusCode || 0, message: v.attrs.Message || '' } : { status: '', code: 0, message: '' };
}
export const STATE = { ok: ['SentToGib', 'Approved', 'WaitingForAprovement'], bad: ['Error', 'Declined', 'Return'], gone: ['Canceled', 'EArchivedCanceled'] };
// The invoice as a PDF (the account's own template), or null while Uyumsoft has none yet.
export const invoicePdf = (conn, id, ms) => pdfOf(conn, 'GetOutboxInvoicePdf', id, ms), inboxPdf = (conn, id, ms) => pdfOf(conn, 'GetInboxInvoicePdf', id, ms);
async function pdfOf(conn, op, id, ms = 9000) {
  const r = await call(conn, op, '<invoiceId>' + esc(id) + '</invoiceId>', ms);
  if (!r.ok) return null;
  const d = text(r.inner, 'Data').replace(/\s+/g, ''); if (!d) return null;
  let buf = Buffer.from(d, 'base64'); if (buf[0] === 0x50 && buf[1] === 0x4b) buf = unzipOne(buf) || buf;
  return buf.subarray(0, 5).toString('latin1') === '%PDF-' ? buf : null;
}
// The e-Faturas other companies sent to this account, a page at a time (newest or oldest first is Uyumsoft's choice). In its lists
// DocumentId is the ETTN and InvoiceId the number; a field may come as an attribute or as an element. Reading changes nothing there.
export async function inboxList(conn, { from, to, page = 0, size = 100 }) {
  const r = need(await call(conn, 'GetInboxInvoiceList', '<query PageIndex="' + page + '" PageSize="' + size + '"><ExecutionStartDate>' + from + 'T00:00:00</ExecutionStartDate><ExecutionEndDate>' + to + 'T23:59:59</ExecutionEndDate></query>', 9000), 'Gelen fatura listesi');
  const v = el(r.inner, 'Value'), named = els(r.inner, 'InboxInvoiceListItem'), list = named.length ? named : els(r.inner, 'Items').filter((x) => x.attrs.DocumentId || /DocumentId/.test(x.inner));
  const items = list.map((x) => { const f = (n) => (x.attrs[n] != null ? x.attrs[n] : text(x.inner, n)), n = (k) => { const t = f(k); return t === '' ? NaN : +t; };
    return { id: f('DocumentId').toLowerCase().replace(/[^a-z0-9-]/g, ''), number: f('InvoiceId'), party: f('TargetTitle'), vkn: f('TargetTcknVkn'), status: f('Status'), tip: f('InvoiceTipType'), date: f('ExecutionDate').slice(0, 10), net: n('TaxExclusiveAmount'), vat: n('TaxTotal'), payable: n('PayableAmount'), currency: f('DocumentCurrencyCode') || 'TRY', rate: n('ExchangeRate') || 0 }; });
  // a list that says it holds invoices none of which could be read must never pass for an empty inbox
  const total = v ? +(v.attrs.TotalCount != null ? v.attrs.TotalCount : text(v.inner, 'TotalCount')) : NaN;
  if (!v && !items.length) throw uerr('Uyumsoft gelen fatura listesini beklenmeyen bir biçimde verdi.', { refused: true });
  if (!items.length && page === 0 && total > 0) throw uerr('Uyumsoft ' + total + ' gelen fatura bildirdi ama liste okunamadı.', { refused: true });
  return { items, total: total >= 0 ? total : null, pages: (v && +v.attrs.TotalPages) || (items.length === size ? page + 2 : page + 1) };
}
// Cancels an e-Arşiv invoice (allowed for a short time after it is issued). → true when Uyumsoft cancelled it.
export async function cancelEArchive(conn, id) {
  const t = trTime(), r = need(await call(conn, 'CancelEArchiveInvoice', '<request InvoiceId="' + esc(id) + '" CancelDate="' + t.date + 'T' + t.time + '"/>', 8000), 'İptal');
  if (r.attrs.Value === 'false') throw uerr('Uyumsoft: ' + (r.msg || 'fatura iptal edilemedi.'), { refused: true });
  return true;
}
// The first file of a zip archive (Uyumsoft may pack a document).
function unzipOne(buf) {
  try {
    let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
    if (e < 0) return null;
    const cd = buf.readUInt32LE(e + 16); if (buf.readUInt32LE(cd) !== 0x02014b50) return null;
    const method = buf.readUInt16LE(cd + 10), size = buf.readUInt32LE(cd + 20), lh = buf.readUInt32LE(cd + 42), start = lh + 30 + buf.readUInt16LE(lh + 26) + buf.readUInt16LE(lh + 28), data = buf.subarray(start, start + size);
    return method === 0 ? data : method === 8 ? zlib.inflateRawSync(data) : null;
  } catch { return null; }
}

/* ---------- the invoice ---------- */
const r2 = (n) => Math.round(n * 100) / 100;
const b = (n, v, a = '') => (v === '' || v == null ? '' : '<cbc:' + n + a + '>' + esc(v) + '</cbc:' + n + '>');
const c = (n, inner) => (inner ? '<cac:' + n + '>' + inner + '</cac:' + n + '>' : '');
const tag = (n, v) => (v === '' || v == null ? '' : '<' + n + '>' + esc(v) + '</' + n + '>');
const amt = (n, v, cur) => '<cbc:' + n + ' currencyID="' + cur + '">' + (Math.round(v * 100) / 100).toFixed(2) + '</cbc:' + n + '>';
const price = (v) => { const s = (Math.round(v * 1e8) / 1e8).toFixed(8).replace(/0+$/, ''), d = s.split('.')[1]; return d.length >= 2 ? s : s + '00'.slice(d.length); }; // up to 8 decimals, at least 2
const KDV = (rate) => (rate === 0 ? b('TaxExemptionReasonCode', '351') + b('TaxExemptionReason', 'KDV - İstisna olmayan diğer') : '') + c('TaxScheme', b('Name', 'KDV') + b('TaxTypeCode', '0015'));
// A person on an invoice needs a first and a family name: the last word of the name is taken as the family name.
export function personName(full) { const p = String(full || '').trim().split(/\s+/).filter(Boolean); return p.length > 1 ? { first: p.slice(0, -1).join(' '), family: p[p.length - 1] } : { first: p[0] || '-', family: '-' }; }
// The buyer's identification: a company's tax number; for a consumer GİB's stand-ins, 11111111111 (no TCKN given) and
// 2222222222 (abroad).
export const buyerId = (bu) => (bu.kind === 'company' && /^\d{10,11}$/.test(bu.taxNo) ? bu.taxNo : bu.abroad ? '2222222222' : '11111111111');
const address = (a) => c('PostalAddress', b('Room', a.room) + b('StreetName', a.street) + b('BuildingName', a.building) + b('BuildingNumber', a.number) + b('CitySubdivisionName', a.district) + b('CityName', a.city) + b('PostalZone', a.zip) + c('Country', b('Name', a.country || 'Türkiye')));
const party = (p) => c('Party', b('WebsiteURI', p.web) + c('PartyIdentification', b('ID', p.id, ' schemeID="' + p.scheme + '"')) + (p.ids || []).map(([k, v]) => c('PartyIdentification', b('ID', v, ' schemeID="' + k + '"'))).join('')
  + (p.name ? c('PartyName', b('Name', p.name)) : '') + address(p.address) + (p.taxOffice ? c('PartyTaxScheme', c('TaxScheme', b('Name', p.taxOffice))) : '')
  + c('Contact', b('Telephone', p.phone) + b('ElectronicMail', p.email)) + (p.person ? c('Person', b('FirstName', p.person.first) + b('FamilyName', p.person.family)) : ''));
// A sole proprietorship sells under its owner's TCKN: the owner is the person on the invoice, the trade name (if any) its name.
function sellerParty(s, d) {
  const tc = /^\d{11}$/.test(s.id), person = !tc ? null : s.surname ? { first: s.name || personName(sellerName(s)).first, family: s.surname } : personName(s.name || sellerName(s));
  return party({ web: s.web, id: s.id, scheme: tc ? 'TCKN' : 'VKN', ids: [['MERSISNO', s.mersis], ['TICARETSICILNO', s.sicil]].filter((x) => x[1]), name: sellerName(s),
    person, address: { ...s.address, district: s.address.district || d.district, city: s.address.city || d.city, country: s.address.country || 'Türkiye' }, taxOffice: s.taxOffice, phone: s.phone, email: s.email });
}
function buyerParty(bu, d) {
  const id = buyerId(bu), tc = id.length === 11;
  return party({ id, scheme: tc ? 'TCKN' : 'VKN', name: bu.kind === 'company' || !tc ? bu.name : '', person: tc ? personName(bu.kind === 'company' ? bu.person || bu.name : bu.name) : null,
    address: { street: bu.address || '', district: d.district || 'Merkez', city: bu.city || d.city || 'İstanbul', country: bu.abroad ? bu.country || 'Yurt dışı' : 'Türkiye' }, taxOffice: bu.kind === 'company' ? bu.taxOffice : '', phone: bu.phone, email: bu.email });
}
const line = (l, i, cur) => c('InvoiceLine', b('ID', i + 1) + '<cbc:InvoicedQuantity unitCode="C62">' + l.qty + '</cbc:InvoicedQuantity>' + amt('LineExtensionAmount', l.lineNet, cur)
  + c('TaxTotal', amt('TaxAmount', l.lineVat, cur) + c('TaxSubtotal', amt('TaxableAmount', l.lineNet, cur) + amt('TaxAmount', l.lineVat, cur) + b('Percent', l.vat) + c('TaxCategory', KDV(l.vat))))
  + c('Item', b('Name', l.name)) + c('Price', '<cbc:PriceAmount currencyID="' + cur + '">' + price(l.qty ? l.lineNet / l.qty : 0) + '</cbc:PriceAmount>'));
// The InvoiceInfo element for SendInvoice: the UBL-TR invoice and Uyumsoft's envelope around it.
// d: { uuid, series, scenario ('eArchive' | 'eInvoice'), alias, seller (whoAmI), buyer, lines (with unit and line amounts
//      net of KDV), net, vat, total, currency, rate, orderNo, payDate, notes [], internet { url, platform, type, paidAt } | null,
//      localId, city, district (for an address that has none) }
export function invoiceInfo(d) {
  const cur = d.currency || 'TRY', foreign = cur !== 'TRY', groups = [], t = trTime(d.issued);
  for (const l of d.lines) { let g = groups.find((x) => x.rate === l.vat); if (!g) groups.push((g = { rate: l.vat, net: 0, vat: 0 })); g.net = r2(g.net + l.lineNet); g.vat = r2(g.vat + l.lineVat); }
  const ubl = b('UBLVersionID', '2.1') + b('CustomizationID', 'TR1.2') + b('ProfileID', d.scenario === 'eInvoice' ? 'TEMELFATURA' : 'EARSIVFATURA') + '<cbc:ID>' + esc(d.series || '') + '</cbc:ID>' + b('CopyIndicator', 'false') + b('UUID', d.uuid)
    + b('IssueDate', t.date) + b('IssueTime', t.time) + b('InvoiceTypeCode', 'SATIS') + (d.notes || []).filter(Boolean).map((n) => b('Note', n)).join('')
    + b('DocumentCurrencyCode', cur) + (foreign ? b('PricingCurrencyCode', cur) : '') + b('LineCountNumeric', d.lines.length)
    + (d.orderNo ? c('OrderReference', b('ID', d.orderNo) + b('IssueDate', d.payDate)) : '')
    + c('AccountingSupplierParty', sellerParty(d.seller, d)) + c('AccountingCustomerParty', buyerParty(d.buyer, d))
    + (foreign ? c('PricingExchangeRate', b('SourceCurrencyCode', cur) + b('TargetCurrencyCode', 'TRY') + b('CalculationRate', d.rate)) : '')
    + c('TaxTotal', amt('TaxAmount', groups.reduce((n, g) => n + g.vat, 0), cur) + groups.map((g) => c('TaxSubtotal', amt('TaxableAmount', g.net, cur) + amt('TaxAmount', g.vat, cur) + b('Percent', g.rate) + c('TaxCategory', KDV(g.rate)))).join(''))
    + c('LegalMonetaryTotal', amt('LineExtensionAmount', d.net, cur) + amt('TaxExclusiveAmount', d.net, cur) + amt('TaxInclusiveAmount', d.total, cur) + amt('AllowanceTotalAmount', 0, cur) + amt('PayableAmount', d.total, cur))
    + d.lines.map((l, i) => line(l, i, cur)).join('');
  const sale = d.internet ? (() => { const p = trTime(d.internet.paidAt); return '<InternetSalesInfo>' + tag('WebAddress', d.internet.url) + tag('PaymentMidierName', d.internet.platform) + tag('PaymentType', d.internet.type) + tag('PaymentDate', p.date + 'T' + p.time) + '</InternetSalesInfo>'; })() : '';
  return '<InvoiceInfo LocalDocumentId="' + esc(d.localId || '') + '"><Invoice xmlns:cbc="' + CBC + '" xmlns:cac="' + CAC + '">' + ubl + '</Invoice>'
    + '<TargetCustomer VknTckn="' + esc(buyerId(d.buyer)) + '"' + (d.alias ? ' Alias="' + esc(d.alias) + '"' : '') + ' Title="' + esc(String(d.buyer.name || '').slice(0, 250)) + '"/>'
    + (d.scenario === 'eArchive' ? '<EArchiveInvoiceInfo DeliveryType="Electronic">' + sale + '</EArchiveInvoiceInfo>' : '')
    + '<Scenario>' + (d.scenario === 'eInvoice' ? 'eInvoice' : 'eArchive') + '</Scenario><CreateDateUtc>' + t.date + 'T' + t.time + '</CreateDateUtc></InvoiceInfo>';
}
