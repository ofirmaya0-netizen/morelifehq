// Scheduled every five minutes (production deploys only): keeps Bird's contacts in step with the CRM.
//   - people waiting in the queue (a big import's remainder, calls Bird did not answer) are handed over;
//   - at the first run after 00:00 Istanbul time, everyone added to the CRM in the last 24 hours is put to Bird again
//     by phone number, and whoever is missing there is added. The result is kept and shown in HQ → CRM → Bird.
// Adds and updates contacts only: no message is sent and nothing is deleted in Bird (see lib/birdsync.mjs).
// Kept apart from the main scheduled run, so a slow answer from Bird never holds up reminders or the backup.
import { store, setDeployContext } from './lib/store.mjs';
import { tick } from './lib/birdsync.mjs';

export default async (req, ctx) => {
  setDeployContext((ctx && ctx.deploy && ctx.deploy.context) || process.env.CONTEXT);
  try { console.log('bird', JSON.stringify(await tick(await store(), { budget: 18000 }))); } // a scheduled run has 30 seconds
  catch (err) { console.error('bird', err); }
  return new Response('ok');
};
export const config = { schedule: '*/5 * * * *' };
