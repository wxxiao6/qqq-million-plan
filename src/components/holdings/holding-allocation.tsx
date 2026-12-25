"use client";

import { useId, useMemo, useState } from "react";
import { ChartPie, EyeOff } from "lucide-react";
import { useAmountVisibility } from "@/components/amount-visibility";
import { useNamedPlatforms } from "@/components/platforms/platform-provider";
import { Money } from "@/components/money";
import { holdingAllocation, type AllocationDimension } from "@/lib/holding-allocation";
import type { HoldingGroup } from "@/lib/holdings-dashboard";
import { categoryColors } from "./holding-visuals";
import { HoldingAllocationChart } from "./holding-allocation-chart";

const dimensions = [{ key: "fund", label: "基金" }, { key: "platform", label: "平台" }, { key: "category", label: "类别" }] as const;

export function HoldingAllocation({ groups, comparisonGroups, managers, range, narrowed, onChoose }: {
  groups: HoldingGroup[]; comparisonGroups: HoldingGroup[]; managers: Record<string, string>; range: string; narrowed: boolean;
  onChoose: (dimension: AllocationDimension, key: string) => void;
}) {
  const title = useId();
  const [dimension, setDimension] = useState<AllocationDimension>("fund");
  const visible = useAmountVisibility();
  const { names } = useNamedPlatforms();
  const source = dimension === "category" ? comparisonGroups : groups;
  const caption = dimension === "category" ? (narrowed ? "筛选内各类别" : "全部类别") : range;
  const data = useMemo(() => holdingAllocation(source, dimension, managers, names), [source, dimension, managers, names]);
  return <section aria-labelledby={title} className="flex h-full min-w-0 flex-col justify-between gap-4 p-4 pc:p-5">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id={title} className="flex items-center gap-2 text-lg font-semibold tracking-tight"><ChartPie className="size-4 text-copper" aria-hidden />持仓占比</h2>
        <p className="mt-1 text-xs text-muted-foreground">{caption} · 按已估值市值</p>
      </div>
      <div role="group" aria-label="持仓占比分组" className="inline-flex rounded-lg bg-muted p-1">
        {dimensions.map(({ key, label }) => <button key={key} type="button" aria-pressed={dimension === key} onClick={() => setDimension(key)}
          className={`min-h-8 rounded-md px-3 text-xs font-medium focus-visible:outline-2 focus-visible:outline-copper ${dimension === key ? "bg-card text-foreground" : "text-muted-foreground hover:text-foreground"}`}>{label}</button>)}
      </div>
    </header>
    {!visible ? <div className="flex min-h-48 items-center justify-center gap-2 text-sm text-muted-foreground"><EyeOff className="size-4" aria-hidden />投资金额已隐藏</div> : <>
      {data.total > 0 ? <HoldingAllocationChart slices={data.slices} remaining={data.remaining} total={data.total}
        palette={dimension === "category" ? categoryColors : undefined}
        totalLabel={data.unvaluedCount ? "已估值市值" : "持仓市值"} label="持仓占比明细"
        chartLabel={`持仓市值占比，按${dimensions.find(({ key }) => key === dimension)?.label}分组；具体比例见列表`}
        onChoose={(key) => onChoose(dimension, key)} /> : <div className="grid min-h-48 place-items-center px-4 text-center text-sm text-muted-foreground">当前范围没有可计算占比的持仓市值。</div>}
      <footer className="space-y-1 text-xs leading-relaxed text-muted-foreground">
        {data.total > 0 ? <p>占比合计 100% · 点击明细筛选持仓</p> : null}
        {data.unvaluedCount > 0 ? <p className="text-limit">{data.unvaluedCount} 笔缺少有效估值，未纳入占比分母。</p> : null}
        {data.pendingCount > 0 ? <p>待确认 {data.pendingCount} 笔 · <Money value={data.pendingCash} />，未计入占比。</p> : null}
      </footer>
    </>}
  </section>;
}
