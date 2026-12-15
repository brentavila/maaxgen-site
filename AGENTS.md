# Agent context

When working on this repository, read:

- [PRODUCT.md](./PRODUCT.md) — product purpose, audience, tone, CTAs, anti-patterns
- [DESIGN.md](./DESIGN.md) — colors, typography, layout, motion, components

Skills for UI and motion: [.cursor/skills/](./.cursor/skills/)

Codex handoff prompt: [CODEX_HANDOFF.md](./CODEX_HANDOFF.md)

## Stack

- Astro static marketing site
- Global styles: `src/styles/global.css`
- Layout: `src/layouts/BaseLayout.astro`
- Homepage (`src/pages/index.astro`, styles `src/styles/home.css`): a short five-beat story (hero → problem → what changes → plan/studio → who it's for). One CTA everywhere: "Get Custom Plan & Pricing", an `<a href="/contact/" data-plan-open>` that opens the plan dialog. No ad grader, leak explorer, compare slider, or example engagements on the homepage.
- Service Studio (homepage "pick the pieces" section after the story, shortlist, plan dialog):
  - Catalogue and copy: `src/data/services.ts`
  - Section: `src/components/studio/ServiceStudio.astro`; logic `src/scripts/studio.ts`; styles `src/styles/studio.css`
  - Card illustrations: `src/components/studio/ServiceVisual.astro`
  - Shortlist logic: `src/lib/shortlist.ts` (localStorage key `maaxgen-interested-services`)
  - Shortlist pill and plan dialog: `src/components/studio/ShortlistPill.astro`, `src/components/studio/PlanDialog.astro`, mounted in `src/layouts/BaseLayout.astro`
  - When testing, never submit the plan or contact form to the live webhook; stub `window.fetch` instead.
- Offer terms (current): month to month, no three-month contract; 15-day risk-free trial (new clients pay the first month at kickoff, full refund if cancelled by day 15; never "free trial"). Do not mention a setup fee. Stated on `src/pages/pricing.astro`.
- Promotions (Black Friday / Cyber Monday, promo id `bfcm-2026`): ENDED early on 30 November 2026. The top promo bar was removed, offer markup is skipped at build time via `isPromoOver()`, and `/black-friday` shows only the ended message. The notes below describe how it worked; rewrite its copy before reusing it.
  - Config and terms: `src/data/promo.ts`. The window is set by the `PROMO_START` and `PROMO_END` strings at the top of the file (currently closed: the end is the start of 30 November 2026, US Mountain Time).
  - Terms are exactly three statements: 15-day risk-free trial (first month paid at kickoff, full refund if cancelled by day 15; never "free trial"), no monthly contract, setup fee waived for a marketing text opt-in. SMS consent wording lives in `src/lib/sms-consent.ts` and renders through `src/components/forms/SmsConsent.astro`.
  - Self-expiry: promo elements hide themselves outside the window at build time and again in the browser at view time. No rebuild is needed when it ends.
  - Surfaces and files:
    - Top promo bar: removed (was in `src/components/Header.astro`)
    - Homepage band: `src/components/promo/PromoBand.astro`
    - Offer page with claim form: `src/pages/black-friday.astro` (`/black-friday`)
    - Callout: `src/pages/pricing.astro`
    - One-line note: `src/pages/contact.astro` and `src/components/studio/PlanDialog.astro`
    - Styles: `src/styles/promo.css`
  - The claim form posts to the same lead webhook as the contact form with `leadSource: "bfcm-2026"`.
  - The claim form, contact form, and plan dialog all send `promoId` and `promoName` (empty strings when no promotion is active).
- Founder photos (Brent A.):
  - Name rule: never show the founder's last name anywhere on the site (copy, alt text, captions, schema). Use "Brent" in sentences and "Brent A." where a full name or signature is expected.
  - Three are in use: `founder-portrait` (/about hero), `founder-office` (homepage band and /black-friday band), `founder-phone` (/contact and industry lead forms). `founder-client` and `founder-desk` are empty, so those placements stay hidden until the named files (see `src/assets/founder/README.md`) are added; the video also needs `FOUNDER_DESK_VIDEO_AVAILABLE` in `founder-assets.ts`.
  - Rendered through Astro's image pipeline by `src/components/founder/FounderImage.astro`. Styles: `src/styles/founder.css`.
  - Exactly seven placements:
    - Homepage: a small round `founder-office` photo beside the authority line in the "who it's for" section of `src/pages/index.astro` (rendered with `FounderImage`, not `FounderBand`)
    - Founder band: `src/components/founder/FounderBand.astro`, used in `src/pages/black-friday.astro` (between "How it works" and the claim form, with promo copy and a "#claim" button; it hides with the rest of the promo after it ends). Props set the body copy and button.
    - `/about` (`src/pages/about.astro`): hero portrait; a short muted video loop `public/video/founder/founder-desk-broll.mp4` in the story section; a photo beside the final call to action
    - `/contact` (`src/pages/contact.astro`): one small photo (`founder-phone`)
    - Industry pages: the same small `founder-phone` photo in `src/components/industry/IndustryLeadForm.astro`
  - Rule: do not add founder photos to other pages unless asked.

- Conversion tracking (setup guide: `tracking/SETUP.md`; product analytics: `tracking/PRODUCT_ANALYTICS.md`):
  - Contract (events, CRM keys, lead values): `src/lib/tracking/contract.ts`. Browser API: `submitLead()` and `track()` from `src/lib/tracking`. No component calls `fbq`, `gtag`, or `dataLayer.push` directly.
  - Every lead form posts to `/api/lead` (`src/pages/api/lead.ts`, the only on-demand route, Vercel adapter), which forwards to `LEAD_WEBHOOK_URL` (GHL/n8n) and Meta CAPI with a shared event id.
  - Each visitor gets a `lead_id` UUID on first page view, stored in the `mx_attr` attribution cookie (90 days) and sent on every lead. `/api/lead` forwards `lead_id` (and `google_click_id` as an alias of `gclid`) to GHL, then best-effort calls `public.record_ops_lead` (Supabase RPC; schema `ops` stays off the Data API) and writes BigQuery `analytics.touchpoint`. Warehouse env: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `BQ_SERVICE_ACCOUNT_JSON`. Failures never block GHL. Smoke: `npm run verify:lead-id`.
  - The Meta Pixel is hardcoded in `ConsentManager.astro`; GTM (`tracking/gtm/`) handles GA4 and Google Ads only and must contain no Meta tags. Google Ads Google tag + conversion tags: `tracking/gtm/README.md`; smoke: `npm run verify:gtm-ads`.
  - PostHog (`posthog-js`) and GrowthBook (`@growthbook/growthbook`, vanilla JS) load from `src/layouts/BaseLayout.astro` via `src/lib/analytics/`. Public keys: `PUBLIC_*` or existing Vercel `NEXT_PUBLIC_*` (vite `envPrefix`), with hardcoded fallbacks in `src/lib/analytics/keys.ts`. Homepage hero flag: `lp_hero_variant` (`control` | `pain_point`). Smoke: `npm run verify:product-analytics`.
  - `/api/lead` dry-runs under `astro dev` without `LEAD_WEBHOOK_URL`, or with `TRACKING_DRY_RUN=1`.

## Brand

MaaxGen — marketing, advertising, and AI agency; bundled services for local and e-commerce SMBs. Light-first theme. No Inter, no purple gradients.

## Cursor Cloud specific instructions

Single service: Astro 6 static marketing site (Node `>=22.12`, npm + `package-lock.json`). Commands: see `package.json` (`npm run dev` → `http://localhost:4321/`, `npm run build`). No ESLint/`astro check` package is declared — treat a clean `npm run build` as the type/content gate. Funnel scoring smoke: `node scripts/verify-funnel-scoring.mjs`. Google Ads / GTM smoke: `npm run verify:gtm-ads`. Product analytics smoke: `npm run verify:product-analytics`.

Optional env (`.env.example`): `PUBLIC_VSL_*` / `PUBLIC_GHL_*` only affect Growth System VSL video, calendar embed, and webhook submits; the site and Ad Account Grader run without them. Growth System `/growth-system/results` is client-rendered from session state after `/growth-system/qualify` — a cold load of results with no prior answers shows the empty CTA, not a grade. For a quick interactive smoke test, prefer `/ad-account-grader` (five questions → on-page letter grade).