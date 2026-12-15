/**
 * Client-side stand-in for Google Consent Mode's EEA/UK/CH region defaults.
 * Google itself resolves country server-side; we approximate with timezone
 * (and language as a fallback) so PostHog can opt out without waiting on gtag.
 *
 * This does not change GTM, GA4, or Meta — those already follow Consent Mode.
 */
export const RESTRICTED_TIMEZONE_EXACT = [
  "Atlantic/Reykjavik",
  "Atlantic/Faroe",
  "Atlantic/Canary",
  "Atlantic/Madeira",
  "Atlantic/Azores",
  "Arctic/Longyearbyen",
  "Asia/Nicosia",
  "Asia/Famagusta",
] as const;

/** ISO 3166-1 alpha-2 suffixes matching ConsentManager.astro Consent Mode regions. */
export const RESTRICTED_REGION_SUFFIXES = [
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE",
  "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
  "IS", "LI", "NO", "GB", "CH",
] as const;

const EXACT = new Set<string>(RESTRICTED_TIMEZONE_EXACT);
const SUFFIX = new Set(RESTRICTED_REGION_SUFFIXES);

export function isRestrictedTimeZone(timeZone: string): boolean {
  const tz = (timeZone || "").trim();
  if (!tz) return false;
  if (tz.startsWith("Europe/")) return true;
  return EXACT.has(tz);
}

export function isRestrictedLanguageTag(language: string): boolean {
  const tag = (language || "").trim();
  if (!tag) return false;
  const region = tag.match(/[-_]([A-Za-z]{2})$/)?.[1]?.toUpperCase();
  return Boolean(region && SUFFIX.has(region as (typeof RESTRICTED_REGION_SUFFIXES)[number]));
}

export function isRestrictedAnalyticsRegion(opts?: {
  timeZone?: string;
  languages?: readonly string[];
}): boolean {
  const tz =
    opts?.timeZone ??
    (typeof Intl !== "undefined"
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : "");
  if (isRestrictedTimeZone(tz || "")) return true;

  const languages =
    opts?.languages ??
    (typeof navigator !== "undefined"
      ? navigator.languages?.length
        ? navigator.languages
        : navigator.language
          ? [navigator.language]
          : []
      : []);
  return languages.some((lang) => isRestrictedLanguageTag(lang));
}
