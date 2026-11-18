"use client";

import { useId, useMemo, useState } from "react";
import { ArrowUpRight, ChartPie, EyeOff } from "lucide-react";
import { useAmountVisibility } from "@/components/amount-visibility";
import { useNamedPlatforms } from "@/components/platforms/platform-provider";
import { Money } from "@/components/money";
import { holdingAllocation, type AllocationDimension } from "@/lib/holding-allocation";
import type { HoldingGroup } from "@/lib/holdings-dashboard";

const colors = ["var(--copper)", "var(--dynamic-bar)", "var(--cash-bar)", "var(--loss)", "var(--muted-foreground)", "var(--border)"];
const dimensions = [{ key: "fund", label: "基金" }, { key: "platform", label: "平台" }, { key: "category", label: "类别" }] as const;
const percentage = (share: number) => share > 0 && share < 0.001 ? "<0.1%" : `${(share * 100).toFixed(1)}%`;

export function HoldingAllocation({ groups, managers, filtered, onChoose }: {
  groups: HoldingGroup[]; managers: Record<string, string>; filtered: boolean;
  onChoose: (dimension: AllocationDimension, key: string) => void;
}) {
  const title = useId();
  const [dimension, setDimension] = useState<AllocationDimension>("fund");
  const visible = useAmountVisibility();
  const { names } = useNamedPlatforms();
  const data = useMemo(() => holdingAllocation(groups, dimension, managers, names), [groups, dimension, managers, names]);
  return <section aria-labelledby={title} className="min-w-0 space-y-4 p-4 sm:p-5">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id={title} className="flex items-center gap-2 text-lg font-semibold tracking-tight"><ChartPie className="size-4 text-copper" aria-hidden />持仓占比</h2>
        <p className="mt-1 text-xs text-muted-foreground">{filtered ? "当前筛选" : "全部基金"} · 按已估值市值</p>
      </div>
      <div role="group" aria-label="持仓占比分组" className="inline-flex rounded-lg bg-muted p-1">
        {dimensions.map(({ key, label }) => <button key={key} type="button" aria-pressed={dimension === key} onClick={() => setDimension(key)}
          className={`min-h-8 rounded-md px-3 text-xs font-medium focus-visible:outline-2 focus-visible:outline-copper ${dimension === key ? "bg-card text-foreground" : "text-muted-foreground hover:text-foreground"}`}>{label}</button>)}
      </div>
    </header>
    {!visible ? <div className="flex min-h-48 items-center justify-center gap-2 text-sm text-muted-foreground"><EyeOff className="size-4" aria-hidden />投资金额已隐藏</div> : <>
      {data.total > 0 ? <div className="grid min-w-0 grid-cols-[minmax(0,.85fr)_minmax(0,1.15fr)] items-center gap-3">
        <div className="relative mx-auto w-full max-w-48">
          <svg viewBox="0 0 200 200" className="block w-full" role="img" aria-label={`持仓市值占比，按${dimensions.find(({ key }) => key === dimension)?.label}分组；具体比例见列表`}>
            {data.slices.map((slice, index) => {
              const start = data.slices.slice(0, index).reduce((sum, entry) => sum + entry.share * 100, 0);
              return <circle key={slice.key} cx="100" cy="100" r="78" fill="none" stroke={colors[index]} strokeWidth="23" pathLength="100"
                strokeDasharray={`${slice.share * 100} ${100 - slice.share * 100}`} strokeDashoffset={-start} transform="rotate(-90 100 100)">
                <title>{slice.label}：{percentage(slice.share)}</title>
              </circle>;
            })}
          </svg>
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-7 text-center">
            <span className="text-xs text-muted-foreground">{data.unvaluedCount ? "已估值市值" : "持仓市值"}</span>
            <span className="mt-1 max-w-full break-all text-sm font-semibold"><Money value={data.total} /></span>
          </div>
          <p className="sr-only">{data.unvaluedCount ? "已估值市值" : "持仓市值"} <Money value={data.total} /></p>
        </div>
        <ul aria-label="持仓占比明细" className="max-h-60 min-w-0 space-y-1 overflow-y-auto overscroll-contain">
          {data.slices.map((entry, index) => <li key={entry.key}>
            {entry.key === "__remaining__" ? <details className="group">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-2 hover:bg-muted focus-visible:outline-2 focus-visible:outline-copper [&::-webkit-details-marker]:hidden">
                <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: colors[index] }} />
                <span className="min-w-0 flex-1 text-xs text-muted-foreground">{entry.label} · 展开</span>
                <span className="text-xs font-semibold tabular-nums">{percentage(entry.share)}</span>
              </summary>
              <ul className="ml-4 border-l border-border pl-1">
                {data.remaining.map((small) => <li key={small.key}><button type="button" onClick={() => onChoose(dimension, small.key)} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-copper">
                  <span className="min-w-0 flex-1 truncate" title={small.label}>{small.label}</span><span className="tabular-nums">{percentage(small.share)}</span>
                </button></li>)}
              </ul>
            </details> : <button type="button" onClick={() => onChoose(dimension, entry.key)} aria-label={`筛选${entry.label}，占比${percentage(entry.share)}`}
              className="group flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-copper">
              <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: colors[index] }} />
              <span className="min-w-0 flex-1"><span className="block truncate text-xs" title={entry.label}>{entry.label}</span><span className="mt-0.5 block text-[11px] text-muted-foreground"><Money value={entry.amount} /></span></span>
              <span className="text-xs font-semibold tabular-nums">{percentage(entry.share)}</span><ArrowUpRight className="size-3 shrink-0 text-muted-foreground" aria-hidden />
            </button>}
          </li>)}
        </ul>
      </div> : <div className="grid min-h-48 place-items-center px-4 text-center text-sm text-muted-foreground">当前范围没有可计算占比的持仓市值。</div>}
      <footer className="space-y-1 text-xs leading-relaxed text-muted-foreground">
        {data.total > 0 ? <p>占比合计 100% · 点击明细筛选持仓</p> : null}
        {data.unvaluedCount > 0 ? <p className="text-limit">{data.unvaluedCount} 笔缺少有效估值，未纳入占比分母。</p> : null}
        {data.pendingCount > 0 ? <p>待确认 {data.pendingCount} 笔 · <Money value={data.pendingCash} />，未计入占比。</p> : null}
      </footer>
    </>}
  </section>;
}
