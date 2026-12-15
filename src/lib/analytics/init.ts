import { applyHeroVariant, revealHeroControl } from "./apply-hero";
import { commitHeroAssignment, resolveHeroVariant, type HeroAssignment } from "./experiments";
import { HERO_CONTROL, HERO_FALLBACK_MS, HERO_SOURCE_FALLBACK } from "./hero";
import { initPosthog } from "./posthog";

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
  const finish = (assignment: HeroAssignment) => {
    if (settled) return;
    settled = true;
    try {
      applyHeroVariant(assignment.variant);
    } catch {
      revealHeroControl();
    }
    try {
      commitHeroAssignment(assignment);
    } catch {
      /* analytics never breaks the page */
    }
  };

  const watchdog = window.setTimeout(() => {
    finish({ variant: HERO_CONTROL, source: HERO_SOURCE_FALLBACK });
  }, HERO_FALLBACK_MS);

  try {
    const assignment = await resolveHeroVariant();
    window.clearTimeout(watchdog);
    finish(assignment);
  } catch {
    window.clearTimeout(watchdog);
    finish({ variant: HERO_CONTROL, source: HERO_SOURCE_FALLBACK });
  }
}
