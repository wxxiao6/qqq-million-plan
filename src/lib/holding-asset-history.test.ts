import { describe, expect, it } from "vitest";
import { buildHoldingReturnHistory, type HistoryBaseline, type HistoryLot, type HistoryNav } from "./holding-return-history";
import { summarizeHoldingAssets } from "./holding-asset-history";

const date = (day: number) => `2026-11-${String(day).padStart(2, "0")}`;
const identity = { symbol: "016452", account: "jd", exposure: "nasdaq" } as const;
const lot = (fields: Partial<HistoryLot> = {}): HistoryLot => ({
  ...identity, status: "settled", shares: 10, cost: 99, cashDebited: 100, executionOn: date(2),
  tDate: date(3), coveredOn: date(5), estimated: 0, ...fields,
});
const balance = (id: number, day: number, shares: number): HistoryBaseline => ({ ...identity, id, asOf: date(day), shares });
const nav = (day: number, value: number): HistoryNav => ({ symbol: identity.symbol, date: date(day), nav: value });
const series = (lots: HistoryLot[], balances: HistoryBaseline[] = [], navs: HistoryNav[] = [], day = 9) =>
  buildHoldingReturnHistory(lots, balances, navs, date(day), true).series;

describe("daily holding assets", () => {
  it("uses gross cash from debit until confirmation, then carries NAV over a weekend without changing the return calendar", () => {
    const rows = series([lot(), lot({ status: "pending", executionOn: date(7), shares: null, coveredOn: null, cashDebited: 7.25 })],
      [], [nav(3, 10), nav(5, 11), nav(6, 12), nav(10, 20)]);
    const { points } = summarizeHoldingAssets(rows, 30);
    expect(points.map(p => p.total)).toEqual([100, 100, 100, 110, 120, 127.25, 127.25, 127.25]);
    expect(points[3]).toEqual({ date: date(5), marketValue: 110, pendingCash: 0, total: 110 });
    expect(summarizeHoldingAssets(rows, 7).points).toEqual(points.slice(1));
  });

  it("uses the latest revision, preserves subsequent confirmations, and does not add estimated units covered by a balance", () => {
    const rows = series([lot(), lot({ estimated: 1, coveredOn: date(3), confirmedOn: date(6) })],
      [balance(1, 4, 20), balance(2, 4, 25), balance(3, 8, 0)], [nav(3, 11)]);
    expect(summarizeHoldingAssets(rows, 30).points.map(p => p.total)).toEqual([200, 200, 375, 385, 385, 385, 0, 0]);
    const estimated = series([lot({ estimated: 1, coveredOn: date(3), confirmedOn: date(6) })], [], [nav(3, 11)]);
    expect(summarizeHoldingAssets(estimated, 30).points.map(p => p.total)).toEqual([100, 100, 100, 100, 110, 110, 110, 110]);
  });

  it("tracks pending-only, failed and cancelled orders without fabricating a debit for historical units", () => {
    const rows = series([lot({ status: "failed", closedOn: date(4) }), lot({ status: "cancelled", closedOn: date(5) }),
      lot({ executionOn: null, tDate: null, coveredOn: date(6) }),
      lot({ status: "pending", executionOn: null, recordedOn: date(7), cashDebited: 30 }),
      lot({ status: "pending", executionOn: date(12) }), lot({ status: "pending", executionOn: null })], [], [nav(5, 13)]);
    const summary = summarizeHoldingAssets(rows, 30);
    expect(summary.undatedCount).toBe(1);
    expect(summary.points.map(p => p.total)).toEqual([200, 200, 100, 0, 130, 160, 160, 160]);
  });

  it("requires a quote at or after T, hides partial totals, and rounds each platform separately", () => {
    const rows = series([lot({ shares: 1 }), lot({ account: "other", platformKey: "named:one", shares: 1 }),
      lot({ symbol: "016453" })], [], [nav(2, 9), nav(6, 1.005)]);
    const combined = summarizeHoldingAssets(rows, 30).points;
    expect(combined.at(-1)?.total).toBeNull();
    const selected = summarizeHoldingAssets(rows.filter(row => row.symbol === identity.symbol), 30).points;
    expect(selected[3].total).toBeNull();
    expect(selected.at(-1)?.total).toBe(2.02);
    expect(summarizeHoldingAssets(rows.filter(row => row.platformKey), 7).points.at(-1)?.total).toBe(1.01);
    expect(summarizeHoldingAssets([], 30).points).toEqual([]);
  });
});
