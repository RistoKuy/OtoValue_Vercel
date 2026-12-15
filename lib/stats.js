import { readRuntimeJson } from "./data.js";

let cachedRows = null;

function cmpCodepoint(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function getListingsRows() {
  if (!cachedRows) {
    cachedRows = readRuntimeJson("listings.json").rows;
  }
  return cachedRows;
}

export function parseStatsFilters(params) {
  const filters = {};
  for (const [key, maxLen] of [
    ["brand", 64],
    ["location", 64],
    ["machine_type", 32],
  ]) {
    const val = params.get(key);
    if (val !== null && val !== "") {
      if (val.length > maxLen) {
        return { ok: false, detail: `${key} must be at most ${maxLen} characters` };
      }
      filters[key] = val;
    }
  }
  for (const key of ["year_min", "year_max"]) {
    const raw = params.get(key);
    if (raw !== null && raw !== "") {
      if (!/^-?\d+$/.test(raw)) {
        return { ok: false, detail: `${key} must be an integer` };
      }
      const n = Number(raw);
      if (n < 1900 || n > 2100) {
        return { ok: false, detail: `${key} must be between 1900 and 2100` };
      }
      filters[key] = n;
    }
  }
  return { ok: true, filters };
}

export function computeDatasetStats(rows, filters = {}, bins = 12) {
  const seeded = rows.length > 0;
  const cleanFilters = Object.fromEntries(Object.entries(filters).filter(([, v]) => v != null));

  const filtered = [];
  for (const r of rows) {
    if (filters.brand && r[0] !== filters.brand) continue;
    if (filters.machine_type && r[1] !== filters.machine_type) continue;
    if (filters.location && r[2] !== filters.location) continue;
    if (filters.year_min != null && r[3] < filters.year_min) continue;
    if (filters.year_max != null && r[3] > filters.year_max) continue;
    filtered.push(r);
  }

  const total = filtered.length;
  if (total === 0) {
    return {
      seeded,
      filters: cleanFilters,
      total: 0,
      price_min: null,
      price_avg: null,
      price_max: null,
      year_min: null,
      year_avg: null,
      year_max: null,
      km_avg: null,
      brands: 0,
      locations: 0,
      top_brands: [],
      by_location: [],
      by_year: [],
      by_machine: [],
      price_histogram: [],
    };
  }

  let priceMin = Infinity;
  let priceMax = -Infinity;
  let priceSum = 0;
  let yearMin = Infinity;
  let yearMax = -Infinity;
  let yearSum = 0;
  let kmSum = 0;

  const brandAgg = new Map();
  const locCounts = new Map();
  const yearCounts = new Map();
  const machineCounts = new Map();

  for (const [b, m, loc, y, km, p] of filtered) {
    if (p < priceMin) priceMin = p;
    if (p > priceMax) priceMax = p;
    priceSum += p;
    if (y < yearMin) yearMin = y;
    if (y > yearMax) yearMax = y;
    yearSum += y;
    kmSum += km;

    const ba = brandAgg.get(b);
    if (ba) {
      ba[0] += 1;
      ba[1] += p;
    } else {
      brandAgg.set(b, [1, p]);
    }
    locCounts.set(loc, (locCounts.get(loc) || 0) + 1);
    yearCounts.set(y, (yearCounts.get(y) || 0) + 1);
    machineCounts.set(m, (machineCounts.get(m) || 0) + 1);
  }

  const top_brands = [...brandAgg.entries()]
    .sort((a, b) => b[1][0] - a[1][0] || cmpCodepoint(a[0], b[0]))
    .slice(0, 10)
    .map(([brand, [count, sum]]) => ({ brand, count, avg_price: sum / count }));

  const by_location = [...locCounts.keys()]
    .sort(cmpCodepoint)
    .map((location) => ({ location, count: locCounts.get(location) }));

  const by_year = [...yearCounts.keys()]
    .sort((a, b) => a - b)
    .map((year) => ({ year, count: yearCounts.get(year) }));

  const by_machine = [...machineCounts.keys()]
    .sort(cmpCodepoint)
    .map((machine_type) => ({ machine_type, count: machineCounts.get(machine_type) }));

  const width = Math.max(1, (priceMax - priceMin) / bins);
  const price_histogram = Array.from({ length: bins }, (_, i) => ({
    min: priceMin + i * width,
    max: priceMin + (i + 1) * width,
    count: 0,
  }));
  for (const r of filtered) {
    const idx = Math.min(bins - 1, Math.floor((r[5] - priceMin) / width));
    price_histogram[idx].count += 1;
  }

  return {
    seeded,
    filters: cleanFilters,
    total,
    price_min: priceMin,
    price_avg: priceSum / total,
    price_max: priceMax,
    year_min: yearMin,
    year_avg: yearSum / total,
    year_max: yearMax,
    km_avg: kmSum / total,
    brands: brandAgg.size,
    locations: locCounts.size,
    top_brands,
    by_location,
    by_year,
    by_machine,
    price_histogram,
  };
}
