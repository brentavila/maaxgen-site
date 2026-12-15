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
  inspectServiceAccountJson,
  formatServiceAccountInspect,
  serializeTouchpointForInsert,
  insertAllOutcome,
  summarizeInsertErrors,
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
  inspectServiceAccountJson,
  formatServiceAccountInspect,
  serializeTouchpointForInsert,
  insertAllOutcome,
  summarizeInsertErrors,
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
ok(CRM_KEYS.includes("hero_variant"), "CRM_KEYS includes hero_variant");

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
ok(crm.hero_variant === "", "hero_variant is empty when the client omitted it");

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
ok(
  typeof touches[0].metadata === "object" &&
    touches[0].metadata.event_id === EVENT_ID &&
    touches[0].metadata.form_id === "contact" &&
    !Object.prototype.hasOwnProperty.call(touches[0].metadata, "lead_source"),
  "first-touch metadata is an object with event_id and form_id"
);
ok(
  typeof touches[1].metadata === "object" &&
    touches[1].metadata.event_id === EVENT_ID &&
    touches[1].metadata.form_id === "contact" &&
    touches[1].metadata.lead_source === "contact",
  "form_submit metadata is an object including lead_source"
);
ok(!Object.prototype.hasOwnProperty.call(touches[1].metadata, "hero_variant"), "form_submit metadata omits hero_variant when unset");

const withHero = validateLeadRequest(sampleBody({ heroVariant: "pain_point", fields: { message: "hello", heroVariant: "pain_point" } }));
ok(withHero.kind === "ok" && withHero.lead.heroVariant === "pain_point", "validateLeadRequest keeps heroVariant");
const crmHero = buildCrmPayload(withHero.lead, { ipAddress: "203.0.113.9", submittedAt: new Date("2026-01-03T00:00:00.000Z") });
ok(crmHero.hero_variant === "pain_point", "CRM payload includes hero_variant");
ok(crmHero.lead_id === LEAD_ID && crmHero.google_click_id === "CjwTEST123", "hero_variant does not drop lead_id or google_click_id");
const heroTouches = buildTouchpointRows(withHero.lead, crmHero);
ok(heroTouches[1].metadata.hero_variant === "pain_point", "form_submit metadata stores hero_variant");
ok(heroTouches[0].metadata.hero_variant === "pain_point", "first-touch metadata stores hero_variant when set");
ok(heroTouches[0].lead_id === LEAD_ID, "hero_variant does not change ops/BQ lead_id");
const serializedHero = serializeTouchpointForInsert(heroTouches[1]);
ok(typeof serializedHero.metadata === "string" && JSON.parse(serializedHero.metadata).hero_variant === "pain_point", "insertAll metadata JSON includes hero_variant");
const opsWithHero = buildOpsLeadRow(withHero.lead, crmHero);
ok(!Object.prototype.hasOwnProperty.call(opsWithHero, "hero_variant"), "ops.lead row has no hero_variant column");
ok(opsWithHero.lead_id === LEAD_ID && opsWithHero.email === "ada@example.com", "ops.lead row is unchanged aside from existing fields");

const serializedFirst = serializeTouchpointForInsert(touches[0]);
const serializedSubmit = serializeTouchpointForInsert(touches[1]);
ok(typeof serializedFirst.metadata === "string", "insertAll metadata is a JSON string, not a nested object");
ok(typeof serializedSubmit.metadata === "string", "form_submit insertAll metadata is a JSON string");
let parsedMeta = {};
try {
  parsedMeta = JSON.parse(serializedFirst.metadata);
} catch {
  parsedMeta = {};
}
ok(parsedMeta.event_id === EVENT_ID && parsedMeta.form_id === "contact", "stringified metadata round-trips event_id and form_id");
ok(typeof serializedFirst.metadata === "string" && serializedFirst.metadata.startsWith("{"), "serialized metadata is a JSON object string");

const insertOk = insertAllOutcome("{}");
ok(insertOk.ok && insertOk.insertErrorCount === 0, "empty insertAll body is ok");
const insertRejected = insertAllOutcome(
  JSON.stringify({
    insertErrors: [
      {
        index: 0,
        errors: [
          {
            reason: "invalid",
            location: "metadata",
            debugInfo: "SECRETKEYMATERIAL -----BEGIN PRIVATE KEY-----",
            message: "This field: metadata is not a record.",
          },
        ],
      },
      {
        index: 1,
        errors: [{ reason: "invalid", location: "metadata", message: "This field: metadata is not a record." }],
      },
    ],
  })
);
ok(!insertRejected.ok && insertRejected.insertErrorCount === 2, "insertErrors on HTTP 200 is a failure");
ok(
  insertRejected.summary.includes("metadata is not a record") && insertRejected.summary.includes("index=0"),
  "insertErrors summary keeps reason/location/message"
);
ok(
  !insertRejected.summary.includes("SECRETKEYMATERIAL") && !insertRejected.summary.includes("BEGIN PRIVATE"),
  "insertErrors summary omits debugInfo"
);
ok(
  !summarizeInsertErrors([{ errors: [{ debugInfo: "SECRETKEYMATERIAL", message: "no" }] }]).includes("SECRETKEYMATERIAL"),
  "summarizeInsertErrors never copies debugInfo"
);
const truncatedErrors = insertAllOutcome(
  '{"kind":"bigquery#tableDataInsertAllResponse","insertErrors":[{"index":0,"errors":[{"reason":"invalid","debugInfo":"' +
    "x".repeat(200) +
    '"'
);
ok(!truncatedErrors.ok && truncatedErrors.truncated, "truncated insertErrors JSON is a failure, not ok");

const parsedSa = parseServiceAccount(
  JSON.stringify({ client_email: "sa@x.iam.gserviceaccount.com", private_key: "-----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----\\n" })
);
ok(parsedSa?.client_email === "sa@x.iam.gserviceaccount.com", "parseServiceAccount reads client_email");
ok(parsedSa?.private_key.includes("\nABC\n"), "parseServiceAccount unescapes \\n in private_key");
ok(parseServiceAccount("not-json") === null, "parseServiceAccount rejects garbage");

const prettySa = `{
  "client_email": "sa@x.iam.gserviceaccount.com",
  "private_key": "-----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----\\n"
}`;
ok(
  parseServiceAccount(prettySa)?.private_key.includes("\nABC\n"),
  "parseServiceAccount accepts pretty-printed JSON with escaped PEM newlines"
);

const brokenNewlines = `{
  "client_email": "sa@x.iam.gserviceaccount.com",
  "private_key": "-----BEGIN PRIVATE KEY-----
SECRETKEYMATERIAL
-----END PRIVATE KEY-----
"
}`;
const repairedSa = parseServiceAccount(brokenNewlines);
ok(repairedSa?.client_email === "sa@x.iam.gserviceaccount.com", "repairs JSON whose private_key contains raw newlines");
ok(
  repairedSa?.private_key.includes("SECRETKEYMATERIAL") && repairedSa.private_key.includes("\nSECRETKEYMATERIAL\n"),
  "repaired private_key keeps PEM body with real newlines"
);
ok(inspectServiceAccountJson(brokenNewlines).parsedVia === "repaired-newlines", "inspect reports repaired-newlines");

const oneLine = JSON.stringify({
  client_email: "sa@x.iam.gserviceaccount.com",
  private_key: "-----BEGIN PRIVATE KEY-----\nABC\n-----END PRIVATE KEY-----\n",
});
const b64Sa = Buffer.from(oneLine, "utf8").toString("base64");
ok(parseServiceAccount(b64Sa)?.client_email === "sa@x.iam.gserviceaccount.com", "parseServiceAccount accepts standard base64 JSON");
ok(inspectServiceAccountJson(b64Sa).parsedVia === "base64", "inspect reports base64");
ok(parseServiceAccount(b64Sa.replace(/\+/g, "-").replace(/\//g, "_"))?.client_email, "parseServiceAccount accepts URL-safe base64 JSON");

const emptyInspect = inspectServiceAccountJson("");
ok(emptyInspect.empty && emptyInspect.parsedVia === "none" && emptyInspect.account === null, "empty value inspects as empty skip");
ok(emptyInspect.jsonParse === "n/a", "empty value does not attempt JSON.parse");

const garbageInspect = inspectServiceAccountJson("not-json");
ok(garbageInspect.jsonParse === "error" && garbageInspect.jsonParseErrorType === "SyntaxError", "garbage JSON records SyntaxError type only");
ok(!String(garbageInspect.jsonParseErrorPosition).includes("not-json"), "inspect does not store the env value as the parse position");

const missingKey = inspectServiceAccountJson(JSON.stringify({ client_email: "sa@x.iam.gserviceaccount.com" }));
ok(missingKey.account === null && missingKey.jsonParse === "ok", "JSON without private_key parses but skips");
ok(missingKey.hasClientEmail && !missingKey.hasPrivateKey, "inspect flags missing private_key without logging it");

const toxicRaw =
  '{"client_email":"sa@x.iam.gserviceaccount.com","private_key":"-----BEGIN PRIVATE KEY-----\nSECRETKEYMATERIAL';
const toxicInspect = inspectServiceAccountJson(toxicRaw);
ok(toxicInspect.account === null, "truncated JSON with raw newlines still skips when unrepairable");
ok(toxicInspect.hasRawNewlines && toxicInspect.startsWithBrace, "toxic inspect reports newline and brace flags");
const toxicLine = formatServiceAccountInspect(toxicInspect);
ok(toxicLine.includes("json_parse=error") && toxicLine.includes("json_parse_error_type=SyntaxError"), "skip summary includes parse type");
ok(!toxicLine.includes("SECRETKEYMATERIAL") && !toxicLine.includes("BEGIN PRIVATE"), "skip summary never includes key material");
ok(!toxicLine.includes("sa@x.iam.gserviceaccount.com"), "skip summary never includes client_email");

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

const toxicSkipLogs = [];
const toxicResult = await recordLeadWarehouse(validated.lead, crm, {
  dryRun: false,
  env: { BQ_SERVICE_ACCOUNT_JSON: toxicRaw },
  fetch: fetchMock,
  log: (msg) => toxicSkipLogs.push(msg),
});
ok(toxicResult.bigquery === "skipped", "unparseable service account JSON skips BigQuery");
ok(
  toxicSkipLogs.some((m) => m.includes("bigquery skipped:") && m.includes("has_raw_newlines=true")),
  "writeBigQuery logs a skip reason"
);
ok(
  toxicSkipLogs.every((m) => !m.includes("SECRETKEYMATERIAL") && !m.includes("BEGIN PRIVATE")),
  "warehouse skip logs never echo PEM material"
);
ok(fetchCalls.length === 0, "unparseable BigQuery JSON does not call fetch");

const repairedLogs = [];
const repairedCalls = [];
const repairedLive = await recordLeadWarehouse(validated.lead, crm, {
  dryRun: false,
  env: { BQ_SERVICE_ACCOUNT_JSON: brokenNewlines },
  fetch: async (url, init) => {
    repairedCalls.push(String(url));
    if (String(url).includes("/insertAll")) return new Response("{}", { status: 200 });
    return new Response("no", { status: 500 });
  },
  googleAccessToken: async () => "ya29.test-token",
  log: (msg) => repairedLogs.push(msg),
});
ok(repairedLive.bigquery === "ok", "repaired newline JSON writes BigQuery");
ok(repairedLogs.some((m) => m.includes("bigquery parsed via repaired-newlines")), "logs which parse path was used");
ok(repairedCalls.some((u) => u.includes("/insertAll")), "repaired JSON still POSTs insertAll");

// --- warehouse happy path uses mocked fetch only ---------------------------

const liveCalls = [];
const liveFetch = async (url, init) => {
  liveCalls.push({
    url: String(url),
    method: init?.method || "GET",
    body: String(init?.body || ""),
    headers: init?.headers || {},
  });
  const u = String(url);
  if (u.includes("/rest/v1/rpc/record_ops_lead") && (init?.method || "GET") === "POST") {
    return new Response(JSON.stringify({ ok: true, lead_id: LEAD_ID, action: "inserted" }), { status: 200 });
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
const rpcCall = liveCalls.find((c) => c.url.includes("/rest/v1/rpc/record_ops_lead"));
ok(Boolean(rpcCall) && rpcCall.method === "POST", "Supabase POST goes to /rest/v1/rpc/record_ops_lead");
let rpcBody = {};
try {
  rpcBody = JSON.parse(rpcCall?.body || "{}");
} catch {
  rpcBody = {};
}
ok(rpcBody.p_lead?.lead_id === LEAD_ID, "RPC body is { p_lead: compacted OpsLeadRow } with lead_id");
ok(rpcBody.p_lead?.client_id === MAAXGEN_CLIENT_ID, "RPC p_lead includes MaaxGen client_id");
ok(rpcCall?.headers?.apikey === "secret", "RPC sends apikey header");
ok(rpcCall?.headers?.Authorization === "Bearer secret", "RPC sends Authorization Bearer service_role");
ok(rpcCall?.headers?.["Content-Type"] === "application/json", "RPC Content-Type is application/json");
ok(
  !("Accept-Profile" in (rpcCall?.headers || {})) && !("Content-Profile" in (rpcCall?.headers || {})),
  "RPC does not send Accept-Profile or Content-Profile (ops stays off the Data API)"
);
ok(
  liveCalls.some((c) => c.url.includes("maaxgen-core") && c.url.includes("touchpoint") && c.url.includes("insertAll")),
  "BigQuery insertAll targets maaxgen-core.analytics.touchpoint"
);
const bqCall = liveCalls.find((c) => c.url.includes("/insertAll"));
let bqBody = {};
try {
  bqBody = JSON.parse(bqCall?.body || "{}");
} catch {
  bqBody = {};
}
ok(Array.isArray(bqBody.rows) && bqBody.rows.length === 2, "insertAll sends first-touch and form_submit rows");
ok(
  bqBody.rows.every((r) => typeof r.json?.metadata === "string"),
  "insertAll row json.metadata is a string (JSON column), not a record object"
);
ok(
  bqBody.rows.every((r) => {
    try {
      const meta = JSON.parse(r.json.metadata);
      return meta.event_id === EVENT_ID && meta.form_id === "contact";
    } catch {
      return false;
    }
  }),
  "both insertAll rows stringify metadata with event_id and form_id"
);
ok(!JSON.stringify(bqBody).includes("google_ads_raw"), "insertAll does not touch google_ads_raw");
ok(!liveCalls.some((c) => c.url.includes("oauth2.googleapis.com")), "injected token skips the Google OAuth HTTP call");
ok(!liveCalls.some((c) => /\/rest\/v1\/lead(\?|$)/.test(c.url)), "no direct POST/PATCH to /rest/v1/lead");

const rpcLogs = [];
const rpcFail = await recordLeadWarehouse(validated.lead, crm, {
  dryRun: false,
  env: {
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "secret",
  },
  fetch: async (url) => {
    if (String(url).includes("/rest/v1/rpc/record_ops_lead")) {
      return new Response(JSON.stringify({ message: "invalid lead_id" }), { status: 400 });
    }
    return new Response("no", { status: 500 });
  },
  log: (msg) => rpcLogs.push(msg),
});
ok(rpcFail.supabase === "error" && rpcFail.bigquery === "skipped", "non-2xx RPC is reported as error, not thrown");
ok(
  rpcLogs.some((m) => /record_ops_lead failed 400/.test(m)),
  "non-2xx RPC response is logged"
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

const insertErrorLogs = [];
const insertErrorResult = await recordLeadWarehouse(validated.lead, crm, {
  dryRun: false,
  env: {
    BQ_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: "sa@x.iam.gserviceaccount.com", private_key: "x" }),
  },
  fetch: async (url) => {
    if (String(url).includes("/insertAll")) {
      return new Response(
        JSON.stringify({
          insertErrors: [
            {
              index: 0,
              errors: [
                {
                  reason: "invalid",
                  location: "metadata",
                  debugInfo: "SECRETKEYMATERIAL",
                  message: "This field: metadata is not a record.",
                },
              ],
            },
          ],
        }),
        { status: 200 }
      );
    }
    return new Response("no", { status: 500 });
  },
  googleAccessToken: async () => "ya29.test-token",
  log: (msg) => insertErrorLogs.push(msg),
});
ok(insertErrorResult.bigquery === "error", "HTTP 200 with insertErrors is warehouse error, not ok");
ok(
  insertErrorLogs.some((m) => /bigquery insertErrors/.test(m) && /metadata is not a record/.test(m)),
  "insertErrors are logged"
);
ok(
  insertErrorLogs.every((m) => !m.includes("SECRETKEYMATERIAL")),
  "insertErrors log omits debugInfo"
);

const truncatedLogs = [];
const truncatedResult = await recordLeadWarehouse(validated.lead, crm, {
  dryRun: false,
  env: {
    BQ_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: "sa@x.iam.gserviceaccount.com", private_key: "x" }),
  },
  fetch: async (url) => {
    if (String(url).includes("/insertAll")) {
      return new Response(
        '{"insertErrors":[{"index":0,"errors":[{"reason":"invalid","debugInfo":"' + "x".repeat(80),
        { status: 200 }
      );
    }
    return new Response("no", { status: 500 });
  },
  googleAccessToken: async () => "ya29.test-token",
  log: (msg) => truncatedLogs.push(msg),
});
ok(truncatedResult.bigquery === "error", "truncated insertErrors body is warehouse error, not ok");
ok(
  truncatedLogs.some((m) => /insertErrors/.test(m) && /truncated/.test(m)),
  "truncated insertErrors is logged as truncated"
);

// --- source contract (submitLead + /api/lead) -------------------------------

const leadSrc = readFileSync(join(root, "src/lib/tracking/lead.ts"), "utf8");
ok(/leadId:\s*attribution\?\.leadId/.test(leadSrc), "submitLead sends attribution.leadId on the request");

const apiSrc = readFileSync(join(root, "src/pages/api/lead.ts"), "utf8");
ok(apiSrc.includes("settleWarehouse"), "/api/lead records the warehouse");
ok(apiSrc.includes("await settleWarehouse(lead, crmPayload, true)"), "dry-run warehouse is dryRun: true");
ok(apiSrc.includes("warehouse supabase="), "/api/lead logs warehouse statuses on every lead");
ok(apiSrc.includes("bqServiceAccountEnvProbe"), "/api/lead probes BQ env source without printing the value");
ok(apiSrc.includes("runtimeProcessEnv"), "/api/lead reads process.env through a computed key");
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

const warehouseSrc = readFileSync(join(root, "src/lib/tracking/warehouse.ts"), "utf8");
ok(warehouseSrc.includes("/rest/v1/rpc/record_ops_lead"), "warehouse.ts calls record_ops_lead RPC");
ok(!/"Accept-Profile"/.test(warehouseSrc) && !/"Content-Profile"/.test(warehouseSrc), "warehouse.ts does not set ops profile headers");
ok(!warehouseSrc.includes("/rest/v1/lead"), "warehouse.ts does not POST/PATCH /rest/v1/lead");
ok(!warehouseSrc.includes("google_ads_raw"), "warehouse.ts does not touch google_ads_raw");
ok(warehouseSrc.includes("serializeTouchpointForInsert"), "warehouse.ts stringifies touchpoint metadata for insertAll");

const setupSrc = readFileSync(join(root, "tracking/SETUP.md"), "utf8");
ok(setupSrc.includes("public.record_ops_lead"), "SETUP.md documents the record_ops_lead RPC");
ok(/must \*\*not\*\* add schema `ops`/i.test(setupSrc) || /Do \*\*not\*\* add schema `ops`/.test(setupSrc), "SETUP.md says not to expose schema ops");
ok(!/Exposed schemas → add `ops`/.test(setupSrc), "SETUP.md has no step to expose ops");

if (failed) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nlead_id + warehouse checks passed");
process.exit(0);
