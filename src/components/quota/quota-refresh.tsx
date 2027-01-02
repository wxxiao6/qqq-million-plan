"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// Re-read server-rendered warnings in a long-lived tab. Never launch a collector
// or interrupt an open form to refresh read-only data.
export function QuotaRefresh({ version, market }: { version: string | null; market?: boolean }) {
  const router = useRouter();
  useEffect(() => {
    function showMovements() {
      const details = document.querySelector<HTMLDetailsElement>("#movements details.radar-movements");
      if (location.hash === "#movements" && details) details.open = true;
    }
    showMovements();
    window.addEventListener("hashchange", showMovements);
    let lastRead = Date.now();
    const controller = new AbortController();
    function idle() {
      return document.visibilityState === "visible" && !document.querySelector('[role="dialog"]') &&
        !document.activeElement?.matches('input,textarea,select,[contenteditable="true"]');
    }
    async function refresh() {
      if (!idle() || Date.now() - lastRead < 60_000) return;
      lastRead = Date.now();
      if (version) {
        try {
          const response = await fetch(market ? "/api/quota/version?market=1" : "/api/quota/version", {
            cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
          });
          if (response.ok && await response.json() === version) return;
        } catch { /* fail open: re-read the page */ }
      }
      if (!controller.signal.aborted && idle()) router.refresh();
    }
    const timer = window.setInterval(refresh, 5 * 60_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("hashchange", showMovements);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router, version, market]);
  return null;
}
