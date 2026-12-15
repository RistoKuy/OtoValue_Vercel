import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

test("parity fixture has 300 test rows and 5 named scenarios", () => {
  const parity = readJson("tests/fixtures/parity_cases.json");
  assert.equal(parity.cases.length, 305);
  assert.equal(new Set(parity.cases.map((c) => c.name)).size, 305);
  for (const name of ["tipikal", "km-ekstrem", "tahun-tua", "asing", "fallback-km2"]) {
    assert.ok(parity.cases.some((c) => c.name === name), `missing scenario ${name}`);
  }
  for (const c of parity.cases) {
    assert.deepEqual(
      Object.keys(c.expected.shap).sort(),
      ["brand", "brand_type", "km_1", "location", "machine_type", "year"]
    );
  }
});

test("stats fixture covers 6 filter sets including empty results", () => {
  const stats = readJson("tests/fixtures/stats_expected.json");
  assert.equal(stats.cases.length, 6);
  assert.ok(stats.cases.some((c) => c.expected.total === 0));
  assert.equal(stats.cases.find((c) => Object.keys(c.filters).length === 0).expected.total, 21553);
});

test("compat fixture pins the parent E2E mismatches", () => {
  const compat = readJson("tests/fixtures/compat_expected.json");
  const find = (b, t) => compat.cases.find((c) => c.brand === b && c.brand_type === t).expected;
  assert.deepEqual(find("Geely", "Avanza"), { is_known: true, matches_brand: false });
  assert.deepEqual(find("Datsun", "Honda City"), { is_known: true, matches_brand: false });
  assert.deepEqual(find("Honda", "Playwright Unknown Model"), { is_known: false, matches_brand: false });
});
