import { cachedJson, err } from "../../../lib/http.js";
import { computeDatasetStats, getListingsRows, parseStatsFilters } from "../../../lib/stats.js";

export function GET(request) {
  const parsed = parseStatsFilters(new URL(request.url).searchParams);
  if (!parsed.ok) {
    return err(parsed.detail, 422);
  }
  return cachedJson(computeDatasetStats(getListingsRows(), parsed.filters));
}
