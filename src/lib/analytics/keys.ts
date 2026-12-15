/**
 * Public browser SDK keys for PostHog and GrowthBook.
 *
 * Astro only inlines env vars whose names start with a configured prefix
 * (`PUBLIC_` by default). Vercel already has `NEXT_PUBLIC_*` names from a
 * Next-style setup, so `astro.config.mjs` also exposes `NEXT_PUBLIC_`.
 *
 * Resolution order: PUBLIC_* → NEXT_PUBLIC_* → hardcoded defaults.
 * These are publishable client keys, not secrets.
 *
 * Access `import.meta.env.NAME` statically — Vite does not replace a
 * computed property read. Each read is wrapped so Node tests (where
 * `import.meta.env` is missing) still load this module.
 */
export const DEFAULT_POSTHOG_KEY = "phc_pDKTCJQfbFW86frrMGez9p5ZAq6vhqiRqM6YWSCe9hX5";
export const DEFAULT_POSTHOG_HOST = "https://us.i.posthog.com";
export const DEFAULT_GROWTHBOOK_CLIENT_KEY = "sdk-1JFGW9CECFZoMSM";
export const DEFAULT_GROWTHBOOK_API_HOST = "https://cdn.growthbook.io";

function firstNonEmpty(...values: Array<string | undefined>): string {
  for (const value of values) {
    const trimmed = typeof value === "string" ? value.trim() : "";
    if (trimmed) return trimmed;
  }
  return "";
}

function readEnv(read: () => unknown): string {
  try {
    const value = read();
    return typeof value === "string" ? value.trim() : "";
  } catch {
    return "";
  }
}

export const POSTHOG_KEY = firstNonEmpty(
  readEnv(() => import.meta.env.PUBLIC_POSTHOG_KEY),
  readEnv(() => import.meta.env.NEXT_PUBLIC_POSTHOG_KEY),
  DEFAULT_POSTHOG_KEY
);

export const POSTHOG_HOST = firstNonEmpty(
  readEnv(() => import.meta.env.PUBLIC_POSTHOG_HOST),
  readEnv(() => import.meta.env.NEXT_PUBLIC_POSTHOG_HOST),
  DEFAULT_POSTHOG_HOST
);

export const GROWTHBOOK_CLIENT_KEY = firstNonEmpty(
  readEnv(() => import.meta.env.PUBLIC_GROWTHBOOK_CLIENT_KEY),
  readEnv(() => import.meta.env.NEXT_PUBLIC_GROWTHBOOK_CLIENT_KEY),
  DEFAULT_GROWTHBOOK_CLIENT_KEY
);

export const GROWTHBOOK_API_HOST = firstNonEmpty(
  readEnv(() => import.meta.env.PUBLIC_GROWTHBOOK_API_HOST),
  readEnv(() => import.meta.env.NEXT_PUBLIC_GROWTHBOOK_API_HOST),
  DEFAULT_GROWTHBOOK_API_HOST
);
