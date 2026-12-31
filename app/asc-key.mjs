// Reads the App Store Connect key from ASC_KEY, repairs what pasting can break (line ends, spaces, missing first and last line) and checks it with Apple.
// Says what is wrong without ever showing the text. With a path it also writes the clean key there.
import { createPrivateKey, sign } from 'node:crypto';
import { writeFileSync } from 'node:fs';
const raw = process.env.ASC_KEY || '', no = (t) => { console.log('::error::' + t); process.exit(1); };
if (!raw.trim()) no('ASC_KEY boş.');
if (/pbcopy|AuthKey_|\.p8/i.test(raw)) no('ASC_KEY içinde anahtar değil, kopyalama komutu ya da dosya adı var.');
const inner = raw.replace(/\\n/g, '\n').match(/PRIVATE KEY[-\u2010-\u2015\s]*([\s\S]*?)(?:[-\u2010-\u2015]+\s*END|$)/), body = (inner ? inner[1] : raw).replace(/\s+/g, '');
if (!/^[A-Za-z0-9+/]+=*$/.test(body)) no('ASC_KEY anahtar metnine benzemiyor (' + (inner ? 'BEGIN satırı var' : 'BEGIN satırı yok') + ', ' + raw.trim().split(/\r?\n/).length + ' satır).');
const pem = '-----BEGIN PRIVATE KEY-----\n' + body.match(/.{1,64}/g).join('\n') + '\n-----END PRIVATE KEY-----\n';
let key; try { key = createPrivateKey(pem); } catch { no('ASC_KEY eksik ya da bozuk: ' + body.length + ' karakter var, 200 olmalı.'); }
if (process.argv[2]) writeFileSync(process.argv[2], pem, { mode: 0o600 });
else {
  const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url'), t = Math.floor(Date.now() / 1000);
  const head = b({ alg: 'ES256', kid: process.env.KID.trim(), typ: 'JWT' }) + '.' + b({ iss: process.env.ISS.trim(), iat: t, exp: t + 300, aud: 'appstoreconnect-v1' });
  const r = await fetch('https://api.appstoreconnect.apple.com/v1/apps?filter[bundleId]=events.morelife.club', { headers: { authorization: 'Bearer ' + head + '.' + sign('sha256', Buffer.from(head), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url') } });
  if (r.status === 401) no('Apple anahtarı kabul etmedi (401): metin ile ASC_KEY_ID aynı anahtara ait değil.');
  if (!r.ok) no('Apple ' + r.status + ' döndü.');
  if (!(await r.json()).data.length) no('Anahtar çalışıyor ama events.morelife.club bulunamadı.');
  console.log('Anahtar geçerli, app bulundu.');
}
