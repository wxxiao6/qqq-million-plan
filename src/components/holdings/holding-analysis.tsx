"use client";

import { useState } from "react";
import type { HoldingGroup } from "@/lib/holdings-dashboard";
import type { HoldingReturnHistory } from "@/lib/holding-return-history";
import type { AllocationDimension } from "@/lib/holding-allocation";
import { HoldingAllocation } from "./holding-allocation";
import { HoldingReturnTrend } from "./return-trend";

export function HoldingAnalysis({ groups, managers, history, filtered, onChoose }: {
  groups: HoldingGroup[]; managers: Record<string, string>; history: HoldingReturnHistory; filtered: boolean;
  onChoose: (dimension: AllocationDimension, key: string) => void;
}) {
  const [view, setView] = useState<"allocation" | "returns">("allocation");
  return <section aria-label="持仓分析" className="min-w-0 overflow-hidden rounded-2xl border border-border bg-card">
    <div className="flex gap-1 border-b border-border p-2 lg:hidden" role="group" aria-label="切换持仓分析视图">
      {([{ key: "allocation", label: "持仓占比" }, { key: "returns", label: "收益趋势" }] as const).map(({ key, label }) =>
        <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}
          className={`min-h-10 flex-1 rounded-lg text-sm font-medium focus-visible:outline-2 focus-visible:outline-copper ${view === key ? "bg-copper/10 text-copper" : "text-muted-foreground hover:bg-muted"}`}>{label}</button>)}
    </div>
    <div className="grid min-w-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
      <div className={`min-w-0 lg:border-r lg:border-border ${view !== "allocation" ? "hidden lg:block" : ""}`}>
        <HoldingAllocation groups={groups} managers={managers} filtered={filtered} onChoose={onChoose} />
      </div>
      <div className={`min-w-0 ${view !== "returns" ? "hidden lg:block" : ""}`}>
        <HoldingReturnTrend history={history} filtered={filtered} embedded />
      </div>
    </div>
  </section>;
}
