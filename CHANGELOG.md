# Change log

## 25 December 2026: website, CMS and CRM rebuild (branch `rebuild/base`, not deployed yet)

**Website.** Every public page is now rendered on the server from the database (`functions/_shared/site.js`). Old addresses, including `.html` pages, forward to the new ones and keep campaign tags. If the database cannot answer, visitors see `busy.html` with the phone number.

**CMS** (`/admin/`). Homepage slider, menus, footer, announcement bar, popup, projects, blog, page builder, videos, FAQs, testimonials, media, categories, settings, redirects, team and activity log. Roles: Owner, Editor, Sales, checked on the server for every request.

**CRM.** Seven stages, notes, follow-ups, assignment, history, campaign source, consent, repeat-number flag and Owner-only CSV export. The old `status` column is kept in step.

**Database.** Migrations 0010 to 0016. They only add tables and columns. Starting content is added by `functions/_shared/seed.js` on the first visit, and it fills gaps only.

**Content.** Bhumija Sunrise added and live. Happy Greenova City added as a draft on hold. Unsupported claims and the expired offer removed. Old testimonials are drafts until consent is recorded.

**Tracking.** Both sets of Analytics and Meta Pixel IDs are in the settings, and each event is sent once to each ID. Tag Manager `GTM-K7742G7F` stays. `GTM-WCNCQXW5` is published but empty, so it is not loaded; it can be added in SEO and redirects.

**Retired.** The unused Node server (`server.js`, `routes/`) and its tests, the image upload to GitHub, and the old static pages, which stay in the repository but are no longer published. `.env` and `node_modules` are no longer tracked.

## Order for going live

1. Record a D1 Time Travel bookmark for the database.
2. Apply migrations 0010 to 0016. The old website keeps working on the new schema.
3. Deploy the code. Deploying before step 2 would show the busy page.
4. Check `/api/health`, then the record counts.

Going back: redeploy commit `f52b3da`. The database does not need to be changed back.
