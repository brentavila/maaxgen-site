import { initPosthog } from "./posthog";
import { applyHeroVariant, revealHeroControl } from "./apply-hero";
import { resolveHeroVariant } from "./experiments";
import { HERO_FALLBACK_MS } from "./hero";

let productInitStarted = false;

/**
 * PostHog on every page; GrowthBook only when the homepage hero is present.
 * Safe to call more than once. Never throws.
 */
export async function initProductAnalytics(): Promise<void> {
  if (productInitStarted) return;
  productInitStarted = true;

  try {
    initPosthog();
  } catch {
    /* page still works */
  }

  const hero = document.querySelector<HTMLElement>("[data-hero-experiment]");
  if (!hero) return;

  let settled = false;
  const finish = (variant: string) => {
    if (settled) return;
    settled = true;
    try {
      applyHeroVariant(variant);
    } catch {
      revealHeroControl();
    }
  };

  const watchdog = window.setTimeout(() => finish("control"), HERO_FALLBACK_MS);

  try {
    const variant = await resolveHeroVariant();
    window.clearTimeout(watchdog);
    finish(variant);
  } catch {
    window.clearTimeout(watchdog);
    finish("control");
  }
}
