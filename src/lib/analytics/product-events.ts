/** PostHog event names for the lead funnel. GTM still uses form_start / generate_lead. */
export const PRODUCT_EVENTS = {
  form_started: "form_started",
  lead_submitted: "lead_submitted",
  experiment_started: "$experiment_started",
  experiment_viewed: "experiment_viewed",
} as const;

export type ProductEvent = (typeof PRODUCT_EVENTS)[keyof typeof PRODUCT_EVENTS];
