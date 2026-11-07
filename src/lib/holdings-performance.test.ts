import { describe, expect, it } from "vitest";
import type { Position } from "@/server/ledger";
import { buildHoldingsPerformance } from "./holdings-performance";

function lot(override: Partial<Position> = {}): Position {
  return { id: 1, account: "alipay", exposure: "nasdaq", symbol: "016452", shares: 100, cost: 1000,
    status: "settled", note: null, recordedOn: "2026-01-01", expectedConfirmOn: null, dcaPlanId: null,
    cashDebited: 1000, feeAmount: 0, tNav: null, confirmedOn: "2026-01-02", executionOn: "2026-01-01",
    cutoffPeriod: "before_15", tDate: "2026-01-01", orderOrigin: "manual", closedOn: null, ...override };
}

describe("持仓收益历史", () => {
  it("在新申购日同时加入新增份额和成本，投入本金不会形成收益跳升", () => {
    const positions = [
      lot(),
      lot({ id: 2, shares: 100, cost: 1100, executionOn: "2026-01-03", tDate: "2026-01-03", recordedOn: "2026-01-03", orderOrigin: "dca" }),
      lot({ id: 3, status: "pending", shares: null, cost: 500, tDate: null }),
      lot({ id: 4, symbol: "008986", shares: 50, cost: 500, executionOn: "2026-01-05", tDate: "2026-01-05", recordedOn: "2026-01-05" }),
    ];
    const history = [
      ...["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04", "2026-01-05"].map((asOf, index) => ({ symbol: "016452", asOf, nav: 10 + index })),
      { symbol: "008986", asOf: "2026-01-05", nav: 10 },
    ];
    const result = buildHoldingsPerformance(positions, history, "2026-01-05", 180);
    expect(result.points.map((point) => [point.date, point.pnl])).toEqual([
      ["2026-01-01", 0], ["2026-01-02", 100], ["2026-01-03", 300], ["2026-01-04", 500], ["2026-01-05", 700],
    ]);
    expect(result.excludedPositionCount).toBe(0);
  });

  it("缺少净值或估值过旧时形成断点，不把缺失估成零；T日前不提前计入", () => {
    const positions = [
      lot({ symbol: "A", shares: 10, cost: 100, tDate: "2026-02-01" }),
      lot({ id: 2, symbol: "B", shares: 10, cost: 100, tDate: "2026-02-12" }),
    ];
    const result = buildHoldingsPerformance(positions, [
      { symbol: "A", asOf: "2026-02-01", nav: 10 },
      { symbol: "A", asOf: "2026-02-13", nav: 12 },
      { symbol: "B", asOf: "2026-02-13", nav: 9 },
    ], "2026-02-13", 180);
    expect(result.points).toEqual([
      { date: "2026-02-01", pnl: 0, marketValue: 100, cost: 100, activeFundCount: 1, valuedFundCount: 1 },
      { date: "2026-02-12", pnl: null, marketValue: null, cost: null, activeFundCount: 2, valuedFundCount: 0 },
      { date: "2026-02-13", pnl: 10, marketValue: 210, cost: 200, activeFundCount: 2, valuedFundCount: 2 },
    ]);
  });

  it("新申购日缺少净值时使用交易净值；没有交易净值则留空，不用前一日净值伪造收益", () => {
    const positions = [
      lot({ symbol: "A", shares: 100, cost: 1000, tDate: "2026-04-01" }),
      lot({ id: 2, symbol: "B", shares: 100, cost: 1000, executionOn: "2026-04-04", tDate: "2026-04-04", recordedOn: "2026-04-04", tNav: 10 }),
    ];
    const history = [
      { symbol: "A", asOf: "2026-04-01", nav: 10 }, { symbol: "A", asOf: "2026-04-03", nav: 12 },
      { symbol: "B", asOf: "2026-04-01", nav: 11 },
    ];
    const result = buildHoldingsPerformance(positions, history, "2026-04-04", 180);
    expect(result.points.at(-1)).toEqual({ date: "2026-04-04", pnl: 200, marketValue: 2200, cost: 2000, activeFundCount: 2, valuedFundCount: 2 });
    expect(result.latestDataDate).toBe("2026-04-03");
    const exactDayButDifferentNet = [...history, { symbol: "B", asOf: "2026-04-04", nav: 13 }];
    const transactionNavWins = buildHoldingsPerformance(positions, exactDayButDifferentNet, "2026-04-04", 180);
    expect(transactionNavWins.points.at(-1)?.pnl).toBe(200);
    const withoutTradeNav = buildHoldingsPerformance(positions.map((position) => position.symbol === "B" ? { ...position, tNav: null } : position), history, "2026-04-04", 180);
    expect(withoutTradeNav.points.at(-1)).toMatchObject({ date: "2026-04-04", pnl: null, activeFundCount: 2, valuedFundCount: 1 });
  });

  it("超过净值有效期时不输出部分组合合计", () => {
    const positions = [lot({ symbol: "A" }), lot({ id: 2, symbol: "B", tDate: "2026-03-15", recordedOn: "2026-03-15" })];
    const result = buildHoldingsPerformance(positions, [
      { symbol: "A", asOf: "2026-03-01", nav: 10 },
      { symbol: "B", asOf: "2026-03-15", nav: 10 },
    ], "2026-03-15", 180);
    expect(result.points.at(-1)).toMatchObject({ date: "2026-03-15", pnl: null, activeFundCount: 2, valuedFundCount: 1 });
    expect(result.latestCompletePoint).toMatchObject({ date: "2026-03-01", pnl: 0 });
    expect(result.gapCount).toBe(2);
  });
});
