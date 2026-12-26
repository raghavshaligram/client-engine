// Client Engine on Cloudflare: the screens (public/), the API, tracked links and the schedules, in one Worker.
import { useD1 } from './lib/db.mjs';
import api from './api.mjs';
import go from './go.mjs';
import scout from './lib/scout.mjs';
import { runJob } from './jobs.mjs';
import { fail } from './lib/actions.mjs';

export default {
  async fetch(req, env) {
    const path = new URL(req.url).pathname;
    if (path !== '/api' && path !== '/lsapi' && !path.startsWith('/go/')) return env.ASSETS.fetch(req);
    if (!env.DB) return fail('The database is not connected. In Cloudflare, bind a D1 database to this Worker with the name DB.', 500);
    useD1(env.DB);
    if (path.startsWith('/go/')) return go(req);
    // The app is on the open internet with people's contact details in it, so a short password is refused.
    if (env.APP_KEY && env.APP_KEY.length < 16) return fail('APP_KEY is too short. Set one of at least 16 characters in Cloudflare.', 500);
    return path === '/lsapi' ? scout(req) : api(req);
  },

  async scheduled(event, env) {
    if (!env.DB) return;
    useD1(env.DB);
    console.log((await runJob(event.cron)).join('\n') || 'nothing to do');
  },
};
