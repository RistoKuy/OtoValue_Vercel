import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { GET as healthGet } from "../api/v1/health.js";
import { POST as predictionsPost } from "../api/v1/predictions.js";
import { GET as activeModelGet } from "../api/v1/models/active.js";
import { GET as statsGet } from "../api/v1/stats/dataset.js";
import { GET as compatGet } from "../api/v1/brand-types/compatibility.js";
import { getConfig } from "../lib/config.js";
import { cachedJson } from "../lib/http.js";

const parity = JSON.parse(readFileSync("tests/fixtures/parity_cases.json", "utf8"));
const tipikal = parity.cases.find((c) => c.name === "tipikal");
const asing = parity.cases.find((c) => c.name === "asing");
const fallbackKm2 = parity.cases.find((c) => c.name === "fallback-km2");

function walkJs(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkJs(p));
    else if (entry.name.endsWith(".js")) out.push(p.replace(/\\/g, "/"));
  }
  return out;
}

test("GET /health returns ok and xgb-v1", async () => {
  const res = await healthGet(new Request("http://test/api/v1/health"));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const body = await res.json();
  assert.equal(body.status, "ok");
  assert.equal(body.model_version, "xgb-v1");
});

test("GET /models/active returns xgboost metadata and test metrics", async () => {
  const res = await activeModelGet(new Request("http://test/api/v1/models/active"));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "public, max-age=0, must-revalidate");
  assert.equal(res.headers.get("vercel-cdn-cache-control"), "public, s-maxage=86400, stale-while-revalidate=86400");
  const body = await res.json();
  assert.equal(body.model_name, "xgboost");
  assert.equal(body.active, true);
  assert.equal(body.metrics.test.n_test, 4311);
});

test("POST /predictions valid payload returns IDR price and 6 SHAP features", async () => {
  const res = await predictionsPost(
    new Request("http://test/api/v1/predictions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(tipikal.payload),
    })
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const body = await res.json();
  assert.equal(body.currency, "IDR");
  assert.match(body.prediction_id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.equal(body.explanation.features.length, 6);
  assert.ok(Math.abs(body.predicted_price - tipikal.expected.predicted_price) <= 1000);
});

test("POST /predictions unknown location and brand_type returns 200", async () => {
  const res = await predictionsPost(
    new Request("http://test/api/v1/predictions", {
      method: "POST",
      body: JSON.stringify(asing.payload),
    })
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.predicted_price >= 0);
});

test("POST /predictions km_2 fallback matches tipikal price", async () => {
  const res = await predictionsPost(
    new Request("http://test/api/v1/predictions", {
      method: "POST",
      body: JSON.stringify(fallbackKm2.payload),
    })
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(Math.abs(body.predicted_price - tipikal.expected.predicted_price) <= 1000);
});

test("POST /predictions rejects malformed JSON, array, null, and extra fields with 422", async () => {
  for (const raw of ["{bad", "[]", "null", JSON.stringify({ ...tipikal.payload, color: "red" })]) {
    const res = await predictionsPost(
      new Request("http://test/api/v1/predictions", { method: "POST", body: raw })
    );
    assert.equal(res.status, 422);
    assert.equal(res.headers.get("cache-control"), "no-store");
    const body = await res.json();
    assert.equal(typeof body.detail, "string");
  }
});

test("GET /stats/dataset returns 21553 listings and 12 histogram buckets", async () => {
  const res = await statsGet(new Request("http://test/api/v1/stats/dataset"));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "public, max-age=0, must-revalidate");
  assert.equal(res.headers.get("vercel-cdn-cache-control"), "public, s-maxage=86400, stale-while-revalidate=86400");
  const body = await res.json();
  assert.equal(body.total, 21553);
  assert.equal(body.price_histogram.length, 12);
});

test("GET /stats/dataset with empty match returns total 0 and seeded true", async () => {
  const res = await statsGet(new Request("http://test/api/v1/stats/dataset?brand=Tidak+Ada"));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.total, 0);
  assert.equal(body.seeded, true);
});

test("GET /stats/dataset rejects non-integer year_min with 422", async () => {
  const res = await statsGet(new Request("http://test/api/v1/stats/dataset?year_min=abc"));
  assert.equal(res.status, 422);
});

test("GET /brand-types/compatibility returns mismatch and rejects blank", async () => {
  const res = await compatGet(
    new Request("http://test/api/v1/brand-types/compatibility?brand=Geely&brand_type=Avanza")
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "public, max-age=0, must-revalidate");
  assert.equal(res.headers.get("vercel-cdn-cache-control"), "public, s-maxage=86400, stale-while-revalidate=86400");
  assert.deepEqual(await res.json(), { is_known: true, matches_brand: false });

  const bad = await compatGet(
    new Request("http://test/api/v1/brand-types/compatibility?brand=Honda&brand_type=")
  );
  assert.equal(bad.status, 422);
  assert.equal(bad.headers.get("cache-control"), "no-store");
});

test("API_CDN_CACHE_TTL=0 disables CDN cache and negative throws", () => {
  assert.equal(getConfig({ API_CDN_CACHE_TTL: "0" }).apiCdnCacheTtl, 0);
  const res = cachedJson({ ok: true }, { apiCdnCacheTtl: 0 });
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("vercel-cdn-cache-control"), null);
  assert.throws(() => getConfig({ API_CDN_CACHE_TTL: "-1" }), Error);
  assert.throws(() => getConfig({ API_CDN_CACHE_TTL: "abc" }), Error);
});

test("vercel.json is valid and configures every api/v1 function", () => {
  const cfg = JSON.parse(readFileSync("vercel.json", "utf8"));
  assert.equal(cfg.outputDirectory, "frontend/dist");
  for (const fnPath of walkJs("api/v1")) {
    assert.ok(cfg.functions[fnPath], `missing vercel.json functions entry for ${fnPath}`);
  }
  const assetsRule = (cfg.headers || []).find((h) => h.source === "/assets/(.*)");
  assert.ok(assetsRule, "missing /assets/(.*) headers rule in vercel.json");
  const cc = (assetsRule.headers || []).find((h) => h.key.toLowerCase() === "cache-control");
  assert.equal(cc?.value, "public, max-age=31536000, immutable");
});
