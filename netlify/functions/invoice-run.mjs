// Scheduled every five minutes (production deploys only): issues the invoices waiting in the queue through Paraşüt or
// Uyumsoft. Kept apart from the main scheduled run, so a slow answer from an invoicing service never holds up reminders or
// the backup, and so a busy sale is invoiced within minutes rather than once a quarter hour.
import { store, setDeployContext } from './lib/store.mjs';
import { processInvoices } from './lib/invoices.mjs';

export default async (req, ctx) => {
  setDeployContext((ctx && ctx.deploy && ctx.deploy.context) || process.env.CONTEXT);
  try { console.log('invoices', JSON.stringify(await processInvoices(await store(), { budget: 18000 }))); } // a scheduled run has 30 seconds
  catch (err) { console.error('invoices', err); }
  return new Response('ok');
};
export const config = { schedule: '*/5 * * * *' };
