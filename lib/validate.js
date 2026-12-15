import { getConfig } from "./config.js";

const ALLOWED_FIELDS = new Set(["brand", "brand_type", "machine_type", "location", "year", "km_1", "km_2"]);
const STRING_LIMITS = [
  ["brand", 64],
  ["brand_type", 128],
  ["machine_type", 32],
  ["location", 64],
];

export function parsePredictionRequest(body, cfg = getConfig()) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, detail: "request body must be a JSON object" };
  }

  for (const key of Object.keys(body)) {
    if (!ALLOWED_FIELDS.has(key)) {
      return { ok: false, detail: `unexpected field: ${key}` };
    }
  }

  for (const [field, maxLen] of STRING_LIMITS) {
    const val = body[field];
    if (typeof val !== "string") {
      return { ok: false, detail: `${field} must be a string` };
    }
    if (val.length < 1 || val.length > maxLen) {
      return { ok: false, detail: `${field} must be 1 to ${maxLen} characters` };
    }
  }

  const year = body.year;
  if (typeof year !== "number" || !Number.isInteger(year)) {
    return { ok: false, detail: "year must be an integer" };
  }
  if (year < cfg.minYear || year > cfg.maxYear) {
    return { ok: false, detail: `year must be between ${cfg.minYear} and ${cfg.maxYear}` };
  }

  const km = {};
  for (const field of ["km_1", "km_2"]) {
    const val = body[field];
    if (val === undefined || val === null) {
      km[field] = null;
      continue;
    }
    if (typeof val !== "number" || !Number.isInteger(val)) {
      return { ok: false, detail: `${field} must be an integer` };
    }
    if (val < 0) {
      return { ok: false, detail: `${field} must be >= 0` };
    }
    if (val > cfg.maxKm) {
      return { ok: false, detail: `${field} must be <= ${cfg.maxKm}` };
    }
    km[field] = val;
  }

  const effectiveKm = km.km_1 ?? km.km_2;
  if (effectiveKm === null) {
    return { ok: false, detail: "at least one of km_1, km_2 is required" };
  }

  const payload = {
    brand: body.brand,
    brand_type: body.brand_type,
    machine_type: body.machine_type,
    location: body.location,
    year,
    km_1: km.km_1,
    km_2: km.km_2,
  };

  return {
    ok: true,
    payload,
    row: {
      year,
      km_1: effectiveKm,
      brand: body.brand,
      machine_type: body.machine_type,
      location: body.location,
      brand_type: body.brand_type,
    },
  };
}
