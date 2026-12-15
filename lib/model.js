import { readRuntimeJson } from "./data.js";
import { compileTree, leafValue } from "./tree.js";
import { treeShap } from "./treeshap.js";

let cachedModel = null;

export function loadModel(raw, categories) {
  const baseRaw = String(raw.learner.learner_model_param.base_score).replace(/[\[\]]/g, "");
  const baseScore = Math.fround(Number(baseRaw));
  const featureNames = raw.learner.feature_names;
  const featureTypes = raw.learner.feature_types;

  const codes = new Map();
  for (let i = 0; i < featureNames.length; i++) {
    if (featureTypes[i] === "c") {
      const name = featureNames[i];
      codes.set(name, new Map((categories[name] || []).map((v, idx) => [v, idx])));
    }
  }

  const trees = raw.learner.gradient_booster.model.trees.map(compileTree);
  return { baseScore, featureNames, codes, trees };
}

export function getModel() {
  if (!cachedModel) {
    cachedModel = loadModel(readRuntimeJson("model.json"), readRuntimeJson("categories.json"));
  }
  return cachedModel;
}

export function encodeRow(model, row) {
  const x = new Float64Array(model.featureNames.length);
  for (let i = 0; i < model.featureNames.length; i++) {
    const f = model.featureNames[i];
    const catMap = model.codes.get(f);
    if (catMap) {
      const code = catMap.get(row[f]);
      x[i] = code === undefined ? NaN : code;
    } else {
      x[i] = Number(row[f]);
    }
  }
  return x;
}

export function predictPrice(model, x) {
  let p = model.baseScore;
  for (const t of model.trees) {
    p = Math.fround(p + leafValue(t, x));
  }
  return p;
}

export function explain(model, x) {
  const phi = new Float64Array(model.featureNames.length);
  let base = model.baseScore;
  for (const t of model.trees) {
    base += t.mean[0];
    treeShap(t, x, phi);
  }
  return { base, phi };
}

export function predictRow(model, row) {
  const x = encodeRow(model, row);
  const price = predictPrice(model, x);
  const { base, phi } = explain(model, x);
  const features = model.featureNames
    .map((feature, i) => ({
      feature,
      value: row[feature],
      shap_value: phi[i],
    }))
    .sort((a, b) => Math.abs(b.shap_value) - Math.abs(a.shap_value));
  return { price, base, features };
}
