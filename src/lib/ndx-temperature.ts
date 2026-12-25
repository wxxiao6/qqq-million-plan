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

const windowSize = 1260;
export function analyzeMarket(prices: Price[], priorHigh: number) {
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
  let high = priorHigh;
  const drawdowns: number[] = [];
  // Only use the rolling window ending on that trading day. No future inputs.
  const history: HistoryPoint[] = [];
  const ranks = { bias: null as number | null, rsi: null as number | null, vxn: null as number | null };
  for (let i = 0; i <= last; i++) {
    const row = prices[i];
    high = Math.max(high, row.close);
    drawdowns.push((row.close / high - 1) * 100);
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
    high,
    day: change(1),
    week: change(5),
    month: change(21),
    maxLoss: maxDrawdown(close.slice(yearStart)),
    drawdown: drawdowns[last],
    rsi: momentum.at(-1)!,
    vxn: prices[last].vxn,
    sparks: { rsi: momentum.slice(-42), drawdown: drawdowns.slice(-42), vxn: prices.slice(-42).map((p) => p.vxn) },
  };
}
