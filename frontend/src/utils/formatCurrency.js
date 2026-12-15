/** Formatter mata uang Rupiah Indonesia tanpa desimal. */
const idr = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });

/** Format angka menjadi string Rupiah (contoh: Rp150.000.000). */
export function formatIDR(n) {
  return idr.format(Number(n) || 0);
}

/** Format angka menjadi string Rupiah bertanda (+/-) untuk nilai kontribusi SHAP. */
export function formatSignedIDR(n) {
  const v = Number(n) || 0;
  return (v > 0 ? "+" : v < 0 ? "\u2212" : "") + idr.format(Math.abs(v));
}

/** Format angka bulat dengan pemisah ribuan lokal Indonesia. */
export function formatNumber(n) {
  return new Intl.NumberFormat("id-ID").format(Number(n) || 0);
}

/** Format nominal besar menjadi ringkasan singkat dalam satuan jt atau M. */
export function formatShortIDR(n) {
  const v = Number(n) || 0;
  const trim = (x) => new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format(x);
  if (v >= 1e9) return `Rp${trim(v / 1e9)} M`;
  if (v >= 1e6) return `Rp${trim(v / 1e6)} jt`;
  return formatIDR(v);
}
