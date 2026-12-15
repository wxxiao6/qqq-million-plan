"use client";

import { useId, useMemo } from "react";
import { ChartNoAxesColumn, EyeOff } from "lucide-react";
import { useAmountVisibility } from "@/components/amount-visibility";
import { holdingPnlAllocation } from "@/lib/holding-allocation";
import type { HoldingGroup } from "@/lib/holdings-dashboard";
import { HoldingAllocationChart } from "./holding-allocation-chart";

export function HoldingPnlAllocation({ groups, filtered, onChoose }: {
  groups: HoldingGroup[]; filtered: boolean; onChoose: (symbol: string) => void;
}) {
  const title = useId();
  const visible = useAmountVisibility();
  const { gains, losses, valuedFundCount, unvaluedCount } = useMemo(() => holdingPnlAllocation(groups), [groups]);
  const hasPnl = gains.entries.length > 0 || losses.entries.length > 0;

  return <section aria-labelledby={title} className="min-w-0 space-y-4 p-4 sm:p-5">
    <header>
      <h2 id={title} className="flex items-center gap-2 text-lg font-semibold tracking-tight">
        <ChartNoAxesColumn className="size-4 text-copper" aria-hidden />盈亏占比
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">{filtered ? "当前筛选" : "全部基金"} · 按基金持有盈亏计算</p>
    </header>
    {!visible ? <div className="flex min-h-48 items-center justify-center gap-2 text-sm text-muted-foreground">
      <EyeOff className="size-4" aria-hidden />投资金额已隐藏
    </div> : <>
      {hasPnl ? <div className="space-y-4">
        {([{ label: "盈利", data: gains }, { label: "亏损", data: losses }] as const).map(({ label, data }) =>
          data.slices.length > 0 ? <HoldingAllocationChart key={label} slices={data.slices} remaining={data.remaining}
            total={data.total} totalLabel={`总${label}`} label={`${label}明细`} chartLabel={`${label}占比，按基金分组；具体比例见列表`}
            signed onChoose={onChoose} /> : null)}
      </div> : <p className="grid min-h-32 place-items-center text-center text-sm text-muted-foreground">
        {valuedFundCount ? "当前范围内已估值基金的持有盈亏均为 0。" : "当前范围没有可计算盈亏的持仓。"}
      </p>}
      <footer className="space-y-1 text-xs leading-relaxed text-muted-foreground">
        {hasPnl ? <p>盈利与亏损各自计算占比 · 点击基金查看持仓</p> : null}
        {unvaluedCount > 0 ? <p className="text-limit">{unvaluedCount} 笔缺少有效估值，仅统计已估值部分。</p> : null}
      </footer>
    </>}
  </section>;
}
