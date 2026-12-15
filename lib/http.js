import { getConfig } from "./config.js";

export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...extraHeaders },
  });
}

export function cachedJson(data, cfg = getConfig()) {
  if (cfg.apiCdnCacheTtl === 0) {
    return json(data, 200, { "cache-control": "no-store" });
  }
  const ttl = cfg.apiCdnCacheTtl;
  return json(data, 200, {
    "cache-control": "public, max-age=0, must-revalidate",
    "vercel-cdn-cache-control": `public, s-maxage=${ttl}, stale-while-revalidate=${ttl}`,
  });
}

export function err(detail, status = 422) {
  return json({ detail }, status, { "cache-control": "no-store" });
}
