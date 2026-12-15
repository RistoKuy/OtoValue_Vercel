import test from "node:test";
import assert from "node:assert/strict";
import {
  checkBrandTypeCompatibility,
  createPrediction,
  getActiveModel,
  getDatasetStats,
  getHealth,
} from "../frontend/src/services/api.js";

const origFetch = globalThis.fetch;

test.afterEach(() => {
  globalThis.fetch = origFetch;
});

test("cachedGet deduplicates parallel in-flight requests and caches resolved result", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    await new Promise((r) => setTimeout(r, 15));
    return new Response(JSON.stringify({ model_version: "xgb-v1" }), { status: 200 });
  };

  const [a, b] = await Promise.all([getActiveModel(), getActiveModel()]);
  const c = await getActiveModel();
  assert.equal(calls, 1);
  assert.deepEqual(a, { model_version: "xgb-v1" });
  assert.deepEqual(b, a);
  assert.deepEqual(c, a);
});

test("cachedGet evicts rejected promise so retry issues a fresh fetch", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    if (calls === 1) {
      return new Response(JSON.stringify({ detail: "temporary error" }), { status: 500 });
    }
    return new Response(JSON.stringify({ is_known: true, matches_brand: true }), { status: 200 });
  };

  await assert.rejects(() => checkBrandTypeCompatibility("Toyota", "FailOnce"), /temporary error/);
  const ok = await checkBrandTypeCompatibility("Toyota", "FailOnce");
  assert.equal(calls, 2);
  assert.deepEqual(ok, { is_known: true, matches_brand: true });
});

test("cachedGet isolates AbortSignal per caller without aborting shared fetch", async () => {
  let calls = 0;
  globalThis.fetch = async (_url, init) => {
    calls++;
    await new Promise((r) => setTimeout(r, 30));
    if (init?.signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    return new Response(JSON.stringify({ total: 21553 }), { status: 200 });
  };

  const ctrl = new AbortController();
  const p1 = getDatasetStats({ brand: "Honda" }, { signal: ctrl.signal });
  const p2 = getDatasetStats({ brand: "Honda" });
  ctrl.abort();

  await assert.rejects(() => p1, Error);
  const res2 = await p2;
  assert.equal(calls, 1);
  assert.deepEqual(res2, { total: 21553 });
});

test("getDatasetStats sorts query keys deterministically", async () => {
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(url);
    return new Response(JSON.stringify({ total: 100 }), { status: 200 });
  };

  await getDatasetStats({ year_min: 2020, brand: "Toyota" });
  await getDatasetStats({ brand: "Toyota", year_min: 2020 });
  assert.equal(urls.length, 1);
  assert.equal(urls[0], "/api/v1/stats/dataset?brand=Toyota&year_min=2020");
});

test("getHealth and createPrediction are never cached", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  await getHealth();
  await getHealth();
  await createPrediction({ brand: "Toyota" });
  await createPrediction({ brand: "Toyota" });
  assert.equal(calls, 4);
});
