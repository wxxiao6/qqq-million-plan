"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// Re-read server-rendered warnings in a long-lived tab. Never launch a collector
// or interrupt an open form to refresh read-only data.
export function QuotaRefresh() {
  const router = useRouter();
  useEffect(() => {
    function showMovements() {
      const details = document.querySelector<HTMLDetailsElement>("#movements details.radar-movements");
      if (location.hash === "#movements" && details) details.open = true;
    }
    showMovements();
    window.addEventListener("hashchange", showMovements);
    let lastRead = Date.now();
    function refresh() {
      if (document.visibilityState !== "visible" || Date.now() - lastRead < 60_000 ||
        document.querySelector('[role="dialog"]') || document.activeElement?.matches('input,textarea,select,[contenteditable="true"]')) return;
      lastRead = Date.now();
      router.refresh();
    }
    const timer = window.setInterval(refresh, 5 * 60_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("hashchange", showMovements);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router]);
  return null;
}
