import { readRuntimeJson } from "./data.js";

let cachedIndex = null;

export function normalizeName(value) {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function buildCompatIndex(rawPairs) {
  const pairs = rawPairs.map(([brand, model]) => [brand, normalizeName(model)]);
  const knownBrands = [...new Set(rawPairs.map(([brand]) => normalizeName(brand)))].sort(
    (a, b) => b.length - a.length
  );
  return { pairs, knownBrands };
}

export function getCompatIndex() {
  if (!cachedIndex) {
    cachedIndex = buildCompatIndex(readRuntimeJson("brand_types.json").pairs);
  }
  return cachedIndex;
}

export function checkBrandType(brand, brandType, index = getCompatIndex()) {
  let name = normalizeName(brandType);
  if (!name) {
    return { is_known: false, matches_brand: false };
  }
  for (const knownBrand of index.knownBrands) {
    if (name.startsWith(`${knownBrand} `)) {
      name = name.slice(knownBrand.length + 1);
      break;
    }
  }
  const matches = new Set();
  for (const [b, model] of index.pairs) {
    if (model === name || model.startsWith(`${name} `)) {
      matches.add(normalizeName(b));
    }
  }
  return {
    is_known: matches.size > 0,
    matches_brand: matches.has(normalizeName(brand)),
  };
}
