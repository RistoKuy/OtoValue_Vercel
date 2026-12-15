import test from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

function walkFiles(dir, exts) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(p, exts));
    else if (exts.some((ext) => entry.name.endsWith(ext))) out.push(p);
  }
  return out;
}

test("vite.config.js builds single entry without developer.html", () => {
  const cfg = readFileSync("frontend/vite.config.js", "utf8");
  assert.ok(!cfg.includes("developer.html"));
});

test("index.html has no em dash", () => {
  assert.ok(!readFileSync("frontend/index.html", "utf8").includes("\u2014"));
});

test("api.js exports only the five public User Portal functions", () => {
  const src = readFileSync("frontend/src/services/api.js", "utf8");
  for (const removed of ["listDatasets", "uploadDataset", "rollbackToBaseline", "getOverview", "swaggerUrl", "getPrediction"]) {
    assert.ok(!src.includes(removed), `unexpected developer helper: ${removed}`);
  }
  for (const kept of ["getHealth", "getActiveModel", "getDatasetStats", "checkBrandTypeCompatibility", "createPrediction"]) {
    assert.ok(src.includes(kept), `missing public helper: ${kept}`);
  }
});

test("DataDashboard empty state does not reference seed_db.py or DATABASE_URL", () => {
  const src = readFileSync("frontend/src/pages/DataDashboard.jsx", "utf8");
  assert.ok(!src.includes("seed_db.py") && !src.includes("DATABASE_URL"));
});

test("zero emoji and zero hardcoded localhost URLs in frontend/src", () => {
  const emojiRe = /[\u{10000}-\u{10FFFF}]/u;
  const localhostRe = /https?:\/\/(localhost|127\.0\.0\.1)/;
  for (const file of walkFiles("frontend/src", [".js", ".jsx", ".css"])) {
    const text = readFileSync(file, "utf8");
    assert.ok(!emojiRe.test(text), `emoji found in ${file}`);
    assert.ok(!localhostRe.test(text), `hardcoded localhost URL found in ${file}`);
  }
});

test("VehicleForm checks brand/type compatibility before prediction", () => {
  const form = readFileSync("frontend/src/components/VehicleForm.jsx", "utf8");
  const idx = (s) => form.indexOf(s);
  assert.ok(idx("await checkBrandTypeCompatibility") !== -1);
  assert.ok(idx("await checkBrandTypeCompatibility") < idx("check.is_known && !check.matches_brand"));
  assert.ok(idx("check.is_known && !check.matches_brand") < idx("onSubmit(payload)"));
});

test("frontend production build succeeds with single entry", () => {
  execSync("npm --prefix frontend run build", { stdio: "pipe" });
  assert.ok(existsSync("frontend/dist/index.html"));
  assert.ok(!existsSync("frontend/dist/developer.html"));
});
