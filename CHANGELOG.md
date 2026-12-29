# Change log

## 29 December 2026: project brochures (live)

- Download Brochure on the project cards and pages of The Riyasat Sankalp, Riyasat Bliss, Riyasat Royalcrest, Riyasat Montera and Happy Greenova City. It opens a form with name, Indian mobile number and enquiry.
- The PDF is sent only after the enquiry is stored. The files are encrypted in `vault/`; `BROCHURE_KEY` (a secret in Cloudflare) opens them, and each download link works for 15 minutes and five times.
- Migration 0017: `inquiries.brochure_file` and the table `brochure_passes`. Additive.
- The enquiry screen, the export and the alert email show the brochure. The download is noted in the enquiry history.
- New Analytics events: brochure_cta_click, brochure_form_open, brochure_form_submit, brochure_lead_success, brochure_download_success.
- Happy Greenova City stays a draft on the live site, so its button does not show there.
- Sankalp Meadows is left out because the website has no page for that project.

## 28 December 2026: tracking separated from Trove Momentz (live)

- Settings and first-time setup values: only Meta Pixel 1845197563413180, Tag Manager GTM-K7742G7F and Analytics G-H8ZHN78BWP remain. The other business's Pixel and Analytics IDs were removed, and its Tag Manager container must not be added here.

## 28 December 2026: Meta Pixel events (live since 29 December 2026)

- Phone and WhatsApp clicks send the standard Contact event instead of two custom events. Analytics still tells them apart.
- Lead is sent only when the server confirms a saved enquiry, so a caught spam form no longer counts.
- Project names are no longer sent to Meta, which removes them anyway.

## 25 December 2026: website redesign and page editor (live since 25 December 2026, commit 4b4e13c)

Website
- New design tokens: white, ivory, charcoal and champagne gold. The green accent is gone from the website and the CMS.
- Homepage: split first screen with changing pictures and no controls or dark layer, uniform project cards, general plot-size guide, founder story, three contact actions, buyer comparison, city text, three equal video cards, fifteen questions, new enquiry form.
- New pages: /faqs, /terms, /disclaimer. New text for About us and Why choose us.
- Projects menu grouped by city, with a separate list for phones. Contact bar with Call, WhatsApp and Site visit.
- Blog: categories, lead article, reading time, contents list, related projects, places and articles, links to project and city names.
- SEO: BlogPosting and VideoObject data, question data on /faqs only, picture sizes, unique titles and descriptions.
- The first picture of The Riyasat Sankalp villa showed the kitchen but was described as the front. Corrected.

CMS
- Pages use the same rich editor as the blog, with strikethrough and alignment added to both.
- Custom code (owner only): checked on saving; scripts run in a closed frame without access to cookies, the CMS or the page.
- Scheduling, reusable sections, preview at computer, tablet and phone size, and automatic saving of drafts.
- Homepage, About, Why us, Questions, Blog page, Terms and Disclaimer text, footer text and contact buttons are editable.

Data
- No database migration. A one-time content step (contentVersion 2026-12-25-redesign) adds missing content and replaces only text that nobody has edited. Four short FAQs move to the archive.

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
