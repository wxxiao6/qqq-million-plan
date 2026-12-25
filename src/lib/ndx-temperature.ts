export type Observation = { date: string; value: number };
export type Price = { date: string; close: number; vxn: number | null };
export type HistoryPoint = { date: string; close: number; heat: number | null };
export const heatBands = ["极冷", "偏冷", "适中", "偏热", "极热"];
export function heatLabel(value: number | null) {
  return value == null ? "待核实" : heatBands[Math.min(4, Math.floor(value / 20))];
}
export function heatText(value: number | null) {
  return value == null ? "—" : `${value}°`;
}

// Midrank gives a flat series 50 instead of an artificial extreme.
export function percentile(sample: number[], value: number) {
  let count = 0;
  for (const v of sample) count += v < value ? 1 : v === value ? 0.5 : 0;
  return sample.length ? (100 * count) / sample.length : null;
}

export function maxDrawdown(prices: number[]) {
  let peak = 0,
    deepest = 0;
  for (const close of prices) {
    peak = Math.max(peak, close);
    deepest = Math.min(deepest, (close / peak - 1) * 100);
  }
  return deepest;
}

type Close = Pick<Price, "date" | "close">;

// Prices are validated, in trading-day order and end at the latest available US close.
export function closingPerformance(prices: readonly Close[], priorHigh = 0, priorHighDate: string | null = null) {
  const last = prices.at(-1);
  if (!last) throw new Error("缺少指数收盘数据");
  const year = last.date.slice(0, 4);
  const priorYear = String(Number(year) - 1);
  let yearEnd: Close | null = null;
  let yearHigh = last;
  let high = priorHigh;
  let highDate = priorHighDate;
  const drawdowns: number[] = [];
  for (const row of prices) {
    if (row.date.startsWith(priorYear)) yearEnd = row;
    if (row.date.startsWith(year) && row.close >= yearHigh.close) yearHigh = row;
    if (row.close >= high) {
      high = row.close;
      highDate = row.date;
    }
    drawdowns.push((row.close / high - 1) * 100);
  }
  const compare = ({ date, close }: Close) => ({ date, close, percent: (last.close / close - 1) * 100 });
  return {
    yearToDate: yearEnd ? compare(yearEnd) : null,
    yearHigh: compare(yearHigh),
    historicalHigh: { date: highDate, close: high, percent: drawdowns.at(-1)! },
    drawdowns,
  };
}

const windowSize = 1260;
export function analyzeMarket(prices: Price[], priorHigh: number, priorHighDate?: string) {
  if (prices.length < 200 + windowSize) throw new Error("温度历史样本不足");
  const close = prices.map((row) => row.close);
  const last = prices.length - 1;
  const mean = (n: number) => close.slice(-n).reduce((s, v) => s + v, 0) / n;
  let gains = 0,
    losses = 0,
    rolling = 0;
  const momentum: number[] = [],
    deviations: number[] = [],
    volatility: number[] = [];
  const { yearToDate, yearHigh, historicalHigh, drawdowns } = closingPerformance(prices, priorHigh, priorHighDate);
  // Only use the rolling window ending on that trading day. No future inputs.
  const history: HistoryPoint[] = [];
  const ranks = { bias: null as number | null, rsi: null as number | null, vxn: null as number | null };
  for (let i = 0; i <= last; i++) {
    const row = prices[i];
    rolling += row.close - (close[i - 200] ?? 0);
    const change = row.close - (close[i - 1] ?? row.close);
    const up = Math.max(0, change),
      down = Math.max(0, -change);
    gains = i <= 14 ? gains + up / 14 : (gains * 13 + up) / 14;
    losses = i <= 14 ? losses + down / 14 : (losses * 13 + down) / 14;
    if (i < 199) continue;
    const bias = (row.close / (rolling / 200) - 1) * 100;
    const rsi = gains + losses ? (100 * gains) / (gains + losses) : 50;
    deviations.push(bias);
    momentum.push(rsi);
    volatility.push(row.vxn ?? NaN);
    if (deviations.length <= windowSize) continue;
    const previous = (input: number[]) => input.slice(-windowSize - 1, -1);
    const vxn = previous(volatility).filter(Number.isFinite);
    ranks.bias = percentile(previous(deviations), bias);
    ranks.rsi = percentile(previous(momentum), rsi);
    ranks.vxn = row.vxn != null && vxn.length >= 1200 ? percentile(vxn, row.vxn) : null;
    const heat = ranks.vxn == null ? null : Math.round([ranks.bias!, ranks.rsi!, 100 - ranks.vxn].sort((a, b) => a - b)[1]);
    history.push({ date: row.date, close: row.close, heat });
  }
  const trailingYear = prices[last].date.replace(/^\d{4}/, (y) => String(Number(y) - 1));
  const yearStart = prices.findIndex((row) => row.date >= trailingYear);
  const change = (n: number) => (close[last] / close[last - n] - 1) * 100;
  const ma = [20, 60, 200].map((n) => ({ n, level: mean(n), bias: (close[last] / mean(n) - 1) * 100 }));
  return {
    history,
    last: history.at(-1)!,
    ranks,
    ma,
    yearToDate,
    yearHigh,
    historicalHigh,
    high: historicalHigh.close,
    day: change(1),
    week: change(5),
    month: change(21),
    maxLoss: maxDrawdown(close.slice(yearStart)),
    drawdown: historicalHigh.percent,
    rsi: momentum.at(-1)!,
    vxn: prices[last].vxn,
    sparks: { rsi: momentum.slice(-42), drawdown: drawdowns.slice(-42), vxn: prices.slice(-42).map((p) => p.vxn) },
  };
}
