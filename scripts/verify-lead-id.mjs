/**
 * lead_id persistence, CRM payload inclusion, google_click_id alias, warehouse
 * dry-run / no-live-network. Run: npm run verify:lead-id
 *
 * Bundles the TypeScript tracking modules with the esbuild copy already installed
 * via @astrojs/vercel so we execute the real functions, not a second copy.
 */
import * as esbuild from "esbuild";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const dir = await mkdtemp(join(tmpdir(), "maaxgen-lead-id-"));
const outfile = join(dir, "tracking.mjs");

await esbuild.build({
  stdin: {
    contents: `
export { applyAttribution, touchFromUrl } from "./src/lib/tracking/attribution.ts";
export { isLeadId, newLeadId, resolveLeadId } from "./src/lib/tracking/lead-id.ts";
export { CRM_KEYS } from "./src/lib/tracking/contract.ts";
export { validateLeadRequest, buildCrmPayload } from "./src/lib/tracking/server.ts";
export {
  recordLeadWarehouse,
  buildOpsLeadRow,
  buildTouchpointRows,
  parseServiceAccount,
  signGoogleJwt,
  MAAXGEN_CLIENT_ID,
  opsLeadSource,
} from "./src/lib/tracking/warehouse.ts";
`,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  platform: "node",
  format: "esm",
  outfile,
  logLevel: "silent",
});

const {
  applyAttribution,
  touchFromUrl,
  isLeadId,
  newLeadId,
  resolveLeadId,
  CRM_KEYS,
  validateLeadRequest,
  buildCrmPayload,
  recordLeadWarehouse,
  buildOpsLeadRow,
  buildTouchpointRows,
  parseServiceAccount,
  signGoogleJwt,
  MAAXGEN_CLIENT_ID,
  opsLeadSource,
} = await import(pathToFileURL(outfile).href);

let failed = 0;
function ok(cond, msg) {
  if (cond) {
    console.log(`ok  ${msg}`);
    return;
  }
  failed += 1;
  console.error(`FAIL ${msg}`);
}

const LEAD_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const EVENT_ID = "11111111-2222-4333-8444-555555555555";

function touch(overrides = {}) {
  return {
    params: {},
    source: "(direct)",
    medium: "(none)",
    landingPage: "https://maaxgen.com/",
    referrer: "",
    at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function googleTouch() {
  return touch({
    params: {
      gclid: "CjwTEST123",
      utm_source: "google",
      utm_medium: "cpc",
      utm_campaign: "launch-test",
    },
    source: "google",
    medium: "cpc",
    landingPage: "https://maaxgen.com/contact/?gclid=CjwTEST123&utm_source=google&utm_medium=cpc&utm_campaign=launch-test",
    at: "2026-01-02T00:00:00.000Z",
  });
}

function sampleBody(overrides = {}) {
  const first = googleTouch();
  return {
    eventId: EVENT_ID,
    leadId: LEAD_ID,
    formId: "contact",
    leadSource: "contact",
    contact: { firstName: "Ada", lastName: "Lovelace", email: "ada@example.com", phone: "5551234567" },
    fields: { message: "hello" },
    attribution: { leadId: LEAD_ID, first, last: first, sessions: 2 },
    ids: {
      fbp: "fb.1.1.1",
      fbc: "fb.1.1.Cjw",
      gaClientId: "1.2",
      gaSessionId: "3",
      userAgent: "test",
      pageUrl: "https://maaxgen.com/contact/",
      pageTitle: "Contact",
    },
    consent: { ads: true, analytics: true },
    hp: "",
    elapsedMs: 4000,
    ...overrides,
  };
}

// --- lead_id helpers -------------------------------------------------------

ok(isLeadId(LEAD_ID), "isLeadId accepts a UUID v4");
ok(!isLeadId(""), "isLeadId rejects empty");
ok(!isLeadId("not-a-uuid"), "isLeadId rejects garbage");
ok(!isLeadId("00000000-0000-0000-0000-000000000000"), "isLeadId rejects nil UUID");
ok(isLeadId(newLeadId()), "newLeadId returns a valid UUID");
ok(resolveLeadId("nope", LEAD_ID) === LEAD_ID, "resolveLeadId uses the first valid candidate");
ok(isLeadId(resolveLeadId("nope", "")), "resolveLeadId mints when none are valid");

// --- persistence via applyAttribution --------------------------------------

const t0 = new Date("2026-01-01T00:00:00.000Z");
const firstVisit = applyAttribution(null, touch(), { now: t0, lastSeenMs: 0 });
ok(isLeadId(firstVisit.leadId), "first visit mints leadId");
ok(firstVisit.sessions === 1, "first visit sessions = 1");
ok(firstVisit.first.source === "(direct)" && firstVisit.last.source === "(direct)", "first visit first=last");

const sameSession = applyAttribution(firstVisit, touch({ landingPage: "https://maaxgen.com/services/" }), {
  now: new Date("2026-01-01T00:05:00.000Z"),
  lastSeenMs: t0.getTime(),
});
ok(sameSession.leadId === firstVisit.leadId, "same session reuses leadId");
ok(sameSession.last.source === "(direct)", "direct revisit does not replace last");
ok(sameSession.first.landingPage === "https://maaxgen.com/", "first touch is not overwritten");
ok(sameSession.sessions === 1, "idle < 30m does not increment sessions");

const paid = applyAttribution(sameSession, googleTouch(), {
  now: new Date("2026-01-02T12:00:00.000Z"),
  lastSeenMs: t0.getTime(),
});
ok(paid.leadId === firstVisit.leadId, "later paid visit keeps the same leadId");
ok(paid.first.source === "(direct)", "first touch stays the original visit");
ok(paid.last.params.gclid === "CjwTEST123", "last touch picks up gclid");
ok(paid.sessions === 2, "idle > 30m increments sessions");

const oldCookie = applyAttribution(
  { first: touch(), last: touch(), sessions: 4 },
  touch(),
  { now: t0, lastSeenMs: t0.getTime() }
);
ok(isLeadId(oldCookie.leadId), "old mx_attr without leadId gets one minted");
ok(oldCookie.sessions === 4, "old cookie sessions preserved when not idle");

globalThis.location = { hostname: "maaxgen.com", href: "https://maaxgen.com/", protocol: "https:" };
const fromUrl = touchFromUrl(
  "https://maaxgen.com/?gclid=ABC&utm_source=google",
  "https://www.google.com/",
  t0
);
ok(fromUrl.params.gclid === "ABC", "touchFromUrl captures gclid");

// --- CRM payload -----------------------------------------------------------

ok(CRM_KEYS.includes("lead_id"), "CRM_KEYS includes lead_id");
ok(CRM_KEYS.includes("google_click_id"), "CRM_KEYS includes google_click_id");

const validated = validateLeadRequest(sampleBody());
ok(validated.kind === "ok", `validateLeadRequest accepts a good body (${validated.kind})`);
ok(validated.kind === "ok" && validated.lead.leadId === LEAD_ID, "validateLeadRequest keeps client leadId");

const minted = validateLeadRequest(sampleBody({ leadId: "", attribution: { first: googleTouch(), last: googleTouch(), sessions: 1 } }));
ok(minted.kind === "ok" && isLeadId(minted.lead.leadId), "server mints leadId when the client omitted it");

const crm = buildCrmPayload(validated.lead, {
  ipAddress: "203.0.113.9",
  userAgent: "test",
  submittedAt: new Date("2026-01-03T00:00:00.000Z"),
});
ok(crm.lead_id === LEAD_ID, "CRM payload includes lead_id");
ok(crm.gclid === "CjwTEST123", "CRM payload includes gclid");
ok(crm.google_click_id === crm.gclid && crm.google_click_id === "CjwTEST123", "google_click_id aliases gclid");
ok(crm.form_id === "contact" && crm.email === "ada@example.com", "CRM payload still has contact fields");
ok(
  CRM_KEYS.every((k) => Object.prototype.hasOwnProperty.call(crm, k)),
  "CRM payload has every CRM_KEYS entry"
);
ok(Object.keys(crm).length === CRM_KEYS.length, "CRM payload has no extra keys");

const noClick = validateLeadRequest(
  sampleBody({
    attribution: {
      leadId: LEAD_ID,
      first: touch(),
      last: touch(),
      sessions: 1,
    },
  })
);
const crmEmpty = buildCrmPayload(noClick.lead, { ipAddress: "", submittedAt: new Date() });
ok(crmEmpty.gclid === "" && crmEmpty.google_click_id === "", "google_click_id is empty when there is no gclid");

// --- warehouse builders (no network) ---------------------------------------

ok(MAAXGEN_CLIENT_ID === "2578b693-14cc-5599-93b5-16eadff27346", "pilot client_id matches the MaaxGen ops client");
ok(opsLeadSource(googleTouch()) === "google_ads", "ops source google_ads from gclid");
ok(opsLeadSource(touch()) === "direct", "ops source direct from empty touch");

const opsRow = buildOpsLeadRow(validated.lead, crm, { now: new Date("2026-01-03T00:00:00.000Z") });
ok(opsRow.lead_id === LEAD_ID, "ops.lead row uses client lead_id");
ok(opsRow.client_id === MAAXGEN_CLIENT_ID, "ops.lead row uses MaaxGen client_id");
ok(opsRow.email === "ada@example.com", "ops.lead row has email");
ok(opsRow.phone_e164 === "+15551234567", "ops.lead row normalizes phone to E.164");
ok(opsRow.gclid === "CjwTEST123", "ops.lead row has gclid");

const touches = buildTouchpointRows(validated.lead, crm);
ok(touches.length === 2, "two touchpoint rows (first + form submit)");
ok(touches[0].is_first_touch === true && touches[0].touch_seq === 1, "first-touch row flagged");
ok(touches[1].touch_type === "form_submit" && touches[1].is_first_touch === false, "form-submit row");
ok(touches[0].lead_id === LEAD_ID && touches[1].lead_id === LEAD_ID, "both touchpoints carry lead_id");
ok(touches[0].touchpoint_id === `web:${LEAD_ID}:first`, "first-touch id is deterministic");
ok(touches[1].touchpoint_id === `web:${EVENT_ID}:form_submit`, "form-submit id uses event_id");
ok(touches[0].client_id === MAAXGEN_CLIENT_ID, "touchpoints use MaaxGen client_id");

const parsedSa = parseServiceAccount(
  JSON.stringify({ client_email: "sa@x.iam.gserviceaccount.com", private_key: "-----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----\\n" })
);
ok(parsedSa?.client_email === "sa@x.iam.gserviceaccount.com", "parseServiceAccount reads client_email");
ok(parsedSa?.private_key.includes("\nABC\n"), "parseServiceAccount unescapes \\n in private_key");
ok(parseServiceAccount("not-json") === null, "parseServiceAccount rejects garbage");

const { privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
const jwt = signGoogleJwt({ client_email: "sa@x.iam.gserviceaccount.com", private_key: privateKey });
ok(jwt.split(".").length === 3, "signGoogleJwt returns a three-part JWT");

// --- warehouse never hits the network in dry-run / when env is missing -----

const fetchCalls = [];
const fetchMock = async (url, init) => {
  fetchCalls.push({ url: String(url), method: init?.method || "GET", body: init?.body });
  throw new Error(`unexpected fetch: ${url}`);
};

const dry = await recordLeadWarehouse(validated.lead, crm, {
  dryRun: true,
  env: {
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "secret",
    BQ_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: "a@b.c", private_key: "x" }),
  },
  fetch: fetchMock,
  log: () => {},
});
ok(dry.supabase === "dry-run" && dry.bigquery === "dry-run", "dry-run reports dry-run");
ok(fetchCalls.length === 0, "dry-run does not call fetch (no Supabase/BigQuery/GHL)");

const skipped = await recordLeadWarehouse(validated.lead, crm, {
  dryRun: false,
  env: {},
  fetch: fetchMock,
  log: () => {},
});
ok(skipped.supabase === "skipped" && skipped.bigquery === "skipped", "missing env skips warehouse writes");
ok(fetchCalls.length === 0, "missing env does not call fetch");

// --- warehouse happy path uses mocked fetch only ---------------------------

const liveCalls = [];
const liveFetch = async (url, init) => {
  liveCalls.push({ url: String(url), method: init?.method || "GET", body: String(init?.body || "") });
  const u = String(url);
  if (u.includes("/rest/v1/lead") && (init?.method || "GET") === "POST") {
    return new Response("", { status: 201 });
  }
  if (u.includes("/insertAll")) {
    return new Response("{}", { status: 200 });
  }
  return new Response("unexpected", { status: 500 });
};

const live = await recordLeadWarehouse(validated.lead, crm, {
  dryRun: false,
  env: {
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "secret",
    BQ_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: "sa@x.iam.gserviceaccount.com", private_key: "x" }),
  },
  fetch: liveFetch,
  googleAccessToken: async () => "ya29.test-token",
  log: () => {},
});
ok(live.supabase === "ok" && live.bigquery === "ok", "mocked warehouse writes succeed");
ok(
  liveCalls.some((c) => c.url.includes("/rest/v1/lead") && c.method === "POST" && c.body.includes(LEAD_ID)),
  "Supabase insert posts ops.lead with lead_id"
);
ok(
  liveCalls.some((c) => c.url.includes("maaxgen-core") && c.url.includes("touchpoint") && c.url.includes("insertAll")),
  "BigQuery insertAll targets maaxgen-core.analytics.touchpoint"
);
ok(!liveCalls.some((c) => c.url.includes("oauth2.googleapis.com")), "injected token skips the Google OAuth HTTP call");

const conflictCalls = [];
const conflictFetch = async (url, init) => {
  const u = String(url);
  const method = init?.method || "GET";
  let status = 500;
  if (u.includes("/rest/v1/lead") && method === "POST") status = 409;
  else if (u.includes("/rest/v1/lead") && method === "PATCH") status = 204;
  else if (u.includes("/insertAll")) status = 200;
  conflictCalls.push({ url: u, method, status });
  if (status === 409) return new Response("duplicate", { status });
  if (status === 204) return new Response(null, { status });
  if (status === 200) return new Response("{}", { status });
  return new Response("no", { status });
};
const conflict = await recordLeadWarehouse(validated.lead, crm, {
  dryRun: false,
  env: {
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "secret",
    BQ_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: "sa@x.iam.gserviceaccount.com", private_key: "x" }),
  },
  fetch: conflictFetch,
  googleAccessToken: async () => "token",
  log: () => {},
});
ok(conflict.supabase === "ok", "duplicate ops.lead is patched, not thrown");
ok(
  conflictCalls.some((c) => c.method === "PATCH"),
  "409 on insert follows up with PATCH of contact fields"
);

const boom = await recordLeadWarehouse(validated.lead, crm, {
  dryRun: false,
  env: {
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "secret",
  },
  fetch: async () => {
    throw new Error("network down");
  },
  log: () => {},
});
ok(boom.supabase === "error" && boom.bigquery === "skipped", "warehouse fetch failure is returned, not thrown");

// --- source contract (submitLead + /api/lead) -------------------------------

const leadSrc = readFileSync(join(root, "src/lib/tracking/lead.ts"), "utf8");
ok(/leadId:\s*attribution\?\.leadId/.test(leadSrc), "submitLead sends attribution.leadId on the request");

const apiSrc = readFileSync(join(root, "src/pages/api/lead.ts"), "utf8");
ok(apiSrc.includes("settleWarehouse"), "/api/lead records the warehouse");
ok(apiSrc.includes("await settleWarehouse(lead, crmPayload, true)"), "dry-run warehouse is dryRun: true");
ok(
  apiSrc.includes("const [crm] = await Promise.allSettled") && apiSrc.includes("if (crm.status === \"rejected\")"),
  "/api/lead HTTP success depends on the CRM webhook, not the warehouse"
);
ok(
  /warehouseTask/.test(apiSrc) && /json\(\{ ok: true, mode: "sent" \}\)/.test(apiSrc),
  "warehouse errors cannot change a successful CRM response"
);
ok(!apiSrc.includes("https://graph.facebook.com") || apiSrc.includes("capiUrl"), "CAPI still goes through capiUrl");

const contractSrc = readFileSync(join(root, "src/lib/tracking/contract.ts"), "utf8");
ok(contractSrc.includes('"lead_id"') && contractSrc.includes('"google_click_id"'), "contract.ts lists the new CRM keys");

if (failed) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nlead_id + warehouse checks passed");
process.exit(0);
