# Paket 2 Revisi Optimization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pangkas ukuran bundle data `POST /api/v1/predictions` dari 21,07 MB ke ~733 KB melalui `model.json.gz`, tambahkan fail-fast schema validator + 100%-node differential test, aktifkan Vercel Edge CDN caching zero-stale + asset immutable, serta hilangkan refetch SPA dan re-render resize di frontend.

**Architecture:** Ekspor offline Python 3.11 menghasilkan `data/runtime/model.json.gz` (pruned, `NaN` -> `null`, `gzip` level 9 deterministik `mtime=0`) sambil menjaga `model.json` lokal untuk audit SHA-256. Runtime Node.js 22 memuatnya tanpa retensi cache JSON mentah via `node:zlib`, memvalidasi kontrak skema secara fail-fast, mengirim header `Cache-Control` + `Vercel-CDN-Cache-Control` berbasis env `API_CDN_CACHE_TTL`, dan frontend memakai `cachedGet` terpadu serta `window.matchMedia`.

**Tech Stack:** Python 3.11 stdlib (`gzip`, `json`, `math`, `hashlib`), Node.js 22 ESM built-ins (`node:zlib`, `node:test`, `node:assert/strict`), React 18 + Vite 6, Vercel Functions & Edge Network, Playwright Python.

**Spec:** `docs/superpowers/specs/2026-12-15-paket2-optimization-design.md`

## Global Constraints

- Nol dependensi npm runtime di API (`package.json` tetap tanpa dependencies).
- Parity gate wajib: `|harga_js - harga_py| <= 1000`, `|shap_js - shap_py| <= 1000`, `|base_js - base_py| <= 1000`, aditivitas `<= 1000` pada 305 kasus `tests/fixtures/parity_cases.json`.
- `data/runtime/model.json` tetap di disk lokal; total `data/runtime/` < 60 MB; `vercel.json` hanya mem-bundle `data/runtime/{manifest.json,categories.json,model.json.gz}` ke `api/v1/predictions.js`.
- Zero hardcoding: TTL CDN dikonfigurasi lewat `API_CDN_CACHE_TTL` (fallback `86400` di `lib/config.js` dan `.env.example`).
- Zero emoji di UI/prose, zero em dash, kontrak JSON `/api/v1/*` tidak berubah, `C:\Projects\XAI_Car_CP` read-only.
- Sinkronisasi `README.md` dan `AGENTS.md` wajib sebelum selesai; `git commit` hanya dengan izin eksplisit user (single author `Aristo Baadi <153489661+RistoKuy@users.noreply.github.com>`, tanpa co-author AI).

## Review Focus

- `API_CDN_CACHE_TTL=0` harus menurunkan header GET sukses menjadi `Cache-Control: no-store` tanpa `Vercel-CDN-Cache-Control`, dan nilai negatif atau non-integer harus melempar `Error` di `getConfig()` (Task 3).
- `AbortSignal` yang dibatalkan oleh pemanggil pertama di `cachedGet()` tidak boleh membatalkan `fetch` bersama milik pemanggil kedua yang sedang menunggu URL yang sama (Task 4).
- Model dengan `objective.name !== "reg:squarederror"`, `gradient_booster.name !== "gbtree"`, atau kategori kosong/hilang harus langsung melempar `Error` di `loadModel()` (Task 2).
- `getDatasetStats({ year_min: 2020, brand: "Toyota" })` dan `getDatasetStats({ brand: "Toyota", year_min: 2020 })` harus menghasilkan URL identik dan hanya memicu 1 `fetch` (Task 4).
- `readRuntimeGzipJson()` di `lib/data.js` tidak boleh menyimpan objek JSON mentah ke `cache` Map; dua panggilan beruntun harus mengembalikan referensi objek berbeda (Task 2).

---

### Task 1: Export `model.json.gz` + Export-Time Fail-Fast Validator

**Files:**
- Modify: `tools/export_runtime.py:1-104`
- Modify: `tests/runtime_data.test.js:46-52`
- Regenerate: `data/runtime/model.json.gz`, `data/runtime/manifest.json`

**Interfaces:**
- Consumes: `source/artifacts/xgb-v1/model.json`, `source/artifacts/xgb-v1/preprocessing.joblib`, `source/artifacts/xgb-v1/metrics.json`, `source/artifacts/xgb-v1/training_config.json`, `source/dataset.csv`
- Produces:
  - `data/runtime/model.json.gz` (pruned `base_weights`, `loss_changes`, `parents`, `id`, `tree_param`; `NaN` -> `None`; `json.dumps(..., allow_nan=False, separators=(",", ":"))`; `gzip.compress(..., compresslevel=9, mtime=0)`)
  - `data/runtime/manifest.json` dengan field tambahan `model_gz_sha256`
  - `validate_model_schema(raw_model: dict, categories: dict[str, list[str]]) -> None` dan `prune_model_for_runtime(raw_model: dict) -> dict` di `tools/export_runtime.py`

- [ ] **Step 1: Write the failing test**

Tambahkan test di `tests/runtime_data.test.js` (setelah test `model.json and metrics.json are byte copies of source`) untuk memverifikasi `model.json.gz`, hash `manifest.model_gz_sha256`, validitas `JSON.parse` tanpa regex `NaN`, dan hilangnya 5 field non-runtime:

```js
import { gunzipSync } from "node:zlib";

test("model.json.gz is pruned, NaN-free, below 1 MB, and matches manifest sha256", () => {
  const manifest = readJson(join(RUNTIME_DIR, "manifest.json"));
  const gzPath = join(RUNTIME_DIR, "model.json.gz");
  assert.ok(statSync(gzPath).size < 1024 * 1024);
  assert.equal(manifest.model_gz_sha256, sha256(gzPath));

  const parsed = JSON.parse(gunzipSync(readFileSync(gzPath)).toString("utf8"));
  const firstTree = parsed.learner.gradient_booster.model.trees[0];
  for (const dropped of ["base_weights", "loss_changes", "parents", "id", "tree_param"]) {
    assert.equal(dropped in firstTree, false);
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/runtime_data.test.js`
Expected: FAIL (`ENOENT: no such file or directory, stat 'data/runtime/model.json.gz'`).

- [ ] **Step 3: Implement `validate_model_schema` and `prune_model_for_runtime` in `tools/export_runtime.py` and regenerate runtime files**

1. Di `tools/export_runtime.py`:
   - Tambah `import gzip` dan `import math`.
   - Implementasi `validate_model_schema(raw_model, categories)`:
     - Pastikan `raw_model["learner"]["objective"]["name"] == "reg:squarederror"` dan `raw_model["learner"]["gradient_booster"]["name"] == "gbtree"`.
     - Pastikan `raw_model["learner"]["feature_names"] == FEATURES` dan `feature_types` cocok (`"c"` untuk fitur di `CATEGORICAL_FEATURES`, `"q"` selainnya).
     - Untuk setiap tree dan node kategorikal (`categories_nodes`, `categories_segments`, `categories_sizes`, `categories`), validasi `0 <= code < len(categories[feat])`. Lempar `ValueError` jika gagal.
   - Implementasi `prune_model_for_runtime(raw_model)`:
     - Salin struktur `raw_model` secara aman, hapus `base_weights`, `loss_changes`, `parents`, `id`, dan `tree_param` dari setiap tree, serta ganti `math.isnan(v)` pada `split_conditions` menjadi `None`.
   - Di `main()`, parse `model.json` (ganti token `NaN` saat load JSON di Python bila perlu, lalu `validate_model_schema`), tulis `out_dir / "model.json.gz"` memakai `gzip.compress(json.dumps(pruned, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf-8"), compresslevel=9, mtime=0)`, dan simpan `"model_gz_sha256": sha256(out_dir / "model.json.gz")` ke `manifest.json`.
2. Jalankan `python tools/export_runtime.py`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/runtime_data.test.js`
Expected: PASS (semua test di `tests/runtime_data.test.js` termasuk `runtime data stays below 60 MB`).

- [ ] **Step 5: Commit (if approved by user)**

Catatan: Jangan jalankan `git commit` tanpa persetujuan eksplisit user. Jika disetujui, commit `tools/export_runtime.py`, `tests/runtime_data.test.js`, `data/runtime/model.json.gz`, dan `data/runtime/manifest.json` dengan single author `Aristo Baadi <153489661+RistoKuy@users.noreply.github.com>`.

---

### Task 2: Gzip Runtime Loader, Boot-Time Fail-Fast Validator, Direct `Set` Loop & 100%-Node Differential Test

**Files:**
- Modify: `lib/data.js:1-22`
- Modify: `lib/model.js:7-30`
- Modify: `lib/tree.js:17-20`
- Modify: `vercel.json:6-9`
- Create: `tests/model.gzip.test.js`

**Interfaces:**
- Consumes: `data/runtime/model.json.gz` dan `data/runtime/categories.json` dari Task 1.
- Produces:
  - `readRuntimeGzipJson(name: string, cfg = getConfig()) -> object` di `lib/data.js` (tidak menyimpan ke `cache` Map).
  - `loadModel(raw: object, categories: Record<string, string[]>) -> Model` di `lib/model.js` dengan boot-time fail-fast validator (`objective.name === "reg:squarederror"`, `gradient_booster.name === "gbtree"`, `featureNames.length === featureTypes.length`, setiap fitur `"c"` punya array `categories[name]` non-kosong).
  - `getModel()` di `lib/model.js` membaca `readRuntimeGzipJson("model.json.gz")`.
  - `compileTree(raw)` di `lib/tree.js` mengisi `Set` dengan loop `for` langsung tanpa `cats.slice()`.
  - `vercel.json` `functions["api/v1/predictions.js"].includeFiles` = `"data/runtime/{manifest.json,categories.json,model.json.gz}"`.

- [ ] **Step 1: Write the failing tests in `tests/model.gzip.test.js`**

Buat `tests/model.gzip.test.js` berisi 3 test:
1. Exhaustive 100%-node differential test: baca `source/artifacts/xgb-v1/model.json` (via `parseJson`) dan `data/runtime/model.json.gz` (via `readRuntimeGzipJson("model.json.gz")`), panggil `loadModel` pada keduanya, dan assert seluruh 300 tree dan 29.190 node identik (`baseScore`, `featureNames`, `left`, `right`, `feature`, `cond`, `defaultLeft`, `isCat`, `cover`, `mean`, serta seluruh `catSets`).
2. Boot-time fail-fast schema validator test: panggil `loadModel` dengan `objective.name = "reg:squaredlogerror"`, `gradient_booster.name = "dart"`, dan `categories` kosong `{}` -> masing-masing harus `assert.throws(..., Error)`.
3. Non-retention test: panggil `readRuntimeGzipJson("model.json.gz")` dua kali -> `assert.notEqual(first, second)` (memastikan objek JSON mentah tidak disimpan di `cache` Map `lib/data.js`).

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/model.gzip.test.js`
Expected: FAIL (`readRuntimeGzipJson is not a function` / `ERR_MODULE_NOT_FOUND` atau validator belum menolak).

- [ ] **Step 3: Implement `readRuntimeGzipJson`, boot-time validator, direct `Set` loop, and `vercel.json` bundle update**

1. Di `lib/data.js`:
   - Tambah `import { gunzipSync } from "node:zlib";`.
   - Ekspor `readRuntimeGzipJson(name, cfg = getConfig())` yang membaca `readFileSync(resolve(process.cwd(), cfg.runtimeDataDir, name))`, menjalankan `gunzipSync(...)`, lalu `JSON.parse(...toString("utf8"))` langsung tanpa `cache.set`.
2. Di `lib/model.js`:
   - Impor `readRuntimeGzipJson` dari `./data.js`.
   - Di awal `loadModel(raw, categories)`: validasi `raw?.learner?.objective?.name === "reg:squarederror"`, `raw?.learner?.gradient_booster?.name === "gbtree"`, `Array.isArray(featureNames)`, `Array.isArray(featureTypes)`, `featureNames.length === featureTypes.length`, serta setiap fitur `"c"` memiliki `Array.isArray(categories?.[name]) && categories[name].length > 0`. Lempar `new Error(...)` jika gagal.
   - Di `getModel()`: ganti `readRuntimeJson("model.json")` menjadi `readRuntimeGzipJson("model.json.gz")`.
3. Di `lib/tree.js:17-20`:
   - Ganti `new Set(cats.slice(start, start + sizes[k]))` menjadi loop `for (let j = start, end = start + sizes[k]; j < end; j++) set.add(cats[j]);`.
4. Di `vercel.json:8`:
   - Ubah `"includeFiles": "data/runtime/{manifest,model,categories}.json"` menjadi `"includeFiles": "data/runtime/{manifest.json,categories.json,model.json.gz}"`.

- [ ] **Step 4: Run tests and parity gate to verify pass**

Run: `node --test tests/model.gzip.test.js tests/model.predict.test.js tests/model.shap.test.js`
Expected: PASS (100%-node differential test PASS, fail-fast test PASS, non-retention PASS, parity `<= Rp1.000` pada 305 kasus PASS).

- [ ] **Step 5: Commit (if approved by user)**

Catatan: Commit hanya setelah persetujuan eksplisit user.

---

### Task 3: Zero-Stale Vercel Edge CDN Caching & Immutable Assets

**Files:**
- Modify: `.env.example`
- Modify: `lib/config.js:1-16`
- Modify: `lib/http.js:1-10`
- Modify: `api/v1/models/active.js:1-16`
- Modify: `api/v1/stats/dataset.js:1-10`
- Modify: `api/v1/brand-types/compatibility.js:1-12`
- Modify: `api/v1/health.js:1-11`
- Modify: `api/v1/predictions.js:1-33`
- Modify: `vercel.json:1-27`
- Modify: `tests/api.test.js:26-134`

**Interfaces:**
- Produces:
  - `getConfig(env).apiCdnCacheTtl` (`number`, default `86400`, throw `Error` jika `< 0` atau non-integer)
  - `json(data, status = 200, extraHeaders = {})` di `lib/http.js`
  - `cachedJson(data, cfg = getConfig())` di `lib/http.js` (`Cache-Control: public, max-age=0, must-revalidate` + `Vercel-CDN-Cache-Control: public, s-maxage=${ttl}, stale-while-revalidate=${ttl}` saat `ttl > 0`, atau `Cache-Control: no-store` saat `ttl === 0`)
  - `err(detail, status = 422)` di `lib/http.js` selalu mengirim `Cache-Control: no-store`
  - `vercel.json` `headers` untuk `/assets/(.*)` dengan `Cache-Control: public, max-age=31536000, immutable`

- [ ] **Step 1: Write the failing test in `tests/api.test.js`**

Tambahkan asersi dan test baru di `tests/api.test.js`:
1. Pastikan `GET /models/active`, `GET /stats/dataset`, dan `GET /brand-types/compatibility` (respons 200) mengembalikan `cache-control: public, max-age=0, must-revalidate` dan `vercel-cdn-cache-control: public, s-maxage=86400, stale-while-revalidate=86400`.
2. Pastikan `GET /health`, `POST /predictions` (200), dan respons error `422` mengembalikan `cache-control: no-store`.
3. Uji `getConfig({ API_CDN_CACHE_TTL: "0" })` dan `cachedJson({ ok: true }, { apiCdnCacheTtl: 0 })` -> mengembalikan `cache-control: no-store` dan tanpa `vercel-cdn-cache-control`; serta `getConfig({ API_CDN_CACHE_TTL: "-1" })` melempar `Error`.
4. Di test `vercel.json`: pastikan ada entry `headers` dengan `source === "/assets/(.*)"` dan nilai header `Cache-Control` mengandung `immutable`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/api.test.js`
Expected: FAIL (header `cache-control` / `vercel-cdn-cache-control` belum ada dan `vercel.json` belum punya `headers`).

- [ ] **Step 3: Implement config, `lib/http.js` helpers, route handlers, and `vercel.json` headers**

1. Di `.env.example`: tambah `API_CDN_CACHE_TTL=86400`.
2. Di `lib/config.js`: tambah `apiCdnCacheTtl: readInt(env, "API_CDN_CACHE_TTL", 86400)` dan cek `if (apiCdnCacheTtl < 0) throw new Error("API_CDN_CACHE_TTL must be >= 0");`.
3. Di `lib/http.js`:
   - `json(data, status = 200, extraHeaders = {})` menggabungkan `{ "content-type": "application/json; charset=utf-8", ...extraHeaders }`.
   - `cachedJson(data, cfg = getConfig())` mengembalikan `json(data, 200, { "cache-control": "no-store" })` jika `cfg.apiCdnCacheTtl === 0`, selainnya `json(data, 200, { "cache-control": "public, max-age=0, must-revalidate", "vercel-cdn-cache-control": \`public, s-maxage=${cfg.apiCdnCacheTtl}, stale-while-revalidate=${cfg.apiCdnCacheTtl}\` })`.
   - `err(detail, status = 422)` memanggil `json({ detail }, status, { "cache-control": "no-store" })`.
4. Ganti `json(...)` jalur sukses `200`:
   - `api/v1/models/active.js`, `api/v1/stats/dataset.js`, `api/v1/brand-types/compatibility.js` -> `cachedJson(...)`.
   - `api/v1/health.js`, `api/v1/predictions.js` -> `json(..., 200, { "cache-control": "no-store" })`.
5. Di `vercel.json`: tambah `"headers": [{ "source": "/assets/(.*)", "headers": [{ "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }] }]`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/api.test.js`
Expected: PASS.

- [ ] **Step 5: Commit (if approved by user)**

Catatan: Commit hanya setelah persetujuan eksplisit user.

---

### Task 4: Frontend `cachedGet` Terpadu & `matchMedia` Resize

**Files:**
- Modify: `frontend/src/services/api.js:1-55`
- Modify: `frontend/src/hooks/useWindowSize.js:1-18`
- Create: `tests/frontend_api.test.js`

**Interfaces:**
- Produces:
  - `frontend/src/services/api.js`: tetap mengekspor tepat 5 fungsi (`getHealth`, `getActiveModel`, `getDatasetStats`, `checkBrandTypeCompatibility`, `createPrediction`). Gunakan `import.meta.env?.VITE_API_URL` dan `import.meta.env?.VITE_API_TIMEOUT_MS` agar modul aman diimpor oleh `node --test`. Tambah `cachedGet(path, opts)` (batas `getCache.size >= 50`, eviksi saat `.catch()`, isolasi `opts.signal` per pemanggil, sort query param pada `getDatasetStats`, trim pada `checkBrandTypeCompatibility`).
  - `frontend/src/hooks/useWindowSize.js`: `useWindowSize(breakpoint = 768)` memakai `window.matchMedia("(max-width: ${breakpoint - 1}px)")` dan mengembalikan `{ isMobile, isDesktop }`.

- [ ] **Step 1: Write the failing test in `tests/frontend_api.test.js`**

Buat `tests/frontend_api.test.js` yang mem-mock `globalThis.fetch` (dipulihkan pada `afterEach` / `try-finally`) dan menguji:
1. Deduplikasi in-flight paralel: 2 panggilan `getActiveModel()` paralel hanya memicu 1 panggilan `fetch`.
2. Cache hit ulang: panggilan ke-3 `getActiveModel()` mengembalikan hasil sama tanpa `fetch` baru.
3. Eviksi saat reject: `checkBrandTypeCompatibility("Toyota", "ErrorCase")` gagal pada percobaan pertama -> panggilan ulang memicu `fetch` baru dan berhasil.
4. Isolasi `AbortSignal`: 2 panggilan paralel `getDatasetStats({}, { signal: ctrl1.signal })` dan `getDatasetStats({})`; `ctrl1.abort()` membuat pemanggil pertama reject (`AbortError` / pesan timeout), sedangkan pemanggil kedua tetap resolve sukses.
5. Pengurutan query param: `getDatasetStats({ year_min: 2020, brand: "Toyota" })` lalu `getDatasetStats({ brand: "Toyota", year_min: 2020 })` hanya memicu 1 `fetch`.
6. `getHealth()` dan `createPrediction(...)` tetap memanggil `fetch` di setiap panggilan (tidak di-cache).

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/frontend_api.test.js`
Expected: FAIL (jumlah panggilan `fetch` > 1 karena belum ada `cachedGet` dan `import.meta.env` belum optional-chained).

- [ ] **Step 3: Implement `cachedGet` in `frontend/src/services/api.js` and `matchMedia` in `frontend/src/hooks/useWindowSize.js`**

1. Di `frontend/src/services/api.js`:
   - Ubah `import.meta.env.VITE_API_URL` -> `import.meta.env?.VITE_API_URL` dan `import.meta.env.VITE_API_TIMEOUT_MS` -> `import.meta.env?.VITE_API_TIMEOUT_MS`.
   - Tambah `getCache` Map dan `cachedGet(path, opts)` sesuai spesifikasi desain (tanpa meneruskan `opts.signal` ke `request(path)`, bungkus wrapper per pemanggil bila `opts?.signal` ada, `if (getCache.size >= 50) getCache.clear();`, hapus di `.catch()`).
   - Arahkan `getActiveModel`, `getDatasetStats` (dengan `.sort(([a], [b]) => a.localeCompare(b))`), dan `checkBrandTypeCompatibility` (dengan `.trim()`) ke `cachedGet`.
   - Biarkan `getHealth` dan `createPrediction` langsung ke `request(...)`.
2. Di `frontend/src/hooks/useWindowSize.js`:
   - Ganti state `width` + `window.addEventListener("resize", ...)` ke `window.matchMedia(\`(max-width: ${breakpoint - 1}px)\`)` dengan `mql.addEventListener("change", onChange)` dan `return { isMobile, isDesktop: !isMobile }`.

- [ ] **Step 4: Run tests and frontend build to verify pass**

Run: `node --test tests/frontend_api.test.js tests/frontend_static.test.js`
Expected: PASS (semua unit test `api.js`, kontrak 5 ekspor, dan production Vite build single-entry PASS).

- [ ] **Step 5: Commit (if approved by user)**

Catatan: Commit hanya setelah persetujuan eksplisit user.

---

### Task 5: Full Regression Gate, E2E Verification & Documentation Sync

**Files:**
- Modify: `README.md`
- Modify: `AGENTS.md`

**Interfaces:**
- Consumes: seluruh perubahan Task 1 sampai Task 4.
- Produces: dokumentasi `README.md` (Fase 2, 3, 4, 5, 6) dan `AGENTS.md` yang sinkron 100% dengan kode serta catatan hasil pengujian terbaru.

- [ ] **Step 1: Run full unit, contract, parity, and build suite**

Run: `npm test`
Expected: PASS 100% (semua suite lama + test baru, 0 fail, 0 skip).

- [ ] **Step 2: Run Playwright E2E against local server**

1. Jalankan `node tools/local_server.mjs` di background (redirect log ke file sesuai aturan SSD-Guard, atau hentikan setelah selesai).
2. Run: `python -m pytest tests/e2e/test_user_portal.py` (dengan `E2E_BASE_URL=http://127.0.0.1:3000`).
Expected: `9/9` PASS, 0 error console, 0 `pageerror`.

- [ ] **Step 3: Synchronize `README.md` and `AGENTS.md`**

Perbarui `README.md` dan `AGENTS.md` secara sinkron:
- Catat `data/runtime/model.json.gz` (pruned, `NaN` -> `null`, `gzip` level 9) dan `includeFiles` baru di `vercel.json` (sambil menjaga `model.json` lokal untuk audit SHA-256).
- Catat env var `API_CDN_CACHE_TTL=86400`, header `Cache-Control` / `Vercel-CDN-Cache-Control` per endpoint, dan `immutable` untuk `/assets/(.*)`.
- Catat `cachedGet` di `frontend/src/services/api.js` dan `matchMedia` di `frontend/src/hooks/useWindowSize.js`.
- Tambahkan catatan hasil pengujian terbaru (tanggal, perintah, status per suite) pada bagian Fase 5 `README.md` dan `AGENTS.md`.
- Pastikan tidak ada em dash, emoji, atau klaim di luar output uji nyata.

- [ ] **Step 4: Re-verify diff and clean state**

Run: `git diff --check; npm test`
Expected: `git diff --check` exit code 0 tanpa warning whitespace, dan `npm test` PASS.

- [ ] **Step 5: Vercel Preview Verification & User-Approved Commit**

Catatan sebelum promote ke Production:
- Deploy ke Vercel Preview terlebih dahulu, jalankan `curl -I` 2x pada `/api/v1/models/active`, `/api/v1/stats/dataset`, `/api/v1/brand-types/compatibility?brand=Toyota&brand_type=Avanza` (harus `x-vercel-cache: HIT`), `/api/v1/health` (`no-store`), `/assets/*.js` (`immutable`), ukur cold-start `POST /api/v1/predictions`, dan jalankan E2E Playwright terhadap Preview URL.
- Jalankan `git commit` hanya setelah mendapat persetujuan eksplisit dari user.
