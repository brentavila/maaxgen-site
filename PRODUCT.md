# MaaxGen

## Product Purpose

Marketing site for MaaxGen, a marketing, advertising, and AI agency. Services are sold as a bundled, all-in-one solution for local businesses and e-commerce businesses. The site promotes services and drives inquiries.

## Users

- Local business owners evaluating a single agency partner for growth
- E-commerce operators who need ads, creative, and AI-enabled marketing workflows
- Visitors comparing packages before booking a call or submitting a contact form
- Prospects who need proof of outcomes before trusting a bundled agency offer

## Register

brand

## Tone

Professional, modern, and growth-oriented. Confident without hype. Plain language for SMB owners. Avoid jargon unless it helps clarify the bundle value.

## Strategic Principles

- Lead with the bundle and all-in-one positioning (one partner, not three vendors)
- Speak to both local and e-commerce audiences without splitting the brand
- Every page should support a path to the ad account grader, services, case studies, or contact
- Keep MaaxGen fees off the public site; explain engagement depth and confirm scope after diagnosis
- Trust and clarity over flashy effects
- Case studies show real outcomes and scope (marketing + ads + AI), not vanity metrics
- The shortlist is a lead path; service copy must not contain fees, invented numbers, guarantees, or client names
- Offer: month to month with no three-month contract; 15-day risk-free trial (first month paid at kickoff, full refund if cancelled by day 15). Never mention a setup fee
- Promotion copy states only the owner's confirmed terms. Never invent prices, refund mechanics, eligibility rules, or scarcity; say specifics are confirmed on the call
- Founder photos are used sparingly (five placements across home, about, contact; currently empty and appear automatically when the named files are added to `src/assets/founder/`) to humanize the business, not on every page

## Site map (v1)

| Route | Purpose |
|-------|---------|
| `/` | Home — value prop, bundle positioning, primary CTA; Service Studio hero with interested-services shortlist |
| `/services` | Bundled capabilities (marketing, advertising, AI) |
| `/case-studies` | Proof — index of client stories |
| `/case-studies/[slug]` | Individual case study detail |
| `/pricing` | Engagement levels and scope comparison (legacy URL; no public fees) |
| `/black-friday` | Black Friday and Cyber Monday offer page with claim form; shows an ended state outside the promotion window |
| `/ad-account-grader` | Free diagnostic, immediate result, optional review request |
| `/contact` | Lead capture |
| `/blog` | Articles (SEO, authority) |
| `/about` | Agency story, trust |
| `/privacy`, `/terms` | Legal |

**Main nav:** Home → Services → Case studies → Ad grader → Blog → Contact

## Case studies (v1)

**Goal:** Build trust for SMB owners comparing agencies. Show bundled work, not siloed “design-only” or “ads-only” wins.

**Index page (`/case-studies`):**

- Hero: why outcomes matter for local and e-commerce brands
- Listing: asymmetric rows (not identical icon cards). Each entry: client type, one-line outcome, services tags, link to detail
- CTA to contact or services

**Detail page (`/case-studies/[slug]`):**

- Client context (industry, starting situation)
- Challenge
- What MaaxGen delivered (map to marketing / advertising / AI pillars)
- Results (qualitative OK for v1; use real-sounding placeholders until client approval)
- Optional pull quote
- CTA: Book a call

**Content:** Astro content collection `src/content/case-studies/`. v1 includes 2 sample entries (one local, one e-commerce) as placeholders — replace with approved client stories before launch.

**Layout rules:** Reuse `global.css` patterns from `/services` (`eyebrow`, `split-block`, `pull-quote`, `pillar` metaphors). No hero big-number stat blocks. No identical 3-column card grid of case studies.

## Anti-references

Generic AI-agency aesthetic: purple gradients on white, Inter as the default font, identical icon-plus-heading feature card grids, hero big-number stat blocks, glassmorphism cards, gradient text. Anything that reads as a template rather than MaaxGen.

The Service Studio cards are an intentional exception to the "identical icon-plus-heading card grid" rule because each card carries a unique illustration. They must stay solid (no glass effects) and blue-accented.

## CTAs

- Primary: Grade my ads, Book a call
- Secondary: View services, Compare engagements, View case studies, Get my plan (shortlist)
