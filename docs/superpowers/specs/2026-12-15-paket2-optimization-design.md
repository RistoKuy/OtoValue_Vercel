# Desain Optimisasi Paket 2 Revisi: OtoValue Vercel

**Tanggal:** 2026-12-15
**Status:** Draft - Menunggu Persetujuan
**Cakupan:** Paket 2 Revisi (`model.json.gz`, Fail-Fast Schema Validator, Vercel Edge CDN Caching, Frontend `cachedGet` & `matchMedia`)

---

## 1. Tujuan dan Alasan

Sub-proyek OtoValue Vercel sudah berjalan di Vercel Hobby (`https://otovalue-vercel.vercel.app`) dan lolos seluruh parity test (`65/65` unit/contract test dan `9/9` E2E Playwright). Namun, inspeksi codebase dan metrik produksi menunjukkan tiga bottleneck utama:

1. **Cold-start `POST /api/v1/predictions` lambat (2.095 ms di produksi vs 568 ms warm):** Bundle function menyertakan `data/runtime/model.json` sebesar 21.019.853 byte (21,02 MB, total bersama `categories.json` 21,07 MB). Selain ukuran paket besar, `lib/data.js` melakukan dua kali `JSON.parse` (karena 8.105 token `NaN` pada `split_conditions`), memindai string 21 MB dengan regex, dan menahan objek JSON mentah 21 MB secara permanen di `cache` Map setelah `cachedModel` selesai dibangun (puncak `heapUsed` lokal 149,93 MB, waktu load+compile lokal 192,36 ms).
2. **Pemborosan kuota Function Invocations untuk endpoint `GET` statis:** `lib/http.js` belum mengirim header `Cache-Control` atau `Vercel-CDN-Cache-Control`, dan `vercel.json` belum mengatur cache aset `/assets/(.*)`. Akibatnya, `GET /api/v1/models/active`, `GET /api/v1/stats/dataset` (yang memuat `listings.json` 1.233.048 byte / 21.553 baris dengan 3 pass iterasi), dan `GET /api/v1/brand-types/compatibility` selalu menembus CDN (`MISS`) dan membangunkan Vercel Function.
3. **Loading flicker navigasi SPA dan re-render resize:** `PageContent.jsx` me-remount komponen halaman saat hash route berubah (`#/` <-> `#/prediksi` <-> `#/data`) sehingga `Home.jsx` dan `DataDashboard.jsx` selalu memanggil ulang API tanpa cache di `frontend/src/services/api.js`. Selain itu, `useWindowSize.js` mendengarkan event `resize` tanpa debounce dan memicu re-render penuh `App.jsx` dan `DataDashboard.jsx` pada setiap piksel perubahan lebar, padahal seluruh pemanggil hanya memakai boolean `isMobile` (`< 768px`).

---

## 2. Target, Non-Target, dan Anti-Target

### Target (Goals)
- Memangkas ukuran data bundle `api/v1/predictions.js` dari 21,07 MB menjadi ~733 KB (`model.json.gz` ~683 KB + `categories.json` + `manifest.json`), serta menghentikan retensi objek JSON model mentah di `lib/data.js`.
- Memastikan validasi skema model bersifat fail-fast pada saat ekspor (`tools/export_runtime.py`) maupun saat boot (`lib/model.js`) agar perubahan `objective`, `booster`, atau `feature_names` di versi model masa depan tidak pernah menghasilkan prediksi salah diam-diam.
- Membuktikan kesetaraan lossless 100% pada seluruh 300 tree dan 29.190 node antara `model.json.gz` dan `source/artifacts/xgb-v1/model.json` melalui differential test otomatis.
- Mengaktifkan caching berlapis di Vercel Edge CDN (`Vercel-CDN-Cache-Control`) untuk 3 endpoint `GET` statis tanpa risiko stale metadata di browser pasca-redeploy, serta header `immutable` untuk `/assets/(.*)`.
- Menghilangkan request ulang navigasi tab SPA, duplikasi pengecekan kompatibilitas saat ubah Tahun/KM, dan re-render resize sia-sia di frontend.

### Non-Target (Non-Goals)
- Tidak mengubah kontrak respons JSON endpoint `/api/v1/*` maupun mengekspor model ke browser.
- Tidak mengubah atau menyalin ulang file di repositori induk (`C:\Projects\XAI_Car_CP`) maupun `source/artifacts/xgb-v1/`.
- Tidak mengoptimasi network RTT pada warm `POST /api/v1/predictions` (~568 ms di produksi).
- Tidak mengimplementasikan workspace `TypedArray` Tree SHAP di `lib/treeshap.js` (tetap diposisikan sebagai optimisasi sekunder P2 karena `predictRow` lokal sudah ~5,75 ms).
- Tidak menambahkan prefetch `onBlur` spekulatif di `VehicleForm.jsx`.

### Anti-Target (Anti-Goals)
- Melanggar parity gate XGBoost Python (`|selisih| <= Rp1.000` per harga, per kontribusi SHAP, `base_value`, dan aditivitas).
- Memperkenalkan format biner kustom dengan risiko `RangeError` alignment 8-byte atau bug bitset kategorikal ketika pendekatan `gzip` standar sudah lebih kecil dan bebas bug tersebut.
- Menimbulkan stale metadata model (`xgb-v1` vs `xgb-v2`) di browser klien setelah deployment baru.
- Menambah dependensi npm pada runtime API atau melanggar prinsip Ponytail ULTRA.

---

## 3. Batasan dan Kontrak

1. **Nol dependensi npm runtime di API:** Hanya memakai Node.js 22 built-ins (`node:fs`, `node:path`, `node:zlib`, `node:crypto`) dan Python 3.11 stdlib (`gzip`, `json`, `hashlib`).
2. **Parity Gate Wajib:** Seluruh 305 kasus pada `tests/fixtures/parity_cases.json` (300 baris test split + 5 skenario tepi) wajib lulus `|harga_js - harga_py| <= Rp1.000`, `|shap_js - shap_py| <= Rp1.000`, `|base_js - base_py| <= Rp1.000`, dan `|base + sum(shap) - harga| <= Rp1.000`.
3. **Pelestarian audit lokal `model.json`:** `data/runtime/model.json` tetap dihasilkan oleh `tools/export_runtime.py` di disk lokal agar `tests/runtime_data.test.js` (SHA-256 terhadap `source/artifacts/xgb-v1/model.json`) dan `artifact_path` pada `api/v1/models/active.js` tetap utuh. Hanya `data/runtime/model.json.gz` yang di-bundle ke `api/v1/predictions.js` di `vercel.json`.
4. **Zero Hardcoding & Environment Config:** TTL CDN dikonfigurasi melalui environment variable `API_CDN_CACHE_TTL` (fallback `86400` detik di `lib/config.js` dan `.env.example`).
5. **Sinkronisasi Dokumentasi:** `README.md` (Fase 1 sampai Fase 7) dan `AGENTS.md` wajib diperbarui pada fase implementasi agar selaras dengan seluruh perubahan konfigurasi, arsitektur bundle, dan hasil uji.

---

## 4. Pendekatan yang Dipertimbangkan

Pada sesi brainstorming 5 sub-agent, tiga paket dan dua opsi representasi model dievaluasi:

1. **Paket 1 (Edge CDN + Frontend Cache/matchMedia saja):** Risiko paling rendah karena tidak menyentuh pipeline ML, tetapi tidak memangkas bundle 21,07 MB maupun cold-start 2.095 ms pada `POST /predictions`.
2. **Paket 3 (Paket 2 + Static Flat-TypedArray Tree SHAP):** Menghilangkan 151.717 alokasi heap per request di `lib/treeshap.js`, tetapi rasio usaha-risiko terhadap dampaknya rendah karena `explain` lokal sudah ~3,63 ms dibanding ~568 ms warm RTT produksi.
3. **Paket 2 dengan Opsi Representasi Biner (`model.bin` Safetensors-Lite + Per-Feature Bounded Bitset, ~1,1-1,65 MB):**
   - Kelebihan: waktu cold-load CPU lokal sangat singkat (~15-20 ms), puncak heap kecil (~1,5 MB), dan lookup bitset O(1) di `nextNode`.
   - Kekurangan: menambah ~70-100 baris serializer Python dan parser `TypedArray` di JS, memaksa penjagaan alignment 8-byte terhadap `Buffer` slab pool Node.js, membutuhkan guard bounds bitset 32-bit, serta memerlukan suite fuzzing `pad=1..7`.
4. **Paket 2 Revisi dengan `model.json.gz` Pruned & Pre-Cleaned (~683 KB, Dipilih):**
   - Kelebihan terukur: ukuran file menyusut dari 21,02 MB menjadi **~683 KB** (699.420 hingga 700.068 byte dengan `gzip` level 9, hemat **96,7%**, yaitu **2,4x lebih kecil** daripada `model.bin`). Menghapus 100% risiko format biner kustom, alignment 8-byte, dan bitset, menjaga kontrak traversal JSON di `AGENTS.md`, serta hanya membutuhkan ~25 baris perubahan kode produksi.
   - Trade-off jujur: waktu CPU cold-load lokal (`gunzipSync` 21,06 ms + `JSON.parse` 37,62 ms + `compileTree` 125,96 ms) terukur **~184,63 ms** dengan puncak heap sementara tetap lebih tinggi dari `TypedArray` saat membangun 8.105 `Set`. Namun biaya ini hanya terjadi sekali per cold instance dan jauh lebih kecil dibanding penghematan transfer/ekstraksi paket 30x lebih kecil di Vercel Hobby.

---

## 5. Desain Teknis Paket 2 Revisi

### Bagian 1: `model.json.gz`, Penghapusan Retensi Heap, dan Loop `Set`

1. **`tools/export_runtime.py`:**
   - Tetap menyalin `model.json` dan `metrics.json` ke `data/runtime/`.
   - Buat salinan struktur `model.json` di memori yang telah dibersihkan:
     - Hapus 5 field non-runtime dari setiap tree di `learner.gradient_booster.model.trees`: `base_weights`, `loss_changes`, `parents`, `id`, dan `tree_param`.
     - Ubah nilai `float("nan")` atau token `NaN` di `split_conditions` menjadi `None` (`null` di JSON) agar `JSON.parse` di JS selalu sukses pada percobaan pertama tanpa regex 21 MB.
   - Tulis `data/runtime/model.json.gz` menggunakan `gzip.compress(json_bytes, compresslevel=9, mtime=0)` agar output deterministik.
   - Tambahkan field `model_gz_sha256` pada `data/runtime/manifest.json` di samping `model_sha256`.
2. **`lib/data.js`:**
   - Tambahkan `readRuntimeGzipJson(name, cfg = getConfig())` menggunakan `gunzipSync` dari `node:zlib` dan `JSON.parse(gunzipSync(readFileSync(filePath)).toString("utf8"))`.
   - Jangan simpan hasil parse ke `cache` Map agar objek JSON mentah ~20 MB langsung dibebaskan GC setelah `loadModel()` selesai membangun `cachedModel`.
3. **`lib/model.js`:**
   - Ubah `getModel()` untuk memanggil `readRuntimeGzipJson("model.json.gz")` bersama `readRuntimeJson("categories.json")`.
4. **`lib/tree.js`:**
   - Pada `compileTree`, ganti `new Set(cats.slice(start, start + sizes[k]))` menjadi loop pengisian langsung:
     ```js
     const set = new Set();
     for (let j = start, end = start + sizes[k]; j < end; j++) {
       set.add(cats[j]);
     }
     catSets.set(nodes[k], set);
     ```
     Ini menghapus 8.105 alokasi array sementara saat inisialisasi.
5. **`vercel.json`:**
   - Ubah `functions["api/v1/predictions.js"].includeFiles` menjadi `"data/runtime/{manifest.json,categories.json,model.json.gz}"`.

### Bagian 2: Fail-Fast Schema Validator Ganda

1. **Export-time validator (`tools/export_runtime.py`):**
   - Sebelum menulis `model.json.gz`, pastikan `learner.objective.name == "reg:squarederror"`, `learner.gradient_booster.name == "gbtree"`, `learner.feature_names == FEATURES`, dan `learner.feature_types` cocok dengan `CATEGORICAL_FEATURES`.
   - Untuk setiap tree dan setiap node kategorikal, verifikasi `0 <= cat_code < len(categories[feature_name])`. Ketidakcocokan langsung menggagalkan skrip ekspor dengan error eksplisit.
2. **Boot-time validator (`lib/model.js` di dalam `loadModel`):**
   - Verifikasi `raw?.learner?.objective?.name === "reg:squarederror"` dan `raw?.learner?.gradient_booster?.name === "gbtree"`.
   - Verifikasi `Array.isArray(featureNames)` dan `featureNames.length === featureTypes.length`.
   - Untuk setiap fitur bertipe `"c"`, pastikan `Array.isArray(categories?.[name])` dan `categories[name].length > 0`.
   - Pelanggaran langsung melempar `Error` eksplisit saat inisialisasi model (memicu `503` di `/health` dan gagal cepat di CI/test).

### Bagian 3: Vercel Edge CDN Caching Zero-Stale + Immutable Assets

1. **Konfigurasi (`.env.example` dan `lib/config.js`):**
   - Tambahkan `API_CDN_CACHE_TTL=86400` di `.env.example`.
   - Di `lib/config.js`, baca `apiCdnCacheTtl: readInt(env, "API_CDN_CACHE_TTL", 86400)` dan lempar `Error` jika `< 0`.
2. **Helper HTTP (`lib/http.js`):**
   - Perluas `json(data, status = 200, extraHeaders = {})` agar menggabungkan header tambahan secara native.
   - Tambahkan `cachedJson(data, cfg = getConfig())`:
     - Jika `cfg.apiCdnCacheTtl > 0`, kirim `Cache-Control: public, max-age=0, must-revalidate` dan `Vercel-CDN-Cache-Control: public, s-maxage=${ttl}, stale-while-revalidate=${ttl}`.
     - Jika `cfg.apiCdnCacheTtl === 0`, kirim `Cache-Control: no-store`.
   - Pada `err(detail, status = 422)`, selalu kirim `Cache-Control: no-store`.
3. **Penerapan per endpoint (`api/v1/`):**
   - `GET /api/v1/models/active` (200): `cachedJson(...)`.
   - `GET /api/v1/stats/dataset` (200): `cachedJson(...)`.
   - `GET /api/v1/brand-types/compatibility` (200): `cachedJson(...)`.
   - `GET /api/v1/health` (200/503): kirim `Cache-Control: no-store`.
   - `POST /api/v1/predictions` (200/422): kirim `Cache-Control: no-store` pada respons sukses `200` (jalur error sudah melalui `err()`).
4. **Immutable Assets (`vercel.json`):**
   - Tambahkan blok `"headers"` untuk `source: "/assets/(.*)"` dengan header `Cache-Control: public, max-age=31536000, immutable`. File `index.html` tetap tidak diberi header `immutable`.

### Bagian 4: Frontend `cachedGet` Terpadu dan `matchMedia` Resize

1. **`frontend/src/services/api.js`:**
   - Tambahkan `const getCache = new Map();` dan helper `cachedGet(path, opts)` dengan perilaku:
     - Simpan Promise `request(path)` di `getCache` tanpa meneruskan `opts.signal` ke `fetch` bersama, sehingga pembatalan komponen (misalnya StrictMode atau pindah tab cepat) tidak membatalkan request bagi pemanggil lain.
     - Jika `opts?.signal` diberikan, bungkus `pending` dengan listener `abort` per pemanggil yang hanya me-reject wrapper pemanggil tersebut.
     - Hapus key dari `getCache` pada `.catch()` agar error jaringan/5xx tidak pernah ter-cache dan percobaan ulang tetap menembak API.
     - Terapkan batas defensif 1 baris sebelum menyimpan entri baru: `if (getCache.size >= 50) getCache.clear();`.
   - Arahkan 3 fungsi GET statis ke `cachedGet`:
     - `getActiveModel(opts)` -> `cachedGet("/models/active", opts)`
     - `getDatasetStats(params = {}, opts)` -> saring nilai kosong lalu urutkan key parameter (`.sort(([a], [b]) => a.localeCompare(b))`) sebelum `cachedGet(...)`.
     - `checkBrandTypeCompatibility(brand, brandType, opts)` -> trim `brand` dan `brandType` sebelum `URLSearchParams`, lalu `cachedGet(...)`.
   - `getHealth` dan `createPrediction` tetap langsung ke `request(...)` tanpa cache.
   - `VehicleForm.jsx` tidak diubah (tetap memanggil `await checkBrandTypeCompatibility(...)` secara on-demand saat submit, tanpa prefetch `onBlur`).
2. **`frontend/src/hooks/useWindowSize.js`:**
   - Ganti `window.addEventListener("resize", ...)` menjadi `window.matchMedia("(max-width: ${breakpoint - 1}px)")` sehingga perubahan state `isMobile` / `isDesktop` hanya terjadi saat lebar layar melintasi batas `768px`.

---

## 6. Strategi Verifikasi dan Gate Deploy

1. **Exhaustive 100%-Node Differential Test (`tests/`):**
   - Muat `source/artifacts/xgb-v1/model.json` dan `data/runtime/model.json.gz`, lalu bandingkan 100% dari 300 tree dan seluruh 29.190 node (`baseScore`, `featureNames`, `left`, `right`, `feature`, `cond`, `defaultLeft`, `isCat`, `cover`, `mean`, dan ukuran/isi `catSets`) untuk memastikan pruning lossless total.
2. **Fail-Fast Schema & Integrity Tests (`tests/`):**
   - Uji `loadModel` menolak `objective` selain `"reg:squarederror"`, `booster` selain `"gbtree"`, dan ketidakcocokan `feature_names`/`categories`.
   - Periksa `model_gz_sha256` di `tests/runtime_data.test.js` bersama cek `model_sha256` yang sudah ada.
3. **API & Frontend Unit Tests:**
   - `tests/api.test.js`: verifikasi exact header `cache-control` dan `vercel-cdn-cache-control` pada 3 endpoint GET sukses, `no-store` pada `/health`, `POST /predictions`, dan respons `422`.
   - Unit test `api.js`: verifikasi deduplikasi in-flight, eviksi saat reject, isolasi `AbortSignal`, dan pengurutan query param `getDatasetStats`.
   - `tests/frontend_static.test.js`: pastikan 5 ekspor `api.js`, urutan validasi `VehicleForm.jsx`, 0 emoji, dan 0 URL hardcode tetap lulus.
4. **Full Gate & Verifikasi Preview Deployment:**
   - Parity gate 305 kasus (`node --test tests/model.predict.test.js tests/model.shap.test.js`, batas `<= Rp1.000`).
   - `npm test` PASS 100% dan `npm run build` PASS (entry tunggal `frontend/dist/index.html`).
   - Playwright E2E `tests/e2e/test_user_portal.py` PASS 9/9 terhadap server lokal dan Vercel Preview Deployment.
   - Cek `curl -I` di Vercel Preview untuk memastikan `x-vercel-cache: HIT` pada request kedua 3 endpoint GET, `immutable` pada `/assets/*.js`, `no-store` pada `/health`, serta ukur latensi cold-start aktual `POST /api/v1/predictions` sebelum promote ke Production.

---

## 7. Ruang Lingkup yang Diserahkan ke Builder

- Penamaan file test baru atau penempatan blok uji tambahan di dalam suite `tests/` eksisting.
- Redaksi pesan error spesifik pada fail-fast validator di `tools/export_runtime.py` dan `lib/model.js`.
- Eksekusi `git commit` hanya dilakukan setelah mendapat persetujuan eksplisit dari user.
