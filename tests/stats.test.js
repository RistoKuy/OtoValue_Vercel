import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeDatasetStats, getListingsRows, parseStatsFilters } from "../lib/stats.js";

const statsExpected = JSON.parse(readFileSync("tests/fixtures/stats_expected.json", "utf8"));

test("matches all 6 Python stats fixture cases", () => {
  const rows = getListingsRows();
  for (const c of statsExpected.cases) {
    const got = computeDatasetStats(rows, c.filters);
    assert.equal(got.seeded, c.expected.seeded);
    assert.equal(got.total, c.expected.total);
    assert.equal(got.price_min, c.expected.price_min);
    assert.equal(got.price_max, c.expected.price_max);
    assert.equal(got.year_min, c.expected.year_min);
    assert.equal(got.year_max, c.expected.year_max);
    assert.equal(got.brands, c.expected.brands);
    assert.equal(got.locations, c.expected.locations);
    if (c.expected.total > 0) {
      assert.ok(Math.abs(got.price_avg - c.expected.price_avg) < 1e-3);
      assert.ok(Math.abs(got.year_avg - c.expected.year_avg) < 1e-6);
      assert.ok(Math.abs(got.km_avg - c.expected.km_avg) < 1e-3);
    }
    assert.deepEqual(got.by_location, c.expected.by_location);
    assert.deepEqual(got.by_year, c.expected.by_year);
    assert.deepEqual(got.by_machine, c.expected.by_machine);
    assert.equal(got.top_brands.length, c.expected.top_brands.length);
    got.top_brands.forEach((b, i) => {
      assert.equal(b.brand, c.expected.top_brands[i].brand);
      assert.equal(b.count, c.expected.top_brands[i].count);
      assert.ok(Math.abs(b.avg_price - c.expected.top_brands[i].avg_price) < 1e-3);
    });
    assert.equal(got.price_histogram.length, c.expected.price_histogram.length);
    got.price_histogram.forEach((b, i) => {
      assert.equal(b.count, c.expected.price_histogram[i].count);
      assert.ok(Math.abs(b.min - c.expected.price_histogram[i].min) < 1e-3);
      assert.ok(Math.abs(b.max - c.expected.price_histogram[i].max) < 1e-3);
    });
  }
});

test("parseStatsFilters rejects out-of-range or non-integer years", () => {
  assert.equal(parseStatsFilters(new URLSearchParams("year_min=abc")).ok, false);
  assert.equal(parseStatsFilters(new URLSearchParams("year_min=1899")).ok, false);
  assert.equal(parseStatsFilters(new URLSearchParams("year_max=2101")).ok, false);
  assert.equal(parseStatsFilters(new URLSearchParams(`brand=${"a".repeat(65)}`)).ok, false);
});

test("parseStatsFilters accepts valid subset", () => {
  assert.deepEqual(parseStatsFilters(new URLSearchParams("brand=Toyota&year_min=2018")), {
    ok: true,
    filters: { brand: "Toyota", year_min: 2018 },
  });
});
