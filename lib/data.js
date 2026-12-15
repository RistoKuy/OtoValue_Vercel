import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { getConfig } from "./config.js";

const cache = new Map();

export function parseJson(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    // XGBoost model.json emits bare NaN tokens in split_conditions for categorical nodes.
    return JSON.parse(raw.replace(/(?<=[:\[,])\s*NaN\b/g, "null"));
  }
}

export function readRuntimeJson(name, cfg = getConfig()) {
  const filePath = resolve(process.cwd(), cfg.runtimeDataDir, name);
  if (!cache.has(filePath)) {
    cache.set(filePath, parseJson(readFileSync(filePath, "utf8")));
  }
  return cache.get(filePath);
}
