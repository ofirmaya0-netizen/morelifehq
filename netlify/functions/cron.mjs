// Scheduled run (production deploys only): reminders, waitlist offers that lapsed, thank-you notes, WhatsApp delivery checks,
// the daily backup and its weekly e-mailed copy. Every step runs on its own: one failing never stops the others. What failed
// is written down (health/cron) and shown in Özet; the owner gets an e-mail about it (health.mjs).
import { store, setDeployContext, storeName, flushDirty } from './lib/store.mjs';
import { dailyBackup, mailBackup } from './lib/backup.mjs';
import { sweep, notifyAllWaiting, splitLapse } from './lib/tickets.mjs';
import { clubRun } from './lib/club.mjs';
import { offerLapse } from './lib/tableoffer.mjs';
import { migrate } from './lib/migrations.mjs';
import { runSchedule } from './lib/guestflow.mjs';
import { SITE_URL } from './lib/model.mjs';
import { sweepRate } from './lib/kvkk.mjs';
import { deliveryRun } from './lib/whatsapp.mjs';
import { cronBeat, alertProblems, pushProblems } from './lib/health.mjs';
import { flushPush } from './lib/push.mjs';
import { taxReminders } from './lib/books.mjs';
import { istToday } from './lib/util.mjs';

export default async (req, ctx) => {
  setDeployContext((ctx && ctx.deploy && ctx.deploy.context) || process.env.CONTEXT);
  const t0 = Date.now(), s = await store(), errors = [];
  await migrate(s, storeName());
  const step = async (name, fn) => { try { console.log(name, JSON.stringify(await fn())); } catch (err) { console.error(name, err); errors.push({ step: name, msg: String((err && err.message) || err).slice(0, 200) }); } };
  await step('automation', () => runSchedule(s, SITE_URL()));
  await step('baskets', () => sweep(s, '', { reconcile: true }));
  await step('splits', () => splitLapse(s));
  await step('tableOffers', () => offerLapse(s));
  await step('club', () => clubRun(s, SITE_URL()));
  await step('waitlist', () => notifyAllWaiting(s, SITE_URL()));
  await step('rate', () => sweepRate(s));
  await step('deliveries', () => deliveryRun(s, new Date(Date.parse(istToday()) - 864e5).toISOString().slice(0, 10)));
  await flushDirty();
  await step('bird', async () => { const { afterRequest } = await import('./lib/birdsync.mjs'); return (await afterRequest(s)) || {}; }); // a person this run itself added to the CRM
  await step('backup', () => dailyBackup()); // a failed backup never stops the guest messages
  await step('mail', () => mailBackup(s, SITE_URL()));
  await cronBeat(s, errors, Date.now() - t0);
  await step('tax', () => taxReminders(s));
  await step('alerts', () => alertProblems(s, SITE_URL()));
  await step('push', async () => { await pushProblems(s); return (await flushPush(s, storeName())) || {}; }); // to HQ's phones: problems, and whatever this run queued (a paid basket found by the sweep…)
  return new Response('ok');
};
export const config = { schedule: '*/15 * * * *' };
