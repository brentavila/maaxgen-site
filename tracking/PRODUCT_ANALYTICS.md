# PostHog + GrowthBook on maaxgen.com

Product analytics (PostHog) and A/B tests (GrowthBook) sit next to the existing GTM / GA4 / Meta path. They do not replace `track()` or `submitLead()`. A PostHog or GrowthBook failure must never break a page or a lead.

Setup for ads conversions is still [SETUP.md](./SETUP.md).

## What loads

`src/layouts/BaseLayout.astro` calls `initTracking()` then `initProductAnalytics()` on every page.

| Tool | Package | When |
|---|---|---|
| PostHog | `posthog-js` | Every page. Pageviews, autocapture, session replay (all inputs masked). |
| GrowthBook | `@growthbook/growthbook` (vanilla JS, not React) | Homepage only, when `[data-hero-experiment]` is present. |

Neither SDK is loaded from a third-party snippet in the HTML. They ship in the Astro client bundle. Network calls still go to `us.i.posthog.com` and `cdn.growthbook.io`.

## Keys (env vs hardcoded)

Astro only inlines env vars whose names match `vite.envPrefix`. This project sets:

```
PUBLIC_
NEXT_PUBLIC_
```

Vercel already has the Next-style names. The client reads **PUBLIC_ first**, then **NEXT_PUBLIC_**, then the hardcoded defaults in `src/lib/analytics/keys.ts`.

| Purpose | `PUBLIC_` | Existing Vercel `NEXT_PUBLIC_` | Default |
|---|---|---|---|
| PostHog project key | `PUBLIC_POSTHOG_KEY` | `NEXT_PUBLIC_POSTHOG_KEY` | `phc_pDKTCJQfbFW86frrMGez9p5ZAq6vhqiRqM6YWSCe9hX5` |
| PostHog host | `PUBLIC_POSTHOG_HOST` | `NEXT_PUBLIC_POSTHOG_HOST` | `https://us.i.posthog.com` |
| GrowthBook client key | `PUBLIC_GROWTHBOOK_CLIENT_KEY` | `NEXT_PUBLIC_GROWTHBOOK_CLIENT_KEY` | `sdk-1JFGW9CECFZoMSM` |
| GrowthBook API host | `PUBLIC_GROWTHBOOK_API_HOST` | `NEXT_PUBLIC_GROWTHBOOK_API_HOST` | `https://cdn.growthbook.io` |

These are publishable browser keys. It is fine that the defaults are in git. Do not put a personal access token or secret key in any of these variables.

`astro.config.mjs` is the one place that exposes `NEXT_PUBLIC_`. Do not add that prefix to server-only secrets.

## Consent

Google Consent Mode v2 (in `ConsentManager.astro`) still owns GTM, GA4, Google Ads, and the Meta Pixel. This change does not gate those tags.

PostHog follows the same **EEA / UK / CH denied** rule:

1. If `window.MaaxConsent.get()` exists, its `analytics` flag wins.
2. Otherwise timezone (and language region) is treated as a stand-in for Consent Mode's region list (`src/lib/analytics/consent-region.ts`).
3. When analytics is denied, PostHog inits **opted out** (`opt_out_capturing_by_default`). No capture, no replay. The homepage hero stays on **control** so untracked visitors are not enrolled.

The SDK still loads. Do not wrap the PostHog bundle behind the cookie notice.

## Identity and properties

On first page view the site mints `lead_id` (see [SETUP.md](./SETUP.md)). PostHog then:

- `posthog.identify(lead_id)`
- `posthog.register(...)` super properties: `lead_id`, click ids (`gclid`, `gbraid`, `wbraid`, `fbclid`, …), UTMs including `utm_content` (Google ad id)
- Once the homepage hero resolves, `posthog.register({ hero_variant, hero_variant_source })` so later events (including `form_started` / `lead_submitted` on `/contact`) carry the assignment. `hero_variant_source` is `growthbook` or `fallback`.

Session replay sets `maskAllInputs: true`.

## Events

GTM events are unchanged (`form_start`, `generate_lead`, …). PostHog gets two extra lead events:

| PostHog event | When | Properties |
|---|---|---|
| `form_started` | First interaction with `form[data-lead-form]`, or Growth System `qualification_started` | `lead_id`, `form_id` / `form_name`, `hero_variant` |
| `lead_submitted` | `/api/lead` returns `ok` (including CRM-only / not-qualified submits) | same, plus `qualified` and `conversion` (`true` when ads conversions fire; `false` for CRM-only) |

Experiment exposure:

- GrowthBook `trackingCallback` records enrollment. `$experiment_started` and `experiment_viewed` fire **only** when that callback ran and the assignment was committed — a real experiment, not a timeout.
- If GrowthBook times out, errors, or the 700 ms UI watchdog shows control, **do not** send those events. Tag the copy with `hero_variant_source=fallback` instead (PostHog super property + event property).
- A successful flag eval with no experiment (default / force rule) also skips exposure events; `hero_variant_source=growthbook` still lands so later events know which copy was shown.
- Properties on exposure events: `experiment` / `experiment_key`, `variant` / `variation_id`, `$feature_flag`, `$feature_flag_response` (on `$experiment_started`); `experiment_id` / `experiment_key` and `variation_id` (on `experiment_viewed`).

No emails, names, or phone numbers are sent on these events.

## Lead payload (which variant converted)

`submitLead()` adds `heroVariant` to the JSON posted to `/api/lead` (top-level and `fields.heroVariant`). The server:

- puts it on the CRM payload as **`hero_variant`** (always present; empty string when unknown) — map this in GHL
- leaves it out of `ops.lead` columns (that RPC has no such field)
- adds `hero_variant` to BigQuery `analytics.touchpoint.metadata` (JSON string) on first-touch and form-submit rows when it is set

`lead_id` was already on every lead. This does not change the Supabase RPC body shape.

## Homepage hero experiment

Feature flag key: **`lp_hero_variant`** (string). Values:

| Value | Copy |
|---|---|
| `control` (default) | Current story hero. Unchanged. |
| `pain_point` | Headline “Ad Spend Not Converting?”; subhead about connecting ads, CRM, and AI so you can see what drives leads. Same CTA: “Get Custom Plan & Pricing” → plan dialog. |

No free diagnostic, free trial, or guarantees in the test copy.

**Flash:** `html.js .story-hero[data-hero-pending]` is `visibility: hidden` (space reserved). GrowthBook has a 400 ms timeout; an inline timer and a CSS animation both unhide control at 700 ms if assignment never returns. Without JS, control is visible and `pain_point` stays `hidden`.

Assignment is sticky on `lead_id` (GrowthBook hash) and stored in `mx_hero` / `localStorage` (`maaxgen-hero-variant`) so a later `/contact` submit still carries the variant.

Targeting attributes sent to GrowthBook: `id` (lead_id), `utm_source`, `utm_campaign`, `utm_content`, `deviceType` (`mobile` \| `desktop`), `url`.

## Dashboard setup (do this once)

The site evaluates the flag even when GrowthBook has not created it yet — everyone then gets `control`, which is safe.

### GrowthBook (https://app.growthbook.io)

1. **Features → Create** → key `lp_hero_variant`, type **String**, default `"control"`.
2. Variations / allowed values: `control`, `pain_point`.
3. Attach an experiment-ref rule (50/50 is fine) on the production environment, attribute **id**.
4. Enable the flag in production when you are ready to enroll traffic. Until then, leave it disabled so the site stays on control.
5. Metrics: create PostHog-sourced metrics for `lead_submitted` (goal) and `form_started` (optional funnel). Point GrowthBook at the PostHog data source.

### PostHog (https://us.posthog.com)

1. Confirm the project token matches `NEXT_PUBLIC_POSTHOG_KEY`.
2. **Activity** should show `$pageview`, then `form_started` / `lead_submitted` after a Preview dry-run submit (stub `fetch` if you are on production).
3. Register event properties if you want them as columns: `lead_id`, `form_id`, `form_name`, `hero_variant`, `utm_content`.
4. Session replay: project settings should allow recordings; the SDK already masks every input.
5. Optional but recommended: a reverse proxy for `us.i.posthog.com` so ad blockers drop fewer events (`instrument-reverse-proxy` in PostHog docs).
6. Filter localhost / `*.vercel.app` if you do not want Preview traffic in production insights.

## Adding a future experiment

1. Create the flag in GrowthBook (string or boolean). Keep the default equal to current production behavior.
2. Add a small module next to `src/lib/analytics/hero.ts` (flag key, allowed values, timeout).
3. Render **both** variants in the HTML (or a no-JS default plus a hidden alternative). Hide the section with `data-*-pending` until `getFeatureValue` returns, with a short timeout fallback to the default.
4. Call `getFeatureValue` only after `initProductAnalytics()` has identified the visitor, and pass the same attributes (`id` = `lead_id`, UTMs, device, url).
5. Reuse the existing `trackingCallback` in `src/lib/analytics/experiments.ts` (or the same PostHog event names) so exposure is one pipeline.
6. If the experiment should land on a lead, send the assignment through `submitLead` the same way `heroVariant` does — a CRM key and/or `metadata`, never a new `ops.lead` column unless the warehouse schema already has it.
7. Keep claims inside what the site already says. Do not invent trials, diagnostics, or guarantees for a variant.

Code that must stay true:

- No React GrowthBook bindings.
- No `fbq` / `gtag` / `dataLayer.push` outside `src/lib/tracking`.
- Never submit a plan or contact form to the live webhook while testing; stub `window.fetch`.
