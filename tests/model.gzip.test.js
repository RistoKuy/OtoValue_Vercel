import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseJson, readRuntimeGzipJson, readRuntimeJson } from "../lib/data.js";
import { loadModel } from "../lib/model.js";

test("model.json.gz matches source model.json across 100% of trees and nodes", () => {
  const categories = readRuntimeJson("categories.json");
  const srcRaw = parseJson(readFileSync("source/artifacts/xgb-v1/model.json", "utf8"));
  const gzRaw = readRuntimeGzipJson("model.json.gz");

  const srcModel = loadModel(srcRaw, categories);
  const gzModel = loadModel(gzRaw, categories);

  assert.equal(gzModel.baseScore, srcModel.baseScore);
  assert.deepEqual(gzModel.featureNames, srcModel.featureNames);
  assert.equal(gzModel.trees.length, 300);
  assert.equal(gzModel.trees.length, srcModel.trees.length);

  let totalNodes = 0;
  for (let i = 0; i < srcModel.trees.length; i++) {
    const a = srcModel.trees[i];
    const b = gzModel.trees[i];
    totalNodes += a.left.length;
    assert.deepEqual(b.left, a.left);
    assert.deepEqual(b.right, a.right);
    assert.deepEqual(b.feature, a.feature);
    assert.deepEqual(b.cond, a.cond);
    assert.deepEqual(b.defaultLeft, a.defaultLeft);
    assert.deepEqual(b.isCat, a.isCat);
    assert.deepEqual(b.cover, a.cover);
    assert.deepEqual(b.mean, a.mean);
    assert.equal(b.catSets.size, a.catSets.size);
    for (const [nodeId, setA] of a.catSets.entries()) {
      const setB = b.catSets.get(nodeId);
      assert.ok(setB, `missing catSet for tree ${i} node ${nodeId}`);
      assert.deepEqual([...setB], [...setA]);
    }
  }
  assert.equal(totalNodes, 29190);
});

test("loadModel fails fast on unsupported objective, booster, or missing categories", () => {
  const categories = readRuntimeJson("categories.json");
  const baseRaw = readRuntimeGzipJson("model.json.gz");

  const badObjective = structuredClone(baseRaw);
  badObjective.learner.objective.name = "reg:squaredlogerror";
  assert.throws(() => loadModel(badObjective, categories), Error);

  const badBooster = structuredClone(baseRaw);
  badBooster.learner.gradient_booster.name = "dart";
  assert.throws(() => loadModel(badBooster, categories), Error);

  assert.throws(() => loadModel(baseRaw, {}), Error);
});

test("readRuntimeGzipJson does not retain raw JSON in data.js cache", () => {
  const first = readRuntimeGzipJson("model.json.gz");
  const second = readRuntimeGzipJson("model.json.gz");
  assert.notEqual(first, second);
});
