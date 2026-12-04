"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

// When any modal is open we hide all iframes on the page (TradingView chart)
// so they don't bleed through the overlay via the browser's compositor.
// visibility:hidden keeps the iframe alive (no reload) but invisible.
function hideIframes() {
  document.querySelectorAll<HTMLElement>("iframe").forEach((f) => {
    f.dataset.portalHidden = "1";
    f.style.visibility = "hidden";
  });
}
function showIframes() {
  document.querySelectorAll<HTMLElement>("iframe[data-portal-hidden]").forEach((f) => {
    delete f.dataset.portalHidden;
    f.style.visibility = "";
  });
}

export default function Portal({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    hideIframes();
    return () => { showIframes(); };
  }, []);
  if (!mounted) return null;
  return createPortal(children, document.body);
}
