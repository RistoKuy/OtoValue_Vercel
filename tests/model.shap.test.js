import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileTree } from "../lib/tree.js";
import { treeShap } from "../lib/treeshap.js";
import { encodeRow, explain, getModel, predictPrice, predictRow } from "../lib/model.js";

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

test("hand-computed single split: phi = leaf - mean", () => {
  const phi = new Float64Array(1);
  treeShap(compileTree(NUMERIC), Float64Array.of(5), phi);
  assert.ok(Math.abs(phi[0] - -0.75) < 1e-9);
});

test("base value parity on all cases", () => {
  const m = getModel();
  for (const c of parity.cases) {
    assert.ok(Math.abs(explain(m, encodeRow(m, c.row)).base - c.expected.base_value) <= 1000, c.name);
  }
});

test("per-feature SHAP parity on all cases", () => {
  const m = getModel();
  let maxDiff = 0;
  for (const c of parity.cases) {
    const { phi } = explain(m, encodeRow(m, c.row));
    m.featureNames.forEach((f, i) => {
      maxDiff = Math.max(maxDiff, Math.abs(phi[i] - c.expected.shap[f]));
    });
  }
  console.log(`max shap diff Rp${maxDiff}`);
  assert.ok(maxDiff <= 1000);
});

test("additivity: base + sum(phi) equals price", () => {
  const m = getModel();
  for (const c of parity.cases) {
    const x = encodeRow(m, c.row);
    const { base, phi } = explain(m, x);
    assert.ok(Math.abs(base + phi.reduce((a, b) => a + b, 0) - predictPrice(m, x)) <= 1000, c.name);
  }
});

test("predictRow sorts by |shap| and echoes effective inputs", () => {
  const m = getModel();
  const c = parity.cases.find((k) => k.name === "fallback-km2");
  const out = predictRow(m, c.row);
  assert.equal(out.features.length, 6);
  assert.equal(out.features.find((f) => f.feature === "km_1").value, c.row.km_1);
  for (let i = 1; i < 6; i++) {
    assert.ok(Math.abs(out.features[i - 1].shap_value) >= Math.abs(out.features[i].shap_value));
  }
});

test("warm predictRow averages under 50 ms", () => {
  const m = getModel();
  const t0 = performance.now();
  for (const c of parity.cases) {
    predictRow(m, c.row);
  }
  assert.ok((performance.now() - t0) / parity.cases.length < 50);
});
