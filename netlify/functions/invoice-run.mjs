// Scheduled every five minutes (production deploys only): issues the invoices waiting in the queue through Paraşüt or
// Uyumsoft. Kept apart from the main scheduled run, so a slow answer from an invoicing service never holds up reminders or
// the backup, and so a busy sale is invoiced within minutes rather than once a quarter hour.
import { store, setDeployContext, storeName } from './lib/store.mjs';
import { processInvoices } from './lib/invoices.mjs';
import { pullRun } from './lib/books.mjs';
import { flushPush } from './lib/push.mjs';

export default async (req, ctx) => {
  setDeployContext((ctx && ctx.deploy && ctx.deploy.context) || process.env.CONTEXT);
  const t0 = Date.now();
  try { console.log('invoices', JSON.stringify(await processInvoices(await store(), { budget: 18000 }))); } // a scheduled run has 30 seconds
  catch (err) { console.error('invoices', err); }
  if (Date.now() - t0 < 6000) { // time left: the e-Faturas suppliers sent, a few times a day
    try { const s = await store(); console.log('inbox', JSON.stringify(await pullRun(s))); await flushPush(s, storeName()); } catch (err) { console.error('inbox', err); }
  }
  return new Response('ok');
};
export const config = { schedule: '*/5 * * * *' };
