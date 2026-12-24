// TTLV Performance on Cloudflare Workers: serve the app, route the API, the public recruiting pages, and send the Monday email.
import { onRequestPost as claude } from './functions/api/claude.js';
import { onRequestPost as weekly, sendWeekly } from './functions/api/weekly.js';
import { publicPage } from './functions/public.js';

const API = { '/api/claude': claude, '/api/weekly': weekly };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const handler = API[url.pathname];
    if (handler) {
      if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
      return handler({ request, env });
    }
    if (url.pathname.startsWith('/p/') || url.pathname === '/recruits' || url.pathname === '/recruits/') {
      if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
      return publicPage(request, env);
    }
    return env.ASSETS.fetch(request);
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(sendWeekly(env).catch((e) => console.error('Monday email failed:', e && e.message)));
  }
};
