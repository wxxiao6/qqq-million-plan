"use client";

import { useEffect, useRef, useState } from "react";
import { formatIndex, type IndexBar } from "@/lib/nasdaq-composite";

function axisStep(range: number) {
  const rough = range / 7;
  const power = 10 ** Math.floor(Math.log10(rough));
  return ([1, 2, 2.5, 5, 10].find((step) => step * power >= rough) ?? 10) * power;
}

export function IndexCandles({ bars: history }: { bars: IndexBar[] }) {
  const [period, setPeriod] = useState(0);
  const [line, setLine] = useState(true);
  const bars = period ? history.slice(-period) : history;
  const move = (bars.at(-1)!.close / bars[0].close - 1) * 100;
  const container = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 1280, height: 455 });
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  useEffect(() => {
    const node = container.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) setSize({ width, height });
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const { width, height } = size;
  const latest = bars[bars.length - 1];
  const selected = bars.findIndex((bar) => bar.date === selectedDate);
  const current = selected < 0 ? latest : bars[selected];
  const low = Math.min(...bars.map((v) => v.low));
  const high = Math.max(...bars.map((v) => v.high));
  const range = Math.max(high - low, high * .002);
  const floor = low - range * .08;
  const ceiling = high + range * .08;
  const bottom = height - 36;
  const right = width - 90;
  const spacing = (right - 24) / (bars.length + 1);
  const candleWidth = Math.max(1, Math.min(15, spacing * .58));
  const x = (idx: number) => 12 + (idx + .5) * spacing;
  const y = (value: number) => 8 + (ceiling - value) / (ceiling - floor) * (bottom - 8);
  const step = axisStep(ceiling - floor);
  const levels: number[] = [];
  for (let level = Math.ceil(floor / step) * step; level <= ceiling; level += step) levels.push(level);
  const labelCount = Math.min(bars.length, Math.max(2, Math.min(8, Math.floor(right / 135))));
  const dates = Array.from({ length: labelCount }, (_, index) => Math.round(index * (bars.length - 1) / (labelCount - 1)));
  const latestY = y(latest.close);
  const quoteColor = latest.close >= bars[bars.length - 2].close ? "var(--gain)" : "var(--loss)";

  function selectBar(event: React.PointerEvent<SVGSVGElement>) {
    const svg = event.currentTarget.getBoundingClientRect();
    const px = (event.clientX - svg.left) * width / svg.width;
    const py = (event.clientY - svg.top) * height / svg.height;
    if (px > right || py > bottom) { setSelectedDate(null); return; }
    const index = Math.max(0, Math.min(bars.length - 1, Math.floor((px - 12) / spacing)));
    setSelectedDate(bars[index].date);
  }

  return <div className="space-y-3 tabular-nums">
    <div className="market-tools flex flex-wrap items-center justify-between gap-3">
      <div className="choice-strip" role="group" aria-label="行情图类型">{[true,false].map(value => <button type="button" key={String(value)} aria-pressed={line === value} onClick={() => setLine(value)}>{value ? "收盘走势" : "日 K 线"}</button>)}</div>
      <span className="text-xs text-muted-foreground">{bars[0].date} 至 {latest.date} · 首尾收盘涨跌 <strong className={move > 0 ? "text-gain" : move < 0 ? "text-loss" : ""}>{move > 0 ? "+" : ""}{move.toFixed(2)}%</strong></span>
      <div className="choice-strip" role="group" aria-label="行情区间">{[5,20,0].map(value => <button type="button" key={value} aria-pressed={period === value} disabled={value > history.length} onClick={() => {setSelectedDate(null);setPeriod(value)}}>{value ? `近 ${value} 日` : "近三个月"}</button>)}</div>
    </div>
    <div id="market-ohlc" aria-live="polite" className="flex flex-wrap items-baseline gap-x-6 gap-y-1 rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
      <time dateTime={current.date}>{current.date}</time>
      {([["开", current.open], ["高", current.high], ["低", current.low], ["收", current.close]] as const).map(([label, value]) =>
        <span key={label}>{label} <b className="ml-1 font-medium text-foreground">{formatIndex(value)}</b></span>)}
      <span className="ml-auto text-xs">指数点</span>
    </div>
    <div className="h-[clamp(20rem,calc(100dvh-27rem),48rem)] cursor-crosshair rounded-lg focus-visible:outline-2 focus-visible:outline-ring"
      ref={container} tabIndex={0} role="group" aria-label={`${line ? "收盘走势" : "日 K 线"}，左右方向键浏览交易日`}
      aria-describedby="market-ohlc" onBlur={() => setSelectedDate(null)}
      onPointerLeave={event => { if (event.pointerType !== "touch") setSelectedDate(null); }}
      onKeyDown={(event) => {
        const index = selected < 0 ? bars.length - 1 : selected;
        const keys: Record<string, number> = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: bars.length - 1 };
        if (!Object.hasOwn(keys, event.key)) return;
        event.preventDefault();
        setSelectedDate(bars[Math.max(0, Math.min(bars.length - 1, keys[event.key]))].date);
      }}>
      <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true" preserveAspectRatio="none" className="block size-full fill-muted-foreground font-mono text-xs"
        onPointerDown={selectBar} onPointerMove={selectBar}>
        {levels.map((level) => <g key={level}>
          <line x1="0" x2={right} y1={y(level)} y2={y(level)} className="stroke-border" />
          {Math.abs(y(level) - latestY) > 19 && <text x={right + 13} y={y(level) + 4}>{level.toLocaleString("en-US")}</text>}
        </g>)}
        {dates.map((i, j) => <g key={i}>
          <line x1={x(i)} x2={x(i)} y1="2" y2={bottom} className="stroke-border" />
          <text x={x(i)} y={height - 10} textAnchor={j === 0 ? "start" : "middle"}>{bars[i].date.slice(5).replace("-", "/")}</text>
        </g>)}
        <path d={`M${right} 2V${bottom}H0`} fill="none" className="stroke-border" />
        {line ? <g>
          <defs><linearGradient id="index-shade" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#988aea" stopOpacity=".36" /><stop offset="1" stopColor="#988aea" stopOpacity="0" />
          </linearGradient></defs>
          <polygon fill="url(#index-shade)" points={`${x(0)},${bottom} ${bars.map((bar, i) => `${x(i)},${y(bar.close)}`).join(" ")} ${x(bars.length - 1)},${bottom}`} />
          <polyline points={bars.map((bar, i) => `${x(i)},${y(bar.close)}`).join(" ")} fill="none" stroke="#8881f6" strokeWidth="2.5" strokeLinejoin="round" />
          <circle cx={x(selected < 0 ? bars.length - 1 : selected)} cy={y(current.close)} r={5} fill="#8881f6" stroke="white" strokeWidth={2} />
        </g> : bars.map((bar, i) => {
          const color = bar.close >= bar.open ? "var(--gain)" : "var(--loss)";
          return <g key={bar.date} data-candle-date={bar.date}>
            <line x1={x(i)} x2={x(i)} y1={y(bar.high)} y2={y(bar.low)} stroke={color} strokeWidth={1.35} />
            <rect x={x(i) - candleWidth / 2} width={candleWidth} y={Math.min(y(bar.open), y(bar.close))}
              height={Math.max(1.35, Math.abs(y(bar.close) - y(bar.open)))} fill={color} />
          </g>;
        })}
        {selected >= 0 && <line x1={x(selected)} x2={x(selected)} y1="2" y2={bottom} className="stroke-muted-foreground/60" strokeDasharray="3 4" />}
        <line x1="0" x2={right} y1={latestY} y2={latestY} stroke={quoteColor} opacity=".72" strokeDasharray="3 5" />
        <rect x={right} y={latestY - 12} width="87" height="24" rx="4" className="fill-card" stroke={quoteColor} />
        <text x={right + 43.5} y={latestY + 4.5} textAnchor="middle" className="fill-foreground font-semibold">{formatIndex(latest.close)}</text>
      </svg>
    </div>
  </div>;
}
