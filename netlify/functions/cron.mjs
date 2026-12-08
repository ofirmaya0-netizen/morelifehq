// Scheduled run (production deploys only): reminders, waitlist offers that lapsed, thank-you notes, and the daily backup.
import { store, setDeployContext, storeName, flushDirty } from './lib/store.mjs';
import { dailyBackup } from './lib/backup.mjs';
import { sweep } from './lib/tickets.mjs';
import { migrate } from './lib/migrations.mjs';
import { runSchedule } from './lib/guestflow.mjs';
import { SITE_URL } from './lib/model.mjs';

import { inTenant, platformStore, storeFor, DEFAULT_TENANT } from './lib/store.mjs';
import { initSecret, missingConfig } from './lib/auth.mjs';
import { loadSecrets, primaryUrl, forgetTenants } from './lib/tenant.mjs';
import { syncBilling } from './lib/billing.mjs';
import { morningReports } from './lib/insights.mjs';

// One workspace's turn: its own reminders, baskets and backup, against its own store and with its own accounts.
async function run(rec) {
  const s = await store(); await migrate(s, storeName());
  if (rec) await loadSecrets(s);
  const tag = rec ? rec.slug + ' ' : '', origin = rec ? primaryUrl(rec, '') : SITE_URL();
  try { console.log(tag + 'automation', JSON.stringify(await runSchedule(s, origin))); } catch (err) { console.error(tag + 'automation', err); }
  try { console.log(tag + 'baskets', JSON.stringify(await sweep(s, '', { reconcile: true }))); } catch (err) { console.error(tag + 'sweep', err); }
  try { const r = await morningReports(s, origin); if (r.sent) console.log(tag + 'reports', JSON.stringify(r)); } catch (err) { console.error(tag + 'reports', err); }
  await flushDirty();
  try { console.log(tag + 'backup', JSON.stringify(await dailyBackup())); } catch (err) { console.error(tag + 'backup', err); } // a failed backup never stops the guest messages
}
export default async (req, ctx) => {
  setDeployContext((ctx && ctx.deploy && ctx.deploy.context) || process.env.CONTEXT);
  if (!missingConfig().length) await initSecret(await storeFor(DEFAULT_TENANT));
  await inTenant(DEFAULT_TENANT, null, () => run(null));
  try {
    const ps = await platformStore();
    for (const k of await ps.list('tenants/')) {
      const rec = await ps.get(k);
      if (!rec || rec.status === 'suspended' || !rec.owner || !rec.owner.uid) continue;
      try { await inTenant(rec.id, rec, () => run(rec)); } catch (err) { console.error(rec.slug, err); }
      try { if (await syncBilling(rec)) { await ps.set(k, { ...rec, updatedAt: new Date().toISOString() }); forgetTenants(); } } catch (err) { console.error(rec.slug, 'billing', err); }
    }
  } catch (err) { console.error('workspaces', err); }
  return new Response('ok');
};
export const config = { schedule: '*/15 * * * *' };
