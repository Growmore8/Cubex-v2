"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

// When any modal opens, hide all chart elements (iframe for TradingView Advanced
// Charts, canvas for Lightweight Charts) so they don't bleed through the overlay.
// visibility:hidden keeps them alive (no reload/re-init) but invisible.
function hideCharts() {
  document.querySelectorAll<HTMLElement>("iframe, canvas").forEach((el) => {
    el.dataset.portalHidden = "1";
    el.style.visibility = "hidden";
  });
}
function showCharts() {
  document.querySelectorAll<HTMLElement>("[data-portal-hidden]").forEach((el) => {
    delete el.dataset.portalHidden;
    el.style.visibility = "";
  });
}

export default function Portal({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    hideCharts();
    return () => { showCharts(); };
  }, []);
  if (!mounted) return null;
  return createPortal(children, document.body);
}
