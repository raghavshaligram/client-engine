// What runs on a schedule (the times are in wrangler.jsonc). Nothing here runs until you switch
// "Automatic work" on in Settings, so a fresh install can't email anyone by itself.
import { db } from './lib/db.mjs';
import { actions, senders, automation } from './lib/actions.mjs';
import { researchTick, sendTick, repliesTick, warmupTick, digestTick, businessWindow, budget } from './lib/autopilot.mjs';
import { radarSettings, scanDue, startScan, finishScan, runScan } from './lib/radar.mjs';

const step = async (log, name, fn) => { try { log.push(...(await fn() || [])); } catch (e) { log.push(`${name}: ${e.message}`); } };

export const JOBS = {
  // Every 10 minutes: send within US business hours, warm up if chosen, then read replies.
  '*/10 * * * *': async log => {
    await step(log, 'send', () => sendTick({ timeLeft: budget(60000) }));
    if ((await automation()).warmup) await step(log, 'warm-up', async () => warmupTick({ senders: await senders(), window: businessWindow(), timeLeft: budget(60000) }));
    await step(log, 'replies', () => repliesTick({ timeLeft: budget(120000) }));
  },
  // Every 10 minutes, five minutes later: read websites and write drafts.
  '5-59/10 * * * *': log => step(log, 'research', () => researchTick({ timeLeft: budget(90000) })),
  // 9am India time.
  '30 3 * * *': log => step(log, 'digest', digestTick),
  // Hourly: look for people asking for help, when a scan is due. Up to 15 minutes.
  '17 * * * *': log => step(log, 'conversations', async () => {
    if (!process.env.XAI_API_KEY) return [];
    const [products, s] = await Promise.all([db.select('products', { order: 'id' }), radarSettings()]);
    if (!scanDue(products, s) || !(await startScan('schedule'))) return [];
    try { const n = await runScan({ trigger: 'schedule' }); await finishScan(); return [`${n} new conversations`]; }
    catch (e) { await finishScan(e.message); throw e; }
  }),
  // Mondays: refresh the Virginia association list.
  '0 6 * * MON': log => step(log, 'Virginia', async () => {
    const r = await actions['source.virginia']({});
    return [`Virginia: ${r.total} associations, ${r.added} new`];
  }),
};

export async function runJob(cron) {
  if (!JOBS[cron]) return ['unknown schedule: ' + cron];
  if (!(await automation()).on) return ['automatic work is off'];
  const log = [];
  await JOBS[cron](log);
  return log;
}
