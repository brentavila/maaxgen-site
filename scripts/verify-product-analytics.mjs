/**
 * PostHog + GrowthBook wiring: keys, consent regions, hero flag, source contract.
 * Run: npm run verify:product-analytics
 */
import * as esbuild from "esbuild";
import { readFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = await mkdtemp(join(tmpdir(), "maaxgen-product-analytics-"));
const outfile = join(dir, "analytics.mjs");

await esbuild.build({
  stdin: {
    contents: `
export {
  DEFAULT_POSTHOG_KEY,
  DEFAULT_POSTHOG_HOST,
  DEFAULT_GROWTHBOOK_CLIENT_KEY,
  DEFAULT_GROWTHBOOK_API_HOST,
  POSTHOG_KEY,
  POSTHOG_HOST,
  GROWTHBOOK_CLIENT_KEY,
  GROWTHBOOK_API_HOST,
} from "./src/lib/analytics/keys.ts";
export {
  isRestrictedTimeZone,
  isRestrictedLanguageTag,
  isRestrictedAnalyticsRegion,
} from "./src/lib/analytics/consent-region.ts";
export {
  HERO_FLAG_KEY,
  HERO_CONTROL,
  HERO_PAIN_POINT,
  HERO_RESOLVE_TIMEOUT_MS,
  HERO_FALLBACK_MS,
  HERO_SOURCE_GROWTHBOOK,
  HERO_SOURCE_FALLBACK,
  isHeroVariant,
  normalizeHeroVariant,
  isGrowthBookAssignment,
} from "./src/lib/analytics/hero.ts";
export { PRODUCT_EVENTS } from "./src/lib/analytics/product-events.ts";
`,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  platform: "node",
  format: "esm",
  outfile,
  logLevel: "silent",
});

const {
  DEFAULT_POSTHOG_KEY,
  DEFAULT_POSTHOG_HOST,
  DEFAULT_GROWTHBOOK_CLIENT_KEY,
  DEFAULT_GROWTHBOOK_API_HOST,
  POSTHOG_KEY,
  POSTHOG_HOST,
  GROWTHBOOK_CLIENT_KEY,
  GROWTHBOOK_API_HOST,
  isRestrictedTimeZone,
  isRestrictedLanguageTag,
  isRestrictedAnalyticsRegion,
  HERO_FLAG_KEY,
  HERO_CONTROL,
  HERO_PAIN_POINT,
  HERO_RESOLVE_TIMEOUT_MS,
  HERO_FALLBACK_MS,
  HERO_SOURCE_GROWTHBOOK,
  HERO_SOURCE_FALLBACK,
  isHeroVariant,
  normalizeHeroVariant,
  isGrowthBookAssignment,
  PRODUCT_EVENTS,
} = await import(pathToFileURL(outfile).href);

let failed = 0;
function ok(cond, msg) {
  if (cond) {
    console.log(`ok  ${msg}`);
    return;
  }
  failed += 1;
  console.error(`FAIL ${msg}`);
}

ok(POSTHOG_KEY === DEFAULT_POSTHOG_KEY, "PostHog key falls back to the public default");
ok(POSTHOG_HOST === DEFAULT_POSTHOG_HOST, "PostHog host falls back to us.i.posthog.com");
ok(GROWTHBOOK_CLIENT_KEY === DEFAULT_GROWTHBOOK_CLIENT_KEY, "GrowthBook client key falls back to the public default");
ok(GROWTHBOOK_API_HOST === DEFAULT_GROWTHBOOK_API_HOST, "GrowthBook API host falls back to cdn.growthbook.io");
ok(DEFAULT_POSTHOG_KEY.startsWith("phc_"), "default PostHog key looks like a project token");
ok(DEFAULT_GROWTHBOOK_CLIENT_KEY.startsWith("sdk-"), "default GrowthBook key looks like a client key");

ok(isRestrictedTimeZone("Europe/Paris") === true, "Europe/Paris is a restricted timezone");
ok(isRestrictedTimeZone("America/Denver") === false, "America/Denver is not restricted");
ok(isRestrictedTimeZone("Asia/Nicosia") === true, "Cyprus (Asia/Nicosia) is restricted");
ok(isRestrictedTimeZone("Atlantic/Reykjavik") === true, "Iceland is restricted");
ok(isRestrictedLanguageTag("de-DE") === true, "de-DE language tag is restricted");
ok(isRestrictedLanguageTag("en-US") === false, "en-US language tag is not restricted");
ok(
  isRestrictedAnalyticsRegion({ timeZone: "America/Denver", languages: ["en-US"] }) === false,
  "US timezone + language is not restricted"
);
ok(
  isRestrictedAnalyticsRegion({ timeZone: "America/Denver", languages: ["fr-FR"] }) === true,
  "EEA language still restricts when timezone is US"
);

ok(HERO_FLAG_KEY === "lp_hero_variant", "hero flag key is lp_hero_variant");
ok(isHeroVariant(HERO_CONTROL) && isHeroVariant(HERO_PAIN_POINT), "control and pain_point are valid variants");
ok(!isHeroVariant("free_trial") && !isHeroVariant(""), "unknown variants are rejected");
ok(normalizeHeroVariant("pain_point") === "pain_point", "normalize keeps pain_point");
ok(normalizeHeroVariant("nope") === HERO_CONTROL, "unknown variant falls back to control");
ok(HERO_RESOLVE_TIMEOUT_MS < HERO_FALLBACK_MS, "GB timeout is shorter than the unhide fallback");
ok(isGrowthBookAssignment({ success: true, source: "network" }) === true, "successful GB network init is an assignment");
ok(isGrowthBookAssignment({ success: true, source: "cache" }) === true, "successful GB cache init is an assignment");
ok(isGrowthBookAssignment({ success: false, source: "timeout" }) === false, "GB timeout is not an assignment");
ok(isGrowthBookAssignment({ success: false, source: "error" }) === false, "GB error is not an assignment");
ok(isGrowthBookAssignment({ success: true, source: "timeout" }) === false, "timeout source is never treated as an assignment");
ok(HERO_SOURCE_FALLBACK === "fallback" && HERO_SOURCE_GROWTHBOOK === "growthbook", "hero_variant_source values");
ok(PRODUCT_EVENTS.form_started === "form_started", "form_started event name");
ok(PRODUCT_EVENTS.lead_submitted === "lead_submitted", "lead_submitted event name");
ok(PRODUCT_EVENTS.experiment_started === "$experiment_started", "$experiment_started event name");
ok(PRODUCT_EVENTS.experiment_viewed === "experiment_viewed", "experiment_viewed event name");

const astroCfg = readFileSync(join(root, "astro.config.mjs"), "utf8");
ok(astroCfg.includes('envPrefix: ["PUBLIC_", "NEXT_PUBLIC_"]'), "vite envPrefix includes NEXT_PUBLIC_");

const keysSrc = readFileSync(join(root, "src/lib/analytics/keys.ts"), "utf8");
ok(keysSrc.includes("import.meta.env.NEXT_PUBLIC_POSTHOG_KEY"), "PostHog key reads NEXT_PUBLIC_ statically");
ok(keysSrc.includes("import.meta.env.NEXT_PUBLIC_GROWTHBOOK_CLIENT_KEY"), "GrowthBook key reads NEXT_PUBLIC_ statically");
ok(!/import\.meta\.env\s*\[/.test(keysSrc), "keys.ts does not use dynamic import.meta.env access");

const posthogSrc = readFileSync(join(root, "src/lib/analytics/posthog.ts"), "utf8");
ok(posthogSrc.includes("maskAllInputs: true"), "session replay masks all inputs");
ok(posthogSrc.includes("opt_out_capturing_by_default"), "PostHog opts out when analytics consent is denied");
ok(posthogSrc.includes("ph.identify(leadId)"), "PostHog identifies with lead_id");
const contractSrc = readFileSync(join(root, "src/lib/tracking/contract.ts"), "utf8");
ok(contractSrc.includes('"utm_content"'), "UTM_KEYS still includes utm_content");
ok(contractSrc.includes('"gclid"') && contractSrc.includes('"gbraid"') && contractSrc.includes('"wbraid"') && contractSrc.includes('"fbclid"'), "CLICK_ID_KEYS still includes Google and Meta click ids");
ok(posthogSrc.includes("UTM_KEYS") && posthogSrc.includes("CLICK_ID_KEYS"), "UTMs and click ids are registered from the tracking contract");
ok(posthogSrc.includes("ph.register(superProps)"), "campaign fields are PostHog super properties");
ok(posthogSrc.includes("hero_variant: variant") && posthogSrc.includes("hero_variant_source"), "registerHeroVariant sets hero_variant super properties");
ok(posthogSrc.includes("window.posthog") || posthogSrc.includes(".posthog = posthog"), "ESM init assigns window.posthog");
ok(posthogSrc.includes('defaults: "2026-08-30"'), "PostHog uses the current defaults snapshot");

const experimentsSrc = readFileSync(join(root, "src/lib/analytics/experiments.ts"), "utf8");
ok(experimentsSrc.includes('from "@growthbook/growthbook"'), "uses vanilla GrowthBook SDK");
ok(!experimentsSrc.includes("@growthbook/growthbook-react"), "does not use the React SDK");
ok(experimentsSrc.includes("utm_source") && experimentsSrc.includes("utm_campaign") && experimentsSrc.includes("utm_content"), "GB attributes include UTMs");
ok(experimentsSrc.includes("deviceType") && experimentsSrc.includes("url"), "GB attributes include deviceType and url");
ok(experimentsSrc.includes("trackingCallback"), "GrowthBook trackingCallback is set");
ok(experimentsSrc.includes("PRODUCT_EVENTS.experiment_started"), "trackingCallback sends $experiment_started");
ok(experimentsSrc.includes("PRODUCT_EVENTS.experiment_viewed"), "trackingCallback sends experiment_viewed");
ok(experimentsSrc.includes("isGrowthBookAssignment"), "GB init success is required before treating the flag as assigned");
ok(experimentsSrc.includes("HERO_SOURCE_FALLBACK") && experimentsSrc.includes("commitHeroAssignment"), "timeout/error commits fallback without requiring an exposure");
ok(
  /source === HERO_SOURCE_GROWTHBOOK && assignment\.exposure/.test(experimentsSrc),
  "experiment events fire only for a committed GrowthBook exposure"
);
ok(!experimentsSrc.includes("if (!tracked) trackExperiment"), "timeout defaultValue is not counted as exposure");

const leadSrc = readFileSync(join(root, "src/lib/tracking/lead.ts"), "utf8");
ok(leadSrc.includes("heroVariant"), "submitLead sends heroVariant");
ok(leadSrc.includes("PRODUCT_EVENTS.lead_submitted"), "submitLead captures lead_submitted on success");
ok(leadSrc.includes("qualified") && leadSrc.includes("conversion: qualified"), "lead_submitted includes qualified and conversion");
ok(leadSrc.includes("eventCallback"), "submitLead still waits on GTM eventCallback");

const autoSrc = readFileSync(join(root, "src/lib/tracking/auto.ts"), "utf8");
ok(autoSrc.includes('track("form_start"'), "form_start still fires for GTM");
ok(autoSrc.includes("PRODUCT_EVENTS.form_started"), "form_started also fires for PostHog");

const layoutSrc = readFileSync(join(root, "src/layouts/BaseLayout.astro"), "utf8");
const initSrc = readFileSync(join(root, "src/lib/analytics/init.ts"), "utf8");
ok(initSrc.includes("HERO_SOURCE_FALLBACK"), "UI watchdog commits a fallback assignment");
ok(initSrc.includes("commitHeroAssignment"), "init registers the hero variant after it resolves");

ok(layoutSrc.includes("initProductAnalytics"), "BaseLayout inits product analytics");
ok(layoutSrc.includes("initTracking"), "BaseLayout still inits conversion tracking");
ok(layoutSrc.includes("ConsentManager"), "ConsentManager is still in the layout");

const homeSrc = readFileSync(join(root, "src/pages/index.astro"), "utf8");
ok(homeSrc.includes('data-hero-copy="control"'), "homepage still has the control hero");
ok(homeSrc.includes('data-hero-copy="pain_point"'), "homepage has the pain_point hero");
ok(homeSrc.includes("Ad Spend Not Converting?"), "pain_point headline matches the ads angle");
ok(/data-plan-open/.test(homeSrc), "hero CTA still opens the plan dialog");
ok(!/free trial/i.test(homeSrc), "homepage does not say free trial");
ok(!/free diagnostic/i.test(homeSrc.split("pain_point")[1] ?? ""), "pain_point copy does not promise a free diagnostic");

const homeCss = readFileSync(join(root, "src/styles/home.css"), "utf8");
ok(homeCss.includes("[data-hero-pending]"), "CSS hides the pending hero");
ok(homeCss.includes("visibility: hidden"), "pending hero uses visibility so space is reserved");

const consentSrc = readFileSync(join(root, "src/components/analytics/ConsentManager.astro"), "utf8");
ok(consentSrc.includes('gtag("consent", "default"'), "Consent Mode defaults are unchanged");
ok(consentSrc.includes("1528990838912009") || consentSrc.includes("META_PIXEL_ID"), "Meta Pixel is still initialized in ConsentManager");

const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
ok(pkg.dependencies["posthog-js"], "posthog-js is a dependency");
ok(pkg.dependencies["@growthbook/growthbook"], "@growthbook/growthbook is a dependency");
ok(!pkg.dependencies["@growthbook/growthbook-react"], "React GrowthBook SDK is not a dependency");
ok(!pkg.dependencies.next && !pkg.dependencies.react, "site is still Astro, not Next/React");

if (failed) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nproduct analytics checks passed");
process.exit(0);
