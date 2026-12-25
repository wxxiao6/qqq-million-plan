import { baseline, ending, entry, formatNumber, percentOf, races, summerPath, variants, withdrawalSample } from "./evidence";
import styles from "./research.module.css";

function points(values: number[], low: number, high: number) {
  return values.map((value, i) =>
    `${(i / (values.length - 1) * 600).toFixed(1)},${(180 * (high - value) / (high - low)).toFixed(1)}`
  ).join(" ");
}

export function BalancePlot({ variant }: { variant: (typeof variants)[number] }) {
  const line = points(baseline.annual, 0, 8000);
  return (
    <figure className={styles.balance}>
      <figcaption>
        <span>持续定投 <b>{formatNumber(ending(baseline))} 万</b></span>
        <span>策略 {variant.id} <b>{formatNumber(ending(variant))} 万</b></span>
      </figcaption>
      <div className={styles.axes}>
        {[8000, 6000, 4000, 2000, 0].map(tick => <span key={tick}>{tick.toLocaleString("zh-CN")}</span>)}
        <svg viewBox="0 0 600 180" preserveAspectRatio="none" role="img"
          aria-label={`1996 至 2026 年各年末资产，持续定投和策略 ${variant.id} 的比较，单位为万。2026 年截至 12 月 18 日。`}>
          <polygon points={`0,180 ${line} 600,180`} fill="currentColor" opacity=".08" />
          <polyline points={line} />
          <polyline className={styles.altLine} points={points(variant.annual, 0, 8000)} />
        </svg>
      </div>
      <div className={styles.dates} aria-hidden>{[1996, 2006, 2016, 2026].map(year => <span key={year}>{year}</span>)}</div>
    </figure>
  );
}

function SplitBar({ left, right }: { left: [string, number]; right: [string, number] }) {
  const total = left[1] + right[1];
  const leftShare = percentOf(left[1], total);
  return <div>
    <div className={styles.labels}>
      <span>{left[0]} <b>{leftShare}</b></span>
      <span>{right[0]} <b>{percentOf(right[1], total)}</b></span>
    </div>
    <div className={styles.split} aria-hidden><i style={{ width: leftShare }} /></div>
    <div className={styles.counts}><span>{left[1]} 次</span><span>{right[1]} 次</span></div>
  </div>;
}

export function WithdrawalSplit() {
  return <div className={styles.races}>
    <SplitBar left={["提前卖更省", withdrawalSample.advanceFewer]} right={["按月卖更省", withdrawalSample.monthlyFewer]} />
  </div>;
}

export function Thresholds({ compact = false }: { compact?: boolean }) {
  return (
    <div className={styles.races}>
      {(compact ? races.slice(-1) : races).map(({ drop, upFirst, downFirst }) =>
        <SplitBar key={drop} left={["先涨 10%", upFirst]} right={[`先跌 ${drop}%`, downFirst]} />
      )}
    </div>
  );
}

export function EntryComparison({ group = entry.month }: { group?: typeof entry.month }) {
  return (
    <div className={styles.bars}>
      {group.plans.map(({ months, wins }) => {
        const rate = percentOf(wins, group.count);
        return <div key={months}>
          <span>分 {months} 个月</span>
          <div aria-hidden><i style={{ width: rate }} /></div>
          <b>{rate}</b>
          <span className={styles.breakdown}>{wins} / {group.count}</span>
        </div>;
      })}
    </div>
  );
}

export function SummerPlot() {
  const start = summerPath[0];
  return (
    <figure className={styles.path}>
      <figcaption>2020 年 6 月 10 日至 8 月 5 日，虚线标出起点 10,094.26 点</figcaption>
      <div className={styles.axes}>
        {[11500, 11000, 10500, 10000, 9500].map(value => <span key={value}>{value.toLocaleString("zh-CN")}</span>)}
        <svg viewBox="0 0 600 180" preserveAspectRatio="none" role="img"
          aria-label="6 月 10 日收于 10,094.26 点，次日回落到 9,588.48 点，8 月 5 日收于 11,125.44 点，首次比起点高出 10%。">
          <path d={`M0 ${180 * (11500 - start) / 2000}H600`} strokeDasharray="5 5" stroke="currentColor" opacity=".65" />
          <polyline points={points(summerPath, 9500, 11500)} />
        </svg>
      </div>
      <div className={styles.dates} aria-hidden><span>6 月 10 日</span><span>7 月 9 日</span><span>8 月 5 日</span></div>
    </figure>
  );
}
