/**
 * Klien HTTP terpusat untuk komunikasi dengan backend FastAPI.
 * Seluruh URL dasar dan batas waktu diambil dari environment variable Vite.
 */
const BASE = (import.meta.env?.VITE_API_URL || "/api/v1").replace(/\/$/, "");
const TIMEOUT = Number(import.meta.env?.VITE_API_TIMEOUT_MS || 20000);
const getCache = new Map();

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

function cachedGet(path, opts) {
  let pending = getCache.get(path);
  if (!pending) {
    if (getCache.size >= 50) getCache.clear();
    pending = request(path).catch((err) => {
      getCache.delete(path);
      throw err;
    });
    getCache.set(path, pending);
  }
  const signal = opts?.signal;
  if (!signal) return pending;
  if (signal.aborted) return Promise.reject(new Error("Permintaan dibatalkan."));
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new Error("Permintaan dibatalkan."));
    signal.addEventListener("abort", onAbort, { once: true });
    pending.then(
      (val) => {
        signal.removeEventListener("abort", onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      }
    );
  });
}

/** Cek kesehatan layanan backend dan versi model aktif. */
export const getHealth = (opts) => request("/health", opts);
/** Ambil metadata model XGBoost yang sedang aktif. */
export const getActiveModel = (opts) => cachedGet("/models/active", opts);
/** Ambil ringkasan statistik dataset dengan filter opsional (merek, tahun, lokasi). */
export const getDatasetStats = (params = {}, opts) => {
  const qs = new URLSearchParams(
    Object.entries(params)
      .filter(([, v]) => v !== "" && v != null)
      .sort(([a], [b]) => a.localeCompare(b))
  ).toString();
  return cachedGet(`/stats/dataset${qs ? `?${qs}` : ""}`, opts);
};
/** Periksa kompatibilitas pasangan merek dan tipe kendaraan sebelum inferensi. */
export const checkBrandTypeCompatibility = (brand, brandType, opts) =>
  cachedGet(
    `/brand-types/compatibility?${new URLSearchParams({ brand: brand.trim(), brand_type: brandType.trim() })}`,
    opts
  );
/** Kirim data kendaraan untuk mendapatkan estimasi harga dan kontribusi SHAP. */
export const createPrediction = (payload, opts) => request("/predictions", { ...opts, method: "POST", body: payload });
