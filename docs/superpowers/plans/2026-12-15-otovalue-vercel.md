# OtoValue Vercel (Option B) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run the full public OtoValue User Portal (prediction + Tree SHAP explanation + data dashboard) on Vercel Hobby with zero servers, zero database, and prediction output identical to the parent XGBoost model `xgb-v1`.

**Architecture:** A one-time Python export turns the frozen parent artifact (`model.json`, `preprocessing.joblib`, `metrics.json`) and `dataset.csv` into static JSON under `data/runtime/`. Five Vercel Functions (Node.js 22, plain JavaScript ESM, zero npm dependencies) read that JSON: one walks the 300 XGBoost trees and runs Tree SHAP, the others serve model metadata, dataset statistics, and brand/type compatibility. The React User Portal copied from the parent is built by Vite and served as static files from the same Vercel project, so all API calls stay same-origin at `/api/v1`.

**Tech Stack:** Node.js 22 (`node:test`, `node:fs`, Web `Request`/`Response`, `crypto.randomUUID`), Vercel Functions + `vercel.json`, React 18 + Vite 6 + Tailwind CSS 4, Python 3.11 offline tooling (XGBoost 2.1.3, pandas 2.2.3, NumPy 1.26.4, scikit-learn 1.9.0, joblib 1.4.2), Playwright 1.55.0 (Python) + pytest 8.3.4.

**Spec:** This plan has no separate design doc. The design was settled in conversation on 15 Dec 2026 and is recorded in [AGENTS.md](../../../AGENTS.md) (sections "Primary Project Goals", "Architecture Contract", "Rule Implementasi Kunci"). The parent contract lives in `C:\Projects\XAI_Car_CP\AGENTS.md` and `C:\Projects\XAI_Car_CP\backend\app\` (read-only reference).

---

## Context for the implementer

### What already exists in this directory (copied 15 Dec 2026)

| Path | Origin in parent | State |
|---|---|---|
| `source/artifacts/xgb-v1/*` (6 files) | `artifacts/models/xgboost/xgb-v1/` | Frozen. Never edit. |
| `source/dataset.csv` | `dataset.csv` | Frozen. Never edit. |
| `tools/app/ml/categorical_preprocessor.py` + empty `tools/app/__init__.py`, `tools/app/ml/__init__.py` | `backend/app/ml/categorical_preprocessor.py` | Needed so `joblib.load` can unpickle `app.ml.categorical_preprocessor.CategoricalPreprocessor`. Never edit. |
| `frontend/` (User Portal only) | `frontend/` minus `developer.html`, `src/developer/`, `src/pages/developer/`, `src/layouts/`, `Dockerfile`, `nginx.conf`, `.dockerignore`, `node_modules`, `dist` | Needs Task 9 edits. |
| `tests/e2e/test_user_portal.py` | `testing/4_functional_testing.py` | Unmodified copy. Task 10 trims it. |
| `docs/views/*` | `docs/views/` (user screenshots, no admin, no swagger) | Visual reference only. |
| `AGENTS.md`, `README.md` | Adapted | Keep in sync every task. |

### Facts about the artifact (verified 15 Dec 2026 with the parent `.venv`)

- `model.json`: XGBoost 2.1.3 JSON, 21.019.853 bytes, objective `reg:squarederror`, `learner_model_param.base_score = "3.1321706E8"`, 300 trees, `num_feature = 6`.
- `learner.feature_names = ["year", "km_1", "brand", "machine_type", "location", "brand_type"]`, `feature_types = ["int", "int", "c", "c", "c", "c"]`. Feature index `i` in every tree refers to this order.
- Each tree has keys `base_weights, categories, categories_nodes, categories_segments, categories_sizes, default_left, id, left_children, loss_changes, parents, right_children, split_conditions, split_indices, split_type, sum_hessian, tree_param`.
- `preprocessing.joblib` categories sizes: `brand=46`, `machine_type=2` (`["Automatic", "Manual"]`), `location=20`, `brand_type=1743`. List index = XGBoost category code. Unknown value = missing.
- `metrics.json`: `{"test": {"mae": 25446042.0, "rmse": 52997228.33554766, "mape": 8.397465967432401, "r2": 0.9370558857917786, "n_test": 4311}}`.
- Dashboard rows: `dataset.csv` filtered to `listing__type in {"Bekas", "Used"}` with no dedupe = 21.553 rows (same rows the parent seeds into `listings`).

### XGBoost semantics the JavaScript must reproduce

- Leaf node: `left_children[n] == -1`. Leaf value: `split_conditions[n]`. Do not use `base_weights` for leaf output.
- Numeric split: `Math.fround(x) < Math.fround(split_conditions[n])` goes to `left_children[n]`, else `right_children[n]`.
- Categorical split (`split_type[n] == 1`): the node's category list is `categories.slice(seg, seg + size)` where `k = categories_nodes.indexOf(n)`, `seg = categories_segments[k]`, `size = categories_sizes[k]`. A code contained in that list goes RIGHT; any other valid code goes LEFT.
- Missing value (`NaN`, only from unknown categories): go to `default_left[n] ? left : right`.
- Prediction: `p = Math.fround(base_score)`, then for each tree in order `p = Math.fround(p + leafValue)`.
- Node cover: `sum_hessian[n]`. Node mean value: leaf value at leaves, else `(mean(left) * cover(left) + mean(right) * cover(right)) / cover(n)`.
- `pred_contribs` bias column = `base_score + sum over trees of mean(root)`. Per-feature contributions = path-dependent Tree SHAP (Lundberg et al. 2018, Algorithm 2), as implemented in XGBoost `src/tree/tree_model.cc` `RegTree::TreeShap`.

---

## Global Constraints

- Node.js runtime: `22.x` (root `package.json` `engines.node`). Module format: ESM (`"type": "module"`).
- Runtime npm dependencies in `api/` and `lib/`: none. Only Node built-ins.
- Python tooling: Python 3.11 in `.venv`; pins exactly `xgboost==2.1.3`, `pandas==2.2.3`, `numpy==1.26.4`, `scikit-learn==1.9.0`, `joblib==1.4.2`, `pytest==8.3.4`, `playwright==1.55.0`.
- Base URL `/api/v1`; five endpoints only: `GET /health`, `POST /predictions`, `GET /models/active`, `GET /stats/dataset`, `GET /brand-types/compatibility`.
- Error body shape: `{"detail": "<string>"}` (the frontend reads `data.detail`).
- Validation bounds from env with fallbacks mirroring `.env.example`: `MIN_YEAR=1930`, `MAX_YEAR=2026`, `MAX_KM=1000000`.
- String limits: `brand` 1..64, `brand_type` 1..128, `machine_type` 1..32, `location` 1..64.
- Parity tolerance: Rp1.000 absolute for price, base value, every SHAP value, and additivity.
- `data/runtime/` total size: below 60 MB.
- No hardcoded hostnames, ports, model versions, or paths in `api/`, `lib/`, `frontend/src/`. Model version comes from `data/runtime/manifest.json`.
- No emoji in UI or docs. No em dash in any written file.
- Never edit `source/` or anything under `C:\Projects\XAI_Car_CP`.
- Never run `git commit` without explicit user approval. Commit steps below are ready-to-run commands for when the user approves. Commit messages need a subject plus a detailed body, single author Aristo Baadi, no co-author trailers.
- Every task that changes behavior updates [README.md](../../../README.md) and [AGENTS.md](../../../AGENTS.md) in the same task.

## Review Focus

1. **Unknown categories** (typo in `brand_type`, a city not in training such as `"Lokasi Baru"`): prediction must still return 200 through the missing-value path, never 500. Pinned in Task 4 (`asing` scenario) and Task 8 (`unknown location returns 200`).
2. **Cold start after idle**: the first request parses 21 MB of JSON. It must finish well inside `maxDuration`. Pinned in Task 4 (`loadModel completes under 3000 ms`) and Task 11 (cold request timing on the Preview URL).
3. **Malformed request bodies** (invalid JSON, JSON array, `null`, missing `Content-Type`): must return 422 with a readable `detail`, never 500. Pinned in Task 8.
4. **Wrong numeric types** (`"2015"` string, `2015.5`, negative km, `km_1` and `km_2` both null): must return 422. JavaScript `JSON.parse("2015.0")` already yields `2015`, so integer-valued floats pass. Pinned in Task 3.
5. **Filters with zero matching rows** (`brand=Tidak Ada`, `year_min > year_max`): `/stats/dataset` must return `total: 0` with empty lists and `seeded: true`, never divide by zero. Pinned in Task 7.

---

## File Structure

```text
OtoValue_Vercel/
  AGENTS.md                     rules + architecture contract (exists)
  README.md                     Fase 1 sampai Fase 7 (exists, skeleton)
  package.json                  root: type module, engines, test script            [Task 1]
  .gitignore                                                                       [Task 1]
  .env.example                  MIN_YEAR, MAX_YEAR, MAX_KM, RUNTIME_DATA_DIR,
                                SOURCE_ARTIFACT_DIR, SOURCE_DATASET_PATH,
                                E2E_BASE_URL, VITE_API_URL, VITE_API_TIMEOUT_MS    [Task 1]
  vercel.json                   build, output, functions includeFiles             [Task 8]
  api/v1/health.js              GET                                                [Task 8]
  api/v1/predictions.js         POST                                               [Task 8]
  api/v1/models/active.js       GET                                                [Task 8]
  api/v1/stats/dataset.js       GET                                                [Task 8]
  api/v1/brand-types/compatibility.js  GET                                         [Task 8]
  lib/config.js                 env-driven settings                               [Task 3]
  lib/data.js                   memoized runtime JSON reader                      [Task 3]
  lib/validate.js               POST /predictions body validation                 [Task 3]
  lib/tree.js                   compile tree, next node, leaf, mean values        [Task 4]
  lib/model.js                  load model, encode row, predict + explain         [Task 4, 5]
  lib/treeshap.js               path-dependent Tree SHAP for one tree             [Task 5]
  lib/compat.js                 normalizeName + compatibility index               [Task 6]
  lib/stats.js                  query parsing + dataset statistics                [Task 7]
  lib/http.js                   json() and error() Response helpers               [Task 8]
  data/runtime/                 generated by tools/export_runtime.py              [Task 1]
    manifest.json  model.json  categories.json  metrics.json
    listings.json  brand_types.json
  source/                       frozen inputs (exists)
  tools/requirements.txt                                                           [Task 1]
  tools/export_runtime.py                                                          [Task 1]
  tools/make_fixtures.py                                                           [Task 2]
  tools/app/ml/categorical_preprocessor.py (exists)
  tests/runtime_data.test.js                                                       [Task 1]
  tests/fixtures.test.js                                                           [Task 2]
  tests/fixtures/parity_cases.json  stats_expected.json  compat_expected.json      [Task 2]
  tests/validate.test.js                                                           [Task 3]
  tests/model.predict.test.js                                                      [Task 4]
  tests/model.shap.test.js                                                         [Task 5]
  tests/compat.test.js                                                             [Task 6]
  tests/stats.test.js                                                              [Task 7]
  tests/api.test.js                                                                [Task 8]
  tests/frontend_static.test.js                                                    [Task 9]
  tests/e2e/test_user_portal.py (exists, trimmed in Task 10)
  frontend/                     User Portal (exists, edited in Task 9)
  docs/superpowers/plans/2026-12-15-otovalue-vercel.md   this file
  docs/views/                   screenshots (exists)
```

### Runtime JSON formats (produced in Task 1, consumed from Task 3 on)

| File | Shape |
|---|---|
| `manifest.json` | `{"model_version": "xgb-v1", "model_name": "xgboost", "features": [6 names], "categorical_features": ["brand", "machine_type", "location", "brand_type"], "model_sha256": "<hex64>", "dataset_sha256": "<hex64>", "listing_rows": 21553, "exported_at": "<ISO 8601 UTC>"}` |
| `model.json` | Byte-for-byte copy of `source/artifacts/xgb-v1/model.json`. |
| `categories.json` | `{"brand": [...46], "machine_type": [...2], "location": [...20], "brand_type": [...1743]}` in exact `preprocessing.joblib` order. |
| `metrics.json` | Byte-for-byte copy of `source/artifacts/xgb-v1/metrics.json`. |
| `listings.json` | `{"columns": ["brand", "machine_type", "location", "year", "km_1", "price"], "rows": [["Toyota", "Manual", "DKI Jakarta", 2018, 45000, 150000000], ...]}`; 21.553 rows; ints via `int(float(x))`. |
| `brand_types.json` | `{"pairs": [["Honda", "City 1.5 E Sedan"], ...]}`; distinct `(brand, brand_type)` over the same 21.553 rows, sorted ascending. |

`manifest.model_version` is read from `source/artifacts/xgb-v1/training_config.json` key `model_version`, so no version string is typed anywhere in code.

---

### Task 1: Scaffold and runtime data export

**Files:**
- Create: `package.json`, `.gitignore`, `.env.example`, `tools/requirements.txt`, `tools/export_runtime.py`
- Create (generated): `data/runtime/manifest.json`, `model.json`, `categories.json`, `metrics.json`, `listings.json`, `brand_types.json`
- Test: `tests/runtime_data.test.js`

**Interfaces:**
- Consumes: `source/artifacts/xgb-v1/*`, `source/dataset.csv`, `tools/app/ml/categorical_preprocessor.py`.
- Produces: the six runtime files in the formats listed under "Runtime JSON formats". CLI: `python tools/export_runtime.py [--artifact-dir DIR] [--dataset CSV] [--out DIR]`, defaults from env `SOURCE_ARTIFACT_DIR` (`source/artifacts/xgb-v1`), `SOURCE_DATASET_PATH` (`source/dataset.csv`), `RUNTIME_DATA_DIR` (`data/runtime`).

- [ ] **Step 1: Create scaffolding files**

`package.json`:
```json
{
  "name": "otovalue-vercel",
  "private": true,
  "type": "module",
  "engines": { "node": "22.x" },
  "scripts": {
    "test": "node --test \"tests/**/*.test.js\"",
    "build": "npm --prefix frontend run build"
  }
}
```

`.env.example` (root, documented in README Fase 3):
```dotenv
# Batas validasi input prediksi (mengikuti distribusi dataset induk)
MIN_YEAR=1930
MAX_YEAR=2026
MAX_KM=1000000
# Lokasi data runtime relatif terhadap root proyek
RUNTIME_DATA_DIR=data/runtime
# Input tooling offline (tools/*.py)
SOURCE_ARTIFACT_DIR=source/artifacts/xgb-v1
SOURCE_DATASET_PATH=source/dataset.csv
# URL target E2E Playwright (vercel dev lokal atau Preview Deployment)
E2E_BASE_URL=
```

`.gitignore` entries: `node_modules/`, `frontend/dist/`, `.vercel/`, `.env`, `.env.local`, `*.env`, `!.env.example`, `.venv/`, `__pycache__/`, `*.py[cod]`, `.pytest_cache/`, `test-results/`, `*.log`, `.DS_Store`, `Thumbs.db`. Do NOT ignore `data/runtime/`: Vercel deploys from the repository, so the runtime JSON must be committed.

`tools/requirements.txt`:
```text
xgboost==2.1.3
pandas==2.2.3
numpy==1.26.4
scikit-learn==1.9.0
joblib==1.4.2
pytest==8.3.4
playwright==1.55.0
```

- [ ] **Step 2: Create the Python environment**

Run: `py -3.11 -m venv .venv; .venv\Scripts\python -m pip install -r tools/requirements.txt`
Expected: `Successfully installed ... xgboost-2.1.3 ...`, exit code 0.

- [ ] **Step 3: Write the failing test `tests/runtime_data.test.js`**

Read files with `node:fs` from `process.env.RUNTIME_DATA_DIR || "data/runtime"`. Tests and assertions:

```js
test("manifest model_version comes from training_config", () => {
  assert.equal(manifest.model_version, trainingConfig.model_version); // "xgb-v1"
  assert.equal(manifest.model_name, "xgboost");
  assert.deepEqual(manifest.features, ["year", "km_1", "brand", "machine_type", "location", "brand_type"]);
  assert.equal(manifest.listing_rows, 21553);
});
test("categories keep preprocessor sizes and order", () => {
  assert.deepEqual(Object.fromEntries(Object.entries(categories).map(([k, v]) => [k, v.length])),
    { brand: 46, machine_type: 2, location: 20, brand_type: 1743 });
  assert.deepEqual(categories.machine_type, ["Automatic", "Manual"]);
});
test("model.json and metrics.json are byte copies of source", () => {
  assert.equal(sha256("data/runtime/model.json"), sha256("source/artifacts/xgb-v1/model.json"));
  assert.equal(manifest.model_sha256, sha256("source/artifacts/xgb-v1/model.json"));
  assert.equal(sha256("data/runtime/metrics.json"), sha256("source/artifacts/xgb-v1/metrics.json"));
});
test("listings hold 21553 integer-typed rows", () => {
  assert.deepEqual(listings.columns, ["brand", "machine_type", "location", "year", "km_1", "price"]);
  assert.equal(listings.rows.length, 21553);
  for (const r of listings.rows) { assert.equal(r.length, 6); assert.ok([r[3], r[4], r[5]].every(Number.isInteger)); }
});
test("brand_types pairs are distinct and sorted", () => {
  const keys = brandTypes.pairs.map((p) => JSON.stringify(p));
  assert.equal(new Set(keys).size, keys.length);
  assert.deepEqual([...keys].sort(), keys);
});
test("runtime data stays below 60 MB", () => {
  assert.ok(totalBytes("data/runtime") < 60 * 1024 * 1024);
});
```
`sha256(path)` uses `createHash("sha256")` from `node:crypto`. `JSON.stringify` sort and Python tuple sort agree only for plain strings; if the sorted-order assertion fails on non-ASCII data, compare with `localeCompare`-free codepoint order (`a < b`) in both places and note it in README.

- [ ] **Step 4: Run test to verify it fails**

Run: `npm test`
Expected: FAIL with `ENOENT: no such file or directory, open 'data/runtime/manifest.json'`.

- [ ] **Step 5: Implement `tools/export_runtime.py`**

Functions:
- `load_categories(artifact_dir: Path) -> dict[str, list[str]]`: `sys.path.insert(0, str(Path(__file__).parent))`, `joblib.load(artifact_dir / "preprocessing.joblib").categories_`, values cast with `str()`, order unchanged.
- `export_listings(dataset_path: Path) -> tuple[list[list], list[list[str]]]`: `csv.DictReader` (UTF-8), keep `listing__type in ("Bekas", "Used")`, row = `[brand, machine_type, location, int(year), int(float(KM_1)), int(float(price))]`; pairs = `sorted({(brand, brand_type)})` as lists.
- `sha256(path: Path) -> str`.
- `main() -> None`: argparse with env defaults; `out.mkdir(parents=True, exist_ok=True)`; `shutil.copyfile` for `model.json` and `metrics.json`; write `categories.json`, `listings.json` (`separators=(",", ":")`), `brand_types.json`, `manifest.json` with `ensure_ascii=False`; `exported_at = datetime.now(timezone.utc).isoformat(timespec="seconds")`; print one summary line `exported xgb-v1: 21553 listings, <n> brand/type pairs -> data/runtime`.

- [ ] **Step 6: Run the export**

Run: `.venv\Scripts\python tools/export_runtime.py`
Expected: `exported xgb-v1: 21553 listings, ... -> data/runtime`.

- [ ] **Step 7: Run test to verify it passes**

Run: `npm test`
Expected: 6 tests PASS.

- [ ] **Step 8: Update docs**

README Fase 3 (struktur proyek + env) and Fase 4 (ekspor data runtime: perintah, output, ukuran file yang terukur). AGENTS router already lists `data/runtime/`; update only if a name changed.

- [ ] **Step 9: Commit (only after user approval)**

```bash
git add package.json .gitignore .env.example tools/requirements.txt tools/export_runtime.py data/runtime tests/runtime_data.test.js README.md AGENTS.md source tools/app frontend docs
git commit -m "feat: scaffold Vercel sub-project and export xgb-v1 runtime data" -m "<detailed body listing every file and the reason>"
```

---

### Task 2: Python reference fixtures

**Files:**
- Create: `tools/make_fixtures.py`
- Create (generated): `tests/fixtures/parity_cases.json`, `tests/fixtures/stats_expected.json`, `tests/fixtures/compat_expected.json`
- Test: `tests/fixtures.test.js`

**Interfaces:**
- Consumes: `source/artifacts/xgb-v1/{model.json,preprocessing.joblib}`, `source/dataset.csv`.
- Produces (read by Tasks 4 to 7):
  - `parity_cases.json`: `{"model_version": str, "cases": [{"name": str, "payload": {brand, brand_type, machine_type, location, year, km_1, km_2}, "row": {year, km_1, brand, machine_type, location, brand_type}, "expected": {"price": float, "predicted_price": int, "base_value": float, "shap": {"year": float, "km_1": float, "brand": float, "machine_type": float, "location": float, "brand_type": float}}}]}`
  - `stats_expected.json`: `{"cases": [{"filters": {...}, "expected": <DatasetStatsResponse>}]}`
  - `compat_expected.json`: `{"cases": [{"brand": str, "brand_type": str, "expected": {"is_known": bool, "matches_brand": bool}}]}`

- [ ] **Step 1: Write the failing test `tests/fixtures.test.js`**

```js
test("parity fixture has 300 test rows and 5 named scenarios", () => {
  assert.equal(parity.cases.length, 305);
  assert.equal(new Set(parity.cases.map((c) => c.name)).size, 305);
  for (const name of ["tipikal", "km-ekstrem", "tahun-tua", "asing", "fallback-km2"]) assert.ok(parity.cases.some((c) => c.name === name));
  for (const c of parity.cases) assert.deepEqual(Object.keys(c.expected.shap).sort(), ["brand", "brand_type", "km_1", "location", "machine_type", "year"]);
});
test("stats fixture covers 6 filter sets including empty results", () => {
  assert.equal(stats.cases.length, 6);
  assert.ok(stats.cases.some((c) => c.expected.total === 0));
  assert.equal(stats.cases.find((c) => Object.keys(c.filters).length === 0).expected.total, 21553);
});
test("compat fixture pins the parent E2E mismatches", () => {
  const find = (b, t) => compat.cases.find((c) => c.brand === b && c.brand_type === t).expected;
  assert.deepEqual(find("Geely", "Avanza"), { is_known: true, matches_brand: false });
  assert.deepEqual(find("Datsun", "Honda City"), { is_known: true, matches_brand: false });
  assert.deepEqual(find("Honda", "Playwright Unknown Model"), { is_known: false, matches_brand: false });
});
```
If any domain assertion here fails after the fixtures are generated, print the Python result and stop. Do not edit the expectation without user approval: it means the dataset disagrees with the parent E2E suite.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test`
Expected: FAIL with `ENOENT ... tests/fixtures/parity_cases.json`.

- [ ] **Step 3: Implement `tools/make_fixtures.py`**

Functions and pinned values:
- `load_reference(artifact_dir) -> tuple[CategoricalPreprocessor, xgb.Booster]`.
- `reference_prediction(pre, booster, row: dict) -> dict`: `Xt = pre.transform(pd.DataFrame([row])[FEATURES])`; `dm = xgb.DMatrix(Xt, feature_names=list(pre.get_feature_names_out()), enable_categorical=True)`; `price = float(booster.predict(dm)[0])`; `c = booster.predict(dm, pred_contribs=True)[0]`; return `{"price": price, "predicted_price": max(0, int(round(price))), "base_value": float(c[-1]), "shap": {FEATURES[i]: float(c[i]) for i in range(6)}}`. This is exactly the parent `ModelState.predict_row` math (`C:\Projects\XAI_Car_CP\backend\app\services\model_manager.py:29-44`).
- `test_rows(dataset_path, n=300) -> list[dict]`: replicate `C:\Projects\XAI_Car_CP\ml\scripts\train_baseline.py:34-42` exactly (filter Bekas/Used, rename `KM_1` to `km_1`, `drop_duplicates()`, select `FEATURES + ["price"]`, `dropna()`, `train_test_split(test_size=0.2, random_state=42)`), take the first 300 rows of `X_test`, cast `year`/`km_1` to `int`. Names `test-000` to `test-299`.
- `scenarios(row0: dict) -> list[tuple[str, dict]]` built from `test-000`:
  - `tipikal`: row0 unchanged.
  - `km-ekstrem`: `km_1 = 1000000`.
  - `tahun-tua`: `year = 1930`.
  - `asing`: `brand_type = "Playwright Unknown Model"`, `location = "Lokasi Baru"`.
  - `fallback-km2`: payload `km_1 = None`, `km_2 = row0["km_1"]`; row identical to `tipikal`.
- Payload for every case: the seven API fields, `km_2 = None` unless the scenario sets it.
- `stats_reference(rows: list[list], filters: dict) -> dict`: same rows as `listings.json` (read `data/runtime/listings.json` so both sides use identical input). Formulas from `C:\Projects\XAI_Car_CP\backend\app\services\stats_service.py:17-43` and `repositories/listing_repository.py:58-80`, with ordering pinned: `top_brands` count desc then brand asc, limit 10, `avg_price` float; `by_location`/`by_year`/`by_machine` ascending by value (Python default `str`/`int` order); histogram 12 buckets, `width = max(1, (hi - lo) / 12)`, index `min(11, int((p - lo) / width))`. `filters` echoes only non-null keys. `seeded = True`. Zero rows: `total = 0`, `brands = 0`, `locations = 0`, all `price_*`/`year_*`/`km_avg` = `None`, all lists empty.
- Filter sets: `{}`, `{"brand": "Toyota"}`, `{"machine_type": "Manual", "year_min": 2015, "year_max": 2020}`, `{"location": "DKI Jakarta"}`, `{"brand": "Tidak Ada"}`, `{"year_min": 2020, "year_max": 2010}`.
- `normalize_name` and `brands_for_type` copied verbatim from `C:\Projects\XAI_Car_CP\backend\app\repositories\listing_repository.py:83-101`, fed with pairs from `data/runtime/brand_types.json`.
- Compat cases: `("Toyota", "Avanza")`, `("Geely", "Avanza")`, `("Datsun", "Honda City")`, `("Honda", "City")`, `("Honda", "City 1.5 E Sedan")`, `("Honda", "Honda City 1.5 E Sedan")`, `("toyota", "AVANZA")`, `("Honda", "city-1.5")`, `("Honda", "Playwright Unknown Model")`, `("Honda", "Honda")`.

- [ ] **Step 4: Generate fixtures**

Run: `.venv\Scripts\python tools/make_fixtures.py`
Expected: `wrote 305 parity cases, 6 stats cases, 10 compat cases`.

- [ ] **Step 5: Run test to verify it passes**

Run: `npm test`
Expected: all tests PASS (Task 1 + 3 new).

- [ ] **Step 6: Update docs** (README Fase 5: fixture generation command and what each fixture pins.)

- [ ] **Step 7: Commit (only after user approval)**

```bash
git add tools/make_fixtures.py tests/fixtures tests/fixtures.test.js README.md
git commit -m "test: add Python reference fixtures for parity, stats, and compatibility" -m "<detailed body>"
```

---

### Task 3: Config, runtime reader, and request validation

**Files:**
- Create: `lib/config.js`, `lib/data.js`, `lib/validate.js`
- Test: `tests/validate.test.js`

**Interfaces:**
- Produces:
  - `getConfig(env = process.env) -> { minYear: number, maxYear: number, maxKm: number, runtimeDataDir: string }` (fallbacks `1930`, `2026`, `1000000`, `"data/runtime"`; non-integer env values throw `Error("MIN_YEAR must be an integer")`).
  - `readRuntimeJson(name: string, cfg = getConfig()) -> any`: `JSON.parse(readFileSync(join(process.cwd(), cfg.runtimeDataDir, name), "utf8"))`, memoized per absolute path.
  - `parsePredictionRequest(body: unknown, cfg = getConfig()) -> { ok: true, payload: {brand, brand_type, machine_type, location, year, km_1, km_2}, row: {year, km_1, brand, machine_type, location, brand_type} } | { ok: false, detail: string }`. `payload.km_1`/`km_2` are `number | null`; `row.km_1` is the effective kilometer (`km_1 ?? km_2`).

- [ ] **Step 1: Write the failing test `tests/validate.test.js`**

Base payload `VALID = { brand: "Honda", brand_type: "City 1.5 E Sedan", machine_type: "Automatic", location: "DKI Jakarta", year: 2021, km_1: 45000, km_2: null }`.

| Test name | Input change | Expected |
|---|---|---|
| `accepts a valid payload` | none | `ok: true`, `row.km_1 === 45000` |
| `falls back to km_2` | `km_1: null, km_2: 50000` | `row.km_1 === 50000`, `payload.km_1 === null` |
| `treats missing km fields as null` | delete `km_2` | `payload.km_2 === null` |
| `requires one kilometer` | `km_1: null, km_2: null` | `detail === "at least one of km_1, km_2 is required"` |
| `rejects year below MIN_YEAR` | `year: 1929` | `"year must be between 1930 and 2026"` |
| `rejects year above MAX_YEAR` | `year: 2027` | same message |
| `rejects string year` | `year: "2015"` | `"year must be an integer"` |
| `rejects fractional year` | `year: 2015.5` | `"year must be an integer"` |
| `rejects negative km` | `km_1: -1` | `"km_1 must be >= 0"` |
| `rejects km above MAX_KM` | `km_1: 1000001` | `"km_1 must be <= 1000000"` |
| `rejects non-integer km_2` | `km_2: "abc"` | `"km_2 must be an integer"` |
| `rejects extra fields` | `color: "red"` | `"unexpected field: color"` |
| `rejects empty brand` | `brand: ""` | `"brand must be 1 to 64 characters"` |
| `rejects long brand_type` | `brand_type: "x".repeat(129)` | `"brand_type must be 1 to 128 characters"` |
| `rejects non-string brand` | `brand: 123` | `"brand must be a string"` |
| `rejects non-object bodies` | `null`, `[]`, `"x"` | `"request body must be a JSON object"` |
| `uses injected bounds` | `year: 1999` with `cfg = { minYear: 2000, maxYear: 2026, maxKm: 1000000 }` | `"year must be between 2000 and 2026"` |
| `getConfig reads env` | `getConfig({ MIN_YEAR: "1950" }).minYear` | `1950` |

Check order: object, extra fields, the four strings (in contract order), `year`, `km_1`, `km_2`, at-least-one. Strings are not trimmed (parity with Pydantic `min_length`).

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/validate.test.js`
Expected: FAIL with `Cannot find module '.../lib/validate.js'`.

- [ ] **Step 3: Implement `lib/config.js`, `lib/data.js`, `lib/validate.js`** with the signatures above.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/validate.test.js`
Expected: 18 tests PASS.

- [ ] **Step 5: Update docs** (README Fase 3: env table; AGENTS "Rule Implementasi Kunci" only if a message or bound changed.)

- [ ] **Step 6: Commit (only after user approval)**

```bash
git add lib/config.js lib/data.js lib/validate.js tests/validate.test.js README.md AGENTS.md
git commit -m "feat: add env config, runtime reader, and prediction request validation" -m "<detailed body>"
```

---

### Task 4: Tree traversal and price parity

**Files:**
- Create: `lib/tree.js`, `lib/model.js`
- Test: `tests/model.predict.test.js`

**Interfaces:**
- Consumes: `readRuntimeJson` (Task 3), `parity_cases.json` (Task 2).
- Produces:
  - `compileTree(raw: object) -> Tree` where `Tree = { left: Int32Array, right: Int32Array, feature: Int32Array, cond: Float32Array, defaultLeft: Uint8Array, isCat: Uint8Array, catSets: Map<number, Set<number>>, cover: Float64Array, mean: Float64Array }`.
  - `nextNode(tree: Tree, node: number, x: Float64Array) -> number`.
  - `leafValue(tree: Tree, x: Float64Array) -> number`.
  - `loadModel(raw: object, categories: Record<string, string[]>) -> Model` where `Model = { baseScore: number, featureNames: string[], codes: Map<string, Map<string, number>>, trees: Tree[] }`.
  - `getModel() -> Model` (memoized; reads `model.json` and `categories.json`).
  - `encodeRow(model: Model, row: object) -> Float64Array` (numeric features `Number(row[f])`; categorical code or `NaN`).
  - `predictPrice(model: Model, x: Float64Array) -> number`.

- [ ] **Step 1: Write the failing test `tests/model.predict.test.js`**

Synthetic trees (inline in the test):
```js
const NUMERIC = { left_children: [1, -1, -1], right_children: [2, -1, -1], split_indices: [0, 0, 0],
  split_conditions: [10, 1.5, 2.5], split_type: [0, 0, 0], default_left: [1, 0, 0],
  categories: [], categories_nodes: [], categories_segments: [], categories_sizes: [], sum_hessian: [4, 1, 3] };
const CATEGORICAL = { ...NUMERIC, split_type: [1, 0, 0], default_left: [0, 0, 0],
  categories: [2, 5], categories_nodes: [0], categories_segments: [0], categories_sizes: [2] };
```
Tests:
```js
test("numeric split: x < cond goes left, x == cond goes right", () => {
  const t = compileTree(NUMERIC);
  assert.equal(nextNode(t, 0, Float64Array.of(9.99)), 1);
  assert.equal(nextNode(t, 0, Float64Array.of(10)), 2);
});
test("categorical split: listed codes go right, others left, NaN follows default_left", () => {
  const t = compileTree(CATEGORICAL);
  assert.equal(nextNode(t, 0, Float64Array.of(5)), 2);
  assert.equal(nextNode(t, 0, Float64Array.of(3)), 1);
  assert.equal(nextNode(t, 0, Float64Array.of(NaN)), 2);
});
test("mean value is cover-weighted", () => {
  assert.equal(compileTree(NUMERIC).mean[0], 2.25);
});
test("feature order follows model.json", () => {
  assert.deepEqual(getModel().featureNames, ["year", "km_1", "brand", "machine_type", "location", "brand_type"]);
});
test("encodeRow maps categories to joblib index and unknowns to NaN", () => {
  const x = encodeRow(getModel(), { ...parity.cases[0].row, machine_type: "Manual", brand_type: "Playwright Unknown Model" });
  assert.equal(x[3], 1);
  assert.ok(Number.isNaN(x[5]));
});
test("price parity on all 305 fixture cases", () => {
  let maxDiff = 0;
  for (const c of parity.cases) {
    const p = predictPrice(getModel(), encodeRow(getModel(), c.row));
    maxDiff = Math.max(maxDiff, Math.abs(p - c.expected.price));
    assert.ok(Math.abs(Math.max(0, Math.round(p)) - c.expected.predicted_price) <= 1000, c.name);
  }
  console.log(`max price diff Rp${maxDiff}`);
  assert.ok(maxDiff <= 1000);
});
test("fallback-km2 predicts the same price as tipikal", () => {
  const byName = Object.fromEntries(parity.cases.map((c) => [c.name, c]));
  assert.equal(byName["fallback-km2"].expected.price, byName["tipikal"].expected.price);
});
test("loadModel completes under 3000 ms", () => {
  const t0 = performance.now();
  loadModel(JSON.parse(readFileSync("data/runtime/model.json", "utf8")), JSON.parse(readFileSync("data/runtime/categories.json", "utf8")));
  assert.ok(performance.now() - t0 < 3000);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/model.predict.test.js`
Expected: FAIL with `Cannot find module '.../lib/tree.js'`.

- [ ] **Step 3: Implement `lib/tree.js` and `lib/model.js`**

Follow "XGBoost semantics the JavaScript must reproduce" exactly. Notes that the signatures do not decide:
- `baseScore = Math.fround(Number(String(raw.learner.learner_model_param.base_score).replace(/[\[\]]/g, "")))`. The bracket strip keeps the parser valid for XGBoost 3.x JSON (`"[3.1E8]"`).
- `featureNames = raw.learner.feature_names`; a feature is categorical when `raw.learner.feature_types[i] === "c"`.
- `codes`: for each categorical feature, `new Map(categories[f].map((v, i) => [v, i]))`.
- `mean` computed once in `compileTree` with a post-order walk from node 0.
- `predictPrice`: `let p = model.baseScore; for (const t of model.trees) p = Math.fround(p + leafValue(t, x)); return p;`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/model.predict.test.js`
Expected: 8 tests PASS and a line `max price diff Rp<n>` with `n <= 1000`. Record `n` for README Fase 5.

- [ ] **Step 5: Commit (only after user approval)**

```bash
git add lib/tree.js lib/model.js tests/model.predict.test.js
git commit -m "feat: add XGBoost JSON tree traversal with float32 price parity" -m "<detailed body>"
```

---

### Task 5: Tree SHAP explanation parity

**Files:**
- Create: `lib/treeshap.js`
- Modify: `lib/model.js` (add `explain`, `predictRow`)
- Test: `tests/model.shap.test.js`

**Interfaces:**
- Consumes: `compileTree`, `nextNode`, `Model`, `encodeRow`, `predictPrice` (Task 4).
- Produces:
  - `treeShap(tree: Tree, x: Float64Array, phi: Float64Array) -> void` (adds this tree's contributions into `phi`).
  - `explain(model: Model, x: Float64Array) -> { base: number, phi: Float64Array }` where `base = model.baseScore + sum(tree.mean[0])`.
  - `predictRow(model: Model, row: object) -> { price: number, base: number, features: Array<{ feature: string, value: string | number, shap_value: number }> }`, features sorted by `Math.abs(shap_value)` descending, `value = row[feature]`. Same output contract as parent `ModelState.predict_row`.

- [ ] **Step 1: Write the failing test `tests/model.shap.test.js`**

```js
test("hand-computed single split: phi = leaf - mean", () => {
  const phi = new Float64Array(1);
  treeShap(compileTree(NUMERIC), Float64Array.of(5), phi); // NUMERIC from Task 4
  assert.ok(Math.abs(phi[0] - (-0.75)) < 1e-9);
});
test("base value parity on all cases", () => {
  for (const c of parity.cases) assert.ok(Math.abs(explain(m, encodeRow(m, c.row)).base - c.expected.base_value) <= 1000, c.name);
});
test("per-feature SHAP parity on all cases", () => {
  let maxDiff = 0;
  for (const c of parity.cases) {
    const { phi } = explain(m, encodeRow(m, c.row));
    m.featureNames.forEach((f, i) => { maxDiff = Math.max(maxDiff, Math.abs(phi[i] - c.expected.shap[f])); });
  }
  console.log(`max shap diff Rp${maxDiff}`);
  assert.ok(maxDiff <= 1000);
});
test("additivity: base + sum(phi) equals price", () => {
  for (const c of parity.cases) {
    const x = encodeRow(m, c.row); const { base, phi } = explain(m, x);
    assert.ok(Math.abs(base + phi.reduce((a, b) => a + b, 0) - predictPrice(m, x)) <= 1000, c.name);
  }
});
test("predictRow sorts by |shap| and echoes effective inputs", () => {
  const c = parity.cases.find((k) => k.name === "fallback-km2");
  const out = predictRow(m, c.row);
  assert.equal(out.features.length, 6);
  assert.equal(out.features.find((f) => f.feature === "km_1").value, c.row.km_1);
  for (let i = 1; i < 6; i++) assert.ok(Math.abs(out.features[i - 1].shap_value) >= Math.abs(out.features[i].shap_value));
});
test("warm predictRow averages under 50 ms", () => {
  const t0 = performance.now();
  for (const c of parity.cases) predictRow(m, c.row);
  assert.ok((performance.now() - t0) / parity.cases.length < 50);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/model.shap.test.js`
Expected: FAIL with `Cannot find module '.../lib/treeshap.js'`.

- [ ] **Step 3: Implement `lib/treeshap.js`**

Port of XGBoost `RegTree::TreeShap` with `condition = 0` (the only mode `pred_contribs=True` uses). The algorithm is not determined by the signature, so here it is in full:

```js
import { nextNode } from "./tree.js";

// Path-dependent Tree SHAP for one tree (Lundberg et al. 2018, Algorithm 2).
export function treeShap(tree, x, phi) {
  recurse(tree, x, phi, 0, [], 1, 1, -1);
}

function recurse(tree, x, phi, node, parentPath, zero, one, feature) {
  const path = parentPath.map((e) => ({ ...e }));
  extend(path, zero, one, feature);
  if (tree.left[node] === -1) {
    for (let i = 1; i < path.length; i++) {
      phi[path[i].feature] += unwoundSum(path, i) * (path[i].one - path[i].zero) * tree.cond[node];
    }
    return;
  }
  const hot = nextNode(tree, node, x);
  const cold = hot === tree.left[node] ? tree.right[node] : tree.left[node];
  const split = tree.feature[node];
  let inZero = 1, inOne = 1;
  const k = path.findIndex((e) => e.feature === split);
  if (k !== -1) { inZero = path[k].zero; inOne = path[k].one; unwind(path, k); }
  recurse(tree, x, phi, hot, path, (tree.cover[hot] / tree.cover[node]) * inZero, inOne, split);
  recurse(tree, x, phi, cold, path, (tree.cover[cold] / tree.cover[node]) * inZero, 0, split);
}

function extend(path, zero, one, feature) {
  const d = path.length;
  path.push({ feature, zero, one, w: d === 0 ? 1 : 0 });
  for (let i = d - 1; i >= 0; i--) {
    path[i + 1].w += one * path[i].w * (i + 1) / (d + 1);
    path[i].w = zero * path[i].w * (d - i) / (d + 1);
  }
}

function unwind(path, index) {
  const d = path.length - 1;
  const { one, zero } = path[index];
  let next = path[d].w;
  for (let i = d - 1; i >= 0; i--) {
    if (one !== 0) {
      const tmp = path[i].w;
      path[i].w = next * (d + 1) / ((i + 1) * one);
      next = tmp - path[i].w * zero * (d - i) / (d + 1);
    } else {
      path[i].w = path[i].w * (d + 1) / (zero * (d - i));
    }
  }
  for (let i = index; i < d; i++) Object.assign(path[i], { feature: path[i + 1].feature, zero: path[i + 1].zero, one: path[i + 1].one });
  path.pop();
}

function unwoundSum(path, index) {
  const d = path.length - 1;
  const { one, zero } = path[index];
  let next = path[d].w, total = 0;
  for (let i = d - 1; i >= 0; i--) {
    if (one !== 0) {
      const tmp = next * (d + 1) / ((i + 1) * one);
      total += tmp;
      next = path[i].w - tmp * zero * ((d - i) / (d + 1));
    } else {
      total += (path[i].w / zero) / ((d - i) / (d + 1));
    }
  }
  return total;
}
```

Hand check for the first test: hot branch adds `1 * (1 - 0.25) * 1.5 = 1.125`, cold branch adds `1 * (0 - 0.75) * 2.5 = -1.875`, total `-0.75 = 1.5 - 2.25`.

Then add `explain` and `predictRow` to `lib/model.js` with the signatures above (`phi = new Float64Array(featureNames.length)`, loop `treeShap` over all trees).

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/model.shap.test.js`
Expected: 6 tests PASS and `max shap diff Rp<n>` with `n <= 1000`. Record `n`.

- [ ] **Step 5: Update docs** (README Fase 4: model engine description; Fase 5: parity results with measured max diffs. AGENTS testing summary: the same numbers.)

- [ ] **Step 6: Commit (only after user approval)**

```bash
git add lib/treeshap.js lib/model.js tests/model.shap.test.js README.md AGENTS.md
git commit -m "feat: add Tree SHAP explanation with parity against XGBoost pred_contribs" -m "<detailed body>"
```

---

### Task 6: Brand and type compatibility

**Files:**
- Create: `lib/compat.js`
- Test: `tests/compat.test.js`

**Interfaces:**
- Consumes: `readRuntimeJson` (Task 3), `compat_expected.json` (Task 2).
- Produces:
  - `normalizeName(value: string) -> string`: Unicode lowercase (`toLowerCase()`), replace `/[^\p{L}\p{N}]+/gu` with `" "`, collapse whitespace, trim. Matches Python `re.sub(r"[\W_]+", " ", value.casefold())`.
  - `buildCompatIndex(pairs: Array<[string, string]>) -> { pairs: Array<[string, string]>, knownBrands: string[] }`: stores `[brand, normalizeName(model)]` and `knownBrands` = unique `normalizeName(brand)` sorted by length descending.
  - `checkBrandType(brand: string, brandType: string, index = getCompatIndex()) -> { is_known: boolean, matches_brand: boolean }`: normalizes `brandType`; if empty returns `{ is_known: false, matches_brand: false }`; strips the first `knownBrand + " "` prefix; collects matching brands where `model === name || model.startsWith(name + " ")`; `is_known = matches.size > 0`; `matches_brand` checks `normalizeName(brand)` in normalized `matches`.
  - `getCompatIndex() -> CompatIndex` (memoized; reads `brand_types.json`).

- [ ] **Step 1: Write the failing test `tests/compat.test.js`**

```js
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/compat.test.js`
Expected: FAIL with `Cannot find module '.../lib/compat.js'`.

- [ ] **Step 3: Implement `lib/compat.js`** with the signatures above.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/compat.test.js`
Expected: 3 tests PASS.

- [ ] **Step 5: Commit (only after user approval)**

```bash
git add lib/compat.js tests/compat.test.js
git commit -m "feat: add brand and type compatibility matching" -m "<detailed body>"
```

---

### Task 7: Dataset statistics and query filtering

**Files:**
- Create: `lib/stats.js`
- Test: `tests/stats.test.js`

**Interfaces:**
- Consumes: `readRuntimeJson` (Task 3), `stats_expected.json` (Task 2).
- Produces:
  - `parseStatsFilters(params: URLSearchParams) -> { ok: true, filters: { brand?, location?, machine_type?, year_min?, year_max? } } | { ok: false, detail: string }`: validates `brand` <= 64, `location` <= 64, `machine_type` <= 32, `year_min`/`year_max` integer in `1900..2100`; omits empty/absent params.
  - `computeDatasetStats(rows: Array<[string, string, string, number, number, number]>, filters = {}, bins = 12) -> DatasetStatsResponse`: exact shape from parent `backend/app/schemas/stats.py` and formulas from `stats_service.py:17-43` (column indices: `0=brand, 1=machine_type, 2=location, 3=year, 4=km_1, 5=price`).
  - `getListingsRows() -> Array<[string, string, string, number, number, number]>` (memoized; reads `listings.json`).

- [ ] **Step 1: Write the failing test `tests/stats.test.js`**

```js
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
  assert.deepEqual(parseStatsFilters(new URLSearchParams("brand=Toyota&year_min=2018")),
    { ok: true, filters: { brand: "Toyota", year_min: 2018 } });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/stats.test.js`
Expected: FAIL with `Cannot find module '.../lib/stats.js'`.

- [ ] **Step 3: Implement `lib/stats.js`**

Sort strings with plain codepoint order (`a < b ? -1 : a > b ? 1 : 0`), not `localeCompare`, so ordering matches Python `str` sort identically. When `total === 0`, return `seeded: rows.length > 0`, `total: 0`, `brands: 0`, `locations: 0`, `null` for `price_*`/`year_*`/`km_avg`, and empty arrays.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/stats.test.js`
Expected: 3 tests PASS.

- [ ] **Step 5: Commit (only after user approval)**

```bash
git add lib/stats.js tests/stats.test.js
git commit -m "feat: add in-memory dataset statistics and filter parser" -m "<detailed body>"
```

---

### Task 8: Vercel Functions and `vercel.json`

**Files:**
- Create: `lib/http.js`, `api/v1/health.js`, `api/v1/predictions.js`, `api/v1/models/active.js`, `api/v1/stats/dataset.js`, `api/v1/brand-types/compatibility.js`, `vercel.json`
- Test: `tests/api.test.js`

**Interfaces:**
- Consumes: `getConfig`, `readRuntimeJson`, `parsePredictionRequest` (Task 3); `getModel`, `predictRow` (Tasks 4-5); `checkBrandType` (Task 6); `parseStatsFilters`, `computeDatasetStats`, `getListingsRows` (Task 7).
- Produces:
  - `lib/http.js`: `json(data, status = 200) -> Response` (`content-type: application/json; charset=utf-8`), `err(detail, status = 422) -> Response` (`{"detail": detail}`).
  - Five Vercel Functions using Node.js 22 Web Handler exports (`export function GET(request)` / `export async function POST(request)`):
    - `api/v1/health.js`: `GET` -> 200 `{"status": "ok", "model_version": manifest.model_version}`; catches read/load error -> 503 `{"detail": "model not loaded"}`.
    - `api/v1/models/active.js`: `GET` -> 200 `{"model_version": manifest.model_version, "model_name": manifest.model_name, "active": true, "artifact_path": "data/runtime/model.json", "metrics": metrics}`.
    - `api/v1/predictions.js`: `POST` -> parses JSON body (invalid JSON -> 422 `{"detail": "invalid JSON body"}`), runs `parsePredictionRequest` (error -> 422), runs `predictRow(getModel(), parsed.row)`, returns 200 `{"prediction_id": crypto.randomUUID(), "model_version": manifest.model_version, "predicted_price": Math.max(0, Math.round(price)), "currency": "IDR", "explanation": {"base_value": base, "features": features}}`.
    - `api/v1/stats/dataset.js`: `GET` -> `parseStatsFilters(new URL(request.url).searchParams)` (error -> 422), returns 200 `computeDatasetStats(getListingsRows(), filters)`.
    - `api/v1/brand-types/compatibility.js`: `GET` -> reads `brand` (1..64 after trim) and `brand_type` (1..128 after trim); blank or over-limit -> 422 `{"detail": "brand and brand_type must not be blank"}`; returns 200 `checkBrandType(brand, brandType)`.
  - `vercel.json`:
```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "buildCommand": "npm --prefix frontend ci && npm --prefix frontend run build",
  "outputDirectory": "frontend/dist",
  "functions": {
    "api/v1/predictions.js": {
      "maxDuration": 30,
      "includeFiles": "data/runtime/{manifest,model,categories}.json"
    },
    "api/v1/health.js": {
      "maxDuration": 10,
      "includeFiles": "data/runtime/manifest.json"
    },
    "api/v1/models/active.js": {
      "maxDuration": 10,
      "includeFiles": "data/runtime/{manifest,metrics}.json"
    },
    "api/v1/stats/dataset.js": {
      "maxDuration": 15,
      "includeFiles": "data/runtime/listings.json"
    },
    "api/v1/brand-types/compatibility.js": {
      "maxDuration": 10,
      "includeFiles": "data/runtime/brand_types.json"
    }
  }
}
```
Scoping `includeFiles` per function keeps the four non-prediction functions under 3 MB each so only `/api/v1/predictions` bundles the 21 MB `model.json`.

- [ ] **Step 1: Write the failing test `tests/api.test.js`**

Call each handler directly with `new Request("http://test/api/v1/...")`. Assertions:
- `GET /health`: status 200, `body.status === "ok"`, `body.model_version === "xgb-v1"`.
- `GET /models/active`: status 200, `body.model_name === "xgboost"`, `body.active === true`, `body.metrics.test.n_test === 4311`.
- `POST /predictions` valid (`tipikal` payload): status 200, `body.currency === "IDR"`, UUID v4 regex on `body.prediction_id`, `body.explanation.features.length === 6`, `Math.abs(body.predicted_price - tipikal.expected.predicted_price) <= 1000`.
- `POST /predictions` unknown location + unknown `brand_type` (`asing` payload): status 200, `body.predicted_price >= 0`.
- `POST /predictions` `km_2` fallback (`fallback-km2` payload): status 200, `body.predicted_price === tipikalPrice`.
- `POST /predictions` malformed JSON (`"{bad"`): status 422, `typeof body.detail === "string"`.
- `POST /predictions` JSON array (`"[]"`) and `null`: status 422.
- `POST /predictions` extra field: status 422.
- `GET /stats/dataset` without filters: status 200, `body.total === 21553`, `body.price_histogram.length === 12`.
- `GET /stats/dataset?brand=Tidak+Ada`: status 200, `body.total === 0`, `body.seeded === true`.
- `GET /stats/dataset?year_min=abc`: status 422.
- `GET /brand-types/compatibility?brand=Geely&brand_type=Avanza`: status 200, `{ is_known: true, matches_brand: false }`.
- `GET /brand-types/compatibility?brand=Honda&brand_type=`: status 422.
- `vercel.json` is valid JSON, `outputDirectory === "frontend/dist"`, every `api/v1/**/*.js` file has an entry under `functions`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/api.test.js`
Expected: FAIL with `Cannot find module '.../api/v1/health.js'`.

- [ ] **Step 3: Implement `lib/http.js`, the five `api/v1/` handlers, and `vercel.json`**.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/api.test.js`
Expected: all tests PASS.

- [ ] **Step 5: Update docs** (README Fase 3: Vercel config and API contract table; Fase 4: function layout.)

- [ ] **Step 6: Commit (only after user approval)**

```bash
git add lib/http.js api vercel.json tests/api.test.js README.md AGENTS.md
git commit -m "feat: add five Vercel Functions for public API and vercel.json" -m "<detailed body>"
```

---

### Task 9: Adapt User Portal frontend

**Files:**
- Modify: `frontend/vite.config.js`
- Modify: `frontend/index.html`
- Modify: `frontend/src/services/api.js`
- Modify: `frontend/src/pages/DataDashboard.jsx:173-181`
- Modify: `frontend/.env.example`
- Modify: `frontend/src/App.jsx:9-10` (remove stale comment about `developer.html` port)
- Test: `tests/frontend_static.test.js`

**Interfaces:**
- Consumes: `api/v1/*` contract (Task 8).
- Produces: single-entry Vite build at `frontend/dist/index.html` exporting only the five User Portal API functions in `frontend/src/services/api.js`: `getHealth`, `getActiveModel`, `getDatasetStats`, `checkBrandTypeCompatibility`, `createPrediction`.

- [ ] **Step 1: Write the failing test `tests/frontend_static.test.js`**

```js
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
  // walk frontend/src (.js, .jsx, .css): assert no /[\u{10000}-\u{10FFFF}]/u and no /https?:\/\/(localhost|127\.0\.0\.1)/
});
test("VehicleForm checks brand/type compatibility before prediction", () => {
  const form = readFileSync("frontend/src/components/VehicleForm.jsx", "utf8");
  const idx = (s) => form.indexOf(s);
  assert.ok(idx("await checkBrandTypeCompatibility") < idx("check.is_known && !check.matches_brand"));
  assert.ok(idx("check.is_known && !check.matches_brand") < idx("onSubmit(payload)"));
});
test("frontend production build succeeds with single entry", () => {
  // run npm --prefix frontend run build; assert frontend/dist/index.html exists and frontend/dist/developer.html does not
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/frontend_static.test.js`
Expected: FAIL on `developer.html` in `vite.config.js`, em dash in `index.html`, developer helpers in `api.js`, and `seed_db.py` in `DataDashboard.jsx`.

- [ ] **Step 3: Edit the six frontend files**

1. `frontend/vite.config.js`: remove `build.rollupOptions.input` (default Vite entry is `index.html`) and point `server.proxy["/api"].target` to `process.env.VITE_DEV_API_TARGET || "http://localhost:3000"` (for local `vercel dev`, zero hardcode overrideable by env).
2. `frontend/index.html`: replace the em dash (`U+2014`) in `<title>` so it reads `<title>OtoValue: Estimasi Harga Mobil Bekas</title>`.
3. `frontend/src/services/api.js`: delete `getPrediction`, `listDatasets`, `getDataset`, `listEtlJobs`, `listModels`, `listTrainingJobs`, `rollbackToBaseline`, `getOverview`, `swaggerUrl`, `uploadDataset`. Keep `request` and the five public exports intact.
4. `frontend/src/pages/DataDashboard.jsx:175-178`: update empty-state copy to:
   - Heading: `Data listings belum tersedia`
   - Body: `File runtime listings.json kosong. Jalankan python tools/export_runtime.py lalu deploy ulang.`
5. `frontend/.env.example`: keep only `VITE_API_URL=` (empty = same-origin `/api/v1`) and `VITE_API_TIMEOUT_MS=20000`.
6. `frontend/src/App.jsx:9-10`: remove the two-line comment referencing `developer.html`.

- [ ] **Step 4: Install frontend dependencies and run tests**

Run: `npm --prefix frontend ci; node --test tests/frontend_static.test.js`
Expected: 7 tests PASS and `frontend/dist/index.html` built cleanly.

- [ ] **Step 5: Run the entire Node test suite**

Run: `npm test`
Expected: all tests across Tasks 1 to 9 PASS.

- [ ] **Step 6: Update docs** (README Fase 4: User Portal changes.)

- [ ] **Step 7: Commit (only after user approval)**

```bash
git add frontend tests/frontend_static.test.js README.md
git commit -m "feat: trim frontend to single-entry User Portal for Vercel" -m "<detailed body>"
```

---

### Task 10: User Portal E2E tests against `vercel dev`

**Files:**
- Modify: `tests/e2e/test_user_portal.py` (copied from parent `testing/4_functional_testing.py`)

**Interfaces:**
- Consumes: running User Portal + `/api/v1/*` at `E2E_BASE_URL` (local `npx vercel dev --listen 3000` or Preview URL).
- Produces: standalone Python Playwright E2E runner `python tests/e2e/test_user_portal.py` returning exit code 0 when all checks pass.

- [ ] **Step 1: Trim developer-only checks from `tests/e2e/test_user_portal.py`**

Exact edits on the copied file:
- `test_4_1_vite_build`: assert only `dist/index.html` exists and references an `assets/*.js` bundle, and assert `not (dist / "developer.html").exists()`. Remove `developer_html` assertions.
- `test_4_5_use_cases_matrix`: keep `App.jsx` (`#/prediksi`, `#/data`) and `PageContent.jsx` (`Home`, `Prediction`, `DataDashboard`); remove `DeveloperShell.jsx` and `devNav.js` checks.
- `_e2e_urls`: simplify to `_e2e_base_url()` returning `os.environ.get("E2E_BASE_URL", "").rstrip("/")` (no `E2E_DEV_BASE_URL` or `DEVELOPER_PORT`).
- Delete `test_4_8_developer_portal_e2e` and remove its call from the `__main__` runner list.
- In `test_4_9_responsive_keyboard_a11y_e2e`: remove the Developer Portal viewport loop; keep User Portal 390px, 768px, 1440px, touch targets >= 44px, keyboard submit, a11y, light/dark WCAG AA contrast, and 0 console errors.
- Keep `test_4_0_python_environment`, `test_4_2_emoji_audit`, `test_4_3_hardcoding_audit`, `test_4_4_brand_type_precheck`, `test_4_6_user_prediction_e2e`, and `test_4_7_user_dashboard_e2e` intact.

- [ ] **Step 2: Install Chromium for Playwright (if not already cached)**

Run: `.venv\Scripts\python -m playwright install chromium`
Expected: exit code 0.

- [ ] **Step 3: Start local Vercel dev server and run E2E**

Terminal 1: `npx vercel dev --listen 3000` (wait until ready on `http://localhost:3000`).
Terminal 2: `$env:E2E_BASE_URL="http://localhost:3000"; .venv\Scripts\python tests/e2e/test_user_portal.py`
Expected: all checks (`4.0` to `4.7`, `4.9`) PASS, 0 FAIL, 0 console errors. Stop Terminal 1 after completion.

- [ ] **Step 4: Update docs** (README Fase 5 and AGENTS testing summary with date, commands, environment, and actual E2E results.)

- [ ] **Step 5: Commit (only after user approval)**

```bash
git add tests/e2e/test_user_portal.py README.md AGENTS.md
git commit -m "test: adapt Playwright E2E suite for single-entry User Portal on Vercel" -m "<detailed body>"
```

---

### Task 11: Vercel Preview deploy, verification, and Production promote

**Files:**
- Modify: `README.md` (Fase 5 test log + Fase 6 live URL / deploy verification)
- Modify: `AGENTS.md` (Testing results summary)

**Interfaces:**
- Consumes: completed codebase passing `npm test` and local E2E.
- Produces: live Vercel Preview Deployment verified by smoke curl + Playwright E2E, then promoted to Production.

- [ ] **Step 1: Verify clean build and full Node test suite**

Run: `npm test; npm run build; git diff --check`
Expected: 100% PASS, 0 warnings/whitespace issues.

- [ ] **Step 2: Deploy Vercel Preview**

Run: `npx vercel` (link project to Vercel Hobby account on first run; set `MIN_YEAR=1930`, `MAX_YEAR=2026`, `MAX_KM=1000000`, `RUNTIME_DATA_DIR=data/runtime` in Vercel Project Environment Variables).
Expected: prints Preview URL `https://<preview>.vercel.app`, build log shows `frontend/dist` built and 5 functions deployed under 250 MB limit.

- [ ] **Step 3: Smoke test Preview endpoints and cold-start latency**

Run against `<PREVIEW_URL>`:
- `GET /api/v1/health` -> 200 `{"status":"ok","model_version":"xgb-v1"}`
- `GET /api/v1/models/active` -> 200 with `xgb-v1` metrics
- `GET /api/v1/stats/dataset` -> 200 with `total: 21553`
- `GET /api/v1/brand-types/compatibility?brand=Geely&brand_type=Avanza` -> 200 `{"is_known":true,"matches_brand":false}`
- `POST /api/v1/predictions` with `tipikal` payload -> 200, measure cold-start duration (must be well below 30 s `maxDuration`) and second warm call duration
- `GET /api/v1/models`, `GET /api/v1/datasets`, `GET /api/v1/developer/overview`, `GET /docs` -> 404

- [ ] **Step 4: Run Playwright E2E against Preview URL**

Run: `$env:E2E_BASE_URL="<PREVIEW_URL>"; .venv\Scripts\python tests/e2e/test_user_portal.py`
Expected: all checks PASS, 0 FAIL, 0 console errors.

- [ ] **Step 5: Promote to Production**

Run: `npx vercel --prod`
Expected: prints Production URL; repeat `GET /api/v1/health` and one `POST /api/v1/predictions` check -> 200.

- [ ] **Step 6: Record final verification in README.md and AGENTS.md**

Log execution date, Preview/Production verification commands, parity max diffs, cold/warm latency, Node test count, and Playwright E2E status in README Fase 5 & Fase 6 and AGENTS.md.

- [ ] **Step 7: Final commit (only after user approval)**

```bash
git add README.md AGENTS.md
git commit -m "docs: record Vercel Preview and Production verification results" -m "<detailed body>"
```
