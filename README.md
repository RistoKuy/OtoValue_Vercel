# OtoValue Vercel

Sub-proyek demo publik **OtoValue** (Prediksi Harga Mobil Bekas dengan XGBoost + Tree SHAP) yang berjalan penuh pada **Vercel Hobby (Free Tier)** tanpa server, Docker, atau PostgreSQL.

Repositori induk (capstone FastAPI + PostgreSQL + Docker): `C:\Projects\XAI_Car_CP` (baca-saja).
Aturan agen dan kontrak teknis lengkap: [AGENTS.md](AGENTS.md).
Rencana implementasi detail: [2026-12-15-otovalue-vercel.md](docs/superpowers/plans/2026-12-15-otovalue-vercel.md).

---

## Fase 1: Analisis Kebutuhan dan Batasan

- **Target fitur:** seluruh fitur publik User Portal (Beranda + model card, Prediksi Harga + penjelasan Tree SHAP 6 fitur, Dashboard Data 21.553 listing).
- **Batasan Vercel Hobby:** batas bundle tak terkompresi 250 MB per serverless function, tanpa persistent worker, tanpa PostgreSQL bawaan, tanpa port sekunder.
- **Keputusan arsitektur (Option B):**
  - Model `xgb-v1` dan dataset `Bekas`/`Used` diekspor offline ke JSON statis di `data/runtime/` (total di bawah 60 MB).
  - Inferensi XGBoost (300 tree, `enable_categorical=True`) dan Tree SHAP ditulis dalam JavaScript ESM murni (Node.js 22, nol dependensi npm runtime).
  - Fitur di luar scope: Developer Portal, ETL upload CSV, `training_worker`, rollback model, penyimpanan riwayat prediksi, Swagger UI.

---

## Fase 2: Desain Arsitektur dan Kontrak API

```text
Browser (React User Portal, frontend/dist)
        |  fetch same-origin /api/v1/*
        v
Vercel Edge Network (HTTPS)
        |-- static: frontend/dist/index.html
        +-- Vercel Functions (Node.js 22, api/v1/*.js)
                +-- lib/model.js + lib/treeshap.js -> data/runtime/{manifest,model,categories}.json
                +-- lib/stats.js                   -> data/runtime/listings.json
                +-- lib/compat.js                  -> data/runtime/brand_types.json
```

### Kontrak API (`/api/v1`)

| Method | Endpoint | Fungsi |
| --- | --- | --- |
| GET | `/api/v1/health` | Status layanan dan versi model aktif (`xgb-v1`) |
| POST | `/api/v1/predictions` | Estimasi harga + penjelasan Tree SHAP 6 fitur (stateless) |
| GET | `/api/v1/models/active` | Metadata dan metrik evaluasi model aktif |
| GET | `/api/v1/stats/dataset` | Ringkasan statistik, rincian kelompok, dan histogram harga 12 bucket |
| GET | `/api/v1/brand-types/compatibility` | Validasi kecocokan pasangan merek dan tipe kendaraan |

Seluruh endpoint administratif dari proyek induk tidak disertakan dan mengembalikan HTTP 404.

---

## Fase 3: Konfigurasi dan Struktur Proyek

Struktur target:
- `api/v1/`: lima Vercel Functions Node.js 22 (`health.js`, `predictions.js`, `models/active.js`, `stats/dataset.js`, `brand-types/compatibility.js`) dengan `includeFiles` terpisah per fungsi di `vercel.json` sehingga hanya `predictions.js` yang memaketkan `model.json.gz` (729.971 byte).
- `lib/`: modul bisnis (`config.js`, `data.js`, `validate.js`, `tree.js`, `model.js`, `treeshap.js`, `compat.js`, `stats.js`, `http.js`).
- `frontend/`: User Portal React + Vite + Tailwind CSS (entry tunggal `index.html`), dengan `cachedGet` di `services/api.js` dan `matchMedia` di `hooks/useWindowSize.js`.
- `data/runtime/`: hasil ekspor offline (`manifest.json`, `model.json` untuk audit SHA-256 lokal, `model.json.gz` untuk bundle function prediksi, `categories.json`, `metrics.json`, `listings.json`, `brand_types.json`).
- `source/`: salinan beku `dataset.csv` dan `artifacts/xgb-v1/` dari proyek induk.
- `tools/`: skrip Python 3.11 offline (`export_runtime.py`, `make_fixtures.py`) serta server lokal opsional `local_server.mjs` untuk menjalankan `frontend/dist` dan `api/v1/*` secara lokal tanpa Vercel CLI login.
- `tests/`: unit/parity test (`node --test`) dan Playwright E2E (`tests/e2e/test_user_portal.py`).

Variabel environment (lihat `.env.example`):
- `MIN_YEAR` (default `1930`), `MAX_YEAR` (default `2026`), `MAX_KM` (default `1000000`)
- `RUNTIME_DATA_DIR` (default `data/runtime`), `API_CDN_CACHE_TTL` (default `86400`, set `0` untuk menonaktifkan Edge CDN cache)
- `SOURCE_ARTIFACT_DIR` (default `source/artifacts/xgb-v1`), `SOURCE_DATASET_PATH` (default `source/dataset.csv`), `E2E_BASE_URL`
- Frontend: `VITE_API_URL` (kosong = same-origin `/api/v1`), `VITE_API_TIMEOUT_MS` (default `20000`)

---

## Fase 4: Implementasi dan Ekspor Data Runtime

Status saat ini: **seluruh Task 1 sampai Task 11 selesai; aplikasi ter-deploy dan terverifikasi pada Production Vercel (`https://otovalue-vercel.vercel.app`).**

Alur ekspor offline (Task 1 & Task 2):
```powershell
C:\python\python313\cpython-3.11.15-windows-x86_64-none\python.exe -m venv .venv
.venv\Scripts\python -m pip install -r tools/requirements.txt
.venv\Scripts\python tools/export_runtime.py
# Output: exported xgb-v1: 21553 listings, 1883 brand/type pairs -> data\runtime
```

Ukuran terukur `data/runtime/` (total di bawah batas 60 MB):
- `model.json`: 21.019.853 byte (disimpan lokal untuk audit SHA-256 terhadap `source/artifacts/xgb-v1/model.json`)
- `model.json.gz`: 729.971 byte (pruned 5 field non-runtime, `NaN` -> `null`, `gzip` level 9 deterministik; di-bundle ke `api/v1/predictions.js`)
- `listings.json`: 1.233.048 byte (21.553 baris `Bekas`/`Used`)
- `brand_types.json`: 75.095 byte (1.883 pasangan unik terurut)
- `categories.json`: 49.567 byte (`brand=46`, `machine_type=2`, `location=20`, `brand_type=1743`)
- `manifest.json` & `metrics.json`

Mesin inferensi JavaScript (`lib/tree.js`, `lib/model.js`, `lib/treeshap.js`) memuat `model.json.gz` dan `categories.json` sekali per instance function tanpa menahan objek JSON mentah di `lib/data.js`, melakukan validasi skema fail-fast (`objective`, `gradient_booster`, `feature_names`, `categories`), serta menggunakan `Math.fround` untuk parity float32 XGBoost dan Tree SHAP path-dependent (Algorithm 2). Endpoint `GET /models/active`, `/stats/dataset`, dan `/brand-types/compatibility` mengirim `Cache-Control: public, max-age=0, must-revalidate` + `Vercel-CDN-Cache-Control`, sedangkan `/health`, `POST /predictions`, dan respons error mengirim `Cache-Control: no-store`. Asset `/assets/(.*)` di `vercel.json` memakai `Cache-Control: public, max-age=31536000, immutable`.

---

## Fase 5: Integrasi dan Pengujian

### Perintah pengujian

```powershell
# Unit, kontrak API, statistik, kompatibilitas, dan parity XGBoost/Tree SHAP (Task 1-9)
npm test

# Build User Portal tunggal (Task 9)
npm run build

# E2E Playwright terhadap vercel dev lokal atau Preview URL (Task 10-11)
$env:E2E_BASE_URL="http://localhost:3000"
.venv\Scripts\python tests/e2e/test_user_portal.py
```

### Gerbang kualitas wajib
- Parity harga dan Tree SHAP terhadap Python `Booster.predict(pred_contribs=True)` pada 300 baris test split + 5 skenario: selisih maksimum `<= Rp1.000`, aditivitas `|base + sum(shap) - harga| <= Rp1.000`.
- Total ukuran `data/runtime/` di bawah 60 MB.
- Zero emoji dan zero hardcoded URL lokal pada `frontend/src/`.
- E2E User Portal lulus pada 390px, 768px, 1440px, aksesibilitas keyboard, WCAG AA terang/gelap, dan 0 error console.

### Pembuatan fixture referensi Python (Task 2)
```powershell
.venv\Scripts\python tools/make_fixtures.py
# Output: wrote 305 parity cases, 6 stats cases, 10 compat cases
```
- `tests/fixtures/parity_cases.json`: 300 baris test split (`seed=42`) + 5 skenario (`tipikal`, `km-ekstrem`, `tahun-tua`, `asing`, `fallback-km2`) dari `Booster.predict` dan `pred_contribs=True`.
- `tests/fixtures/stats_expected.json`: 6 set filter statistik dataset (termasuk hasil kosong).
- `tests/fixtures/compat_expected.json`: 10 pasangan uji normalisasi dan kompatibilitas merek/tipe.

### Log hasil pengujian
- `2026-12-15` (Paket 2 Revisi): `npm test` (75/75 PASS): `runtime_data.test.js` (7/7, `model.json.gz` 729.971 byte), `model.gzip.test.js` (3/3, 100%-node differential check 300 tree / 29.190 node + fail-fast schema + non-retention), `api.test.js` (12/12, verifikasi `Cache-Control` / `Vercel-CDN-Cache-Control` / `no-store` / `/assets/(.*)` immutable), `frontend_api.test.js` (5/5, `cachedGet` deduplikasi, eviksi error, isolasi `AbortSignal`, sort query), `frontend_static.test.js` (7/7), `model.predict.test.js` (8/8, `max price diff Rp0`), `model.shap.test.js` (6/6, `max shap diff Rp324,54`, aditivitas `<= Rp1.000`), `validate.test.js` (18/18), `fixtures.test.js` (3/3), `compat.test.js` (3/3), `stats.test.js` (3/3).
- `2026-12-15` (Paket 2 Revisi): `.venv\Scripts\python.exe -m pytest tests/e2e/test_user_portal.py` terhadap `node tools/local_server.mjs` (`http://127.0.0.1:3000`): 9/9 PASS, 0 FAIL, 0 error console.
- `2026-12-15` (Baseline awal): `npm test` (65/65 PASS), Playwright E2E lokal (9/9 PASS), Production Vercel (`https://otovalue-vercel.vercel.app`, `dpl_4F3ogcAMgGpWp9pajfdqNRzcudd2`): smoke test seluruh 5 endpoint + 404 admin PASS (`POST /predictions` cold `2095 ms`, warm `568 ms`, `diff=0`), Playwright E2E `9/9 PASS`, `npm run build` PASS.

---

## Fase 6: Deployment ke Vercel Hobby

```powershell
# Pengembangan lokal
npx vercel dev --listen 3000

# Preview Deployment
npx vercel

# Promote ke Production setelah seluruh gerbang Fase 5 lulus
npx vercel --prod
```

Atur environment variables (`MIN_YEAR`, `MAX_YEAR`, `MAX_KM`, `RUNTIME_DATA_DIR`, `API_CDN_CACHE_TTL`) pada Vercel Project Settings sebelum promote ke Production.

Status deploy (`2026-12-15`):
- Project: `aristo-baadis-projects/otovalue-vercel` (`MIN_YEAR`, `MAX_YEAR`, `MAX_KM`, `RUNTIME_DATA_DIR` terpasang di Preview dan Production).
- Deployment aktif (`READY`, `target: production`, `dpl_4F3ogcAMgGpWp9pajfdqNRzcudd2`): `https://otovalue-vercel.vercel.app` (alias dari `https://otovalue-vercel-141jvolgg-aristo-baadis-projects.vercel.app`).
- Catatan: deploy ulang `--prod` kedua terkena `TEAM_ACCESS_REQUIRED` karena email commit author Git berbeda dari email akun tim Vercel; deployment pertama tetap aktif sebagai Production.

---

## Fase 7: Pemeliharaan dan Pembaruan Model

Karena proyek ini tidak memiliki `training_worker`, pembaruan model dilakukan offline:
1. Latih dan evaluasi versi model baru di proyek induk (`C:\Projects\XAI_Car_CP`).
2. Salin keenam file artifact ke `source/artifacts/<versi>/` dan perbarui `source/dataset.csv` bila perlu.
3. Jalankan `tools/export_runtime.py` dan `tools/make_fixtures.py`.
4. Jalankan `npm test` (termasuk parity test) dan E2E lokal.
5. Deploy ulang ke Vercel Preview, verifikasi, lalu promote ke Production.
