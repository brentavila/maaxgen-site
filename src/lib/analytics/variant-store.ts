import { ATTRIBUTION_MAX_AGE_DAYS } from "../tracking/contract";
import { readCookie, writeCookie } from "../tracking/cookies";
import {
  HERO_COOKIE,
  HERO_STORAGE_KEY,
  type HeroVariant,
  isHeroVariant,
} from "./hero";

let cached: HeroVariant | "" = "";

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

function writeStored(variant: HeroVariant): void {
  writeCookie(HERO_COOKIE, variant, ATTRIBUTION_MAX_AGE_DAYS);
  try {
    localStorage.setItem(HERO_STORAGE_KEY, variant);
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

export function setHeroVariant(variant: HeroVariant): HeroVariant {
  cached = variant;
  writeStored(variant);
  return variant;
}
