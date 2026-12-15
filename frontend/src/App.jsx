import { useEffect, useState } from "react";
import { useWindowSize } from "./hooks/useWindowSize.js";
import { DesktopView } from "./components/DesktopView.jsx";
import { MobileView } from "./components/MobileView.jsx";

// Satu aplikasi, dua shell: <768px Bottom Navigation + hamburger,
// >=768px Sidebar statis. Ganti shell me-remount halaman
// (state formulir tidak terbawa saat memutar/me-resize layar).
// Entry User Portal saja: Developer Portal hidup di entry + port
// terpisah (developer.html) dan tidak ada di bundle ini.
/** Memetakan hash URL saat ini menjadi identifier halaman aktif. */
function route() {
  if (window.location.hash === "#/prediksi") return "prediksi";
  if (window.location.hash === "#/data") return "data";
  return "beranda";
}

/**
 * Komponen root User Portal.
 * Mengelola routing berbasis hash, preferensi tema (light/dark), dan pemilihan shell desktop/mobile.
 */
export function App() {
  const { isMobile } = useWindowSize(768);
  const [page, setPage] = useState(route());
  const [theme, setTheme] = useState(() => localStorage.getItem("auto-value-theme") || "light");

  // Sinkronkan state halaman ketika hash URL berubah.
  useEffect(() => {
    const onHash = () => setPage(route());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // Terapkan atribut tema ke elemen root dan simpan ke localStorage.
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("auto-value-theme", theme);
  }, [theme]);

  const toggleTheme = () => setTheme((current) => current === "light" ? "dark" : "light");

  return (
    <>
      <a
        href="#konten"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:bg-ink focus:px-4 focus:py-2 focus:text-white"
      >
        Lewati ke konten
      </a>
      {isMobile
        ? <MobileView page={page} theme={theme} onToggleTheme={toggleTheme} />
        : <DesktopView page={page} theme={theme} onToggleTheme={toggleTheme} />}
    </>
  );
}
