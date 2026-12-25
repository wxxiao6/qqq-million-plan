"use client";

import { useState } from "react";
import { HOLDING_FUND_LABELS, type HoldingFundScope } from "@/lib/fund-category";
import type { HoldingGroup } from "@/lib/holdings-dashboard";
import type { HoldingReturnHistory } from "@/lib/holding-return-history";
import type { AllocationDimension } from "@/lib/holding-allocation";
import { DayContributions } from "./day-contributions";
import { HoldingAllocation } from "./holding-allocation";
import { HoldingPnlAllocation } from "./holding-pnl-allocation";
import { HoldingReturnTrend } from "./return-trend";

const allocationViews = [{ key: "allocation", label: "持仓占比" }, { key: "pnl", label: "盈亏占比" }, { key: "day", label: "单日贡献" }] as const;
const mobileViews = [...allocationViews, { key: "returns", label: "收益趋势" }] as const;

export function HoldingAnalysis({ groups, comparisonGroups, managers, history, scope, narrowed, onChoose }: {
  groups: HoldingGroup[]; managers: Record<string, string>; history: HoldingReturnHistory;
  comparisonGroups: HoldingGroup[]; scope: HoldingFundScope; narrowed: boolean;
  onChoose: (dimension: AllocationDimension, key: string) => void;
}) {
  const filtered = narrowed || scope !== "all";
  const range = scope === "all" ? (narrowed ? "当前筛选" : "全部基金") : HOLDING_FUND_LABELS[scope] + (narrowed ? " · 已筛选" : "");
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

  return <section id="holding-analysis" aria-label="持仓分析" className="scroll-mt-5 min-w-0 overflow-hidden lg:grid lg:min-h-[min(45rem,calc(100dvh-23.75rem))] rounded-2xl border border-border bg-card">
    <div className="flex gap-1 border-b border-border p-2 lg:hidden" role="group" aria-label="切换持仓分析视图">
      {viewButtons(true)}
    </div>
    <div className="grid min-w-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
      <div className={`min-w-0 lg:flex lg:flex-col lg:border-r lg:border-border ${showReturns ? "hidden" : ""}`}>
        <div className="analysis-tabs hidden gap-1 border-b border-border p-2 lg:flex" role="group" aria-label="切换占比分析视图">
          {viewButtons(false)}
        </div>
        <div hidden={allocationView !== "allocation"} className="flex-1">
          <HoldingAllocation groups={groups} comparisonGroups={comparisonGroups} managers={managers} range={range} narrowed={narrowed} onChoose={onChoose} />
        </div>
        {allocationView === "day" && <DayContributions groups={groups} onChoose={symbol => onChoose("fund", symbol)} />}
        {allocationView === "pnl" ? <HoldingPnlAllocation groups={groups} filtered={filtered} onChoose={(symbol) => onChoose("fund", symbol)} /> : null}
      </div>
      <div className={`min-w-0 ${showReturns ? "" : "hidden lg:block"}`}>
        <HoldingReturnTrend history={history} range={range} embedded />
      </div>
    </div>
  </section>;
}
