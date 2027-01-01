"use client";

import { useContext, type ReactNode } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { SiteContext } from "./site-navigation";

/** Keep controls mounted so a closed panel still contributes to GET forms. */
export function FilterPanel({ label, active, children, foldDesktop }: { label: string; active: boolean; foldDesktop?: boolean; children: ReactNode }) {
  const site = useContext(SiteContext);
  if (site === "pc") return foldDesktop ? <details className="op-tools" open={active}>
    <summary><SlidersHorizontal size={15} aria-hidden />{label}{active && " · 已筛选"}<ChevronDown size={15} /></summary>
    {children}
  </details> : <>{children}</>;
  return <details className="mobile-disclosure filter-panel">
    <summary>
      <SlidersHorizontal size={15} aria-hidden />{label}
      {active && <span className="text-xs font-medium text-primary">已筛选</span>}
      <ChevronDown className="ml-auto" size={16} aria-hidden />
    </summary>
    <div className="filter-fields">{children}</div>
  </details>;
}
