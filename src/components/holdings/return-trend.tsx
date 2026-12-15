"use client";

import { useId, useMemo, useState } from "react";
import { EyeOff, TrendingUp } from "lucide-react";
import { useAmountVisibility } from "@/components/amount-visibility";
import { formatMoney, formatSignedMoney, fundNavDisplayDate } from "@/lib/format";
import {
  RETURN_WINDOW_DAYS, summarizeHoldingReturnHistory, type HoldingReturnHistory, type HoldingReturnPoint,
} from "@/lib/holding-return-history";

type ReturnMode = "cumulative" | "daily";
const WIDTH = 960;
const HEIGHT = 218;
const PLOT = { left: 107, right: 928, top: 12, bottom: 183 };

function ReturnChart({ points, mode, compact = false }: { points: HoldingReturnPoint[]; mode: ReturnMode; compact?: boolean }) {
  const width = compact ? 480 : WIDTH;
  const plot = compact ? { ...PLOT, left: 100, right: 460 } : PLOT;
  const axisText = compact ? "text-[16px] sm:text-[11px]" : "text-[11px]";
  const [selectedDate, setSelectedDate] = useState("");
  const match = points.findIndex(({ date }) => date === selectedDate);
  const index = match < 0 ? points.length - 1 : match;
  const selected = points[index];
  const description = useId();
  const values = points.map((point) => point[mode]);
  const known = values.filter((value): value is number => value != null);
  const largest = Math.max(0, ...known);
  const smallest = Math.min(0, ...known);
  const range = largest - smallest || 2;
  const floor = smallest - range * 0.08;
  const ceiling = largest + range * 0.08;
  const x = (i: number) => points.length === 1 ? (plot.left + plot.right) / 2 :
    plot.left + (plot.right - plot.left) * i / (points.length - 1);
  const y = (value: number) => plot.bottom - (plot.bottom - plot.top) * (value - floor) / (ceiling - floor);
  const path = values.map((value, i) => value == null ? "" : `${i === 0 || values[i - 1] == null ? "M" : "L"} ${x(i)} ${y(value)}`).join(" ");
  // Preserve the zero line when an extreme is too close to label separately.
  const ticks = [...new Set([smallest, 0, largest])].filter(value => value === 0 || Math.abs(y(value) - y(0)) >= 18);
  const dates = points.length === 1 ? [0] : [...new Set([0, Math.floor(points.length / 2), points.length - 1])];
  const selectedValue = selected[mode];

  return <div className="space-y-3">
    <div className="relative rounded-xl bg-muted/25 px-2 pt-2 focus-visible:outline-2 focus-visible:outline-ring"
      role="group" aria-label="收益走势图，可用左右方向键浏览" aria-describedby={description} tabIndex={0}
      onKeyDown={(event) => {
        let next = index;
        if (event.key === "ArrowLeft") next = Math.max(0, index - 1);
        else if (event.key === "ArrowRight") next = Math.min(points.length - 1, index + 1);
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = points.length - 1;
        else return;
        event.preventDefault();
        setSelectedDate(points[next].date);
      }}>
      <svg aria-hidden="true" className="block w-full overflow-visible" viewBox={`0 0 ${width} ${HEIGHT}`}>
        {ticks.map((value) => <g key={value}>
          <line x1={plot.left} x2={plot.right} y1={y(value)} y2={y(value)} className="stroke-border" strokeDasharray={value === 0 ? undefined : "4 5"} />
          <text x={plot.left - 10} y={y(value) + 4} textAnchor="end" className={`fill-muted-foreground tabular-nums ${axisText}`}>{formatMoney(value)}</text>
        </g>)}
        {dates.map((i) => <text key={i} x={x(i)} y={HEIGHT - 8} textAnchor={compact && points.length > 1 && i === 0 ? "start" : compact && i === points.length - 1 ? "end" : "middle"} className={`fill-muted-foreground tabular-nums ${axisText}`}>{points[i].date}</text>)}
        <path d={path} className="fill-none stroke-copper" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        <line x1={x(index)} x2={x(index)} y1={plot.top} y2={plot.bottom} className="stroke-muted-foreground/60" strokeDasharray="4 4" />
        {values.map((value, i) => value != null && <circle key={points[i].date} cx={x(i)} cy={y(value)} r={i === index ? 4.5 : 2.4}
          className={i === index ? "fill-copper stroke-card" : "fill-copper"} strokeWidth={i === index ? 1.5 : 0} />)}
        {points.map(({ date }, i) => {
          const start = i > 0 ? (x(i - 1) + x(i)) / 2 : plot.left;
          const end = i < points.length - 1 ? (x(i) + x(i + 1)) / 2 : plot.right;
          return <rect key={date} x={start} y={plot.top} width={end - start} height={plot.bottom - plot.top}
            fill="transparent" onPointerEnter={() => setSelectedDate(date)} />;
        })}
      </svg>
    </div>
    <p id={description} aria-live="polite" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm tabular-nums">
      <time dateTime={selected.date} className="text-muted-foreground">{selected.date}</time>
      <strong className="font-semibold">{selectedValue == null ? "缺少可比较净值" : formatSignedMoney(selectedValue)}</strong>
      {selected.missingFundCount > 0 ? <span className="text-xs text-limit">{selected.missingFundCount} 只基金净值缺口</span> : null}
      {selected.bookedCost > 0 ? <span className="text-xs text-muted-foreground">对应净值日入账成本 {formatMoney(selected.bookedCost)}</span> : null}
    </p>
  </div>;
}

export function HoldingReturnTrend({ history, filtered = false, embedded = false }: { history: HoldingReturnHistory; filtered?: boolean; embedded?: boolean }) {
  const title = useId();
  const visible = useAmountVisibility();
  const [mode, setMode] = useState<ReturnMode>("cumulative");
  const summary = useMemo(() => summarizeHoldingReturnHistory(history.dates, history.series), [history]);
  const points = summary.points.map((point) => ({ ...point, date: fundNavDisplayDate(point.date) }));
  const latest = points.at(-1);
  const hasChart = points.some(({ daily }) => daily != null);
  return <section aria-labelledby={title} className={embedded ? "min-w-0 space-y-4 p-4 sm:p-5" : "min-w-0 space-y-4 rounded-2xl border border-border bg-card px-5 py-5 shadow-[0_5px_18px_rgba(24,46,87,.035)]"}>
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id={title} className="flex items-center gap-2 text-lg font-semibold tracking-tight"><TrendingUp className="size-4 text-copper" aria-hidden />近期收益趋势</h2>
        <p className="mt-1 text-sm text-muted-foreground">近 {RETURN_WINDOW_DAYS} 天 · {filtered ? "当前筛选" : "全部基金"} · 按收益日</p>
      </div>
      {visible && hasChart ? <div className="inline-flex gap-1 rounded-lg border border-border bg-muted/30 p-1" role="group" aria-label="收益曲线类型">
        {(["cumulative", "daily"] as const).map((choice) => <button key={choice} type="button"
          aria-pressed={mode === choice} onClick={() => setMode(choice)}
          className={`rounded-md px-3 py-1.5 text-xs font-medium focus-visible:outline-2 focus-visible:outline-copper ${mode === choice ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>
          {choice === "cumulative" ? "可核算累计收益" : "单日收益"}
        </button>)}
      </div> : null}
    </header>
    {!visible ? <div className="flex min-h-32 items-center justify-center gap-2 rounded-xl border border-dashed border-border text-sm text-muted-foreground">
      <EyeOff className="size-4" aria-hidden />投资金额已隐藏
    </div> : <>
      {hasChart ? <ReturnChart points={points} mode={mode} compact={embedded} /> : <div className="grid min-h-32 place-items-center rounded-xl border border-dashed border-border px-5 text-center text-sm text-muted-foreground">
        {summary.hasDatedHoldings ? "近 30 天暂无可比较的净值，稍后可查看收益趋势。" : "当前范围暂无可计算收益趋势的有日期持仓。"}
      </div>}
      <div className="space-y-1 text-xs leading-relaxed text-muted-foreground">
        {summary.skippedIntervals > 0 || summary.undatedCount > 0 ? <p className="text-limit">
          {summary.skippedIntervals > 0 ? `${summary.skippedIntervals} 个净值日缺少可比较净值，断点及其无法核算的收益未累计。` : ""}
          {summary.undatedCount > 0 ? `${summary.undatedCount} 笔持仓缺少有效日期或份额，未纳入走势。` : ""}
        </p> : null}
        {summary.pendingCount > 0 ? <p>待确认 {summary.pendingCount} 笔 · {formatMoney(summary.pendingCash)} · 单独列示</p> : null}
        <p>{latest ? `截至 ${latest.date}。` : ""}按期初份额与净值变动计算，新增本金和校准差额不计为收益。持仓收益则按最新市值和持仓成本计算。{summary.estimated ? "走势可能包含系统估算的份额。" : ""}</p>
      </div>
    </>}
  </section>;
}
