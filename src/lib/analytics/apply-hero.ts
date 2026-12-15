import { HERO_CONTROL, type HeroVariant, normalizeHeroVariant } from "./hero";

const TITLE_ID = "story-hero-title";

/** Swap the two pre-rendered hero copy blocks and unhide the section. */
export function applyHeroVariant(variant: HeroVariant | string): void {
  const hero = document.querySelector<HTMLElement>("[data-hero-experiment]");
  if (!hero) return;

  const chosen = normalizeHeroVariant(variant);
  const copies = hero.querySelectorAll<HTMLElement>("[data-hero-copy]");
  copies.forEach((el) => {
    const match = el.dataset.heroCopy === chosen;
    el.hidden = !match;
    const heading = el.querySelector("h1");
    if (!heading) return;
    if (match) heading.id = TITLE_ID;
    else heading.removeAttribute("id");
  });

  hero.dataset.heroVariant = chosen;
  hero.removeAttribute("data-hero-pending");
}

export function revealHeroControl(): void {
  applyHeroVariant(HERO_CONTROL);
}
