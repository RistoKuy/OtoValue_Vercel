import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

const RUNTIME_DIR = process.env.RUNTIME_DATA_DIR || "data/runtime";

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function sha256(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function totalBytes(dir) {
  let sum = 0;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    sum += st.isDirectory() ? totalBytes(p) : st.size;
  }
  return sum;
}

test("manifest model_version comes from training_config", () => {
  const manifest = readJson(join(RUNTIME_DIR, "manifest.json"));
  const rawTrainingConfig = readFileSync("source/artifacts/xgb-v1/training_config.json", "utf8");
  const trainingConfig = JSON.parse(rawTrainingConfig.replace(/:\s*NaN\b/g, ": null"));
  assert.equal(manifest.model_version, trainingConfig.model_version);
  assert.equal(manifest.model_name, "xgboost");
  assert.deepEqual(manifest.features, ["year", "km_1", "brand", "machine_type", "location", "brand_type"]);
  assert.equal(manifest.listing_rows, 21553);
});

test("categories keep preprocessor sizes and order", () => {
  const categories = readJson(join(RUNTIME_DIR, "categories.json"));
  assert.deepEqual(
    Object.fromEntries(Object.entries(categories).map(([k, v]) => [k, v.length])),
    { brand: 46, machine_type: 2, location: 20, brand_type: 1743 }
  );
  assert.deepEqual(categories.machine_type, ["Automatic", "Manual"]);
});

test("model.json and metrics.json are byte copies of source", () => {
  const manifest = readJson(join(RUNTIME_DIR, "manifest.json"));
  assert.equal(sha256(join(RUNTIME_DIR, "model.json")), sha256("source/artifacts/xgb-v1/model.json"));
  assert.equal(manifest.model_sha256, sha256("source/artifacts/xgb-v1/model.json"));
  assert.equal(sha256(join(RUNTIME_DIR, "metrics.json")), sha256("source/artifacts/xgb-v1/metrics.json"));
});

test("model.json.gz is pruned, NaN-free, below 1 MB, and matches manifest sha256", () => {
  const manifest = readJson(join(RUNTIME_DIR, "manifest.json"));
  const gzPath = join(RUNTIME_DIR, "model.json.gz");
  assert.ok(statSync(gzPath).size < 1024 * 1024);
  assert.equal(manifest.model_gz_sha256, sha256(gzPath));

  const parsed = JSON.parse(gunzipSync(readFileSync(gzPath)).toString("utf8"));
  const firstTree = parsed.learner.gradient_booster.model.trees[0];
  for (const dropped of ["base_weights", "loss_changes", "parents", "id", "tree_param"]) {
    assert.equal(dropped in firstTree, false);
  }
});

test("listings hold 21553 integer-typed rows", () => {
  const listings = readJson(join(RUNTIME_DIR, "listings.json"));
  assert.deepEqual(listings.columns, ["brand", "machine_type", "location", "year", "km_1", "price"]);
  assert.equal(listings.rows.length, 21553);
  for (const r of listings.rows) {
    assert.equal(r.length, 6);
    assert.ok([r[3], r[4], r[5]].every(Number.isInteger));
  }
});

test("brand_types pairs are distinct and sorted", () => {
  const brandTypes = readJson(join(RUNTIME_DIR, "brand_types.json"));
  const keys = brandTypes.pairs.map((p) => JSON.stringify(p));
  assert.equal(new Set(keys).size, keys.length);
  const sorted = [...brandTypes.pairs].sort((a, b) =>
    a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0
  );
  assert.deepEqual(brandTypes.pairs, sorted);
});

test("runtime data stays below 60 MB", () => {
  assert.ok(totalBytes(RUNTIME_DIR) < 60 * 1024 * 1024);
});
