import { useEffect, useState } from "react";

// Mendeteksi lebar viewport untuk memilih shell desktop vs mobile.
// Batas 768px = batas tablet portrait: di bawahnya Bottom Navigation,
// di atasnya Sidebar statis.
export function useWindowSize(breakpoint = 768) {
  const query = `(max-width: ${breakpoint - 1}px)`;
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== "undefined" && window.matchMedia(query).matches
  );

  useEffect(() => {
    const mql = window.matchMedia(query);
    setIsMobile(mql.matches);
    const onChange = (e) => setIsMobile(e.matches);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, [query]);

  return { isMobile, isDesktop: !isMobile };
}
