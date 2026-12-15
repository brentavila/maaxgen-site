/**
 * Homepage hero experiment (`lp_hero_variant`).
 * Control is the current story hero. `pain_point` is the Google Ads angle.
 * Assignment is stored so later form submits (contact, plan dialog) still know
 * which variant converted.
 */
export const HERO_FLAG_KEY = "lp_hero_variant";
export const HERO_CONTROL = "control";
export const HERO_PAIN_POINT = "pain_point";
export const HERO_VARIANTS = [HERO_CONTROL, HERO_PAIN_POINT] as const;
export type HeroVariant = (typeof HERO_VARIANTS)[number];

export const HERO_STORAGE_KEY = "maaxgen-hero-variant";
export const HERO_COOKIE = "mx_hero";
/** GrowthBook fetch budget. After this, the page shows control. */
export const HERO_RESOLVE_TIMEOUT_MS = 400;
/**
 * CSS + inline failsafe. Slightly longer than the GB timeout so a late
 * assignment can still win; if JS dies, the hero unhides anyway.
 */
export const HERO_FALLBACK_MS = 700;

export function isHeroVariant(value: unknown): value is HeroVariant {
  return value === HERO_CONTROL || value === HERO_PAIN_POINT;
}

export function normalizeHeroVariant(value: unknown): HeroVariant {
  return isHeroVariant(value) ? value : HERO_CONTROL;
}
