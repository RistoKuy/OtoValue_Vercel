import test from "node:test";
import assert from "node:assert/strict";
import { getConfig } from "../lib/config.js";
import { parsePredictionRequest } from "../lib/validate.js";

const VALID = {
  brand: "Honda",
  brand_type: "City 1.5 E Sedan",
  machine_type: "Automatic",
  location: "DKI Jakarta",
  year: 2021,
  km_1: 45000,
  km_2: null,
};

test("accepts a valid payload", () => {
  const res = parsePredictionRequest(VALID);
  assert.equal(res.ok, true);
  assert.equal(res.row.km_1, 45000);
});

test("falls back to km_2", () => {
  const res = parsePredictionRequest({ ...VALID, km_1: null, km_2: 50000 });
  assert.equal(res.ok, true);
  assert.equal(res.row.km_1, 50000);
  assert.equal(res.payload.km_1, null);
});

test("treats missing km fields as null", () => {
  const body = { ...VALID };
  delete body.km_2;
  const res = parsePredictionRequest(body);
  assert.equal(res.ok, true);
  assert.equal(res.payload.km_2, null);
});

test("requires one kilometer", () => {
  const res = parsePredictionRequest({ ...VALID, km_1: null, km_2: null });
  assert.equal(res.ok, false);
  assert.equal(res.detail, "at least one of km_1, km_2 is required");
});

test("rejects year below MIN_YEAR", () => {
  const res = parsePredictionRequest({ ...VALID, year: 1929 });
  assert.equal(res.ok, false);
  assert.equal(res.detail, "year must be between 1930 and 2026");
});

test("rejects year above MAX_YEAR", () => {
  const res = parsePredictionRequest({ ...VALID, year: 2027 });
  assert.equal(res.ok, false);
  assert.equal(res.detail, "year must be between 1930 and 2026");
});

test("rejects string year", () => {
  const res = parsePredictionRequest({ ...VALID, year: "2015" });
  assert.equal(res.ok, false);
  assert.equal(res.detail, "year must be an integer");
});

test("rejects fractional year", () => {
  const res = parsePredictionRequest({ ...VALID, year: 2015.5 });
  assert.equal(res.ok, false);
  assert.equal(res.detail, "year must be an integer");
});

test("rejects negative km", () => {
  const res = parsePredictionRequest({ ...VALID, km_1: -1 });
  assert.equal(res.ok, false);
  assert.equal(res.detail, "km_1 must be >= 0");
});

test("rejects km above MAX_KM", () => {
  const res = parsePredictionRequest({ ...VALID, km_1: 1000001 });
  assert.equal(res.ok, false);
  assert.equal(res.detail, "km_1 must be <= 1000000");
});

test("rejects non-integer km_2", () => {
  const res = parsePredictionRequest({ ...VALID, km_2: "abc" });
  assert.equal(res.ok, false);
  assert.equal(res.detail, "km_2 must be an integer");
});

test("rejects extra fields", () => {
  const res = parsePredictionRequest({ ...VALID, color: "red" });
  assert.equal(res.ok, false);
  assert.equal(res.detail, "unexpected field: color");
});

test("rejects empty brand", () => {
  const res = parsePredictionRequest({ ...VALID, brand: "" });
  assert.equal(res.ok, false);
  assert.equal(res.detail, "brand must be 1 to 64 characters");
});

test("rejects long brand_type", () => {
  const res = parsePredictionRequest({ ...VALID, brand_type: "x".repeat(129) });
  assert.equal(res.ok, false);
  assert.equal(res.detail, "brand_type must be 1 to 128 characters");
});

test("rejects non-string brand", () => {
  const res = parsePredictionRequest({ ...VALID, brand: 123 });
  assert.equal(res.ok, false);
  assert.equal(res.detail, "brand must be a string");
});

test("rejects non-object bodies", () => {
  for (const body of [null, [], "x"]) {
    const res = parsePredictionRequest(body);
    assert.equal(res.ok, false);
    assert.equal(res.detail, "request body must be a JSON object");
  }
});

test("uses injected bounds", () => {
  const res = parsePredictionRequest(
    { ...VALID, year: 1999 },
    { minYear: 2000, maxYear: 2026, maxKm: 1000000 }
  );
  assert.equal(res.ok, false);
  assert.equal(res.detail, "year must be between 2000 and 2026");
});

test("getConfig reads env", () => {
  assert.equal(getConfig({ MIN_YEAR: "1950" }).minYear, 1950);
});
