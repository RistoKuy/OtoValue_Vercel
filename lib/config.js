function readInt(env, key, fallback) {
  const raw = env[key];
  if (raw === undefined || raw === "") return fallback;
  const val = Number(raw);
  if (!Number.isInteger(val)) throw new Error(`${key} must be an integer`);
  return val;
}

export function getConfig(env = process.env) {
  return {
    minYear: readInt(env, "MIN_YEAR", 1930),
    maxYear: readInt(env, "MAX_YEAR", 2026),
    maxKm: readInt(env, "MAX_KM", 1000000),
    runtimeDataDir: env.RUNTIME_DATA_DIR || "data/runtime",
  };
}
