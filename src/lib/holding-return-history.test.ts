import { describe, expect, it } from "vitest";
import {
  buildHoldingReturnHistory, summarizeHoldingReturnHistory, type HistoryBaseline, type HistoryLot, type HistoryNav,
} from "./holding-return-history";
import { filterHoldingPurchaseScope } from "./holdings-dashboard";
import { effectivePlatformKey } from "./named-platform";

const symbol = "016452";
const date = (day: number) => `2026-11-${String(day).padStart(2, "0")}`;
const lot = (overrides: Partial<HistoryLot> = {}): HistoryLot => ({
  symbol, account: "jd", exposure: "nasdaq", status: "settled", shares: 100, cost: 1000, cashDebited: 1000,
  tDate: date(2), coveredOn: date(4), estimated: 0, ...overrides,
});
const balance = (id: number, day: number, shares: number): HistoryBaseline => ({ id, account: "jd", symbol, exposure: "nasdaq", asOf: date(day), shares });
const quotes = (values: Array<[number, number]>, fund = symbol): HistoryNav[] =>
  values.map(([day, nav]) => ({ symbol: fund, date: date(day), nav }));

function summarize(lots: HistoryLot[], baselines: HistoryBaseline[], navs: HistoryNav[], today = date(9), account?: string) {
  const { dates, series } = buildHoldingReturnHistory(lots, baselines, navs, today);
  return summarizeHoldingReturnHistory(dates, account ? series.filter((item) => effectivePlatformKey(item.account, item.platformKey) === account) : series);
}

describe("valuation returns on actual NAV dates", () => {
  it("aligns units and costs at T and keeps principal and pending cash out of gains", () => {
    const trend = summarize([
      lot(), lot({ shares: 10, cost: 108, tDate: date(3), coveredOn: date(5) }),
      lot({ status: "pending", shares: null, cashDebited: 99 }),
    ], [], quotes([[2, 10], [3, 11], [4, 12], [5, 12]]));
    expect(trend.pendingCash).toBe(99);
    expect(trend.points).toEqual([
      { date: date(2), daily: 0, cumulative: 0, missingFundCount: 0, bookedCost: 1000 },
      { date: date(3), daily: 100, cumulative: 100, missingFundCount: 0, bookedCost: 108 },
      { date: date(4), daily: 110, cumulative: 210, missingFundCount: 0, bookedCost: 0 },
      { date: date(5), daily: 0, cumulative: 210, missingFundCount: 0, bookedCost: 0 },
    ]);
  });

  it("applies the latest same-day calibration after that day's gain and preserves later platform confirmation", () => {
    const trend = summarize([
      lot({ tDate: date(2), coveredOn: date(2), estimated: 1 }),
      lot({ tDate: date(3), coveredOn: date(3), shares: 20, cost: 220 }),
      lot({ tDate: date(3), coveredOn: date(5), shares: 10, cost: 110 }),
    ], [balance(1, 4, 120), balance(2, 4, 125)], quotes([[2, 10], [3, 11], [4, 12], [5, 13], [6, 14]]));
    expect(trend.estimated).toBe(true);
    expect(trend.points.map(({ daily, bookedCost }) => [daily, bookedCost])).toEqual([
      [0, 1000], [100, 220], [120, 0], [125, 110], [135, 0],
    ]);
  });

  it("breaks both curves across missing valuations and skips the incomparable interval after a gap", () => {
    const trend = summarize([lot({ tDate: date(2), coveredOn: date(2) })], [],
      quotes([[2, 10], [3, 11], [5, 17], [6, 18], [9, 20]]));
    expect(trend.skippedIntervals).toBe(2);
    expect(trend.points.map(({ date, daily, cumulative }) => [date, daily, cumulative])).toEqual([
      [date(2), 0, 0], [date(3), 100, 100], [date(4), null, null], [date(5), null, null],
      [date(6), 100, 200], [date(9), 200, 400],
    ]);
  });

  it("uses complete selected scope and isolates same-code platform contributions", () => {
    const alt = "007721";
    const lots = [lot(), lot({ account: "other", platformKey: "named:fixture", shares: 50 }),
      lot({ symbol: alt, tDate: date(2), coveredOn: date(2) }), lot({ tDate: null, coveredOn: null })];
    const navs = [...quotes([[2, 10], [3, 11], [4, 12]]), ...quotes([[2, 10], [4, 12]], alt)];
    const combined = summarize(lots, [], navs);
    const named = summarize(lots, [], navs, date(9), "named:fixture");
    expect(combined.undatedCount).toBe(1);
    expect(combined.points[1]).toMatchObject({ date: date(3), daily: null, missingFundCount: 1 });
    expect(named.undatedCount).toBe(0);
    expect(named.points[1]).toMatchObject({ date: date(3), daily: 50, missingFundCount: 0 });
  });

  it("uses the same normalized direct-company filter as the holdings list", () => {
    const alt = "007721";
    const history = buildHoldingReturnHistory([
      lot({ account: "gf_direct", shares: 50 }),
      lot({ account: "gf_direct", symbol: alt, shares: 30 }),
      lot({ account: "jd" }),
    ], [], [...quotes([[2, 10], [3, 11]]), ...quotes([[2, 10], [3, 11]], alt)], date(9));
    const selected = filterHoldingPurchaseScope(history.series, {
      [symbol]: "南方基金管理股份有限公司", [alt]: "天弘基金",
    }, "direct:南方基金");
    expect(selected.map(({ account, symbol }) => [account, symbol])).toEqual([["gf_direct", "016452"]]);
    expect(summarizeHoldingReturnHistory(history.dates, selected).points.at(-1)?.daily).toBe(50);
  });

  it("keeps a weekend calibration as next session's opening balance and disregards unrelated weekend NAV", () => {
    const alt = "007721";
    const trend = summarize([lot({ tDate: date(6), coveredOn: date(6) }), lot({ account: "alipay", symbol: alt, tDate: date(6), coveredOn: date(6) })],
      [balance(1, 7, 120)], [...quotes([[6, 10], [9, 12]]), ...quotes([[7, 10]], alt)], date(9), "jd");
    expect(trend.points.map(({ date, daily }) => [date, daily])).toEqual([[date(6), 0], [date(9), 240]]);
  });
});
