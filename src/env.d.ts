/// <reference types="astro/client" />

interface ImportMetaEnv {
  readonly PUBLIC_POSTHOG_KEY?: string;
  readonly PUBLIC_POSTHOG_HOST?: string;
  readonly PUBLIC_GROWTHBOOK_CLIENT_KEY?: string;
  readonly PUBLIC_GROWTHBOOK_API_HOST?: string;
  readonly NEXT_PUBLIC_POSTHOG_KEY?: string;
  readonly NEXT_PUBLIC_POSTHOG_HOST?: string;
  readonly NEXT_PUBLIC_GROWTHBOOK_CLIENT_KEY?: string;
  readonly NEXT_PUBLIC_GROWTHBOOK_API_HOST?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
