"use client";

import { useState } from "react";
import type { HoldingGroup } from "@/lib/holdings-dashboard";
import type { HoldingReturnHistory } from "@/lib/holding-return-history";
import type { AllocationDimension } from "@/lib/holding-allocation";
import { DayContributions } from "./day-contributions";
import { HoldingAllocation } from "./holding-allocation";
import { HoldingPnlAllocation } from "./holding-pnl-allocation";
import { HoldingReturnTrend } from "./return-trend";

const allocationViews = [{ key: "allocation", label: "持仓占比" }, { key: "pnl", label: "盈亏占比" }, { key: "day", label: "单日贡献" }] as const;
const mobileViews = [...allocationViews, { key: "returns", label: "收益趋势" }] as const;

export function HoldingAnalysis({ groups, managers, history, filtered, onChoose }: {
  groups: HoldingGroup[]; managers: Record<string, string>; history: HoldingReturnHistory; filtered: boolean;
  onChoose: (dimension: AllocationDimension, key: string) => void;
}) {
  const [allocationView, setAllocationView] = useState<(typeof allocationViews)[number]["key"]>("allocation");
  const [showReturns, setShowReturns] = useState(false);

  function viewButtons(mobile: boolean) {
    const selected = mobile && showReturns ? "returns" : allocationView;
    return (mobile ? mobileViews : allocationViews).map(({ key, label }) =>
      <button key={key} type="button" aria-pressed={selected === key} onClick={() => {
        setShowReturns(key === "returns");
        if (key !== "returns") setAllocationView(key);
      }} className={`min-h-10 flex-1 rounded-lg px-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-copper ${selected === key ? "bg-copper/10 text-copper" : "text-muted-foreground hover:bg-muted"}`}>
        {label}
      </button>);
  }

  return <section aria-label="持仓分析" className="min-w-0 overflow-hidden rounded-2xl border border-border bg-card">
    <div className="flex gap-1 border-b border-border p-2 lg:hidden" role="group" aria-label="切换持仓分析视图">
      {viewButtons(true)}
    </div>
    <div className="grid min-w-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
      <div className={`min-w-0 lg:border-r lg:border-border ${showReturns ? "hidden lg:block" : ""}`}>
        <div className="analysis-tabs hidden gap-1 border-b border-border p-2 lg:flex" role="group" aria-label="切换占比分析视图">
          {viewButtons(false)}
        </div>
        <div hidden={allocationView !== "allocation"}>
          <HoldingAllocation groups={groups} managers={managers} filtered={filtered} onChoose={onChoose} />
        </div>
        {allocationView === "day" && <DayContributions groups={groups} onChoose={symbol => onChoose("fund", symbol)} />}
        {allocationView === "pnl" ? <HoldingPnlAllocation groups={groups} filtered={filtered} onChoose={(symbol) => onChoose("fund", symbol)} /> : null}
      </div>
      <div className={`min-w-0 ${showReturns ? "" : "hidden lg:block"}`}>
        <HoldingReturnTrend history={history} filtered={filtered} embedded />
      </div>
    </div>
  </section>;
}
