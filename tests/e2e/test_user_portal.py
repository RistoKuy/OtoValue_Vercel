#!/usr/bin/env python3
# Suite 4: Pengujian Fungsional Frontend dan Gerbang Kualitas.
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import urlparse

REPO_ROOT = Path(__file__).resolve().parents[1]
FRONTEND_DIR = REPO_ROOT / "frontend"
SRC_DIR = FRONTEND_DIR / "src"

VEHICLE = {
    "brand": "Honda",
    "brand_type": "City 1.5 E Sedan",
    "machine_type": "Automatic",
    "location": "DKI Jakarta",
    "year": "2021",
    "km_1": "45000",
    "km_2": "",
}
UNKNOWN_TYPE = "Playwright Unknown Model"


def test_4_1_vite_build():
    # Jalankan production build Vite dan verifikasi entry publik dan developer terpisah.
    print("--- [4.1] Vite Production Build & Dual-Entry Isolation ---")
    cmd = ["npm", "run", "build"]
    res = subprocess.run(cmd, cwd=FRONTEND_DIR, capture_output=True, text=True, shell=True)
    if res.stdout:
        print(res.stdout.strip())
    if res.stderr:
        print(res.stderr.strip(), file=sys.stderr)
    assert res.returncode == 0, f"Vite build gagal:\n{res.stderr}"

    dist = FRONTEND_DIR / "dist"
    index_html = (dist / "index.html").read_text(encoding="utf-8")
    developer_html = (dist / "developer.html").read_text(encoding="utf-8")
    index_assets = re.findall(r"assets/[^\"']+\.js", index_html)
    developer_assets = re.findall(r"assets/[^\"']+\.js", developer_html)

    assert index_assets, "index.html tidak mereferensikan bundle JavaScript"
    assert developer_assets, "developer.html tidak mereferensikan bundle JavaScript"
    assert any("main" in asset for asset in index_assets), "Chunk entry main tidak ditemukan"
    assert any("developer" in asset for asset in developer_assets), "Chunk entry developer tidak ditemukan"
    assert not any("developer" in asset for asset in index_assets), "Bundle developer bocor ke entry publik"
    assert "noindex" in developer_html.lower(), "developer.html harus memakai meta noindex"
    print(" PASS: Entry index.html dan developer.html terisolasi, bundle developer tidak bocor")


def test_4_2_emoji_audit():
    # Pastikan tidak ada karakter emoji di seluruh berkas sumber frontend/src.
    print("--- [4.2] Audit Zero Emoji di Seluruh Frontend ---")
    emoji_pattern = re.compile(r"[\U00010000-\U0010ffff]", flags=re.UNICODE)
    found = []
    for root, _, files in os.walk(SRC_DIR):
        for f in files:
            if f.endswith((".js", ".jsx", ".css")):
                p = Path(root) / f
                with open(p, "r", encoding="utf-8") as fp:
                    for idx, line in enumerate(fp, 1):
                        if emoji_pattern.search(line):
                            found.append(f"{p.name}:{idx}: {line.strip()[:60]}")
    assert len(found) == 0, f"Ditemukan emoji di frontend source: {found}"
    print(" PASS: 0 karakter emoji di seluruh frontend/src (aturan No Emojis in Frontend terpenuhi)")


def test_4_3_hardcoding_audit():
    # Pastikan tidak ada URL host lokal yang di-hardcode di berkas sumber frontend/src.
    print("--- [4.3] Audit Zero Hardcoding Endpoint di Frontend ---")
    hardcoded = []
    target_pattern = re.compile(r"https?://(localhost|127\.0\.0\.1)(:\d+)?")
    for root, _, files in os.walk(SRC_DIR):
        for f in files:
            if f.endswith((".js", ".jsx")):
                p = Path(root) / f
                with open(p, "r", encoding="utf-8") as fp:
                    for idx, line in enumerate(fp, 1):
                        if target_pattern.search(line):
                            hardcoded.append(f"{p.name}:{idx}: {line.strip()[:60]}")
    assert len(hardcoded) == 0, f"Ditemukan hardcoded endpoint di frontend: {hardcoded}"
    print(" PASS: Tidak ada hardcoded URL host lokal di frontend/src (menggunakan env / origin dinamis)")


def test_4_4_brand_type_precheck():
    # Verifikasi urutan eksekusi di VehicleForm agar prediksi menunggu hasil validasi merek dan tipe.
    print("--- [4.4] Validasi Merek dan Tipe Sebelum Prediksi ---")
    form = (SRC_DIR / "components" / "VehicleForm.jsx").read_text(encoding="utf-8")
    check = form.index("await checkBrandTypeCompatibility")
    mismatch = form.index("check.is_known && !check.matches_brand")
    catch = form.index("} catch (error)")
    catch_return = form.index("return;", catch)
    prediction = form.index("onSubmit(payload)")
    assert check < mismatch < catch < catch_return < prediction, "Prediksi harus menunggu validasi pasangan merek dan tipe"
    print(" PASS: Mismatch dikenal diblokir; tipe asing tetap dapat diteruskan")


def test_4_5_use_cases_matrix():
    # Petakan UC1-UC7 ke route dan modul yang benar-benar dirender oleh kedua portal.
    print("--- [4.5] Verifikasi Routing Use Case UC1 - UC7 ---")
    app = (SRC_DIR / "App.jsx").read_text(encoding="utf-8")
    assert '#/prediksi' in app and '#/data' in app, "Route User Portal tidak lengkap"
    pages = (SRC_DIR / "components" / "PageContent.jsx").read_text(encoding="utf-8")
    for component in ("Home", "Prediction", "DataDashboard"):
        assert component in pages, f"PageContent tidak merender {component}"
    shell = (SRC_DIR / "layouts" / "DeveloperShell.jsx").read_text(encoding="utf-8")
    for key in ("datasets", "etl", "models", "playground", "api", "overview"):
        assert f'section === "{key}"' in shell, f"Modul developer {key} tidak dirender"
    nav = (SRC_DIR / "developer" / "devNav.js").read_text(encoding="utf-8")
    for label in ("Overview", "Datasets", "ETL", "Models", "Playground", "API Explorer"):
        assert f'label: "{label}"' in nav, f"Navigasi developer {label} tidak ada"
    print(" PASS: UC1-UC7 memiliki route, halaman, dan modul yang terpasang")


def _e2e_urls():
    # Ambil URL User Portal dan Developer Portal dari environment; port developer dapat diturunkan.
    base = os.environ.get("E2E_BASE_URL", "").rstrip("/")
    assert base, "Set E2E_BASE_URL to the running User Portal URL"
    developer = os.environ.get("E2E_DEV_BASE_URL", "").rstrip("/")
    if not developer:
        parsed = urlparse(base)
        developer_port = os.environ.get("DEVELOPER_PORT", "8081")
        developer = f"{parsed.scheme}://{parsed.hostname}:{developer_port}"
    return base, developer


def _fill_vehicle(page, brand="Honda", brand_type="City 1.5 E Sedan", machine_type="Automatic",
                  location="DKI Jakarta", year="2021", km_1="45000", km_2=""):
    # Isi formulir kendaraan dengan label aksesibel yang sama seperti yang dibaca pengguna.
    page.get_by_label("Merek").select_option(label=brand)
    page.get_by_label("Tipe", exact=True).fill(brand_type)
    page.get_by_label("Transmisi").select_option(label=machine_type)
    page.get_by_label("Lokasi").select_option(label=location)
    page.get_by_label("Tahun", exact=True).fill(str(year))
    page.get_by_label("Kilometer (1)").fill("" if km_1 is None else str(km_1))
    page.get_by_label("Kilometer (2, opsional)").fill("" if km_2 is None else str(km_2))


def _prediction_request(page, action):
    # Jalankan aksi dan tunggu satu request POST /predictions.
    with page.expect_response(
        lambda r: r.request.method == "POST" and urlparse(r.url).path.endswith("/predictions"),
        timeout=15000,
    ) as info:
        action()
    return info.value


def _assert_prediction_ui(page, payload):
    # Verifikasi kartu harga dan enam kontribusi SHAP tampil konsisten dengan respons API.
    from playwright.sync_api import expect

    expect(page.get_by_role("region", name="Hasil estimasi")).to_be_visible()
    expect(page.get_by_role("region", name="Hasil estimasi")).to_contain_text(payload["model_version"])
    expect(page.get_by_role("region", name="Hasil estimasi")).to_contain_text(re.compile(r"Rp\s?\d"))
    waterfall = page.get_by_role("region", name="Penjelasan kontribusi tiap faktor")
    expect(waterfall).to_contain_text("Nilai awal")
    assert waterfall.locator("li").count() == 6, "Waterfall SHAP harus menampilkan 6 fitur"
    labels = {
        "year": "Tahun", "km_1": "Kilometer", "brand": "Merek",
        "brand_type": "Tipe", "machine_type": "Transmisi", "location": "Lokasi",
    }
    for feature in payload["explanation"]["features"]:
        expect(waterfall).to_contain_text(labels.get(feature["feature"], feature["feature"]))
    bars = page.get_by_role("region", name="Besar pengaruh tiap faktor")
    assert bars.locator("li").count() == 6, "Bar chart SHAP harus menampilkan 6 fitur"
    expect(page.get_by_role("button", name="Hitung ulang")).to_be_visible()


def _contrast_failures(page):
    # Hitung rasio kontras teks HTML terhadap latar efektif (WCAG AA normal 4.5:1, besar 3:1).
    return page.evaluate(r"""
      () => {
        const parse = (value) => {
          const rgb = value.match(/rgba?\(([^)]+)\)/);
          if (rgb) {
            const p = rgb[1].split(/[,\s\/]+/).filter(Boolean).map(Number);
            return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
          }
          const srgb = value.match(/color\(srgb\s+([^)]+)\)/);
          if (srgb) {
            const p = srgb[1].split(/[\s\/]+/).filter(Boolean).map(Number);
            return { r: p[0] * 255, g: p[1] * 255, b: p[2] * 255, a: p.length > 3 ? p[3] : 1 };
          }
          return null;
        };
        const channel = (v) => {
          v /= 255;
          return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        };
        const luminance = (c) => 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
        const blend = (top, bottom) => ({
          r: top.r * top.a + bottom.r * (1 - top.a),
          g: top.g * top.a + bottom.g * (1 - top.a),
          b: top.b * top.a + bottom.b * (1 - top.a),
          a: 1,
        });
        const background = (el) => {
          const layers = [];
          for (let node = el; node; node = node.parentElement) {
            const color = parse(getComputedStyle(node).backgroundColor);
            if (color && color.a > 0) {
              layers.push(color);
              if (color.a >= 1) break;
            }
          }
          let result = { r: 255, g: 255, b: 255, a: 1 };
          for (let i = layers.length - 1; i >= 0; i -= 1) result = blend(layers[i], result);
          return result;
        };
        const hidden = (el) => {
          for (let node = el; node; node = node.parentElement) {
            const style = getComputedStyle(node);
            if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return true;
          }
          return false;
        };
        const failures = [];
        for (const el of document.querySelectorAll("body *")) {
          if (el.namespaceURI !== "http://www.w3.org/1999/xhtml") continue;
          const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
          if (!hasText || el.closest(".sr-only") || hidden(el)) continue;
          if (el.closest("button:disabled, input:disabled, select:disabled, textarea:disabled")) continue;
          const rect = el.getBoundingClientRect();
          if (rect.width < 1 || rect.height < 1) continue;
          const style = getComputedStyle(el);
          const fg = parse(style.color);
          if (!fg || fg.a === 0) continue;
          const bg = background(el);
          const textColor = blend(fg, bg);
          const l1 = luminance(textColor);
          const l2 = luminance(bg);
          const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
          const size = parseFloat(style.fontSize);
          const bold = parseInt(style.fontWeight, 10) >= 700;
          const large = size >= 24 || (size >= 18.66 && bold);
          const minimum = large ? 3 : 4.5;
          if (ratio + 0.01 < minimum) {
            failures.push({
              tag: el.tagName,
              text: el.textContent.trim().slice(0, 60),
              ratio: Number(ratio.toFixed(2)),
              minimum,
            });
          }
        }
        return failures.slice(0, 20);
      }
    """)


def _a11y_failures(page):
    # Audit struktur aksesibilitas yang dapat diverifikasi tanpa library tambahan.
    return page.evaluate(r"""
      () => {
        const issues = [];
        if (!document.documentElement.lang) issues.push("html tanpa atribut lang");
        const h1 = [...document.querySelectorAll("h1")];
        if (h1.length !== 1) issues.push(`jumlah h1 = ${h1.length}`);
        if (document.querySelectorAll("main").length !== 1) issues.push("landmark main harus tepat satu");
        if (!document.querySelector("header")) issues.push("landmark header tidak ada");
        if (!document.querySelector("footer")) issues.push("landmark footer tidak ada");
        const name = (el) => (el.getAttribute("aria-label") || "").trim() || (el.innerText || "").trim();
        for (const el of document.querySelectorAll("input, select, textarea")) {
          if (el.type === "hidden") continue;
          if (!el.labels?.length && !el.getAttribute("aria-label") && !el.getAttribute("aria-labelledby")) {
            issues.push(`kontrol tanpa label: ${el.tagName}#${el.id}`);
          }
        }
        for (const el of document.querySelectorAll("button, a[href]")) {
          if (!name(el)) issues.push(`kontrol tanpa nama aksesibel: ${el.tagName}`);
        }
        for (const el of document.querySelectorAll("img")) {
          if (!el.hasAttribute("alt")) issues.push("img tanpa atribut alt");
        }
        for (const el of document.querySelectorAll("[tabindex]")) {
          if (Number(el.getAttribute("tabindex")) > 0) issues.push("tabindex positif ditemukan");
        }
        return issues.slice(0, 20);
      }
    """)


def _assert_accessible(page, label, theme="light"):
    # Tunggu animasi selesai lalu jalankan audit struktur dan kontras untuk tema aktif.
    page.wait_for_function(
        "document.getAnimations().every(a => a.playState === 'finished' || a.playState === 'idle')",
        timeout=5000,
    )
    issues = _a11y_failures(page)
    assert not issues, f"[{label}] masalah struktur aksesibilitas: {issues}"
    failures = _contrast_failures(page)
    assert not failures, f"[{label}] kontras {theme} di bawah WCAG AA: {failures}"


def _assert_no_errors(errors, label):
    # Pastikan browser tidak menghasilkan error JavaScript selama skenario.
    assert not errors, f"[{label}] Browser JavaScript errors: {errors}"


def test_4_6_user_prediction_e2e():
    # Uji alur User Portal: beranda, validasi form, prediksi SHAP, error jaringan, dan tipe asing.
    print("--- [4.6] Playwright User Portal: Form, Prediksi, SHAP, dan Error State ---")
    from playwright.sync_api import expect, sync_playwright

    base, _ = _e2e_urls()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        context = browser.new_context(viewport={"width": 1280, "height": 900}, locale="id-ID")
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))

        page.goto(f"{base}/#/", wait_until="domcontentloaded")
        expect(page.get_by_role("heading", level=1)).to_contain_text("Kenali nilai mobil")
        expect(page.get_by_role("region", name="Model yang dipakai")).to_contain_text(re.compile(r"xgb-v\d+"))
        expect(page.get_by_role("region", name="Model yang dipakai")).to_contain_text("MAPE (test)")

        toggle = page.get_by_role("button", name="Gunakan mode gelap")
        toggle.click()
        expect(page.locator("html")).to_have_attribute("data-theme", "dark")
        assert page.evaluate("localStorage.getItem('auto-value-theme')") == "dark"
        page.get_by_role("button", name="Gunakan mode terang").click()
        expect(page.locator("html")).to_have_attribute("data-theme", "light")

        page.get_by_role("link", name="Hitung estimasi", exact=True).click()
        expect(page.get_by_role("heading", level=1)).to_contain_text("Hitung estimasi mobil")
        _fill_vehicle(page)
        response = _prediction_request(page, lambda: page.get_by_role("button", name="Hitung estimasi", exact=True).click())
        assert response.status == 200, f"Prediksi berhasil harus 200, didapat {response.status}"
        payload = response.json()
        assert payload["predicted_price"] > 0 and payload["currency"] == "IDR"
        request_payload = json.loads(response.request.post_data)
        assert request_payload["brand"] == "Honda" and request_payload["machine_type"] == "Automatic"
        _assert_prediction_ui(page, payload)

        page.get_by_role("button", name="Hitung ulang").click()
        expect(page.get_by_text("Belum ada estimasi")).to_be_visible()
        expect(page.get_by_role("region", name="Hasil estimasi")).to_have_count(0)

        page.reload(wait_until="domcontentloaded")
        page.get_by_role("button", name="Hitung estimasi", exact=True).click()
        assert page.locator("form p[role='alert']").count() == 6, "Form kosong harus menandai enam field wajib"
        assert page.evaluate("document.activeElement.id") == "brand", "Fokus harus pindah ke field error pertama"

        _fill_vehicle(page, year="1900")
        page.get_by_role("button", name="Hitung estimasi", exact=True).click()
        expect(page.get_by_text("Tahun harus 1930 sampai 2026.")).to_be_visible()
        assert page.evaluate("document.activeElement.id") == "year"

        page.reload(wait_until="domcontentloaded")
        _fill_vehicle(page, km_1="-5")
        page.get_by_role("button", name="Hitung estimasi", exact=True).click()
        expect(page.get_by_text("Kilometer harus bilangan bulat 0 atau lebih.")).to_be_visible()

        page.reload(wait_until="domcontentloaded")
        _fill_vehicle(page, km_1="", km_2="")
        page.get_by_role("button", name="Hitung estimasi", exact=True).click()
        expect(page.get_by_text("Isi minimal satu pembacaan kilometer.")).to_be_visible()

        page.reload(wait_until="domcontentloaded")
        _fill_vehicle(page, km_1="", km_2="60000")
        response = _prediction_request(page, lambda: page.get_by_role("button", name="Hitung estimasi", exact=True).click())
        fallback_payload = json.loads(response.request.post_data)
        assert fallback_payload["km_1"] is None and fallback_payload["km_2"] == 60000
        _assert_prediction_ui(page, response.json())

        page.reload(wait_until="domcontentloaded")
        posted = []
        page.on("request", lambda r: posted.append(r) if r.method == "POST" and r.url.endswith("/predictions") else None)
        _fill_vehicle(page, brand="Datsun", brand_type="Honda City")
        page.get_by_label("Tahun", exact=True).focus()
        expect(page.get_by_label("Tipe", exact=True)).to_have_value("City")
        page.get_by_role("button", name="Hitung estimasi", exact=True).click()
        expect(page.get_by_text("Tipe ini tercatat dengan merek lain")).to_be_visible()
        assert not posted, "Mismatch merek/tipe tidak boleh mengirim POST prediksi"

        page.get_by_label("Merek").select_option(label="Geely")
        page.get_by_label("Tipe", exact=True).fill("Avanza")
        page.get_by_role("button", name="Hitung estimasi", exact=True).click()
        expect(page.get_by_text("Tipe ini tercatat dengan merek lain")).to_be_visible()
        assert not posted, "Avanza dengan merek Geely tidak boleh mengirim POST prediksi"

        page.get_by_label("Tipe", exact=True).fill(UNKNOWN_TYPE)
        response = _prediction_request(page, lambda: page.get_by_role("button", name="Hitung estimasi", exact=True).click())
        assert response.status == 200, "Tipe asing harus tetap diteruskan ke model"
        _assert_prediction_ui(page, response.json())

        page.reload(wait_until="domcontentloaded")
        page.route("**/api/v1/predictions", lambda route: route.abort("failed"))
        _fill_vehicle(page)
        page.get_by_role("button", name="Hitung estimasi", exact=True).click()
        expect(page.get_by_role("alert").filter(has_text="Estimasi gagal dibuat")).to_be_visible()
        page.get_by_role("button", name="Coba lagi").click()
        expect(page.get_by_text("Belum ada estimasi")).to_be_visible()
        page.unroute("**/api/v1/predictions")

        _assert_no_errors(errors, "User Portal")
        context.close()
        browser.close()
    print(" PASS: Beranda, validasi, prediksi SHAP, fallback KM, mismatch, tipe asing, dan error state")


def test_4_7_user_dashboard_e2e():
    # Uji dashboard data: metrik ringkasan, histogram, transmisi, tahun, lokasi, dan merek.
    print("--- [4.7] Playwright User Portal: Dashboard Data ---")
    from playwright.sync_api import expect, sync_playwright

    base, _ = _e2e_urls()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        context = browser.new_context(viewport={"width": 1280, "height": 900}, locale="id-ID")
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))

        page.goto(f"{base}/#/data", wait_until="domcontentloaded")
        expect(page.get_by_role("heading", level=1)).to_contain_text("Data yang memberi model konteks")
        metrics = page.locator('dl[aria-label="Ringkasan database"] > div')
        expect(metrics).to_have_count(8)
        for index in range(metrics.count()):
            assert metrics.nth(index).locator("dd").inner_text().strip(), "Metrik dashboard tidak boleh kosong"

        for label in ("Sebaran harga", "Transmisi", "Sebaran tahun", "Lokasi", "Merek terbanyak"):
            expect(page.get_by_role("region", name=label)).to_be_visible()

        histogram = page.get_by_role("list", name="Histogram harga")
        assert histogram.locator("li").count() == 12, "Histogram harga harus memuat 12 bucket"
        assert page.get_by_role("list", name="Perbandingan transmisi").locator("li").count() == 2
        assert page.get_by_role("group", name="Sepuluh tahun terbanyak").locator("path").count() == 10
        assert page.get_by_role("region", name="Lokasi").locator("li[role='button']").count() > 0
        assert page.get_by_role("region", name="Merek terbanyak").locator("li[role='button']").count() == 10

        first_bar = page.get_by_role("button", name=re.compile(r"^Rentang ")).first
        first_bar.click()
        expect(page.get_by_role("dialog")).to_have_count(0)

        _assert_no_errors(errors, "Dashboard")
        context.close()
        browser.close()
    print(" PASS: 8 metrik, 5 visualisasi, histogram 12 bucket, dan interaksi desktop terverifikasi")


def test_4_8_developer_portal_e2e():
    # Uji enam modul Developer Portal, termasuk upload invalid, playground, dan Swagger UI.
    print("--- [4.8] Playwright Developer Portal: Overview s.d. API Explorer ---")
    from playwright.sync_api import expect, sync_playwright

    _, developer = _e2e_urls()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        context = browser.new_context(viewport={"width": 1280, "height": 900}, locale="id-ID")
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))

        page.goto(f"{developer}/#/developer", wait_until="domcontentloaded")
        active_version = page.evaluate("""async () => (await fetch('/api/v1/models/active')).json().then(data => data.model_version)""")
        assert re.fullmatch(r"xgb-v\d+", active_version), f"Versi model aktif tidak valid: {active_version}"
        expect(page.get_by_role("heading", level=1)).to_contain_text("Business / System Overview")
        expect(page.get_by_role("region", name="Backend")).to_contain_text("Status: ok")
        expect(page.get_by_role("region", name="Backend")).to_contain_text(active_version)
        expect(page.get_by_role("region", name="Model aktif")).to_contain_text(active_version)
        expect(page.get_by_role("region", name="ETL")).to_contain_text("Kesiapan: siap")
        assert page.locator('nav[aria-label="Navigasi Developer Portal"] a').count() == 6

        page.get_by_role("link", name="Models", exact=True).click()
        expect(page.get_by_role("heading", level=1)).to_contain_text("Model Management")
        active_model = page.get_by_role("region", name=f"Model {active_version}")
        expect(active_model).to_contain_text("ACTIVE")
        expect(active_model).to_contain_text("MAE")
        expect(active_model).to_contain_text("R2")

        page.get_by_role("link", name="ETL", exact=True).click()
        expect(page.get_by_role("heading", level=1)).to_contain_text("ETL Management")
        page.wait_for_function(
            "document.querySelector('table') || document.body.innerText.includes('Belum ada ETL job.')"
        )
        if page.locator("table").count():
            assert page.locator("table th").all_inner_texts() == ["File", "Mode", "Status", "Total", "Valid", "Ditolak"]
        else:
            expect(page.get_by_text("Belum ada ETL job.")).to_be_visible()

        page.get_by_role("link", name="Datasets", exact=True).click()
        expect(page.get_by_role("heading", level=1)).to_contain_text("Dataset Management")
        page.get_by_role("button", name="Upload dan jalankan ETL").click()
        expect(page.get_by_role("alert").filter(has_text="Pilih file CSV terlebih dahulu.")).to_be_visible()
        page.get_by_role("radio", name=re.compile(r"^Replace")).click()
        expect(page.get_by_role("alert").filter(has_text="mode Replace menghapus")).to_be_visible()
        # Kembali ke mode Update agar database live tidak menyentuh jalur truncate.
        page.get_by_role("radio", name=re.compile(r"^Update")).click()
        with tempfile.TemporaryDirectory() as tmp:
            invalid_csv = Path(tmp) / "e2e-invalid.csv"
            invalid_csv.write_text(
                "brand,brand_type,machine_type,location,year,KM_1,KM_2,price,listing__type\n"
                "Honda,City,Automatic,Jakarta,2021,10,10,200000000,Baru\n",
                encoding="utf-8",
            )
            page.get_by_label("File dataset (.csv)").set_input_files(str(invalid_csv))
            with page.expect_response(
                lambda r: r.request.method == "POST" and r.url.endswith("/datasets/upload"),
                timeout=15000,
            ) as info:
                page.get_by_role("button", name="Upload dan jalankan ETL").click()
            assert info.value.status == 400, "CSV tanpa listing Bekas/Used harus ditolak 400"
            expect(page.get_by_role("alert").filter(has_text="tidak ada baris valid")).to_be_visible()
        expect(page.get_by_role("region", name="Daftar dataset")).to_be_visible()

        page.get_by_role("link", name="Playground", exact=True).click()
        expect(page.get_by_role("heading", level=1)).to_contain_text("Prediction Playground")
        _fill_vehicle(page)
        response = _prediction_request(page, lambda: page.get_by_role("button", name="Hitung estimasi", exact=True).click())
        assert response.status == 200
        _assert_prediction_ui(page, response.json())

        page.get_by_role("link", name="API Explorer", exact=True).click()
        expect(page.get_by_role("heading", level=1)).to_contain_text("API Explorer")
        assert page.locator("tbody tr").count() == 14, "API Explorer harus memuat 14 endpoint"
        swagger_link = page.get_by_role("link", name="Buka Swagger UI")
        assert swagger_link.get_attribute("href").endswith("/docs")
        with page.expect_popup() as popup_info:
            swagger_link.click()
        swagger = popup_info.value
        swagger.wait_for_load_state()
        assert "/docs" in swagger.url
        expect(swagger).to_have_title(re.compile("Swagger", re.IGNORECASE))
        swagger.close()

        _assert_no_errors(errors, "Developer Portal")
        context.close()
        browser.close()
    print(" PASS: Overview, model, ETL, upload invalid, playground SHAP, dan Swagger terverifikasi")


def test_4_9_responsive_keyboard_a11y_e2e():
    # Uji shell mobile/desktop, dialog chart, keyboard-only, target sentuh, dan WCAG AA.
    print("--- [4.9] Playwright Responsif, Keyboard, dan Aksesibilitas WCAG AA ---")
    from playwright.sync_api import expect, sync_playwright

    base, developer = _e2e_urls()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        context = browser.new_context(viewport={"width": 390, "height": 844}, locale="id-ID")
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))

        def no_horizontal_overflow(label):
            # Pastikan halaman tidak melebar melewati viewport.
            overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
            assert not overflow, f"[{label}] terjadi overflow horizontal pada viewport mobile"

        page.goto(f"{base}/#/", wait_until="domcontentloaded")
        expect(page.get_by_role("navigation", name="Navigasi bawah")).to_be_visible()
        expect(page.get_by_role("navigation", name="Navigasi utama")).to_have_count(0)
        no_horizontal_overflow("Beranda mobile")

        page.get_by_role("button", name="Buka menu navigasi").click()
        expect(page.get_by_role("dialog", name="Menu navigasi")).to_be_visible()
        page.keyboard.press("Escape")
        expect(page.get_by_role("dialog", name="Menu navigasi")).to_have_count(0)
        page.get_by_role("button", name="Buka menu navigasi").click()
        page.get_by_role("dialog", name="Menu navigasi").get_by_role("link", name="Data", exact=True).click()
        expect(page.get_by_role("dialog", name="Menu navigasi")).to_have_count(0)
        expect(page.get_by_role("heading", level=1)).to_contain_text("Data yang memberi model konteks")
        no_horizontal_overflow("Dashboard mobile")

        first_bar = page.get_by_role("button", name=re.compile(r"^Rentang ")).first
        first_bar.click()
        dialog = page.get_by_role("dialog")
        expect(dialog).to_be_visible()
        expect(dialog).to_contain_text("Sebaran harga")
        page.keyboard.press("Escape")
        expect(dialog).to_have_count(0)

        first_slice = page.locator("path.year-pie-slice").first
        first_slice.focus()
        page.keyboard.press("Enter")
        expect(dialog).to_be_visible()
        expect(dialog).to_contain_text("Sebaran tahun")
        page.keyboard.press("Escape")
        expect(dialog).to_have_count(0)

        page.goto(f"{base}/#/prediksi", wait_until="domcontentloaded")
        _fill_vehicle(page)
        _prediction_request(page, lambda: page.get_by_role("button", name="Hitung estimasi", exact=True).click())
        expect(page.get_by_role("region", name="Hasil estimasi")).to_be_visible()
        no_horizontal_overflow("Prediksi mobile")

        for name in ("Buka menu navigasi", "Gunakan mode gelap"):
            box = page.get_by_role("button", name=name).bounding_box()
            assert box and box["height"] >= 44, f"Target sentuh {name} di bawah 44px"
        for link in page.get_by_role("navigation", name="Navigasi bawah").locator("a").all():
            box = link.bounding_box()
            assert box and box["height"] >= 44, "Target sentuh navigasi bawah di bawah 44px"

        page.set_viewport_size({"width": 768, "height": 900})
        page.goto(f"{base}/#/", wait_until="domcontentloaded")
        expect(page.get_by_role("navigation", name="Navigasi utama")).to_be_visible()
        expect(page.get_by_role("navigation", name="Navigasi bawah")).to_have_count(0)
        no_horizontal_overflow("Beranda 768px")
        context.close()

        desktop = browser.new_context(viewport={"width": 1280, "height": 900}, locale="id-ID")
        page = desktop.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))

        page.goto(f"{base}/#/", wait_until="domcontentloaded")
        page.keyboard.press("Tab")
        skip = page.get_by_role("link", name="Lewati ke konten")
        expect(skip).to_be_focused()
        expect(skip).to_be_visible()
        outline = page.evaluate("getComputedStyle(document.activeElement).outlineWidth")
        assert outline not in ("0px", "0"), "Indikator fokus keyboard tidak terlihat"
        _assert_accessible(page, "Beranda terang")

        toggle = page.get_by_role("button", name="Gunakan mode gelap")
        toggle.click()
        page.wait_for_function("getComputedStyle(document.body).color === 'rgb(244, 241, 234)'")
        _assert_accessible(page, "Beranda gelap", theme="dark")
        page.get_by_role("button", name="Gunakan mode terang").click()

        page.goto(f"{base}/#/prediksi", wait_until="domcontentloaded")
        _assert_accessible(page, "Form prediksi")
        _fill_vehicle(page)
        response = _prediction_request(
            page,
            lambda: page.get_by_role("button", name="Hitung estimasi", exact=True).press("Enter"),
        )
        assert response.status == 200, "Pengiriman form dengan keyboard harus berhasil"
        _assert_accessible(page, "Hasil prediksi")

        page.goto(f"{base}/#/data", wait_until="domcontentloaded")
        expect(page.get_by_role("heading", level=1)).to_be_visible()
        _assert_accessible(page, "Dashboard data")

        page.goto(f"{developer}/#/developer", wait_until="domcontentloaded")
        expect(page.get_by_role("heading", level=1)).to_be_visible()
        _assert_accessible(page, "Developer overview", theme="dark")

        _assert_no_errors(errors, "Responsif dan a11y")
        desktop.close()
        browser.close()
    print(" PASS: Mobile/desktop shell, dialog Escape, target sentuh, keyboard, struktur, dan kontras AA")


def test_4_0_python_environment():
    assert sys.prefix != sys.base_prefix, "Jalankan tes memakai virtual environment .venv"


if __name__ == "__main__":
    from run_all import run_suite

    report = run_suite("4", "Suite 4: Functional Testing", [
        ("4.0 Python virtual environment", test_4_0_python_environment),
        ("4.1 Vite production build", test_4_1_vite_build),
        ("4.2 Frontend emoji audit", test_4_2_emoji_audit),
        ("4.3 Endpoint hardcoding audit", test_4_3_hardcoding_audit),
        ("4.4 Brand and type precheck", test_4_4_brand_type_precheck),
        ("4.5 Use-case matrix", test_4_5_use_cases_matrix),
        ("4.6 User prediction E2E", test_4_6_user_prediction_e2e),
        ("4.7 User dashboard E2E", test_4_7_user_dashboard_e2e),
        ("4.8 Developer portal E2E", test_4_8_developer_portal_e2e),
        ("4.9 Responsive, keyboard, and accessibility E2E", test_4_9_responsive_keyboard_a11y_e2e),
    ])
    raise SystemExit(0 if report["status"] == "PASS" else 1)
