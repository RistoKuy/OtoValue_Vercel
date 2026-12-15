function readInt(env, key, fallback) {
  const raw = env[key];
  if (raw === undefined || raw === "") return fallback;
  const val = Number(raw);
  if (!Number.isInteger(val)) throw new Error(`${key} must be an integer`);
  return val;
}

export function getConfig(env = process.env) {
  const apiCdnCacheTtl = readInt(env, "API_CDN_CACHE_TTL", 86400);
  if (apiCdnCacheTtl < 0) throw new Error("API_CDN_CACHE_TTL must be >= 0");
  return {
    minYear: readInt(env, "MIN_YEAR", 1930),
    maxYear: readInt(env, "MAX_YEAR", 2026),
    maxKm: readInt(env, "MAX_KM", 1000000),
    runtimeDataDir: env.RUNTIME_DATA_DIR || "data/runtime",
    apiCdnCacheTtl,
  };
}
