"use client";

import { ChartNoAxesCombined, ChartPie, ChevronDown, ListFilter, Layers3 } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { HoldingDateNotes } from "@/components/holdings/holding-date-notes";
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

export function MobileHoldingAnalysis({ history, summary, filtered, charts, ...allocation }: ComponentProps<typeof HoldingAllocation> & {
  charts?: boolean; history: HoldingReturnHistory; summary: ReturnType<typeof summarizeNasdaqHoldings>; filtered: boolean;
}) {
  const visible = useAmountVisibility();
  const { groups, range, onChoose } = allocation;
  const choose = (symbol: string) => onChoose("fund", symbol);
  if (!charts) return <div id="holding-analysis" className="phone-stack">
    <section aria-label="持仓总览" className="asset-sheet">
      <dl className="op-mobile-stats">
        <div className="dark-metric"><dt>{summary.unvaluedCount ? "已估值市值" : "持仓市值"}</dt>
          <dd><OverviewMoney value={summary.marketValue} /></dd><small>{summary.fundCount} 只基金 · 人民币场外</small>
        </div>
        <div><dt>{summary.unvaluedCount ? "已估值收益" : "持仓收益"}</dt>
          <dd><OverviewMoney value={summary.holdingPnl} signed /></dd>
          <small>{visible ? <GainRate rate={summary.gainRate} /> : "••••"}</small>
        </div>
      </dl>
      <details className="op-mobile-extra">
        <summary>{range} · 成本与单日收益<ChevronDown size={15} /></summary>
        <dl className="holding-returns">
        <div><dt>持仓总成本</dt><dd><OverviewMoney value={summary.settledCount ? summary.cost : null} /></dd></div>
        <div><dt>{summary.navDates.length > 1 ? "最早净值日" : "净值日"}</dt><dd>{summary.navAsOf ?? "—"}</dd></div>
        <div><dt>单日收益 {summary.incomeDate && <span className="whitespace-nowrap">{summary.incomeDate.slice(5)}</span>}</dt><dd><OverviewMoney value={summary.today} signed /></dd></div>
        </dl>
        <HoldingDateNotes groups={groups} summary={summary} />
      </details>
      {summary.unvaluedCount > 0 && <p className="phone-warning">{summary.unvaluedCount} 笔缺少净值或份额，收益仅含已估值部分。</p>}
      {summary.estimatedCount > 0 && <p className="phone-warning">含 {summary.estimatedCount} 笔按净值估算的持仓。</p>}
    </section>
  </div>;
  return <div className="phone-stack">
    <section className="phone-panel asset-sheet"><HoldingAssetTrend history={history} range={range} /></section>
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
