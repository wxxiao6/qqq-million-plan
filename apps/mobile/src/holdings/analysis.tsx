"use client";

import { ChartNoAxesCombined, ChartPie, ChevronDown, ListFilter, Layers3 } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { HoldingAssetTrend } from "@/components/holdings/asset-trend";
import { DayContributions } from "@/components/holdings/day-contributions";
import { HoldingAllocation } from "@/components/holdings/holding-allocation";
import { HoldingPnlAllocation } from "@/components/holdings/holding-pnl-allocation";
import { HoldingReturnTrend } from "@/components/holdings/return-trend";
import type { HoldingReturnHistory } from "@/lib/holding-return-history";
import type { summarizeNasdaqHoldings } from "@/lib/holdings-dashboard";
import { useAmountVisibility } from "@/components/amount-visibility";
import { GainRate } from "@/components/holdings/gain-rate";
import { OverviewMoney } from "@/components/overview/overview-values";

export function MobileHoldingAnalysis({ history, summary, filtered, ...allocation }: ComponentProps<typeof HoldingAllocation> & {
  history: HoldingReturnHistory; summary: ReturnType<typeof summarizeNasdaqHoldings>; filtered: boolean;
}) {
  const visible = useAmountVisibility();
  const { groups, range, onChoose } = allocation;
  const choose = (symbol: string) => onChoose("fund", symbol);
  return <div id="holding-analysis" className="phone-stack">
    <section aria-label="持仓总览" className="asset-sheet">
      <HoldingAssetTrend history={history} range={range} />
      <dl className="holding-returns">
        <div><dt>持仓收益</dt><dd><OverviewMoney value={summary.holdingPnl} signed /></dd></div>
        <div><dt>收益率</dt><dd>{visible ? <GainRate rate={summary.gainRate} /> : "••••"}</dd></div>
        <div><dt>单日收益 {summary.incomeDate && <span className="whitespace-nowrap">{summary.incomeDate.slice(5)}</span>}</dt><dd><OverviewMoney value={summary.today} signed /></dd></div>
      </dl>
      {summary.unvaluedCount > 0 && <p className="phone-warning">{summary.unvaluedCount} 笔缺少净值或份额，收益仅含已估值部分。</p>}
      {summary.estimatedCount > 0 && <p className="phone-warning">含 {summary.estimatedCount} 笔按净值估算的持仓。</p>}
      <details className="asset-notes"><summary>持仓成本与估值日期 <ChevronDown size={14} /></summary>
        <p>持仓总成本 <OverviewMoney value={summary.settledCount ? summary.cost : null} /></p>
        {summary.navDates.map(([date, count]) => <p key={date}>{count} 只基金按 {date} 净值估算</p>)}
        <p>单日收益已计入 {summary.incomeFundCount} 只基金。</p>
      </details>
    </section>
    <section id="holding-profit" className="phone-panel"><HoldingPnlAllocation groups={groups} filtered={filtered} onChoose={choose} /></section>
    <div className="more-analysis phone-panel">
      <AnalysisDetail id="holding-returns" label="收益趋势" icon={<ChartNoAxesCombined size={17} />}>
        <HoldingReturnTrend history={history} range={range} embedded />
      </AnalysisDetail>
      <AnalysisDetail label="单日贡献" icon={<ListFilter size={17} />}><DayContributions groups={groups} onChoose={choose} /></AnalysisDetail>
      <AnalysisDetail label="持仓占比" icon={<ChartPie size={17} />}><HoldingAllocation {...allocation} /></AnalysisDetail>
    </div>
  </div>;
}

function AnalysisDetail({ id, label, icon, children }: { id?: string; label: string; icon: ReactNode; children: ReactNode }) {
  return <details id={id}><summary>{icon}{label}<ChevronDown size={16} /></summary>{children}</details>;
}

export function MobileCategories({ children }: { children: ReactNode }) {
  return <details className="mobile-disclosure"><summary><Layers3 size={17} />按类别查看持仓<ChevronDown size={16} /></summary>{children}</details>;
}
