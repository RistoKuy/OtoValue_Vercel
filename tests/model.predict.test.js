import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileTree, nextNode } from "../lib/tree.js";
import { encodeRow, getModel, loadModel, predictPrice } from "../lib/model.js";
import { parseJson } from "../lib/data.js";

const parity = JSON.parse(readFileSync("tests/fixtures/parity_cases.json", "utf8"));

const NUMERIC = {
  left_children: [1, -1, -1],
  right_children: [2, -1, -1],
  split_indices: [0, 0, 0],
  split_conditions: [10, 1.5, 2.5],
  split_type: [0, 0, 0],
  default_left: [1, 0, 0],
  categories: [],
  categories_nodes: [],
  categories_segments: [],
  categories_sizes: [],
  sum_hessian: [4, 1, 3],
};

const CATEGORICAL = {
  ...NUMERIC,
  split_type: [1, 0, 0],
  default_left: [0, 0, 0],
  categories: [2, 5],
  categories_nodes: [0],
  categories_segments: [0],
  categories_sizes: [2],
};

test("numeric split: x < cond goes left, x == cond goes right", () => {
  const t = compileTree(NUMERIC);
  assert.equal(nextNode(t, 0, Float64Array.of(9.99)), 1);
  assert.equal(nextNode(t, 0, Float64Array.of(10)), 2);
});

test("categorical split: listed codes go right, others left, NaN follows default_left", () => {
  const t = compileTree(CATEGORICAL);
  assert.equal(nextNode(t, 0, Float64Array.of(5)), 2);
  assert.equal(nextNode(t, 0, Float64Array.of(3)), 1);
  assert.equal(nextNode(t, 0, Float64Array.of(NaN)), 2);
});

test("mean value is cover-weighted", () => {
  assert.equal(compileTree(NUMERIC).mean[0], 2.25);
});

test("feature order follows model.json", () => {
  assert.deepEqual(getModel().featureNames, ["year", "km_1", "brand", "machine_type", "location", "brand_type"]);
});

test("encodeRow maps categories to joblib index and unknowns to NaN", () => {
  const x = encodeRow(getModel(), {
    ...parity.cases[0].row,
    machine_type: "Manual",
    brand_type: "Playwright Unknown Model",
  });
  assert.equal(x[3], 1);
  assert.ok(Number.isNaN(x[5]));
});

test("price parity on all 305 fixture cases", () => {
  let maxDiff = 0;
  for (const c of parity.cases) {
    const p = predictPrice(getModel(), encodeRow(getModel(), c.row));
    maxDiff = Math.max(maxDiff, Math.abs(p - c.expected.price));
    assert.ok(Math.abs(Math.max(0, Math.round(p)) - c.expected.predicted_price) <= 1000, c.name);
  }
  console.log(`max price diff Rp${maxDiff}`);
  assert.ok(maxDiff <= 1000);
});

test("fallback-km2 predicts the same price as tipikal", () => {
  const byName = Object.fromEntries(parity.cases.map((c) => [c.name, c]));
  assert.equal(byName["fallback-km2"].expected.price, byName["tipikal"].expected.price);
});

test("loadModel completes under 3000 ms", () => {
  const t0 = performance.now();
  loadModel(
    parseJson(readFileSync("data/runtime/model.json", "utf8")),
    parseJson(readFileSync("data/runtime/categories.json", "utf8"))
  );
  assert.ok(performance.now() - t0 < 3000);
});
