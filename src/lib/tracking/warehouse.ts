/**
 * Best-effort writes from POST /api/lead into Supabase ops.lead (via
 * public.record_ops_lead) and BigQuery analytics.touchpoint. Never import from
 * browser code (node:crypto).
 *
 * These writes are not on the GHL critical path: the API route swallows errors
 * and still returns success when the CRM webhook succeeded. Dry-run logs the
 * payloads and does not fetch. Missing env skips that destination. BigQuery
 * skips log a secret-free inspect of BQ_SERVICE_ACCOUNT_JSON (length, JSON
 * parse type/position, whether PEM newlines were repaired or the value was
 * base64) so a silent parse failure is visible in Vercel logs. Touchpoint
 * `metadata` is sent as a JSON string (the column is JSON, not RECORD). A 200
 * insertAll body with insertErrors is a warehouse error, not ok.
 *
 * Tradeoff vs writing from the GHL/n8n webhook: the site already has lead_id,
 * first-touch timestamps, and PII at submit time, and LEAD_WEBHOOK_URL is meant
 * to point straight at GHL (no extra hop). The cost is two more secrets on
 * Vercel. Schema `ops` stays off the Data API: the site calls
 * POST /rest/v1/rpc/record_ops_lead in the default public profile (no
 * Accept-Profile / Content-Profile). That SECURITY DEFINER function, granted
 * only to service_role, inserts or updates contact fields without exposing
 * `ops`. See tracking/SETUP.md.
 */
import { createSign } from "node:crypto";
import type { AttributionState, LeadRequest, Touch } from "./contract";
import type { CrmPayload } from "./server";
import { normalizePhoneE164 } from "./phone";

/** MaaxGen pilot client in brain.clients / ops.lead. Override with OPS_CLIENT_ID. */
export const MAAXGEN_CLIENT_ID = "2578b693-14cc-5599-93b5-16eadff27346";

export const DEFAULT_BQ_PROJECT = "maaxgen-core";
export const DEFAULT_BQ_DATASET = "analytics";

const WAREHOUSE_TIMEOUT_MS = 5000;
/** Keep enough of the body to parse insertErrors; debugInfo can exceed a 500-char slice. */
const WAREHOUSE_RESPONSE_CHARS = 16_000;

export interface WarehouseEnv {
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  BQ_SERVICE_ACCOUNT_JSON?: string;
  BQ_PROJECT?: string;
  BQ_DATASET?: string;
  OPS_CLIENT_ID?: string;
}

export interface GoogleServiceAccount {
  client_email: string;
  private_key: string;
}

export interface OpsLeadRow {
  lead_id: string;
  client_id: string;
  source: string;
  source_detail: string;
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  utm_term: string;
  utm_content: string;
  gclid: string;
  wbraid: string;
  gbraid: string;
  fbclid: string;
  landing_page_url: string;
  referrer_url: string;
  full_name: string;
  email: string;
  phone_e164: string | null;
  first_touch_at: string;
  contact_captured_at: string;
}

export interface TouchpointRow {
  client_id: string;
  touchpoint_id: string;
  lead_id: string;
  occurred_at: string;
  touch_seq: number;
  is_first_touch: boolean;
  touch_type: string;
  channel: string;
  platform: string;
  gclid: string;
  wbraid: string;
  gbraid: string;
  fbclid: string;
  fbc: string;
  fbp: string;
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  utm_term: string;
  utm_content: string;
  landing_page_url: string;
  referrer_url: string;
  ga_client_id: string;
  source_system: string;
  metadata: Record<string, string>;
}

export type WarehouseStatus = "skipped" | "dry-run" | "ok" | "error";

export interface WarehouseResult {
  supabase: WarehouseStatus;
  bigquery: WarehouseStatus;
}

export interface WarehouseDeps {
  env?: WarehouseEnv;
  fetch?: typeof fetch;
  dryRun?: boolean;
  now?: Date;
  googleAccessToken?: (sa: GoogleServiceAccount) => Promise<string>;
  log?: (msg: string) => void;
}

function str(v: string | undefined | null): string {
  return (v ?? "").trim();
}

function isoOr(value: string, fallback: Date): string {
  const t = Date.parse(value);
  return Number.isFinite(t) ? new Date(t).toISOString() : fallback.toISOString();
}

function clientIdOf(env: WarehouseEnv | undefined): string {
  const fromEnv = str(env?.OPS_CLIENT_ID);
  return fromEnv || MAAXGEN_CLIENT_ID;
}

/** Map a first-touch to ops.lead.source (google_ads | meta_ads | organic | referral | direct | …). */
export function opsLeadSource(first: Touch): string {
  const p = first.params;
  if (p.gclid || p.gbraid || p.wbraid) return "google_ads";
  if (p.fbclid) return "meta_ads";
  const source = (p.utm_source || first.source || "").toLowerCase();
  const medium = (p.utm_medium || first.medium || "").toLowerCase();
  if (medium.includes("cpc") || medium.includes("ppc") || medium === "paid") {
    if (source.includes("facebook") || source.includes("ig") || source === "fb" || source.includes("meta")) {
      return "meta_ads";
    }
    if (source.includes("google") || source.includes("youtube")) return "google_ads";
  }
  if (medium === "organic" || source === "google" || source === "bing") return "organic";
  if (medium === "referral") return "referral";
  if (source === "(direct)" || medium === "(none)" || !source) return "direct";
  return source.replace(/[^a-z0-9_]+/g, "_").slice(0, 40) || "unknown";
}

function clickIds(attribution: AttributionState): {
  gclid: string;
  wbraid: string;
  gbraid: string;
  fbclid: string;
} {
  const last = attribution.last.params;
  const first = attribution.first.params;
  return {
    gclid: last.gclid || first.gclid || "",
    wbraid: last.wbraid || first.wbraid || "",
    gbraid: last.gbraid || first.gbraid || "",
    fbclid: last.fbclid || first.fbclid || "",
  };
}

function classifyTouch(
  touch: Touch,
  touchType: "ad_click" | "landing_view" | "form_submit" | "organic_visit"
): { touch_type: string; channel: string; platform: string } {
  const p = touch.params;
  const source = (p.utm_source || touch.source || "").toLowerCase();
  const medium = (p.utm_medium || touch.medium || "").toLowerCase();

  if (p.gclid || p.gbraid || p.wbraid) {
    return {
      touch_type: touchType === "form_submit" ? "form_submit" : "ad_click",
      channel: "paid_search",
      platform: "google_ads",
    };
  }
  if (p.fbclid) {
    return {
      touch_type: touchType === "form_submit" ? "form_submit" : "ad_click",
      channel: "paid_social",
      platform: "meta_ads",
    };
  }
  if (medium.includes("cpc") || medium.includes("ppc") || medium === "paid") {
    const meta = source.includes("facebook") || source.includes("ig") || source === "fb" || source.includes("meta");
    return {
      touch_type: touchType === "form_submit" ? "form_submit" : "ad_click",
      channel: meta ? "paid_social" : "paid_search",
      platform: meta ? "meta_ads" : "google_ads",
    };
  }
  if (medium === "organic") {
    return {
      touch_type: touchType === "form_submit" ? "form_submit" : "organic_visit",
      channel: "organic_search",
      platform: source.includes("google") ? "google_organic" : "other",
    };
  }
  if (medium === "referral") {
    return {
      touch_type: touchType === "form_submit" ? "form_submit" : "landing_view",
      channel: "referral",
      platform: "other",
    };
  }
  return {
    touch_type: touchType === "form_submit" ? "form_submit" : "landing_view",
    channel: "direct",
    platform: "direct",
  };
}

function compact<T extends Record<string, unknown>>(row: T): T {
  const out = { ...row };
  for (const [k, v] of Object.entries(out)) {
    if (v === "" || v === undefined) delete (out as Record<string, unknown>)[k];
  }
  return out;
}

/**
 * BigQuery `analytics.touchpoint.metadata` is a JSON column, not RECORD.
 * insertAll treats a nested object as a record and rejects it with
 * "This field: metadata is not a record." while still returning HTTP 200
 * (skipInvalidRows). Send a JSON string instead.
 */
export function serializeTouchpointForInsert(row: TouchpointRow): Record<string, unknown> {
  const payload = compact({ ...row }) as Record<string, unknown>;
  payload.metadata = JSON.stringify(row.metadata ?? {});
  return payload;
}

/** Secret-free insertErrors summary: reason/location/message only, no debugInfo or row payload. */
export function summarizeInsertErrors(errors: unknown[]): string {
  const parts = errors.slice(0, 8).map((item) => {
    if (!item || typeof item !== "object") return "unknown";
    const rec = item as {
      index?: unknown;
      errors?: Array<{ reason?: string; location?: string; message?: string }>;
    };
    const msgs = (Array.isArray(rec.errors) ? rec.errors : [])
      .slice(0, 4)
      .map((e) => [e.reason, e.location, e.message].filter(Boolean).join(" "))
      .filter(Boolean);
    return `index=${rec.index ?? "?"} ${msgs.join("; ") || "invalid"}`.trim();
  });
  return parts.join(" | ").slice(0, 400);
}

export interface InsertAllOutcome {
  ok: boolean;
  insertErrorCount: number;
  truncated: boolean;
  summary: string;
}

/** Parse an insertAll 200 body. Truncated JSON that still mentions insertErrors is a failure. */
export function insertAllOutcome(text: string): InsertAllOutcome {
  const trimmed = (text ?? "").trim();
  if (!trimmed || trimmed === "{}") {
    return { ok: true, insertErrorCount: 0, truncated: false, summary: "" };
  }
  try {
    const parsed = JSON.parse(trimmed) as { insertErrors?: unknown };
    const errors = Array.isArray(parsed.insertErrors) ? parsed.insertErrors : [];
    if (!errors.length) return { ok: true, insertErrorCount: 0, truncated: false, summary: "" };
    return {
      ok: false,
      insertErrorCount: errors.length,
      truncated: false,
      summary: summarizeInsertErrors(errors),
    };
  } catch {
    if (/"insertErrors"\s*:/.test(trimmed)) {
      return {
        ok: false,
        insertErrorCount: 0,
        truncated: true,
        summary: "unparseable insertErrors (truncated body)",
      };
    }
    return { ok: true, insertErrorCount: 0, truncated: true, summary: "" };
  }
}

export function buildOpsLeadRow(
  lead: LeadRequest,
  crm: CrmPayload,
  opts: { clientId?: string; now?: Date } = {}
): OpsLeadRow {
  const now = opts.now ?? new Date();
  const first = lead.attribution.first;
  const clicks = clickIds(lead.attribution);
  const phone = normalizePhoneE164(lead.contact.phone);
  return {
    lead_id: lead.leadId,
    client_id: opts.clientId || MAAXGEN_CLIENT_ID,
    source: opsLeadSource(first),
    source_detail: first.params.utm_campaign || first.source || "",
    utm_source: first.params.utm_source || "",
    utm_medium: first.params.utm_medium || "",
    utm_campaign: first.params.utm_campaign || "",
    utm_term: first.params.utm_term || "",
    utm_content: first.params.utm_content || "",
    gclid: clicks.gclid,
    wbraid: clicks.wbraid,
    gbraid: clicks.gbraid,
    fbclid: clicks.fbclid,
    landing_page_url: first.landingPage || crm.first_landing_page || "",
    referrer_url: first.referrer || crm.first_referrer || "",
    full_name: crm.full_name || [lead.contact.firstName, lead.contact.lastName].filter(Boolean).join(" "),
    email: crm.email || lead.contact.email,
    phone_e164: phone || null,
    first_touch_at: isoOr(first.at, now),
    contact_captured_at: crm.submitted_at || now.toISOString(),
  };
}

export function buildTouchpointRows(
  lead: LeadRequest,
  crm: CrmPayload,
  opts: { clientId?: string; now?: Date } = {}
): TouchpointRow[] {
  const now = opts.now ?? new Date();
  const client_id = opts.clientId || MAAXGEN_CLIENT_ID;
  const first = lead.attribution.first;
  const last = lead.attribution.last;
  const clicks = clickIds(lead.attribution);
  const submitted = crm.submitted_at || now.toISOString();
  const firstAt = isoOr(first.at, now);
  const sessions = lead.attribution.sessions || 1;

  const firstClass = classifyTouch(first, "landing_view");
  const submitClass = classifyTouch(last, "form_submit");

  const shared = {
    client_id,
    lead_id: lead.leadId,
    gclid: clicks.gclid,
    wbraid: clicks.wbraid,
    gbraid: clicks.gbraid,
    fbclid: clicks.fbclid,
    fbc: crm.fbc || lead.ids.fbc || "",
    fbp: crm.fbp || lead.ids.fbp || "",
    ga_client_id: crm.ga_client_id || lead.ids.gaClientId || "",
    source_system: "maaxgen_site",
  };

  const firstRow: TouchpointRow = {
    ...shared,
    touchpoint_id: `web:${lead.leadId}:first`,
    occurred_at: firstAt,
    touch_seq: 1,
    is_first_touch: true,
    ...firstClass,
    utm_source: first.params.utm_source || "",
    utm_medium: first.params.utm_medium || "",
    utm_campaign: first.params.utm_campaign || "",
    utm_term: first.params.utm_term || "",
    utm_content: first.params.utm_content || "",
    landing_page_url: first.landingPage || "",
    referrer_url: first.referrer || "",
    metadata: {
      event_id: lead.eventId,
      form_id: lead.formId,
      ...(lead.heroVariant ? { hero_variant: lead.heroVariant } : {}),
    },
  };

  const submitRow: TouchpointRow = {
    ...shared,
    touchpoint_id: `web:${lead.eventId}:form_submit`,
    occurred_at: submitted,
    touch_seq: Math.max(2, sessions),
    is_first_touch: false,
    ...submitClass,
    utm_source: last.params.utm_source || "",
    utm_medium: last.params.utm_medium || "",
    utm_campaign: last.params.utm_campaign || "",
    utm_term: last.params.utm_term || "",
    utm_content: last.params.utm_content || "",
    landing_page_url: last.landingPage || lead.ids.pageUrl || "",
    referrer_url: last.referrer || "",
    metadata: {
      event_id: lead.eventId,
      form_id: lead.formId,
      lead_source: lead.leadSource || lead.formId,
      ...(lead.heroVariant ? { hero_variant: lead.heroVariant } : {}),
    },
  };

  return [firstRow, submitRow];
}

export type ServiceAccountParseVia =
  | "json"
  | "repaired-newlines"
  | "base64"
  | "base64-repaired-newlines"
  | "none";

/**
 * Secret-free facts about a BQ_SERVICE_ACCOUNT_JSON value. Never put the raw
 * value, JSON.parse's message (it can quote a snippet), client_email, or any
 * part of private_key on this object.
 */
export interface ServiceAccountJsonInspect {
  empty: boolean;
  length: number;
  startsWithBrace: boolean;
  hasRawNewlines: boolean;
  jsonParse: "ok" | "error" | "n/a";
  jsonParseErrorType: string;
  jsonParseErrorPosition: number | "";
  hasClientEmail: boolean;
  hasPrivateKey: boolean;
  parsedVia: ServiceAccountParseVia;
}

function jsonParsePosition(message: string): number | "" {
  const m = message.match(/position\s+(\d+)/i);
  return m ? Number(m[1]) : "";
}

function jsonParseInfo(text: string): { ok: boolean; errorType: string; errorPosition: number | "" } {
  try {
    JSON.parse(text);
    return { ok: true, errorType: "", errorPosition: "" };
  } catch (err) {
    const errorType = err instanceof Error ? err.name : "Error";
    const message = err instanceof Error ? err.message : "";
    return { ok: false, errorType, errorPosition: jsonParsePosition(message) };
  }
}

/** Escape raw control characters that appear inside JSON string literals (typical when a host unescapes PEM \\n). */
function escapeControlCharsInJsonStrings(text: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (!inString) {
      if (ch === '"') inString = true;
      out += ch;
      continue;
    }
    if (escaped) {
      out += ch;
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      out += ch;
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = false;
      out += ch;
      continue;
    }
    if (code < 0x20) {
      if (ch === "\n") out += "\\n";
      else if (ch === "\r") out += "\\r";
      else if (ch === "\t") out += "\\t";
      else out += `\\u${code.toString(16).padStart(4, "0")}`;
      continue;
    }
    out += ch;
  }
  return out;
}

function decodeBase64Json(text: string): string | null {
  const compact = text.replace(/\s+/g, "");
  if (compact.length < 16) return null;
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(compact)) return null;
  try {
    const padded = compact.replace(/-/g, "+").replace(/_/g, "/");
    const decoded = Buffer.from(padded, "base64").toString("utf8").replace(/^\uFEFF/, "").trim();
    return decoded.startsWith("{") ? decoded : null;
  } catch {
    return null;
  }
}

function asServiceAccount(value: unknown): GoogleServiceAccount | null {
  if (!value || typeof value !== "object") return null;
  const rec = value as { client_email?: unknown; private_key?: unknown };
  const client_email = typeof rec.client_email === "string" ? rec.client_email.trim() : "";
  const private_key = rec.private_key == null ? "" : String(rec.private_key);
  if (!client_email || !private_key) return null;
  return { client_email, private_key: private_key.replace(/\\n/g, "\n") };
}

function tryParseServiceAccountObject(text: string): { account: GoogleServiceAccount | null; hasClientEmail: boolean; hasPrivateKey: boolean } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { account: null, hasClientEmail: false, hasPrivateKey: false };
  }
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return { account: null, hasClientEmail: false, hasPrivateKey: false };
    }
  }
  if (!parsed || typeof parsed !== "object") {
    return { account: null, hasClientEmail: false, hasPrivateKey: false };
  }
  const rec = parsed as { client_email?: unknown; private_key?: unknown };
  const hasClientEmail = typeof rec.client_email === "string" && rec.client_email.trim() !== "";
  const hasPrivateKey = rec.private_key != null && String(rec.private_key) !== "";
  return { account: asServiceAccount(parsed), hasClientEmail, hasPrivateKey };
}

export function inspectServiceAccountJson(raw: string): ServiceAccountJsonInspect & { account: GoogleServiceAccount | null } {
  const text = str(raw).replace(/^\uFEFF/, "");
  const inspect: ServiceAccountJsonInspect = {
    empty: !text,
    length: text.length,
    startsWithBrace: text.startsWith("{"),
    hasRawNewlines: /[\r\n]/.test(text),
    jsonParse: "n/a",
    jsonParseErrorType: "",
    jsonParseErrorPosition: "",
    hasClientEmail: false,
    hasPrivateKey: false,
    parsedVia: "none",
  };
  if (!text) return { account: null, ...inspect };

  const first = jsonParseInfo(text);
  inspect.jsonParse = first.ok ? "ok" : "error";
  if (!first.ok) {
    inspect.jsonParseErrorType = first.errorType;
    inspect.jsonParseErrorPosition = first.errorPosition;
  }

  const attempts: { text: string; via: Exclude<ServiceAccountParseVia, "none"> }[] = [{ text, via: "json" }];
  if (!first.ok && inspect.hasRawNewlines) {
    attempts.push({ text: escapeControlCharsInJsonStrings(text), via: "repaired-newlines" });
  }
  if (!inspect.startsWithBrace) {
    const decoded = decodeBase64Json(text);
    if (decoded) {
      attempts.push({ text: decoded, via: "base64" });
      if (/[\r\n]/.test(decoded)) {
        attempts.push({ text: escapeControlCharsInJsonStrings(decoded), via: "base64-repaired-newlines" });
      }
    }
  }

  let lastFields = { hasClientEmail: false, hasPrivateKey: false };
  for (const attempt of attempts) {
    const got = tryParseServiceAccountObject(attempt.text);
    lastFields = { hasClientEmail: got.hasClientEmail, hasPrivateKey: got.hasPrivateKey };
    if (got.account) {
      inspect.hasClientEmail = true;
      inspect.hasPrivateKey = true;
      inspect.parsedVia = attempt.via;
      return { account: got.account, ...inspect };
    }
  }
  inspect.hasClientEmail = lastFields.hasClientEmail;
  inspect.hasPrivateKey = lastFields.hasPrivateKey;
  return { account: null, ...inspect };
}

/** Safe one-line summary. Never includes the env value or parse error text. */
export function formatServiceAccountInspect(inspect: ServiceAccountJsonInspect): string {
  return (
    `empty=${inspect.empty} length=${inspect.length} starts_with_brace=${inspect.startsWithBrace} ` +
    `has_raw_newlines=${inspect.hasRawNewlines} json_parse=${inspect.jsonParse}` +
    (inspect.jsonParse === "error"
      ? ` json_parse_error_type=${inspect.jsonParseErrorType || "Error"} json_parse_error_position=${inspect.jsonParseErrorPosition === "" ? "n/a" : inspect.jsonParseErrorPosition}`
      : "") +
    ` has_client_email=${inspect.hasClientEmail} has_private_key=${inspect.hasPrivateKey} parsed_via=${inspect.parsedVia}`
  );
}

export function parseServiceAccount(raw: string): GoogleServiceAccount | null {
  return inspectServiceAccountJson(raw).account;
}

function b64url(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input) : input;
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function signGoogleJwt(sa: GoogleServiceAccount, nowSec: number = Math.floor(Date.now() / 1000)): string {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/bigquery.insertdata https://www.googleapis.com/auth/bigquery",
      aud: "https://oauth2.googleapis.com/token",
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const unsigned = `${header}.${claim}`;
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  const sig = signer.sign(sa.private_key);
  return `${unsigned}.${b64url(sig)}`;
}

let cachedToken: { value: string; exp: number } | null = null;

async function defaultGoogleAccessToken(
  sa: GoogleServiceAccount,
  fetchImpl: typeof fetch
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.exp - 60 > now) return cachedToken.value;
  const jwt = signGoogleJwt(sa, now);
  const res = await fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${encodeURIComponent(jwt)}`,
  });
  const text = await res.text().catch(() => "");
  if (!res.ok) throw new Error(`Google token ${res.status}: ${text.slice(0, 200)}`);
  const body = JSON.parse(text) as { access_token?: string; expires_in?: number };
  if (!body.access_token) throw new Error("Google token response missing access_token");
  cachedToken = { value: body.access_token, exp: now + (body.expires_in ?? 3600) };
  return body.access_token;
}

async function postWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit
): Promise<{ ok: boolean; status: number; text: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WAREHOUSE_TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, { ...init, signal: controller.signal });
    const text = await res.text().catch(() => "");
    return { ok: res.ok, status: res.status, text: text.slice(0, WAREHOUSE_RESPONSE_CHARS) };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      text: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function writeSupabase(
  row: OpsLeadRow,
  env: WarehouseEnv,
  fetchImpl: typeof fetch,
  log: (msg: string) => void
): Promise<WarehouseStatus> {
  const base = str(env.SUPABASE_URL).replace(/\/+$/, "");
  const key = str(env.SUPABASE_SERVICE_ROLE_KEY);
  if (!base || !key) return "skipped";

  // Default public profile only — do not send Accept-Profile / Content-Profile.
  const res = await postWithTimeout(fetchImpl, `${base}/rest/v1/rpc/record_ops_lead`, {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ p_lead: compact(row) }),
  });

  if (!res.ok) {
    log(`[warehouse] record_ops_lead failed ${res.status}: ${res.text.slice(0, 500)}`);
    return "error";
  }
  try {
    const parsed = JSON.parse(res.text || "{}") as { ok?: boolean };
    if (parsed.ok === false) {
      log(`[warehouse] record_ops_lead returned ok:false: ${res.text.slice(0, 500)}`);
      return "error";
    }
  } catch {
    /* 2xx with a non-JSON body still counts as delivered */
  }
  return "ok";
}

async function writeBigQuery(
  rows: TouchpointRow[],
  env: WarehouseEnv,
  fetchImpl: typeof fetch,
  getToken: (sa: GoogleServiceAccount) => Promise<string>,
  log: (msg: string) => void
): Promise<WarehouseStatus> {
  const parsed = inspectServiceAccountJson(env.BQ_SERVICE_ACCOUNT_JSON ?? "");
  const sa = parsed.account;
  if (!sa) {
    log(`[warehouse] bigquery skipped: ${formatServiceAccountInspect(parsed)}`);
    return "skipped";
  }
  if (parsed.parsedVia !== "json") {
    log(`[warehouse] bigquery parsed via ${parsed.parsedVia}`);
  }
  const project = str(env.BQ_PROJECT) || DEFAULT_BQ_PROJECT;
  const dataset = str(env.BQ_DATASET) || DEFAULT_BQ_DATASET;

  let token: string;
  try {
    token = await getToken(sa);
  } catch (err) {
    log(`[warehouse] bigquery token error: ${err instanceof Error ? err.message : String(err)}`);
    return "error";
  }

  const url = `https://bigquery.googleapis.com/bigquery/v2/projects/${encodeURIComponent(project)}/datasets/${encodeURIComponent(dataset)}/tables/touchpoint/insertAll`;
  const body = {
    kind: "bigquery#tableDataInsertAllRequest",
    skipInvalidRows: true,
    ignoreUnknownValues: true,
    rows: rows.map((row) => ({
      insertId: row.touchpoint_id,
      json: serializeTouchpointForInsert(row),
    })),
  };

  const res = await postWithTimeout(fetchImpl, url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    log(`[warehouse] bigquery insertAll failed ${res.status}: ${res.text.slice(0, 500)}`);
    return "error";
  }
  const outcome = insertAllOutcome(res.text);
  if (!outcome.ok) {
    log(
      `[warehouse] bigquery insertErrors count=${outcome.insertErrorCount}` +
        `${outcome.truncated ? " truncated=true" : ""}: ${outcome.summary}`
    );
    return "error";
  }
  return "ok";
}

/**
 * Call public.record_ops_lead (insert or contact-field update) and write two
 * touchpoint rows (first touch + form submit). Never throws.
 */
export async function recordLeadWarehouse(
  lead: LeadRequest,
  crm: CrmPayload,
  deps: WarehouseDeps = {}
): Promise<WarehouseResult> {
  const env = deps.env ?? {};
  const fetchImpl = deps.fetch ?? fetch;
  const log = deps.log ?? ((msg: string) => console.error(msg));
  const now = deps.now ?? new Date();
  const clientId = clientIdOf(env);
  const result: WarehouseResult = { supabase: "skipped", bigquery: "skipped" };

  try {
    const opsRow = buildOpsLeadRow(lead, crm, { clientId, now });
    const touches = buildTouchpointRows(lead, crm, { clientId, now });

    if (deps.dryRun) {
      log(`[warehouse] DRY RUN ops.lead ${JSON.stringify(compact(opsRow))}`);
      log(`[warehouse] DRY RUN touchpoint ${JSON.stringify(touches.map((t) => t.touchpoint_id))}`);
      return { supabase: "dry-run", bigquery: "dry-run" };
    }

    const getToken =
      deps.googleAccessToken ?? ((sa: GoogleServiceAccount) => defaultGoogleAccessToken(sa, fetchImpl));

    const [supabase, bigquery] = await Promise.all([
      writeSupabase(opsRow, env, fetchImpl, log),
      writeBigQuery(touches, env, fetchImpl, getToken, log),
    ]);
    result.supabase = supabase;
    result.bigquery = bigquery;
    return result;
  } catch (err) {
    log(`[warehouse] unexpected error: ${err instanceof Error ? err.message : String(err)}`);
    return { supabase: "error", bigquery: "error" };
  }
}
