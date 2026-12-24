# TTLV Performance

Top Tier Las Vegas player development app: testing, plans, leaderboards, approvals and (next) player portals and recruiting profiles.

- `web/` the app (static files, installable on phones)
- `functions/api/claude.js` server function that lets staff use Claude for Trackman PDFs and summaries without exposing the API key
- `supabase/setup.sql` database tables, roles and approval rules (run once)
- `supabase/update-2-files.sql` private storage for Trackman PDFs
- `supabase/update-3-portal.sql` player and parent portal (published stats, leaderboard names hidden for 12U and younger)
- `functions/api/weekly.js` the Monday staff email (cron in `wrangler.jsonc`)

## Hosting
Cloudflare Workers, connected to this repository (Workers & Pages > Create application > From Git repository).
- `wrangler.jsonc` holds the deploy settings; `worker.js` serves `web/` and routes `/api/claude`.
- Secrets in Cloudflare (Settings > Variables and Secrets): `ANTHROPIC_API_KEY`, `SUPABASE_SERVICE_KEY` (Supabase secret key, for the Monday email), `RESEND_API_KEY` (Resend sending key).
- Custom domain: performance.toptiervegas.com

## Roles
admin, coach (enter everything, approve their departments), player and parent (own data, arm check-ins). Manage people on the Team page.

## Local testing
Serve `web/` on localhost and open `/?mock` to use a test database in the browser (code 123456).
