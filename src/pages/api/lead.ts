/**
 * POST /api/lead: the single server path for every lead (see src/lib/tracking/contract.ts).
 * Validates the LeadRequest, forwards a flat payload to the CRM webhook, and sends a Meta
 * Conversions API "Lead" in parallel. Also records the lead in Supabase ops.lead and two
 * BigQuery analytics.touchpoint rows (first touch + form submit). Warehouse failures are
 * logged and never fail the CRM response. Runs as a Vercel function; every other page stays static.
 */
import type { APIRoute } from "astro";
import type { LeadRequest, LeadResponse } from "../../lib/tracking/contract";
import {
  DEFAULT_META_PIXEL_ID,
  buildCapiBody,
  buildCrmPayload,
  capiUrl,
  clientIpFromHeaders,
  redactedCapiUrl,
  validateLeadRequest,
  type CrmPayload,
} from "../../lib/tracking/server";
import { recordLeadWarehouse } from "../../lib/tracking/warehouse";

export const prerender = false;

const OUTBOUND_TIMEOUT_MS = 6000;

/**
 * Runtime process.env via a computed key so bundlers cannot replace a specific
 * `process.env.BQ_SERVICE_ACCOUNT_JSON` with a build-time empty Sensitive value.
 */
function runtimeProcessEnv(name: string): string | undefined {
  try {
    const envObj = globalThis.process?.env;
    if (!envObj) return undefined;
    return envObj[name];
  } catch {
    return undefined;
  }
}

/** Runtime env first (Vercel), then Vite/Astro env (.env files in `astro dev`). */
function env(name: string): string {
  const fromProcess = runtimeProcessEnv(name);
  if (fromProcess) return fromProcess;
  // Static references so Vite/Astro can resolve them; dynamic import.meta.env[name] is not reliable.
  const fromVite: Record<string, string | undefined> = {
    LEAD_WEBHOOK_URL: import.meta.env.LEAD_WEBHOOK_URL,
    META_CAPI_ACCESS_TOKEN: import.meta.env.META_CAPI_ACCESS_TOKEN,
    META_PIXEL_ID: import.meta.env.META_PIXEL_ID,
    META_TEST_EVENT_CODE: import.meta.env.META_TEST_EVENT_CODE,
    TRACKING_DRY_RUN: import.meta.env.TRACKING_DRY_RUN,
    SUPABASE_URL: import.meta.env.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: import.meta.env.SUPABASE_SERVICE_ROLE_KEY,
    BQ_SERVICE_ACCOUNT_JSON: import.meta.env.BQ_SERVICE_ACCOUNT_JSON,
    BQ_PROJECT: import.meta.env.BQ_PROJECT,
    BQ_DATASET: import.meta.env.BQ_DATASET,
    OPS_CLIENT_ID: import.meta.env.OPS_CLIENT_ID,
  };
  return fromVite[name] ?? "";
}

/**
 * Presence/length only. Never concatenate the env value: JSON.parse errors and
 * stringified keys can include PEM material.
 */
function bqServiceAccountEnvProbe(): string {
  const name = "BQ_SERVICE_ACCOUNT_JSON";
  const fromProcess = runtimeProcessEnv(name);
  const fromVite = import.meta.env.BQ_SERVICE_ACCOUNT_JSON;
  const processDefined = fromProcess !== undefined;
  const processLength = typeof fromProcess === "string" ? fromProcess.length : 0;
  const viteDefined = fromVite !== undefined;
  const viteLength = typeof fromVite === "string" ? fromVite.length : 0;
  const usedVite = !fromProcess && Boolean(fromVite);
  return (
    `process_defined=${processDefined} process_length=${processLength} ` +
    `vite_fallback=${usedVite} vite_defined=${viteDefined} vite_length=${viteLength}`
  );
}

function json(body: LeadResponse, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function warehouseEnv() {
  return {
    SUPABASE_URL: env("SUPABASE_URL"),
    SUPABASE_SERVICE_ROLE_KEY: env("SUPABASE_SERVICE_ROLE_KEY"),
    BQ_SERVICE_ACCOUNT_JSON: env("BQ_SERVICE_ACCOUNT_JSON"),
    BQ_PROJECT: env("BQ_PROJECT"),
    BQ_DATASET: env("BQ_DATASET"),
    OPS_CLIENT_ID: env("OPS_CLIENT_ID"),
  };
}

/** Never throws; never called in a way that can fail the CRM response. */
async function settleWarehouse(lead: LeadRequest, crmPayload: CrmPayload, dryRun: boolean): Promise<void> {
  try {
    const result = await recordLeadWarehouse(lead, crmPayload, {
      dryRun,
      env: warehouseEnv(),
      log: (msg) => console.log(msg),
    });
    const statusLine =
      `[api/lead] warehouse supabase=${result.supabase} bigquery=${result.bigquery} ` +
      `(event_id ${lead.eventId} lead_id ${lead.leadId})`;
    if (!dryRun && (result.supabase === "error" || result.bigquery === "error")) {
      console.error(statusLine);
    } else {
      console.log(statusLine);
    }
    if (!dryRun && result.bigquery === "skipped") {
      console.log(`[api/lead] BQ_SERVICE_ACCOUNT_JSON ${bqServiceAccountEnvProbe()}`);
    }
  } catch (err) {
    console.error(
      `[api/lead] warehouse error (event_id ${lead.eventId}): ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

async function postJson(url: string, body: unknown): Promise<{ ok: boolean; status: number; text: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OUTBOUND_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await res.text().catch(() => "");
    return { ok: res.ok, status: res.status, text: text.slice(0, 500) };
  } finally {
    clearTimeout(timer);
  }
}

export const POST: APIRoute = async ({ request }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, mode: "dry-run", error: "Invalid JSON" }, 400);
  }

  const result = validateLeadRequest(body);
  if (result.kind === "bot") {
    console.warn(`[api/lead] bot reject (${result.reason}); nothing forwarded`);
    return json({ ok: true, mode: "dry-run" });
  }
  if (result.kind === "invalid") {
    return json({ ok: false, mode: "dry-run", error: result.error }, 400);
  }

  const lead = result.lead;
  const now = new Date();
  const ipAddress = clientIpFromHeaders(request.headers);
  const userAgent = request.headers.get("user-agent") ?? "";

  const crmPayload = buildCrmPayload(lead, { ipAddress, userAgent, submittedAt: now });

  const pixelId = env("META_PIXEL_ID") || DEFAULT_META_PIXEL_ID;
  const capiToken = env("META_CAPI_ACCESS_TOKEN");
  const testEventCode = env("META_TEST_EVENT_CODE");
  const capiBody = buildCapiBody(lead, { ipAddress, userAgent, eventTime: now, testEventCode });

  const webhookUrl = env("LEAD_WEBHOOK_URL");
  const dryRun = env("TRACKING_DRY_RUN") === "1" || (import.meta.env.DEV && !webhookUrl);

  if (dryRun) {
    console.log(`[api/lead] DRY RUN: nothing forwarded (event_id ${lead.eventId} lead_id ${lead.leadId})`);
    console.log("[api/lead] CRM payload:\n" + JSON.stringify(crmPayload, null, 2));
    if (lead.conversion === false) {
      console.log("[api/lead] CAPI: would skip (conversion: false)");
    } else if (!lead.consent.ads) {
      console.log("[api/lead] CAPI: would skip (consent.ads is false)");
    } else {
      console.log(
        `[api/lead] CAPI POST ${redactedCapiUrl(pixelId)}${capiToken ? "" : " (token not set; would skip)"}\n` +
          JSON.stringify(capiBody, null, 2)
      );
    }
    await settleWarehouse(lead, crmPayload, true);
    return json({ ok: true, mode: "dry-run" });
  }

  if (!webhookUrl) {
    // No silent fallback: a missing variable must be visible, not routed somewhere stale.
    // The form shows its error state, and nothing is sent to Meta for a lead the CRM never got.
    console.error(
      `[api/lead] LEAD_WEBHOOK_URL is not set on this deployment; lead NOT delivered (event_id ${lead.eventId}). ` +
        "Set it in Vercel > Project > Settings > Environment Variables and redeploy."
    );
    return json({ ok: false, mode: "sent", error: "Lead delivery is not configured" }, 503);
  }

  const crmTask = postJson(webhookUrl, crmPayload);
  // Start warehouse in parallel so a slow DB does not add its full latency on top of GHL.
  // The HTTP response still depends only on the CRM webhook.
  const warehouseTask = settleWarehouse(lead, crmPayload, false);

  let capiTask: Promise<unknown> = Promise.resolve();
  if (lead.conversion === false) {
    console.log(`[api/lead] CAPI skipped: conversion false (event_id ${lead.eventId})`);
  } else if (!lead.consent.ads) {
    console.log(`[api/lead] CAPI skipped: consent.ads false (event_id ${lead.eventId})`);
  } else if (!capiToken) {
    console.warn(`[api/lead] CAPI skipped: META_CAPI_ACCESS_TOKEN not set (event_id ${lead.eventId})`);
  } else {
    capiTask = postJson(capiUrl(pixelId, capiToken), capiBody).then(
      (r) => {
        if (!r.ok) console.error(`[api/lead] CAPI failed ${r.status}: ${r.text}`);
      },
      (err) => console.error(`[api/lead] CAPI error: ${err instanceof Error ? err.message : String(err)}`)
    );
  }

  const [crm] = await Promise.allSettled([crmTask, capiTask, warehouseTask]);

  if (crm.status === "rejected") {
    const msg = crm.reason instanceof Error ? crm.reason.message : String(crm.reason);
    console.error(`[api/lead] CRM forward error (event_id ${lead.eventId}): ${msg}`);
    return json({ ok: false, mode: "sent", error: "Lead could not be delivered" }, 502);
  }
  if (!crm.value.ok) {
    console.error(`[api/lead] CRM forward failed ${crm.value.status} (event_id ${lead.eventId}): ${crm.value.text}`);
    return json({ ok: false, mode: "sent", error: "Lead could not be delivered" }, 502);
  }
  return json({ ok: true, mode: "sent" });
};

export const ALL: APIRoute = () =>
  new Response(JSON.stringify({ ok: false, mode: "dry-run", error: "Method not allowed" } satisfies LeadResponse), {
    status: 405,
    headers: { "Content-Type": "application/json", Allow: "POST" },
  });
