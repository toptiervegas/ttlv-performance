// TTLV Performance on Cloudflare Workers: serve the app, and route /api/claude to the Claude function.
import { onRequestPost } from './functions/api/claude.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/claude') {
      if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
      return onRequestPost({ request, env });
    }
    return env.ASSETS.fetch(request);
  }
};
