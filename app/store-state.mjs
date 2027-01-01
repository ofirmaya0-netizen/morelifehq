// Reads, never writes: where the App Store version stands with Apple's review. ASC_KEY_FILE, KID, ISS as in store.mjs.
import { createPrivateKey, sign } from 'node:crypto'; import fs from 'node:fs';
const key = createPrivateKey(fs.readFileSync(process.env.ASC_KEY_FILE)), b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url'), t = Math.floor(Date.now() / 1000);
const h = b({ alg: 'ES256', kid: process.env.KID.trim(), typ: 'JWT' }) + '.' + b({ iss: process.env.ISS.trim(), iat: t, exp: t + 600, aud: 'appstoreconnect-v1' }), jwt = h + '.' + sign('sha256', Buffer.from(h), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
const get = async (p) => { const r = await fetch('https://api.appstoreconnect.apple.com' + p, { headers: { authorization: 'Bearer ' + jwt } }); if (!r.ok) throw new Error(p + ' → ' + r.status); return (await r.json()).data; };
const app = (await get('/v1/apps?filter[bundleId]=events.morelife.club'))[0];
for (const v of await get(`/v1/apps/${app.id}/appStoreVersions?limit=3`)) console.log('STATE', v.attributes.versionString, v.attributes.appStoreState);
for (const s of await get(`/v1/reviewSubmissions?filter[app]=${app.id}&limit=3`)) console.log('SUBMISSION', s.attributes.submittedDate, s.attributes.state);
