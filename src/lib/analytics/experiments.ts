/**
 * Vanilla GrowthBook client (no React). Failures time out to the control hero.
 */
import { GrowthBook } from "@growthbook/growthbook";
import { getAttribution } from "../tracking/attribution";
import { GROWTHBOOK_API_HOST, GROWTHBOOK_CLIENT_KEY } from "./keys";
import {
  HERO_CONTROL,
  HERO_FLAG_KEY,
  HERO_RESOLVE_TIMEOUT_MS,
  type HeroVariant,
  normalizeHeroVariant,
} from "./hero";
import { PRODUCT_EVENTS } from "./product-events";
import { captureProductEvent, registerHeroVariant, shouldCaptureProductAnalytics } from "./posthog";
import { setHeroVariant } from "./variant-store";

function deviceType(): "mobile" | "desktop" {
  try {
    if (window.matchMedia("(max-width: 47.99rem)").matches) return "mobile";
  } catch {
    /* matchMedia missing */
  }
  return "desktop";
}

function targetingAttributes(): Record<string, string> {
  let leadId = "";
  let utm_source = "";
  let utm_campaign = "";
  let utm_content = "";
  try {
    const attr = getAttribution();
    leadId = attr.leadId;
    const params = { ...attr.first.params, ...attr.last.params };
    utm_source = params.utm_source || "";
    utm_campaign = params.utm_campaign || "";
    utm_content = params.utm_content || "";
  } catch {
    /* ignore */
  }
  return {
    id: leadId,
    utm_source,
    utm_campaign,
    utm_content,
    deviceType: deviceType(),
    url: typeof location !== "undefined" ? location.href : "",
  };
}

function trackExperiment(experimentKey: string, variationId: string): void {
  captureProductEvent(PRODUCT_EVENTS.experiment_started, {
    experiment: experimentKey,
    experiment_key: experimentKey,
    variant: variationId,
    variation_id: variationId,
    $feature_flag: experimentKey,
    $feature_flag_response: variationId,
  });
  captureProductEvent(PRODUCT_EVENTS.experiment_viewed, {
    experiment_id: experimentKey,
    experiment_key: experimentKey,
    variation_id: variationId,
    variant: variationId,
  });
}

export async function resolveHeroVariant(): Promise<HeroVariant> {
  if (!shouldCaptureProductAnalytics()) {
    return setHeroVariant(HERO_CONTROL);
  }

  if (!GROWTHBOOK_CLIENT_KEY) {
    return setHeroVariant(HERO_CONTROL);
  }

  try {
    let tracked = false;
    const gb = new GrowthBook({
      apiHost: GROWTHBOOK_API_HOST,
      clientKey: GROWTHBOOK_CLIENT_KEY,
      attributes: targetingAttributes(),
      trackingCallback: (experiment, result) => {
        try {
          tracked = true;
          trackExperiment(experiment.key, String(result.key ?? result.variationId ?? ""));
        } catch {
          /* tracking never breaks assignment */
        }
      },
    });

    await gb.init({ timeout: HERO_RESOLVE_TIMEOUT_MS });
    const raw = gb.getFeatureValue(HERO_FLAG_KEY, HERO_CONTROL);
    const variant = normalizeHeroVariant(raw);
    // Force / defaultValue skips trackingCallback. Still record which copy we showed.
    if (!tracked) trackExperiment(HERO_FLAG_KEY, variant);
    registerHeroVariant(variant);
    return setHeroVariant(variant);
  } catch {
    return setHeroVariant(HERO_CONTROL);
  }
}
