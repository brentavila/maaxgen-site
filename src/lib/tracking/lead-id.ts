/**
 * First-touch lead id: a UUID minted on the visitor's first page view, stored with
 * attribution (mx_attr cookie + localStorage, 90 days), and reused on later visits
 * and every form submit. Server accepts a client-supplied id or mints one if missing.
 */
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isLeadId(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value.trim());
}

export function newLeadId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    /* fall through */
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/** First valid UUID wins; otherwise mint a new one. */
export function resolveLeadId(...candidates: unknown[]): string {
  for (const c of candidates) {
    if (isLeadId(c)) return c.trim().toLowerCase();
  }
  return newLeadId();
}
