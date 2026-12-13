# Ashmil Studio — Private Admin Dashboard

Private portfolio CMS using Supabase Auth (Google OAuth and email/password), the public Supabase publishable key, and database row-level security. Database authorization is enforced by `public.is_admin()` and RLS. No service-role key, OAuth client secret, or administrator email is included in the frontend configuration.

## Files
- `index.html` — Atelier-style sign-in and dashboard structure
- `assets/styles.css` — responsive Atelier design system
- `assets/app.js` — authentication, dashboard data, and CRUD actions
- `config.js` — public Supabase URL and publishable key

Supabase JS is pinned to `2.120.0`; OAuth uses the PKCE flow. Vimeo and Cloudflare R2 binary uploads remain disabled until their server-side credentials and upload functions are configured.

## Local preview

Run `py -m http.server 4174` from this folder and open `http://localhost:4174`. For Google sign-in locally, add `http://localhost:4174/**` to the Supabase Auth redirect URL allow-list and `http://localhost:4174` to Google OAuth's authorised JavaScript origins.

The sign-in page supports email/password and Google OAuth. Database RLS policies restrict data access to authorised administrators.
