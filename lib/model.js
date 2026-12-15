import { readRuntimeGzipJson, readRuntimeJson } from "./data.js";
import { compileTree, leafValue } from "./tree.js";
import { treeShap } from "./treeshap.js";

let cachedModel = null;

export function loadModel(raw, categories) {
  const learner = raw?.learner;
  const objective = learner?.objective?.name;
  if (objective !== "reg:squarederror") {
    throw new Error(`unsupported xgboost objective: ${objective}`);
  }
  const booster = learner?.gradient_booster?.name;
  if (booster !== "gbtree") {
    throw new Error(`unsupported xgboost booster: ${booster}`);
  }

  const baseRaw = String(learner.learner_model_param.base_score).replace(/[\[\]]/g, "");
  const baseScore = Math.fround(Number(baseRaw));
  const featureNames = learner.feature_names;
  const featureTypes = learner.feature_types;
  if (!Array.isArray(featureNames) || !Array.isArray(featureTypes) || featureNames.length !== featureTypes.length) {
    throw new Error("invalid model feature schema");
  }

  const codes = new Map();
  for (let i = 0; i < featureNames.length; i++) {
    if (featureTypes[i] === "c") {
      const name = featureNames[i];
      const list = categories?.[name];
      if (!Array.isArray(list) || list.length === 0) {
        throw new Error(`missing categories for feature: ${name}`);
      }
      codes.set(name, new Map(list.map((v, idx) => [v, idx])));
    }
  }

  const trees = learner.gradient_booster.model.trees.map(compileTree);
  return { baseScore, featureNames, codes, trees };
}

export function getModel() {
  if (!cachedModel) {
    cachedModel = loadModel(readRuntimeGzipJson("model.json.gz"), readRuntimeJson("categories.json"));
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
