import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkBrandType, normalizeName } from "../lib/compat.js";

const compatExpected = JSON.parse(readFileSync("tests/fixtures/compat_expected.json", "utf8"));

test("normalizeName strips punctuation and collapses spaces", () => {
  assert.equal(normalizeName("  City-1.5_E / Sedan!! "), "city 1 5 e sedan");
  assert.equal(normalizeName("___"), "");
});

test("matches all 10 Python fixture cases", () => {
  for (const c of compatExpected.cases) {
    assert.deepEqual(checkBrandType(c.brand, c.brand_type), c.expected, `${c.brand} / ${c.brand_type}`);
  }
});

test("punctuation-only brand_type is unknown", () => {
  assert.deepEqual(checkBrandType("Honda", "---"), { is_known: false, matches_brand: false });
});
