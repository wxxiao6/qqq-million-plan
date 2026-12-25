"use client";

import { useState } from "react";
import type { HoldingGroup } from "@/lib/holdings-dashboard";
import type { HoldingReturnHistory } from "@/lib/holding-return-history";
import type { AllocationDimension } from "@/lib/holding-allocation";
import { HoldingAssetTrend } from "./asset-trend";
import { DayContributions } from "./day-contributions";
import { HoldingAllocation } from "./holding-allocation";
import { HoldingPnlAllocation } from "./holding-pnl-allocation";
import { HoldingReturnTrend } from "./return-trend";

const allocationViews = [{ key: "allocation", label: "持仓占比" }, { key: "pnl", label: "盈亏占比" }, { key: "day", label: "单日贡献" }] as const;
const trendViews = [{ key: "assets", label: "资产走势" }, { key: "returns", label: "收益趋势" }] as const;
type View = (typeof allocationViews | typeof trendViews)[number]["key"];

function AnalysisTabs({ label, views, selected, onSelect }: {
  label: string; views: readonly { key: View; label: string }[]; selected: View; onSelect: (key: View) => void;
}) {
  return <div className="analysis-tabs flex flex-wrap gap-1 border-b border-border p-2" role="group" aria-label={label}>
    {views.map(({ key, label }) => <button key={key} type="button" aria-pressed={selected === key} onClick={() => onSelect(key)}
      className={`min-h-10 min-w-15 flex-1 whitespace-nowrap rounded-lg px-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-copper ${selected === key ? "bg-copper/10 text-copper" : "text-muted-foreground hover:bg-muted"}`}>
      {label}
    </button>)}
  </div>;
}

export function HoldingAnalysis({ groups, comparisonGroups, managers, history, range, filtered, narrowed, onChoose }: {
  groups: HoldingGroup[]; managers: Record<string, string>; history: HoldingReturnHistory;
  comparisonGroups: HoldingGroup[]; range: string; filtered: boolean; narrowed: boolean;
  onChoose: (dimension: AllocationDimension, key: string) => void;
}) {
  const [view, setView] = useState<View>("allocation");
  const [trend, setTrend] = useState<View>("assets");

  return <section id="holding-analysis" aria-label="持仓分析" className="scroll-mt-5 min-w-0 overflow-hidden pc:grid pc:min-h-[min(45rem,calc(100dvh-23.75rem))] rounded-2xl border border-border bg-card">
    <div className="grid min-w-0 pc:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
      <div className="min-w-0 pc:flex pc:flex-col pc:border-r pc:border-border">
        <AnalysisTabs label="切换占比分析视图" views={allocationViews} selected={view} onSelect={setView} />
        <div hidden={view !== "allocation"} className="flex-1">
          <HoldingAllocation groups={groups} comparisonGroups={comparisonGroups} managers={managers} range={range} narrowed={narrowed} onChoose={onChoose} />
        </div>
        {view === "day" && <DayContributions groups={groups} onChoose={symbol => onChoose("fund", symbol)} />}
        {view === "pnl" ? <HoldingPnlAllocation groups={groups} filtered={filtered} onChoose={(symbol) => onChoose("fund", symbol)} /> : null}
      </div>
      <div className="flex min-w-0 flex-col">
        <AnalysisTabs label="切换走势视图" views={trendViews} selected={trend} onSelect={setTrend} />
        {trend === "assets" ? <HoldingAssetTrend history={history} range={range} /> : <HoldingReturnTrend history={history} range={range} embedded />}
      </div>
    </div>
  </section>;
}
