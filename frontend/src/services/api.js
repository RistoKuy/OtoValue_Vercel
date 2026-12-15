/**
 * Klien HTTP terpusat untuk komunikasi dengan backend FastAPI.
 * Seluruh URL dasar dan batas waktu diambil dari environment variable Vite.
 */
const BASE = (import.meta.env.VITE_API_URL || "/api/v1").replace(/\/$/, "");
const TIMEOUT = Number(import.meta.env.VITE_API_TIMEOUT_MS || 20000);

/**
 * Helper fetch generik dengan timeout, dukungan AbortSignal eksternal,
 * dan normalisasi pesan error dari respons JSON backend.
 */
async function request(path, { method = "GET", body, signal } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener("abort", onAbort);
  try {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = data.detail ?? `HTTP ${res.status}`;
      throw new Error(typeof detail === "string" ? detail : JSON.stringify(detail));
    }
    return data;
  } catch (e) {
    if (e.name === "AbortError") throw new Error("Permintaan melebihi batas waktu, coba lagi.");
    if (e instanceof TypeError) throw new Error("Backend tidak dapat dihubungi, periksa koneksi atau jalankan backend.");
    throw e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

/** Cek kesehatan layanan backend dan versi model aktif. */
export const getHealth = (opts) => request("/health", opts);
/** Ambil metadata model XGBoost yang sedang aktif. */
export const getActiveModel = (opts) => request("/models/active", opts);
/** Ambil detail prediksi berdasarkan ID (hanya tersedia di port developer). */
export const getPrediction = (id, opts) => request(`/predictions/${id}`, opts);
/** Ambil ringkasan statistik dataset dengan filter opsional (merek, tahun, lokasi). */
export const getDatasetStats = (params = {}, opts) => {
  const qs = new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== "" && v != null)
  ).toString();
  return request(`/stats/dataset${qs ? `?${qs}` : ""}`, opts);
};
/** Periksa kompatibilitas pasangan merek dan tipe kendaraan sebelum inferensi. */
export const checkBrandTypeCompatibility = (brand, brandType, opts) =>
  request(`/brand-types/compatibility?${new URLSearchParams({ brand, brand_type: brandType })}`, opts);
/** Kirim data kendaraan untuk mendapatkan estimasi harga dan kontribusi SHAP. */
export const createPrediction = (payload, opts) => request("/predictions", { ...opts, method: "POST", body: payload });
/** Ambil daftar dataset yang tersimpan di database (portal developer). */
export const listDatasets = (opts) => request("/datasets", opts);
/** Ambil detail satu dataset berdasarkan ID (portal developer). */
export const getDataset = (id, opts) => request(`/datasets/${id}`, opts);
/** Ambil riwayat job ETL terbaru (portal developer). */
export const listEtlJobs = (limit = 20, opts) => request(`/etl/jobs?limit=${limit}`, opts);
/** Ambil daftar seluruh versi model terdaftar (portal developer). */
export const listModels = (opts) => request("/models", opts);
/** Ambil status seluruh job training (portal developer). */
export const listTrainingJobs = (limit = 20, opts) => request(`/training/jobs?limit=${limit}`, opts);
/** Aktifkan kembali baseline atau antrekan pembangunannya bila artefaknya tidak valid. */
export const rollbackToBaseline = (reason, opts) =>
  request("/models/rollback", { ...opts, method: "POST", body: { reason } });
/** Ambil ringkasan metrik dan status sistem untuk halaman overview developer. */
export const getOverview = (opts) => request("/developer/overview", opts);
/** Bangun URL halaman dokumentasi Swagger UI backend. */
export function swaggerUrl() {
  const base = (import.meta.env.VITE_API_URL || "/api/v1").replace(/\/$/, "");
  if (/^https?:\/\//i.test(base)) return base.replace(/\/api\/v1$/, "") + "/docs";
  return "/docs";
}
/**
 * Unggah file CSV dataset ke endpoint ETL dengan mode update atau replace.
 * Menggunakan batas waktu 3x lipat dari request standar untuk mengakomodasi file besar.
 */
export async function uploadDataset(file, mode, opts = {}) {
  const form = new FormData();
  form.append("mode", mode);
  form.append("file", file);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT * 3);
  opts.signal?.addEventListener("abort", () => ctrl.abort());
  try {
    const res = await fetch(`${BASE}/datasets/upload`, { method: "POST", body: form, signal: ctrl.signal });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = data.detail ?? `HTTP ${res.status}`;
      throw new Error(typeof detail === "string" ? detail : JSON.stringify(detail));
    }
    return data;
  } catch (e) {
    if (e.name === "AbortError") throw new Error("Upload melebihi batas waktu, coba file lebih kecil.");
    if (e instanceof TypeError) throw new Error("Backend tidak dapat dihubungi, periksa koneksi atau jalankan backend.");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
