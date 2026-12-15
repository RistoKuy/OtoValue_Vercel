# Agent Execution Rules & Documentation Router

> **Project:** OtoValue Vercel: User Portal prediksi harga mobil bekas berbasis XGBoost yang berjalan penuh di Vercel Hobby (Free Tier).
>
> **Parent project:** `C:\Projects\XAI_Car_CP` (OtoValue capstone, FastAPI + PostgreSQL + Docker). Repositori ini adalah sub-proyek demo terpisah. Repositori induk bersifat referensi baca-saja.

## Ponytail Execution Mode: ULTRA
- **YAGNI / Zero Bloat**: Delete, omit, or simplify unused code/abstractions. Build the absolute minimum working logic.
- **Native / Stdlib First**: Use standard JavaScript (Node.js 22 built-ins, Web `Request`/`Response`, `node:test`, `node:assert`) and native platform capabilities. Runtime API dependencies: zero npm packages. Frontend stays on the agreed stack (React, Vite, Tailwind CSS). Offline Python tooling stays on the parent stack (XGBoost, pandas, NumPy, scikit-learn, joblib).
- **One-Liner Bias**: Favor direct, flat logic over multi-layer abstractions and redundant boilerplate.
- **Clean Inline Documentation Rule**: Do NOT write unnecessary meta-comments. Keep inline documentation simple, clean, direct, and focused strictly on describing what the code does.
- **Universal Zero Hardcoding & Environment Config Rule**: NEVER hardcode API URLs, deployment hostnames, port numbers, secret keys, validation bounds, model paths, or model versions in source code. All external endpoints, secrets, and system parameters MUST be configured via environment variables (Vercel Project Environment Variables and local `.env`, with `.env.example` committed). Defaults inside `lib/config.js` are allowed only as fallback values that mirror `.env.example`.
- **No Emojis in Frontend Rule**: Never use emoji characters in UI components, buttons, badges, or headers. Use clean inline SVG icons, typography badges, or simple text labels instead.
- **Strict User Permission for Git Commit Rule**: NEVER execute `git commit` or commit code changes without explicit user request or prior user approval.
- **Comprehensive Commit Description Rule**: Every git commit message MUST include a clear, descriptive subject line followed by a comprehensive, detailed multi-line commit body explaining all specific code updates, files modified, and underlying architectural rationale.
- **Single Author Commit Rule**: DILARANG menambahkan AI Agents sebagai co-author. NEVER add AI Agents as co-author, `Co-authored-by` trailers, co-author attribution, generated-by credits, or any assistant or agent signature to commit messages. The only author and committer allowed is the repository owner, Aristo Baadi <153489661+RistoKuy@users.noreply.github.com>. Commits created by an agent must carry the main author only.
- **Continuous Documentation Synchronization Rule**: ALWAYS update and synchronize [README.md](README.md) (Fase 1 sampai Fase 7) and [AGENTS.md](AGENTS.md) whenever code, architecture, endpoints, runtime data, or configurations change. [README.md](README.md) MUST always match the actual program. Never leave documentation stale or lagging behind implementation.
- **Parent Repository Protection Rule**: JANGAN mengubah apa pun di `C:\Projects\XAI_Car_CP`, termasuk `capstone.md`, `AGENTS.md`, artifact `xgb-v1`, dan kode backend. Repositori induk hanya dibaca untuk referensi kontrak. Laporan capstone (`capstone.md`, Bab III sampai Bab V) tetap beku dan tidak disalin atau diubah dari proyek ini.
- **Testing Result Publication Rule**: Hasil pengujian terbaru WAJIB dicatat di bagian `Fase 5: Integrasi dan Pengujian` pada [README.md](README.md) dan ringkasan `Methodology & Testing Requirements` di [AGENTS.md](AGENTS.md). Catat tanggal eksekusi, perintah, lingkungan, status per suite, dan metrik kunci.
- **Documentation Centralization Rule**: ALL documentation MUST be centralized in [README.md](README.md) and [AGENTS.md](AGENTS.md). NEVER create fragmented `README.md` files inside subdirectories (`api/`, `lib/`, `frontend/`, `tools/`, `tests/`). The only other Markdown files allowed are plans and specs under `docs/superpowers/`.
- **Mandatory Skills Invocation Rule (`using-superpowers` & `antislop-copywriting`)**: ALWAYS invoke and strictly adhere to `using-superpowers` (skill-first workflow discipline before any response or action) and `antislop-copywriting` (zero AI slop, zero buzzwords, absolute ban on em dashes, zero emojis in prose/headings, strictly grounded facts and metrics) across all prompt turns, code generations, reports, and documentation updates.

---

## Primary Project Goals

Sub-proyek ini membawa seluruh fitur publik User Portal OtoValue ke Vercel Hobby tanpa server, container, atau database:

1. **Prediksi Harga Mobil Bekas**: Model XGBoost `xgb-v1` yang sama persis dengan proyek induk memprediksi `price` dari `brand`, `brand_type`, `machine_type`, `year`, `km_1` (fallback `km_2`), dan `location`.
2. **Interpretasi Prediksi (Tree SHAP)**: Kontribusi enam fitur dihitung per request dengan implementasi Tree SHAP JavaScript yang setara dengan `Booster.predict(pred_contribs=True)`.
3. **Dashboard Data**: Statistik listing `Bekas`/`Used` (ringkasan, histogram harga 12 bucket, transmisi, tahun, lokasi, merek teratas) dihitung dari snapshot JSON statis.

Deliverable: satu proyek Vercel berisi build Vite User Portal + lima Vercel Functions Node.js + data runtime JSON hasil ekspor offline dari artifact `xgb-v1` dan `dataset.csv`.

**Gerbang utama**: prediksi dan SHAP JavaScript WAJIB lolos parity test terhadap XGBoost Python (`|selisih| <= Rp1.000` per harga dan per kontribusi, aditivitas `|base + sum(shap) - harga| <= Rp1.000`). Tanpa parity PASS, deploy tidak boleh dilakukan.

---

## Mandatory Pre-Task Rule for AI Agents
> [!IMPORTANT]
> **ALWAYS INVOKE MANDATORY SKILLS & VERIFY PROJECT CONTEXT BEFORE TAKING ACTION**
>
> 1. **Mandatory Skills**: Selalu aktifkan `using-superpowers` dan `antislop-copywriting`.
> 2. **Git History & State**: Jalankan `git log -n 10 --oneline`, `git status --short`, dan `git diff --check`.
> 3. **Blueprint & Plan**: Baca `AGENTS.md`, `README.md`, dan rencana aktif di `docs/superpowers/plans/`.
> 4. **Data Verification**: Periksa header `source/dataset.csv` dan isi `source/artifacts/xgb-v1/` sebelum mengubah ekspor, fitur, atau data runtime.

---

## Mandatory Documentation Update Rule for AI Agents
> [!IMPORTANT]
> **ALWAYS KEEP ALL DOCUMENTATION SYNCHRONIZED WITH CODE CHANGES**
>
> 1. Setiap perubahan endpoint, struktur data runtime, konfigurasi env, atau alur deploy WAJIB diikuti pembaruan [README.md](README.md) dan [AGENTS.md](AGENTS.md) pada turn yang sama.
> 2. Dokumentasi hanya berada di [README.md](README.md), [AGENTS.md](AGENTS.md), dan `docs/superpowers/`.

---

## Project Documentation Router

| Path | Isi |
| --- | --- |
| [README.md](README.md) | Panduan Fase 1 sampai Fase 7: analisis, desain, implementasi, ekspor data, pengujian, deploy Vercel, dan pemeliharaan. |
| [docs/superpowers/plans/2026-12-15-otovalue-vercel.md](docs/superpowers/plans/2026-12-15-otovalue-vercel.md) | Rencana implementasi lengkap per task (TDD, file, interface, perintah verifikasi). |
| [source/dataset.csv](source/dataset.csv) | Salinan dataset mentah induk: 22.679 baris, 14 kolom, target `price`, tanpa missing value. Sumber: scraping Mobil123 (2025) dari [aliabdurrahman10/Used-Car-Analysis-in-Indonesia](https://github.com/aliabdurrahman10/Used-Car-Analysis-in-Indonesia). Hanya dibaca oleh `tools/`. |
| [source/artifacts/xgb-v1/](source/artifacts/xgb-v1/) | Salinan beku artifact induk: `model.json`, `preprocessing.joblib`, `feature_schema.json`, `metrics.json`, `training_config.json`, `shap_config.json`. Jangan diubah. |
| `data/runtime/` | Data runtime hasil `tools/export_runtime.py` yang dibaca Vercel Functions. Dihasilkan ulang, tidak diedit manual. |
| `tools/` | Tooling Python 3.11 offline: ekspor data runtime dan pembuatan fixture parity. Tidak ikut deploy. |
| `tests/` | Test `node:test` untuk API, model, Tree SHAP, statistik, dan kompatibilitas, plus fixture hasil Python. |
| [docs/views/](docs/views/) | Tangkapan layar User Portal dari proyek induk sebagai acuan visual (`beranda.jpeg`, `data.jpeg`, `hitung.jpeg`, `hitung_hasil.jpeg`, `main.jpg`, dan varian `.jpg`). |

---

## Architecture Contract (Wajib Dipertahankan)

### Arsitektur runtime
```text
Browser (React User Portal, frontend/dist)
        |  fetch same-origin /api/v1/*
        v
Vercel Edge Network (HTTPS, satu domain)
        |
        +-- static: frontend/dist/index.html + assets
        +-- Vercel Functions (Node.js 22, api/v1/*.js)
                |
                +-- lib/model.js     -> data/runtime/model.json.gz + categories.json
                +-- lib/treeshap.js  -> Tree SHAP per tree
                +-- lib/stats.js     -> data/runtime/listings.json
                +-- lib/compat.js    -> data/runtime/brand_types.json
                +-- lib/config.js    -> environment variables
```

### Single source of truth untuk model
Seluruh data runtime diturunkan dari artifact beku induk:
```text
Offline:  source/artifacts/xgb-v1 + source/dataset.csv -> tools/export_runtime.py -> data/runtime/*.json + model.json.gz
Runtime:  request -> lib/validate.js -> encode kategori (categories.json) -> traversal 300 tree (model.json.gz) -> Tree SHAP -> response
```
Urutan kategori di `categories.json` WAJIB sama dengan `preprocessing.joblib` (`CategoricalPreprocessor.categories_`) karena indeks list adalah kode kategori XGBoost. Kategori asing dipetakan ke missing (`NaN`) dan mengikuti `default_left`.

### Explainability sebagai bagian dari inference
```text
Input -> Prediction -> Tree SHAP -> UI
```
Model tidak pernah dikirim ke browser. Tree SHAP berjalan di Vercel Function.

### API-first architecture
Frontend tidak menjalankan model. Semua inference melalui `POST /api/v1/predictions`. Route handler hanya memvalidasi dan memanggil modul `lib/`.

### API Contract (base URL `/api/v1`)
- `GET  /health`: `{"status": "ok", "model_version": "xgb-v1"}`; 503 bila file runtime tidak terbaca.
- `POST /predictions`: request `{brand, brand_type, machine_type, location, year, km_1, km_2}`; response `{prediction_id, model_version, predicted_price, currency: "IDR", explanation: {base_value, features: [{feature, value, shap_value}]}}`. Field tambahan, tipe salah, atau batas terlampaui menghasilkan 422 `{detail}`. Prediksi tidak disimpan.
- `GET  /models/active`: `{model_version, model_name: "xgboost", active: true, artifact_path, metrics: {test: {mae, rmse, mape, r2, n_test}}}`.
- `GET  /stats/dataset`: filter opsional `brand`, `location`, `machine_type`, `year_min`, `year_max`; response sama dengan `DatasetStatsResponse` induk.
- `GET  /brand-types/compatibility?brand=...&brand_type=...`: `{is_known, matches_brand}`; normalisasi huruf, spasi, tanda baca, dan penghapusan prefiks merek sama dengan induk.

Endpoint lain milik induk (`/predictions/{id}`, `/models`, `/models/rollback`, `/training/jobs`, `/datasets/*`, `/etl/*`, `/developer/*`, Swagger `/docs`) TIDAK ada di sub-proyek ini dan mengembalikan 404 bawaan Vercel.

### Stack yang Disepakati
| Layer | Technology |
|---|---|
| Frontend | React 18 + Vite 6 + Tailwind CSS 4 (User Portal saja) |
| API | Vercel Functions, Node.js 22, JavaScript ESM, Web `Request`/`Response`, nol dependensi npm |
| ML runtime | Traversal tree XGBoost JSON + Tree SHAP JavaScript |
| Data runtime | JSON statis di `data/runtime/` |
| Offline tooling | Python 3.11 + XGBoost 2.1.3 + pandas 2.2.3 + NumPy 1.26.4 + scikit-learn 1.9.0 + joblib 1.4.2 |
| Testing | `node --test` (API, model, parity), Playwright Python (E2E User Portal) |
| Hosting | Vercel Hobby (Free Tier) |
| Config | Vercel Environment Variables + `.env` lokal |

Penyimpangan dari stack induk (tanpa FastAPI, PostgreSQL, Docker, Nginx) disetujui user pada 15 Des 2026 khusus untuk sub-proyek ini.

---

## Rule Implementasi Kunci

- **Dataset filter**: Statistik dan pasangan merek/tipe HANYA dari listing `Bekas` dan `Used` (21.553 baris dari `dataset.csv`, tanpa deduplikasi, sama dengan seed tabel `listings` induk).
- **Kilometer**: Model memakai `km_1`. Bila `km_1` kosong, API memakai `km_2` (`effective_km_1`). Minimal satu wajib diisi.
- **Validation bounds**: `MIN_YEAR <= year <= MAX_YEAR`, `0 <= km_1/km_2 <= MAX_KM`, harga output `max(0, round(price))`. Default `.env.example`: `MIN_YEAR=1930`, `MAX_YEAR=2026`, `MAX_KM=1000000`.
- **Panjang string**: `brand` 1..64, `brand_type` 1..128, `machine_type` 1..32, `location` 1..64 karakter. Request dengan field di luar tujuh field kontrak ditolak 422.
- **Model loading**: `model.json.gz` (pruned, `NaN` -> `null`, 729.971 byte) dan `categories.json` dimuat sekali per instance function (cache module scope), tanpa menahan JSON mentah di `lib/data.js`, disertai fail-fast schema validator di `tools/export_runtime.py` dan `lib/model.js`. `model.json` tetap disimpan lokal untuk audit SHA-256.
- **Caching HTTP & CDN**: `API_CDN_CACHE_TTL` (default `86400` di `.env.example` dan `lib/config.js`) mengontrol `Vercel-CDN-Cache-Control` pada 3 endpoint GET statis (`Cache-Control: public, max-age=0, must-revalidate`), sedangkan `/health`, `POST /predictions`, dan error memakai `no-store`. `/assets/(.*)` di `vercel.json` memakai `immutable`.
- **Float32 parity**: Perbandingan split dan akumulasi prediksi memakai `Math.fround` agar setara dengan float32 XGBoost.
- **Split categorical XGBoost**: kategori yang tercantum di `categories` node menuju anak kanan; selain itu ke kiri; nilai missing mengikuti `default_left`. Split numerik: `x < split_condition` ke kiri.
- **Nilai leaf**: `split_conditions[node]` pada node dengan `left_children[node] == -1`. Cover node: `sum_hessian`.
- **Base value**: `base_score` (dari `learner_model_param`) ditambah rata-rata tertimbang cover root setiap tree.
- **Ukuran data runtime**: total `data/runtime/` WAJIB di bawah 60 MB (batas bundle function Vercel 250 MB tak terkompresi).
- **Update model**: tidak ada retraining online. Model baru dilatih di proyek induk, artifact disalin ke `source/artifacts/<versi>/`, `tools/export_runtime.py` dijalankan ulang, parity test dijalankan, lalu deploy ulang.
- **Out of scope**: Developer Portal, ETL/upload CSV, training worker, rollback, penyimpanan prediksi, `GET /predictions/{id}`, Swagger UI, PostgreSQL, Docker, autentikasi, multi-model, LIME, drift detection.

---

## Frontend Rules
- Struktur: `components/` (VehicleForm, PredictionCard, ShapWaterfall, ShapBarChart, LoadingState, DesktopView, MobileView, PageContent, Reveal, navItems), `pages/` (Home, Prediction, DataDashboard), `services/api.js`, `hooks/usePrediction.js`, `hooks/useWindowSize.js`, `utils/formatCurrency.js`, `data/options.json`.
- Build satu entry (`index.html`); tidak ada `developer.html` atau chunk developer.
- ReactJS hanya presentation layer; semua inference via REST same-origin `/api/v1`.
- Tanpa emoji di UI; gunakan inline SVG icons atau text labels.
- UI menyebut hasil sebagai **estimasi/model prediction**, bukan harga transaksi pasti.
- Empty/loading/error state informatif (sebab + aksi berikutnya); form kosong tidak diisi data palsu.
- `VehicleForm` memeriksa pasangan `brand`/`brand_type` melalui `/brand-types/compatibility` sebelum prediksi. Pasangan yang diketahui tidak cocok ditolak, tipe asing tetap diprediksi. Kegagalan validasi menghentikan pengiriman.
- Semua angka/data berasal dari API atau `options.json`; responsive (390px, 768px, 1440px) dan keyboard-only friendly; kontras WCAG AA terang dan gelap.

---

## Methodology & Testing Requirements

Detail perintah di [README Fase 5](README.md#fase-5-integrasi-dan-pengujian).

- **Pre-task wajib**: `git log -n 10 --oneline`, `git status --short`, `git diff --check`.
- **Unit & contract (`node --test tests/`)**: validasi request, normalisasi dan kompatibilitas merek/tipe, statistik dataset terhadap `tests/fixtures/stats_expected.json`, handler API (status, header, body), ukuran data runtime.
- **Parity model (`node --test tests/model.predict.test.js tests/model.shap.test.js`)**: 300 baris test split (seed 42) + 5 skenario (tipikal, km ekstrem, tahun tua, tipe asing, fallback `km_2`) dari `tests/fixtures/parity_cases.json`. Gate: `|harga_js - harga_py| <= 1000`, `|shap_js - shap_py| <= 1000` per fitur, `|base_js - base_py| <= 1000`, aditivitas `<= 1000`.
- **Frontend**: `npm --prefix frontend run build` PASS, satu entry, 0 emoji, tanpa URL hardcode.
- **E2E (Playwright Python)**: terhadap `E2E_BASE_URL` (`vercel dev` lokal atau Preview Deployment): beranda/model card, tema, validasi enam field, batas tahun/km, fallback `km_2`, prediksi + 6 SHAP, reset, Geely + Avanza dan Datsun + Honda City ditolak tanpa POST prediksi, prefiks merek, tipe asing, error jaringan, Dashboard Data (8 metrik, histogram 12 bucket), 390px/768px tanpa overflow, target sentuh >= 44px, keyboard, kontras WCAG AA, 0 error console.
- **Deploy gate**: parity PASS, `node --test` PASS, build PASS, E2E PASS pada Preview, baru promote ke Production.
- **Acceptance**: User Portal produksi Vercel menampilkan estimasi + 6 kontribusi SHAP yang cocok dengan XGBoost Python, Dashboard Data identik dengan statistik 21.553 listing, model card menampilkan metrik `xgb-v1` (`MAE=25446042`, `RMSE=52997228.34`, `MAPE=8.397%`, `R2=0.9371`, `n_test=4311`), tanpa biaya hosting.
- **Hasil pengujian**:
  - `2026-12-15` (Paket 2 Revisi): `npm test` (75/75 PASS): `runtime_data.test.js` (7/7, `model.json.gz` 729.971 byte), `model.gzip.test.js` (3/3, 100%-node differential check 300 tree / 29.190 node + fail-fast schema + non-retention), `api.test.js` (12/12, CDN & asset headers), `frontend_api.test.js` (5/5, `cachedGet`), `frontend_static.test.js` (7/7), `model.predict.test.js` (8/8, `max price diff Rp0`), `model.shap.test.js` (6/6, `max shap diff Rp324,54`, aditivitas `<= Rp1.000`), `validate.test.js` (18/18), `fixtures.test.js` (3/3), `compat.test.js` (3/3), `stats.test.js` (3/3).
  - `2026-12-15` (Paket 2 Revisi): Playwright E2E `tests/e2e/test_user_portal.py` via `node tools/local_server.mjs` (`http://127.0.0.1:3000`): 9/9 PASS, 0 FAIL, 0 error console.
  - `2026-12-15` (Baseline awal): Production Vercel (`https://otovalue-vercel.vercel.app`, `dpl_4F3ogcAMgGpWp9pajfdqNRzcudd2`): smoke test seluruh 5 endpoint + 404 admin PASS (`POST /predictions` cold `2095 ms`, warm `568 ms`, `diff=0`), Playwright E2E `9/9 PASS`, `npm run build` PASS.
