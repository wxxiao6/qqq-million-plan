export type IndexBar = { date: string; open: number; high: number; low: number; close: number };
export const compositeSources = {
  nasdaq: { name: "Nasdaq", url: "https://www.nasdaq.com/market-activity/index/comp/historical" },
  tencent: { name: "腾讯行情", url: "https://gu.qq.com/us.IXIC/zs" },
};
export type CompositeHistory = { bars: IndexBar[]; historical: boolean; source: keyof typeof compositeSources };

const points = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const change = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" });

export function formatIndex(value: number) { return points.format(value); }

export function closingQuote(bars: IndexBar[]) {
  const latest = bars[bars.length - 1];
  const previous = bars[bars.length - 2];
  const delta = latest.close - previous.close;
  return { latest, delta, points: change.format(delta), percent: `${change.format(delta / previous.close * 100)}%` };
}
