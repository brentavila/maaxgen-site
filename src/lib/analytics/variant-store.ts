import { ATTRIBUTION_MAX_AGE_DAYS } from "../tracking/contract";
import { readCookie, writeCookie } from "../tracking/cookies";
import {
  HERO_COOKIE,
  HERO_SOURCE_COOKIE,
  HERO_SOURCE_STORAGE_KEY,
  HERO_STORAGE_KEY,
  type HeroVariant,
  type HeroVariantSource,
  isHeroVariant,
  isHeroVariantSource,
} from "./hero";

let cached: HeroVariant | "" = "";
let cachedSource: HeroVariantSource | "" = "";

function readStored(): HeroVariant | "" {
  try {
    const fromStorage = localStorage.getItem(HERO_STORAGE_KEY);
    if (isHeroVariant(fromStorage)) return fromStorage;
  } catch {
    /* storage blocked */
  }
  const fromCookie = readCookie(HERO_COOKIE);
  return isHeroVariant(fromCookie) ? fromCookie : "";
}

function readStoredSource(): HeroVariantSource | "" {
  try {
    const fromStorage = localStorage.getItem(HERO_SOURCE_STORAGE_KEY);
    if (isHeroVariantSource(fromStorage)) return fromStorage;
  } catch {
    /* storage blocked */
  }
  const fromCookie = readCookie(HERO_SOURCE_COOKIE);
  return isHeroVariantSource(fromCookie) ? fromCookie : "";
}

function writeStored(variant: HeroVariant, source?: HeroVariantSource): void {
  writeCookie(HERO_COOKIE, variant, ATTRIBUTION_MAX_AGE_DAYS);
  try {
    localStorage.setItem(HERO_STORAGE_KEY, variant);
  } catch {
    /* storage blocked */
  }
  if (!source) return;
  writeCookie(HERO_SOURCE_COOKIE, source, ATTRIBUTION_MAX_AGE_DAYS);
  try {
    localStorage.setItem(HERO_SOURCE_STORAGE_KEY, source);
  } catch {
    /* storage blocked */
  }
}

/** Last assigned homepage hero variant, or "" if this visitor has not seen the experiment. */
export function getHeroVariant(): HeroVariant | "" {
  if (cached) return cached;
  const stored = readStored();
  cached = stored;
  return stored;
}

export function getHeroVariantSource(): HeroVariantSource | "" {
  if (cachedSource) return cachedSource;
  const stored = readStoredSource();
  cachedSource = stored;
  return stored;
}

export function setHeroVariant(variant: HeroVariant, source?: HeroVariantSource): HeroVariant {
  cached = variant;
  if (source) cachedSource = source;
  writeStored(variant, source);
  return variant;
}
