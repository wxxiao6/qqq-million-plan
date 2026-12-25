"use client";

import { useId, useMemo, useState, type PointerEvent } from "react";
import { EyeOff } from "lucide-react";
import { useAmountVisibility } from "@/components/amount-visibility";
import { formatMoney } from "@/lib/format";
import { summarizeHoldingAssets, type AssetPoint } from "@/lib/holding-asset-history";
import type { HoldingReturnHistory } from "@/lib/holding-return-history";

function AssetChart({ points }: { points: AssetPoint[] }) {
  const description = useId();
  const gradient = useId();
  const [selectedDate, setSelectedDate] = useState("");
  const last = points.length - 1;
  const match = points.findIndex(point => point.date === selectedDate);
  const index = match < 0 ? last : match;
  const selected = points[index];
  const values = points.flatMap(({ total }) => total == null ? [] : [total]);
  const min = Math.min(...values), max = Math.max(...values);
  const ticks = max === min ? [min] : max - min < 0.02 ? [max, min] : [max, (max + min) / 2, min];
  const x = (i: number) => last ? i / last * 100 : 50;
  const y = (value: number) => max === min ? 50 : 92 - (value - min) / (max - min) * 84;
  const paths: string[] = [];
  points.forEach(({ total }, i) => {
    if (total == null) return;
    if (points[i - 1]?.total == null) paths.push(`M${x(i)} ${y(total)}`);
    else paths[paths.length - 1] += ` L${x(i)} ${y(total)}`;
  });
  function select(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const i = Math.round((event.clientX - rect.left) / rect.width * last);
    setSelectedDate(points[Math.max(0, Math.min(i, last))].date);
  }

  return <>
    <div id={description} aria-live="polite" className="space-y-3 tabular-nums">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <strong className="break-all text-2xl font-semibold tracking-tight pc:text-3xl">{selected.total == null ? "暂无估值" : formatMoney(selected.total)}</strong>
        <time dateTime={selected.date} className="text-xs text-muted-foreground">{selected.date}</time>
      </div>
      <dl className="grid grid-cols-2 gap-3 text-xs text-muted-foreground">
        <div><dt>持仓市值</dt><dd className="mt-1 break-all text-sm font-medium text-foreground">{selected.marketValue == null ? "暂无法估值" : formatMoney(selected.marketValue)}</dd></div>
        <div><dt>待确认申购</dt><dd className="mt-1 break-all text-sm font-medium text-foreground">{formatMoney(selected.pendingCash)}</dd></div>
      </dl>
    </div>
    <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 pr-1 text-[11px] text-muted-foreground tabular-nums pc:text-xs">
      <div className="relative" aria-hidden="true">
        {ticks.map(value => <span key={value} className="absolute right-0 -translate-y-1/2" style={{ top: `${y(value)}%` }}>{formatMoney(value)}</span>)}
        <span className="invisible">{formatMoney(max)}</span>
      </div>
      <div role="group" tabIndex={0} aria-label="资产走势图，可滑动或用左右方向键查看单日金额" aria-describedby={description}
        className="relative h-44 touch-pan-y cursor-crosshair rounded-sm focus-visible:outline-2 focus-visible:outline-ring pc:h-56"
        onPointerDown={select} onPointerMove={select}
        onKeyDown={event => {
          const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: last }[event.key];
          if (next == null) return;
          event.preventDefault();
          setSelectedDate(points[Math.max(0, Math.min(next, last))].date);
        }}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="absolute size-full overflow-visible text-primary">
          <defs><linearGradient id={gradient} x2="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".17" /><stop offset="1" stopColor="currentColor" stopOpacity=".01" />
          </linearGradient></defs>
          {ticks.map(value => <line key={value} x1="0" x2="100" y1={y(value)} y2={y(value)} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" className="stroke-border" />)}
          {paths.length === 1 && last > 0 && values.length === points.length && <path d={`${paths[0]} L100 100 H0 Z`} fill={`url(#${gradient})`} />}
          <path d={paths.join(" ")} fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          <line x1={x(index)} x2={x(index)} y1="0" y2="100" stroke="currentColor" strokeOpacity=".45" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
        </svg>
        {points.map(({ date, total }, i) => total != null && (i === index || (points[i - 1]?.total == null && points[i + 1]?.total == null)) &&
          <span key={date} aria-hidden className="absolute size-2.5 -translate-1/2 rounded-full border-2 border-card bg-primary shadow-sm" style={{ left: `${x(i)}%`, top: `${y(total)}%` }} />)}
      </div>
      <div className={`col-start-2 mt-1 flex ${last ? "justify-between" : "justify-center"}`} aria-hidden="true">
        {[0, ...(last > 1 ? [Math.floor(last / 2)] : []), ...(last ? [last] : [])].map(i => <span key={i}>{points[i].date.slice(5)}</span>)}
      </div>
    </div>
  </>;
}

export function HoldingAssetTrend({ history, range }: { history: HoldingReturnHistory; range: string }) {
  const visible = useAmountVisibility();
  const [period, setPeriod] = useState<7 | 30>(30);
  const { points, undatedCount } = useMemo(() => summarizeHoldingAssets(history.series, period, history.currentAssets), [history, period]);
  const missing = points.filter(point => point.total == null).length;
  const hasChart = points.length > missing;
  return <section aria-label="资产走势" className="flex min-w-0 flex-1 flex-col justify-between gap-4 p-4 pc:p-5">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-sm font-medium">{range} · 总资产</h2>
      <div className="flex gap-1 rounded-lg border border-border bg-muted/30 p-1" role="group" aria-label="资产走势时间范围">
        {([7, 30] as const).map(days => <button key={days} type="button" aria-pressed={period === days} onClick={() => setPeriod(days)}
          className={`min-h-8 min-w-15 rounded-md text-xs font-medium focus-visible:outline-2 focus-visible:outline-ring ${period === days ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>近{days}天</button>)}
      </div>
    </header>
    {!visible ? <div className="flex min-h-40 flex-1 items-center justify-center gap-2 rounded-xl border border-dashed border-border text-sm text-muted-foreground">
      <EyeOff className="size-4" aria-hidden />投资金额已隐藏
    </div> : <>
      {hasChart ? <AssetChart key={period} points={points} /> : <div className="grid min-h-40 flex-1 place-items-center rounded-xl border border-dashed border-border px-4 text-center text-sm text-muted-foreground">
        {missing ? "缺少可用净值或份额，暂时无法计算总资产。" : "当前范围暂无可展示的资产记录。"}
      </div>}
      <div className="space-y-1 text-xs leading-relaxed text-muted-foreground">
        {hasChart && missing > 0 && <p className="text-limit">有 {missing} 天缺少可用净值或份额，曲线留空。</p>}
        {undatedCount > 0 && <p className="text-limit">{undatedCount} 笔记录缺少有效日期或份额，无法回溯历史资产。</p>}
        <p>持仓按截至当日的最近净值估算，待确认申购按实际扣款计入。新增投入也会改变总资产。</p>
      </div>
    </>}
  </section>;
}
