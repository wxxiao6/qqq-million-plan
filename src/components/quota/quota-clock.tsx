"use client";

import { createContext, useCallback, useContext, useSyncExternalStore, type ReactNode } from "react";
import { quotaWindow, type QuotaWindow } from "@/lib/quota-trial";

// Refresh labels and open forms at the boundary without a network request or
// remounting the form. Recheck tabs restored from sleep or the page cache.
export function useQuotaWindow(day: string, initial: QuotaWindow, enabled = true) {
  const subscribe = useCallback((notify: () => void) => {
    if (!enabled) return () => {};
    const now = Date.now();
    const timers = [Date.parse(day + "T15:00:00+08:00"), Date.parse(day + "T00:00:00+08:00") + 86400000]
      .filter(at => at > now && at - now <= 86400000)
      .map(at => window.setTimeout(notify, at - now));
    window.addEventListener("focus", notify);
    window.addEventListener("pageshow", notify);
    document.addEventListener("visibilitychange", notify);
    return () => {
      timers.forEach(timer => window.clearTimeout(timer));
      window.removeEventListener("focus", notify);
      window.removeEventListener("pageshow", notify);
      document.removeEventListener("visibilitychange", notify);
    };
  }, [day, enabled]);
  return useSyncExternalStore(subscribe,
    () => enabled ? quotaWindow(day, initial === "closed", new Date()) : initial, () => initial);
}

const WindowContext = createContext<QuotaWindow>("current");

export function QuotaClock({ day, initial, children }: { day: string; initial: QuotaWindow; children: ReactNode }) {
  const window = useQuotaWindow(day, initial);
  return <WindowContext value={window}>{children}</WindowContext>;
}

export function QuotaLabel({ children, reference }: { children: ReactNode; reference: ReactNode }) {
  return useContext(WindowContext) === "current" ? children : reference;
}
