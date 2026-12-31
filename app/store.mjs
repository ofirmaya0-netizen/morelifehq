// Fills the draft of the store page from app/store/: texts, pictures and the newest build. It never submits anything for review.
// ASC_KEY_FILE, KID, ISS: the App Store Connect key (see asc-key.mjs).
import { createPrivateKey, createHash, sign } from 'node:crypto'; import fs from 'node:fs'; import path from 'node:path';
const key = createPrivateKey(fs.readFileSync(process.env.ASC_KEY_FILE)), dir = path.join(import.meta.dirname, 'store'), texts = JSON.parse(fs.readFileSync(path.join(dir, 'texts.json'), 'utf8'));
const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url'), wait = (s) => new Promise((r) => setTimeout(r, s * 1000));
function token() { const t = Math.floor(Date.now() / 1000), h = b({ alg: 'ES256', kid: process.env.KID.trim(), typ: 'JWT' }) + '.' + b({ iss: process.env.ISS.trim(), iat: t, exp: t + 600, aud: 'appstoreconnect-v1' }); return h + '.' + sign('sha256', Buffer.from(h), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url'); }
async function api(method, p, data) {
  const r = await fetch('https://api.appstoreconnect.apple.com' + p, { method, headers: { authorization: 'Bearer ' + token(), 'content-type': 'application/json' }, body: data ? JSON.stringify({ data }) : undefined }), t = await r.text(), j = t ? JSON.parse(t) : {};
  if (!r.ok) throw new Error(method + ' ' + p + ' → ' + r.status + ' ' + (j.errors || []).map((e) => e.title + ': ' + e.detail).join(' | ')); return j.data;
}
const rel = (type, id) => ({ data: { type, id } }), OPEN = ['PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED'];
const app = (await api('GET', '/v1/apps?filter[bundleId]=events.morelife.club'))[0], state = (x) => x.attributes.state || x.attributes.appStoreState;
const ver = (await api('GET', `/v1/apps/${app.id}/appStoreVersions?filter[platform]=IOS`)).find((v) => OPEN.includes(v.attributes.appStoreState)), info = (await api('GET', `/v1/apps/${app.id}/appInfos`)).find((x) => OPEN.includes(state(x)));
if (!ver || !info) { console.log('::error::Düzenlenebilir bir taslak yok.'); process.exit(1); }
if (!ver.attributes.copyright) await api('PATCH', '/v1/appStoreVersions/' + ver.id, { type: 'appStoreVersions', id: ver.id, attributes: { copyright: '2026 More Life' } });

async function put(type, parentType, parentId, list, locale, attributes) { // one language: made when missing, else corrected
  const have = (await api('GET', list)).find((x) => x.attributes.locale === locale);
  if (have) return api('PATCH', `/v1/${type}/${have.id}`, { type, id: have.id, attributes });
  return api('POST', '/v1/' + type, { type, attributes: { locale, ...attributes }, relationships: { [parentType.slice(0, -1)]: rel(parentType, parentId) } });
}
async function pictures(loc, locale) {
  const files = fs.readdirSync(path.join(dir, locale)).filter((f) => f.endsWith('.png')).sort().map((f) => { const body = fs.readFileSync(path.join(dir, locale, f)); return { f, body, md5: createHash('md5').update(body).digest('hex') }; });
  let set = (await api('GET', `/v1/appStoreVersionLocalizations/${loc.id}/appScreenshotSets`)).find((x) => x.attributes.screenshotDisplayType === 'APP_IPHONE_67');
  const old = set ? await api('GET', `/v1/appScreenshotSets/${set.id}/appScreenshots`) : [];
  if (old.length === files.length && old.every((x, i) => x.attributes.sourceFileChecksum === files[i].md5 && (x.attributes.assetDeliveryState || {}).state === 'COMPLETE')) return console.log(locale + ': görseller aynı');
  set ||= await api('POST', '/v1/appScreenshotSets', { type: 'appScreenshotSets', attributes: { screenshotDisplayType: 'APP_IPHONE_67' }, relationships: { appStoreVersionLocalization: rel('appStoreVersionLocalizations', loc.id) } });
  for (const x of old) await api('DELETE', '/v1/appScreenshots/' + x.id);
  const made = [];
  for (const { f, body, md5 } of files) {
    const s = await api('POST', '/v1/appScreenshots', { type: 'appScreenshots', attributes: { fileName: f, fileSize: body.length }, relationships: { appScreenshotSet: rel('appScreenshotSets', set.id) } });
    for (const o of s.attributes.uploadOperations) { const r = await fetch(o.url, { method: o.method, headers: Object.fromEntries(o.requestHeaders.map((h) => [h.name, h.value])), body: body.subarray(o.offset, o.offset + o.length) }); if (!r.ok) throw new Error(f + ': yükleme ' + r.status); }
    await api('PATCH', '/v1/appScreenshots/' + s.id, { type: 'appScreenshots', id: s.id, attributes: { uploaded: true, sourceFileChecksum: md5 } }); made.push(s.id);
  }
  for (const m of made) for (let i = 0; ; i++) { const x = await api('GET', '/v1/appScreenshots/' + m), st = x.attributes.assetDeliveryState; if (st.state === 'COMPLETE') { console.log(locale + ': ' + x.attributes.fileName + ' hazır'); break; } if (st.state === 'FAILED' || i > 30) throw new Error(locale + ' ' + x.attributes.fileName + ': ' + JSON.stringify(st)); await wait(4); }
}
for (const [locale, t] of Object.entries(texts)) {
  await put('appInfoLocalizations', 'appInfos', info.id, `/v1/appInfos/${info.id}/appInfoLocalizations`, locale, t.info);
  const loc = await put('appStoreVersionLocalizations', 'appStoreVersions', ver.id, `/v1/appStoreVersions/${ver.id}/appStoreVersionLocalizations`, locale, t.version);
  console.log(locale + ': metinler tamam'); await pictures(loc, locale);
}
let builds; for (let i = 0; ; i++) { builds = await api('GET', `/v1/builds?filter[app]=${app.id}&sort=-uploadedDate&limit=5`); if (!builds.length || builds[0].attributes.processingState !== 'PROCESSING' || i > 40) break; await wait(15); } for (const x of builds) console.log('build', x.attributes.version, x.attributes.processingState, x.attributes.uploadedDate);
const top = builds.find((x) => x.attributes.processingState === 'VALID' && !x.attributes.expired);
if (top) { await api('PATCH', `/v1/appStoreVersions/${ver.id}/relationships/build`, { type: 'builds', id: top.id }); console.log('taslağa bağlanan build:', top.attributes.version); }
// free, and the testers of the internal group
const price = await api('GET', `/v1/apps/${app.id}/appPriceSchedule`).catch(() => null); console.log('fiyat planı:', price ? 'var' : 'yok');
for (const g of await api('GET', `/v1/betaGroups?filter[app]=${app.id}`)) { const ts = await api('GET', `/v1/betaGroups/${g.id}/betaTesters`); console.log('test grubu:', g.attributes.isInternalGroup ? 'iç' : 'dış', 'bütün sürümler:', g.attributes.hasAccessToAllBuilds, ts.map((x) => x.attributes.inviteType + ' ' + (x.attributes.state || '')).join(', ')); }
console.log('Taslak dolduruldu, incelemeye gönderilmedi. Durum: ' + ver.attributes.appStoreState);
