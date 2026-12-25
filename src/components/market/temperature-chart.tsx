"use client";

import { useMemo, useState } from "react";
import { heatLabel, heatText, type HistoryPoint } from "@/lib/ndx-temperature";
import { formatIndex } from "@/lib/nasdaq-composite";

const left = 46,
  bottom = 236,
  top = 14;
function startOfPeriod(end: string, years: number) {
  const date = new Date(end);
  date.setUTCFullYear(date.getUTCFullYear() - years);
  return date.toISOString().slice(0, 10);
}

function chart(points: HistoryPoint[], right: number) {
  const values = points.map((p) => p.close);
  const lo = Math.min(...values),
    hi = Math.max(...values);
  const unit = Math.max(1, Math.ceil((hi - lo) / 5 / 500)) * 500;
  const min = Math.floor(lo / unit) * unit;
  const max = Math.max(min + unit, Math.ceil(hi / unit) * unit);
  const ticks = Array.from({ length: (max - min) / unit + 1 }, (_, i) => min + i * unit);
  const x = (i: number) => left + ((right - left) * i) / Math.max(1, points.length - 1);
  const temp = (v: number) => bottom - ((bottom - top) * v) / 100;
  const price = (v: number) => temp((100 * (v - min)) / (max - min));
  const path = (key: "close" | "heat") =>
    points
      .map((p, i) => {
        const value = p[key];
        if (value == null) return "";
        return `${points[i - 1]?.[key] == null ? "M" : "L"}${x(i).toFixed(2)},${(key === "close" ? price : temp)(
          value
        ).toFixed(2)}`;
      })
      .join("");
  return { x, price, temp, ticks, lines: [path("close"), path("heat")] };
}

export function TemperatureChart({ history, compact = false }: { history: HistoryPoint[]; compact?: boolean }) {
  const width = compact ? 380 : 1084;
  const right = width - (compact ? 64 : 84);
  const divisions = compact ? 2 : 6;
  const [years, setYears] = useState(1);
  const [cursor, setCursor] = useState<number | null>(null);
  const points = useMemo(() => {
    const start = startOfPeriod(history.at(-1)!.date, years);
    return history.filter((p) => p.date >= start);
  }, [history, years]);
  const { x, price, temp, ticks, lines } = useMemo(() => chart(points, right), [points, right]);
  const last = points.length - 1,
    i = Math.min(last, cursor ?? last),
    point = points[i];
  function selectPoint(event: React.PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - box.left) * width) / box.width;
    setCursor(Math.max(0, Math.min(last, Math.round(((x - left) / (right - left)) * last))));
  }
  return (
    <section className="workspace-panel temp-chart" aria-labelledby="temp-history">
      <header>
        <div className="flex items-center gap-5">
          <h2 id="temp-history">历史温度与指数</h2>
          <span className="temp-legend">市场温度（左轴）</span>
          <span className="temp-legend ndx">纳指 100（右轴）</span>
        </div>
        <div role="group" aria-label="温度历史区间" className="choice-strip">
          {[1, 3, 5, 10].map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={years === n}
              onClick={() => {
                setYears(n);
                setCursor(null);
              }}
            >
              近 {n} 年
            </button>
          ))}
        </div>
      </header>
      <div
        role="group"
        aria-label="历史温度走势图，使用左右方向键按交易日查看"
        tabIndex={0}
        className="outline-offset-4 focus-visible:outline-2 focus-visible:outline-ring"
        onKeyDown={(e) => {
          const key: Record<string, number> = {
            Home: 0,
            End: last,
            ArrowLeft: Math.max(0, i - 1),
            ArrowRight: Math.min(last, i + 1),
          };
          if (Object.hasOwn(key, e.key)) {
            e.preventDefault();
            setCursor(key[e.key]);
          }
        }}
      >
        <div className="temp-readout" aria-live="polite">
          <time>{point.date}</time>
          <strong>
            {heatText(point.heat)} {heatLabel(point.heat)}
          </strong>
          <b>{formatIndex(point.close)} 点</b>
          <span>共 {points.length.toLocaleString("zh-CN")} 个交易日</span>
        </div>
        <svg
          viewBox={`0 0 ${width} 270`}
          preserveAspectRatio="none"
          className="temp-plot"
          aria-hidden="true"
          onPointerLeave={event => { if (event.pointerType !== "touch") setCursor(null); }}
          onPointerDown={selectPoint}
          onPointerMove={selectPoint}
        >
          <rect x={left} y={top} width={right - left} height={temp(80) - top} fill="#fff6ef" />
          <rect x={left} y={temp(20)} width={right - left} height={bottom - temp(20)} fill="#eff8fb" />
          {[0, 20, 40, 60, 80, 100].map((t) => (
            <g key={t}>
              <text x={left - 12} y={temp(t) + 4} textAnchor="end">
                {t}°
              </text>
              <path d={`M${left} ${temp(t)}H${right}`} stroke="#dae4e8" strokeDasharray="3 4" />
            </g>
          ))}
          {ticks.map((t) => (
            <text key={t} x={right + 12} y={price(t) + 4}>
              {t.toLocaleString("zh-CN")}
            </text>
          ))}
          {Array.from({ length: divisions + 1 }, (_, n) => {
            const index = Math.round((n * last) / divisions);
            return (
              <text key={n} x={x(index)} y={260} textAnchor="middle">
                {points[index].date.slice(0, 7)}
              </text>
            );
          })}
          <path
            d={lines[1]}
            stroke="#e59547"
            strokeWidth={years === 1 ? 1.7 : 1.05}
            fill="none"
            strokeLinejoin="round"
            opacity={years === 1 ? 0.9 : 0.68}
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={lines[0]}
            stroke="#007f70"
            strokeWidth={2.1}
            fill="none"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          <path d={`M${x(i)} ${top}V${bottom}`} stroke="#6f9095" strokeDasharray="4 4" />
          <circle cx={x(i)} cy={price(point.close)} r={5} fill="#007f70" stroke="white" strokeWidth="2" />
          {point.heat != null && (
            <circle cx={x(i)} cy={temp(point.heat)} r={5} fill="#e59547" stroke="white" strokeWidth="2" />
          )}
        </svg>
      </div>
    </section>
  );
}
