"use client";

import { useContext, useId, useMemo } from "react";
import { ChartNoAxesColumn, EyeOff } from "lucide-react";
import { useAmountVisibility } from "@/components/amount-visibility";
import { holdingPnlAllocation } from "@/lib/holding-allocation";
import type { HoldingGroup } from "@/lib/holdings-dashboard";
import { SiteContext } from "@/components/site-navigation";
import { PnlBreakdown } from "@qmp/pc/holdings/pnl-breakdown";
import { MobilePnlBreakdown } from "@qmp/mobile/holdings/pnl-breakdown";

export function HoldingPnlAllocation({ groups, filtered, onChoose }: {
  groups: HoldingGroup[]; filtered: boolean; onChoose: (symbol: string) => void;
}) {
  const title = useId();
  const Breakdown = useContext(SiteContext) === "mobile" ? MobilePnlBreakdown : PnlBreakdown;
  const visible = useAmountVisibility();
  const { gains, losses, valuedFundCount, unvaluedCount } = useMemo(() => holdingPnlAllocation(groups), [groups]);
  const hasPnl = gains.entries.length > 0 || losses.entries.length > 0;

  return <section aria-labelledby={title} className="min-w-0 p-4 pc:flex pc:flex-1 pc:flex-col pc:justify-between pc:p-5">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h2 id={title} className="flex items-center gap-2 text-lg font-semibold tracking-tight">
        <ChartNoAxesColumn className="size-4 text-copper" aria-hidden />盈亏占比
      </h2>
      <p className="text-xs text-muted-foreground">{filtered ? "当前筛选" : "全部基金"} · 按持有盈亏</p>
    </header>
    {!visible ? <div className="flex min-h-48 items-center justify-center gap-2 text-sm text-muted-foreground">
      <EyeOff className="size-4" aria-hidden />投资金额已隐藏
    </div> : <>
      {hasPnl ? <div className="divide-y divide-border">
        {gains.entries.length > 0 && <Breakdown label="盈利" {...gains} onChoose={onChoose} />}
        {losses.entries.length > 0 && <Breakdown label="亏损" {...losses} onChoose={onChoose} />}
      </div> : <p className="grid min-h-32 place-items-center text-center text-sm text-muted-foreground">
        {valuedFundCount ? "当前范围内已估值基金的持有盈亏均为 0。" : "当前范围没有可计算盈亏的持仓。"}
      </p>}
      <footer className="space-y-1 text-xs leading-relaxed text-muted-foreground">
        {hasPnl ? <p>占比按总盈利、总亏损分别计算 · 点击基金筛选持仓</p> : null}
        {unvaluedCount > 0 ? <p className="text-limit">{unvaluedCount} 笔缺少有效估值，仅统计已估值部分。</p> : null}
      </footer>
    </>}
  </section>;
}
