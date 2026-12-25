"use client";

import { useId, useMemo, useState } from "react";
import { EyeOff } from "lucide-react";
import { useAmountVisibility } from "@/components/amount-visibility";
import { formatSignedMoney, shiftISO } from "@/lib/format";
import { RETURN_WINDOW_DAYS, summarizeHoldingReturnHistory, type HoldingReturnHistory, type HoldingReturnPoint } from "@/lib/holding-return-history";

type Mode = "cumulative" | "daily";
const modes = { cumulative: "累计收益", daily: "单日收益" } as const;

function Plot({ points, mode, compact }: { points: HoldingReturnPoint[]; mode: Mode; compact: boolean }) {
  const id = useId();
  const [cursor, setCursor] = useState<number | null>(null);
  const index = Math.min(cursor ?? points.length - 1, points.length - 1);
  const selected = points[index];
  const values = points.map(point => point[mode]);
  const known = values.filter((n): n is number => n != null);
  const top = Math.max(0, ...known), bottom = Math.min(0, ...known);
  const span = top - bottom || 2;
  const step = Math.max(0.01, 10 ** Math.floor(Math.log10(span / 4)));
  const interval = Math.ceil(span / (step * 4)) * step;
  const min = top === bottom ? -interval * 2 : Math.floor(bottom / interval) * interval;
  const max = top === bottom ? interval * 2 : Math.ceil(top / interval) * interval;
  const ticks = Array.from({ length: Math.round((max - min) / interval) + 1 }, (_, i) => min + i * interval);
  const width = compact ? 396 : 760;
  const barWidth = compact ? 7 : 16;
  const x = (i: number) => points.length === 1 ? (compact ? 224 : 402) : 78 + i * (width - 104) / (points.length - 1);
  const y = (n: number) => 201 - (n - min) * 184 / (max - min);
  const segments: number[][] = [];
  values.forEach((value, i) => {
    if (value == null) return;
    if (values[i - 1] == null) segments.push([]);
    segments.at(-1)!.push(i);
  });
  const dates = [...new Set([0, .25, .5, .75, 1].map(f => Math.round(f * (points.length - 1))))];
  return <div className="outline-offset-4 focus-visible:outline-2 focus-visible:outline-ring" tabIndex={0} role="group"
    aria-label="收益走势图，可用左右方向键浏览" aria-describedby={id}
    onKeyDown={event => {
      const keys: Record<string, number> = { ArrowLeft: Math.max(index - 1, 0), ArrowRight: Math.min(index + 1, points.length - 1), Home: 0, End: points.length - 1 };
      if (!Object.hasOwn(keys, event.key)) return;
      event.preventDefault(); setCursor(keys[event.key]);
    }}>
    <svg className="block h-[clamp(180px,26vh,284px)] w-full" viewBox={`0 0 ${width} 234`} preserveAspectRatio="none" aria-hidden onPointerLeave={() => setCursor(null)}>
      <defs><linearGradient id={`${id}-fill`} x1="0" x2="0" y1="0" y2="1"><stop stopColor="var(--primary)" stopOpacity=".17" /><stop offset="1" stopColor="var(--primary)" stopOpacity=".015" /></linearGradient></defs>
      {ticks.map((n, i) => <g key={i}>
        <line x1="68" x2={width - 14} y1={y(n)} y2={y(n)} className="stroke-border" strokeDasharray={n ? "3 4" : undefined} />
        <text x="58" textAnchor="end" y={y(n) + 4} className="fill-muted-foreground text-xs tabular-nums">{Number(n.toFixed(2)).toLocaleString("zh-CN", { notation: Math.abs(n) >= 1e5 ? "compact" : "standard" })}</text>
      </g>)}
      {dates.map(i => <text key={i} x={x(i)} textAnchor="middle" y="226" className="fill-muted-foreground text-xs tabular-nums">{points[i].date.slice(5).replace("-", "/")}</text>)}
      {mode === "cumulative" ? segments.map(indices => {
        const path = indices.map((i, j) => `${j ? "L" : "M"}${x(i)} ${y(values[i]!)}`).join(" ");
        const first = indices[0], last = indices.at(-1)!;
        return <g key={first}>
          <path d={`${path} L${x(last)} ${y(0)} L${x(first)} ${y(0)} Z`} fill={`url(#${id}-fill)`} />
          <path d={path} fill="none" className="stroke-primary" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          {first === last && <circle cx={x(first)} cy={y(values[first]!)} r="3" className="fill-primary" />}
        </g>;
      }) : values.map((value, i) => value != null && <rect key={i} x={x(i) - barWidth / 2} y={y(Math.max(0, value))} width={barWidth} height={Math.max(1, Math.abs(y(value) - y(0)))} rx="2" className={value > 0 ? "fill-gain" : value < 0 ? "fill-loss" : "fill-muted-foreground"} />)}
      <line x1={x(index)} x2={x(index)} y1="12" y2="201" className="stroke-primary/45" strokeDasharray="3 4" />
      {selected[mode] != null && <circle cx={x(index)} cy={y(selected[mode])} r="5" className="fill-primary stroke-card" strokeWidth="2" />}
      {points.map((point, i) => {
        const from = i ? (x(i - 1) + x(i)) / 2 : 65;
        const to = i === points.length - 1 ? width - 12 : (x(i) + x(i + 1)) / 2;
        return <rect key={point.date} x={from} y={0} width={to - from} height="213" fill="transparent" onPointerEnter={() => setCursor(i)} />;
      })}
    </svg>
    <p id={id} aria-live="polite" className="mt-2 flex flex-wrap items-baseline gap-x-3 text-sm tabular-nums">
      <time dateTime={selected.date} className="text-muted-foreground">{selected.date}</time>
      <span>{modes[mode]} <strong>{selected[mode] == null ? "缺少可比较净值" : formatSignedMoney(selected[mode])}</strong></span>
      {selected.missingFundCount > 0 && <span className="text-xs text-limit">{selected.missingFundCount} 只基金净值缺口</span>}
    </p>
  </div>;
}

export function OverviewTrend({ history, compact = false }: { history: HoldingReturnHistory | null; compact?: boolean }) {
  const visible = useAmountVisibility();
  const [mode, setMode] = useState<Mode>("cumulative");
  const [days, setDays] = useState<number>(RETURN_WINDOW_DAYS);
  const summary = useMemo(() => {
    if (!history) return null;
    const last = history.dates.at(-1);
    const start = last && days < RETURN_WINDOW_DAYS ? history.dates.findIndex(date => date >= shiftISO(last, 1-days)) : 0;
    return summarizeHoldingReturnHistory(history.dates.slice(start), history.series.map(row => ({ ...row, days: row.days.slice(start) })));
  }, [history, days]);
  const points = summary?.points ?? [];
  const hasData = points.some(point => point.daily != null);
  return <section aria-label="近期收益趋势" className="overview-trend workspace-panel">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">收益趋势</h2>
      <div className="choice-strip" role="group" aria-label="收益曲线类型">{(["cumulative", "daily"] as const).map(choice => <button key={choice} type="button" aria-pressed={mode === choice}
        onClick={() => setMode(choice)} className="border-b-2 border-transparent py-1.5 text-sm font-medium text-muted-foreground aria-pressed:border-primary aria-pressed:text-primary">{modes[choice]}</button>)}</div>
      <div className="choice-strip" role="group" aria-label="收益区间">{[7, RETURN_WINDOW_DAYS].map(value =>
        <button key={value} type="button" aria-pressed={days === value} onClick={() => setDays(value)}>近 {value} 天</button>)}</div>
    </header>
    {!visible || !hasData ? <div className="flex min-h-44 items-center justify-center gap-2 text-sm text-muted-foreground">
      {!visible ? <><EyeOff className="size-4" aria-hidden />投资金额已隐藏</> : !summary ? "收益历史加载失败，请稍后刷新。" : summary.hasDatedHoldings ? "近期暂无可比较的净值。" : "暂无可计算收益趋势的有日期持仓。"}
    </div> : <Plot key={`${mode}-${days}`} points={points} mode={mode} compact={compact} />}
    {visible && summary && <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
      按实际净值日展示。按期初份额和净值变动计算，新增本金与校准差额不计入收益。{summary.estimated && "含系统估算份额。"}
      {summary.skippedIntervals > 0 && <span className="text-limit">{summary.skippedIntervals} 个净值日无法比较，已断开且未累计。</span>}
      {summary.undatedCount > 0 && <span className="text-limit">{summary.undatedCount} 笔缺少日期或份额，未纳入走势。</span>}
    </p>}
  </section>;
}
