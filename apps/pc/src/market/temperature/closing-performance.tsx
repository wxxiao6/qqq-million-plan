import { pct } from "@/components/market/temperature-panels";
import { formatIndex } from "@/lib/nasdaq-composite";
import type { Temperature } from "@/server/market/temperature";
import styles from "./closing-performance.module.css";

type ClosingData = Pick<Temperature, "last" | "yearToDate" | "yearHigh" | "historicalHigh" | "historyStart">;

export function ClosingPerformance({ data }: { data: ClosingData }) {
  const metrics = [
    { label: "今年以来涨跌幅", base: data.yearToDate, high: false },
    { label: "距今年高点回撤", base: data.yearHigh, high: true },
    { label: "距历史高点回撤", base: data.historicalHigh, high: true, start: data.historyStart },
  ];
  return (
    <section className={`workspace-panel ${styles.panel}`} aria-label="纳指 100 年内表现与当前回撤">
      {metrics.map(({ label, high, base, start }) => {
        const delta = base ? data.last.close - base.close : 0;
        const percent = base && Math.abs(base.percent) >= 0.005 ? base.percent : 0;
        const movement = high ? "回落" : delta > 0 ? "上涨" : "下跌";
        return (
          <div key={label} className={styles.metric}>
            <h3>
              {label}
              {start && <span>自 {start} 起</span>}
            </h3>
            <div className={styles.value}>
              <strong className={percent > 0 ? "text-gain" : percent < 0 ? "text-loss" : undefined}>
                {base ? pct(percent) : "—"}
              </strong>
              {base && <span>{delta === 0
                ? high ? "收于高点" : "与上年末持平"
                : `${movement} ${formatIndex(Math.abs(delta))} 点`}</span>}
            </div>
            <p>
              {base ? (
                <>
                  {high ? "最高收盘" : "上年末收盘"} {formatIndex(base.close)}
                  {base.date && <> · <time dateTime={base.date}>{base.date}</time></>}
                </>
              ) : "缺少上年末收盘数据"}
            </p>
          </div>
        );
      })}
    </section>
  );
}
