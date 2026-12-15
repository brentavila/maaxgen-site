/**
 * Browser PostHog client. Never import this from server code (posthog-js is
 * browser-only). Init is best-effort: a missing key or a thrown SDK error
 * must not break the page.
 */
import posthog from "posthog-js";
import { CLICK_ID_KEYS, UTM_KEYS } from "../tracking/contract";
import { getAttribution } from "../tracking/attribution";
import { getConsent } from "../tracking/consent";
import { isRestrictedAnalyticsRegion } from "./consent-region";
import { getHeroVariant, getHeroVariantSource } from "./variant-store";
import { POSTHOG_HOST, POSTHOG_KEY } from "./keys";

const INIT_FLAG = "__maaxPosthogInit";

export function shouldCaptureProductAnalytics(): boolean {
  try {
    const api = (window as unknown as {
      MaaxConsent?: { get?: () => { analytics?: boolean } | null | undefined };
    }).MaaxConsent;
    const state = api?.get?.();
    if (state && typeof state === "object" && "analytics" in state) {
      return Boolean(state.analytics);
    }
  } catch {
    /* fall through */
  }
  try {
    if (!getConsent().analytics) return false;
  } catch {
    /* getConsent defaults to granted */
  }
  try {
    return !isRestrictedAnalyticsRegion();
  } catch {
    return true;
  }
}

function campaignProperties(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    const attr = getAttribution();
    const params = { ...attr.first.params, ...attr.last.params };
    for (const key of [...UTM_KEYS, ...CLICK_ID_KEYS]) {
      const value = params[key];
      if (value) out[key] = value;
    }
    out.lead_id = attr.leadId;
  } catch {
    /* attribution is best effort */
  }
  const hero = getHeroVariant();
  if (hero) out.hero_variant = hero;
  const source = getHeroVariantSource();
  if (source) out.hero_variant_source = source;
  return out;
}

export function initPosthog(): void {
  const w = window as unknown as Record<string, unknown>;
  if (w[INIT_FLAG]) return;
  w[INIT_FLAG] = true;

  if (!POSTHOG_KEY) {
    if (import.meta.env.DEV) {
      console.error(
        "PUBLIC_POSTHOG_KEY / NEXT_PUBLIC_POSTHOG_KEY variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once PUBLIC_POSTHOG_KEY is configured"
      );
    }
    return;
  }

  const capture = shouldCaptureProductAnalytics();

  try {
    posthog.init(POSTHOG_KEY, {
      api_host: POSTHOG_HOST,
      ui_host: "https://us.posthog.com",
      defaults: "2026-08-30",
      capture_pageview: true,
      capture_pageleave: "if_capture_pageview",
      persistence: "localStorage+cookie",
      person_profiles: "identified_only",
      opt_out_capturing_by_default: !capture,
      session_recording: {
        maskAllInputs: true,
      },
      loaded: (ph) => {
        try {
          if (!shouldCaptureProductAnalytics()) {
            ph.opt_out_capturing();
            return;
          }
          identifyVisitor(ph);
        } catch {
          /* analytics never breaks the page */
        }
      },
    });
    // ESM import does not install the snippet's window.posthog; do it so
    // debugging, the toolbar, and capture hooks can find the client.
    (window as unknown as { posthog: typeof posthog }).posthog = posthog;
  } catch {
    /* SDK failed to load; the rest of the site still works */
  }
}

function identifyVisitor(ph: typeof posthog = posthog): void {
  const props = campaignProperties();
  const leadId = props.lead_id;
  if (leadId) {
    ph.identify(leadId);
  }
  const superProps: Record<string, string> = { ...props };
  ph.register(superProps);
}

export function captureProductEvent(
  event: string,
  properties: Record<string, string | number | boolean | undefined | null> = {}
): void {
  try {
    if (typeof posthog?.capture !== "function") return;
    if (typeof posthog.has_opted_out_capturing === "function" && posthog.has_opted_out_capturing()) {
      return;
    }
    const cleaned: Record<string, string | number | boolean> = {};
    for (const [key, value] of Object.entries(properties)) {
      if (value === undefined || value === null || value === "") continue;
      cleaned[key] = value;
    }
    const hero = getHeroVariant();
    if (hero && cleaned.hero_variant === undefined) cleaned.hero_variant = hero;
    const source = getHeroVariantSource();
    if (source && cleaned.hero_variant_source === undefined) cleaned.hero_variant_source = source;
    try {
      const leadId = getAttribution().leadId;
      if (leadId && cleaned.lead_id === undefined) cleaned.lead_id = leadId;
    } catch {
      /* ignore */
    }
    posthog.capture(event, cleaned);
  } catch {
    /* analytics never breaks the page */
  }
}

export function registerHeroVariant(variant: string, source?: string): void {
  try {
    if (typeof posthog?.register !== "function") return;
    const props: Record<string, string> = { hero_variant: variant };
    if (source) props.hero_variant_source = source;
    posthog.register(props);
  } catch {
    /* ignore */
  }
}

export { posthog };
