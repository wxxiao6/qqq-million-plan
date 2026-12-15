"use client";

import { useAmountVisibility } from "@/components/amount-visibility";
import { portfolioGoalProgress } from "@/lib/portfolio-goal";
import type { InvestmentOverview } from "@/server/overview/model";
import { OverviewMoney } from "./overview-values";

export function MonthProgress({ dca, today }: Pick<InvestmentOverview, "dca" | "today">) {
  const visible = useAmountVisibility();
  const progress = visible && dca.monthProjected > 0 ? portfolioGoalProgress(dca.monthRecorded, dca.monthProjected) : null;
  return <section aria-label="本月记账进度" className="border-t border-border py-5">
    <h3 className="flex justify-between font-semibold">{Number(today.slice(5, 7))} 月定投进度<span className="text-sm text-primary tabular-nums">{progress?.label}</span></h3>
    {progress && <div role="progressbar" aria-label="本月定投记账进度" aria-valuenow={progress.barValue} aria-valuetext={progress.label} className="mt-3 h-1.5 overflow-hidden rounded-full bg-secondary">
      <div className="h-full rounded-full bg-primary" style={{ width: `${progress.barValue}%` }} />
    </div>}
    <div className="mt-3 flex justify-between gap-2 text-sm"><span>已记账 <OverviewMoney value={dca.monthRecorded} /></span><span>剩余计划 <OverviewMoney value={dca.monthPlanned} /></span></div>
    <p className="mt-2 text-xs text-muted-foreground">全月预计 <OverviewMoney value={dca.monthProjected} />，实际扣款以平台为准。</p>
  </section>;
}
