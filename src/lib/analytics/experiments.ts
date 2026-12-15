/**
 * Vanilla GrowthBook client (no React). Failures time out to the control hero.
 * Timeout / error is a fallback, not an experiment exposure.
 */
import { GrowthBook } from "@growthbook/growthbook";
import { getAttribution } from "../tracking/attribution";
import { GROWTHBOOK_API_HOST, GROWTHBOOK_CLIENT_KEY } from "./keys";
import {
  HERO_CONTROL,
  HERO_FLAG_KEY,
  HERO_RESOLVE_TIMEOUT_MS,
  HERO_SOURCE_FALLBACK,
  HERO_SOURCE_GROWTHBOOK,
  type HeroVariant,
  type HeroVariantSource,
  isGrowthBookAssignment,
  normalizeHeroVariant,
} from "./hero";
import { PRODUCT_EVENTS } from "./product-events";
import { captureProductEvent, registerHeroVariant, shouldCaptureProductAnalytics } from "./posthog";
import { setHeroVariant } from "./variant-store";

const FALLBACK_ASSIGNMENT: HeroAssignment = {
  variant: HERO_CONTROL,
  source: HERO_SOURCE_FALLBACK,
};

export type HeroExposure = {
  experimentKey: string;
  variationId: string;
};

export type HeroAssignment = {
  variant: HeroVariant;
  source: HeroVariantSource;
  /** Set only when GrowthBook enrolled the visitor in a real experiment. */
  exposure?: HeroExposure;
};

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

export function trackExperiment(experimentKey: string, variationId: string): void {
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

/** Persist the variant, register PostHog super properties, and fire exposure only for real assignments. */
export function commitHeroAssignment(assignment: HeroAssignment): HeroVariant {
  const variant = setHeroVariant(assignment.variant, assignment.source);
  registerHeroVariant(variant, assignment.source);
  if (assignment.source === HERO_SOURCE_GROWTHBOOK && assignment.exposure) {
    trackExperiment(assignment.exposure.experimentKey, assignment.exposure.variationId);
  }
  return variant;
}

export async function resolveHeroVariant(): Promise<HeroAssignment> {
  if (!shouldCaptureProductAnalytics()) {
    return FALLBACK_ASSIGNMENT;
  }

  if (!GROWTHBOOK_CLIENT_KEY) {
    return FALLBACK_ASSIGNMENT;
  }

  try {
    let exposure: HeroExposure | undefined;
    const gb = new GrowthBook({
      apiHost: GROWTHBOOK_API_HOST,
      clientKey: GROWTHBOOK_CLIENT_KEY,
      attributes: targetingAttributes(),
      trackingCallback: (experiment, result) => {
        try {
          exposure = {
            experimentKey: experiment.key,
            variationId: String(result.key ?? result.variationId ?? ""),
          };
        } catch {
          /* tracking never breaks assignment */
        }
      },
    });

    const init = await gb.init({ timeout: HERO_RESOLVE_TIMEOUT_MS });
    if (!isGrowthBookAssignment(init)) {
      return FALLBACK_ASSIGNMENT;
    }

    const raw = gb.getFeatureValue(HERO_FLAG_KEY, HERO_CONTROL);
    const variant = normalizeHeroVariant(raw);
    return {
      variant,
      source: HERO_SOURCE_GROWTHBOOK,
      exposure: exposure?.experimentKey ? exposure : undefined,
    };
  } catch {
    return FALLBACK_ASSIGNMENT;
  }
}
