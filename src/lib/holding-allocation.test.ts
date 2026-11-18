import { describe, expect, it } from "vitest";
import type { PositionDetail } from "@/server/ledger";
import { groupNasdaqHoldings } from "./holdings-dashboard";
import { holdingAllocation } from "./holding-allocation";

function position(id: number, symbol: string, amount: number | null, extra: Partial<PositionDetail> = {}): PositionDetail {
  return { id, symbol, account: "alipay", exposure: "nasdaq", status: "settled", shares: 10, cost: 100,
    note: null, recordedOn: null, expectedConfirmOn: null, dcaPlanId: null, cashDebited: 100, feeAmount: 0,
    tNav: null, confirmedOn: null, executionOn: null, cutoffPeriod: null, tDate: null, orderOrigin: null,
    closedOn: null, nav: 10, navAsOf: "2026-11-17", marketValue: amount, holdingPnl: null, today: null, ...extra };
}

describe("持仓市值占比", () => {
  it("合并同一基金的跨平台市值，排除在途、失败和缺少估值的记录", () => {
    const groups = groupNasdaqHoldings([
      position(1, "016452", 120), position(2, "016452", 30, { account: "jd" }), position(3, "019441", 50),
      position(4, "016452", 999, { status: "pending", cashDebited: 200 }),
      position(5, "019441", null), position(6, "019441", 999, { status: "failed" }),
    ], { "016452": "南方纳指", "019441": "万家纳指" });
    expect(holdingAllocation(groups, "fund", {})).toMatchObject({ total: 200, unvaluedCount: 1,
      pendingCash: 200, pendingCount: 1, entries: [
        { key: "016452", amount: 150, share: 0.75 }, { key: "019441", amount: 50, share: 0.25 },
      ] });
  });

  it("平台按具体基金公司和自定义平台归集，各视角总市值保持一致", () => {
    const groups = groupNasdaqHoldings([
      position(1, "016452", 0.1, { account: "gf_direct" }),
      position(2, "016453", 0.2, { account: "gf_direct" }),
      position(3, "008986", 0.3, { account: "other", platformKey: "named:11111111-1111-4111-8111-111111111111" }),
    ], { "008986": "广发上海金ETF联接A" });
    const managers = { "016452": "南方基金管理股份有限公司", "016453": "南方基金" };
    const platforms = holdingAllocation(groups, "platform", managers, { "named:11111111-1111-4111-8111-111111111111": "我的银行" });
    expect(platforms.entries.find((entry) => entry.key === "direct:南方基金")).toMatchObject({ amount: 0.3, share: 0.5 });
    expect(platforms.entries.find((entry) => entry.label === "我的银行")).toMatchObject({ amount: 0.3, share: 0.5 });
    for (const view of ["fund", "platform", "category"] as const) {
      const allocation = holdingAllocation(groups, view, managers);
      expect(allocation.total).toBe(0.6);
      expect(allocation.entries.reduce((sum, entry) => sum + entry.share, 0)).toBeCloseTo(1);
    }
    expect(holdingAllocation(groups, "category", managers).entries).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: "gold", amount: 0.3 }), expect.objectContaining({ key: "nasdaq", amount: 0.3 }),
    ]));
  });

  it("合并小项时保留完整市值和100%分母，仍提供所有原始明细", () => {
    const groups = groupNasdaqHoldings(Array.from({ length: 9 }, (_, i) => position(i + 1, String(100000 + i), i + 1)), {});
    const allocation = holdingAllocation(groups, "fund", {});
    expect(allocation.total).toBe(45);
    expect(allocation.entries).toHaveLength(9);
    expect(allocation.slices).toHaveLength(6);
    expect(allocation.remaining).toHaveLength(4);
    expect(allocation.slices.at(-1)).toMatchObject({ key: "__remaining__", amount: 10 });
    expect(allocation.slices.reduce((sum, slice) => sum + slice.amount, 0)).toBe(45);
    expect(allocation.slices.reduce((sum, slice) => sum + slice.share, 0)).toBeCloseTo(1);
  });

  it("空仓、零市值和无效估值不会生成NaN比例或虚假持仓切片", () => {
    const groups = groupNasdaqHoldings([position(1, "016452", 0), position(2, "019441", NaN), position(3, "008986", -10)], {});
    expect(holdingAllocation(groups, "fund", {})).toMatchObject({ total: 0, entries: [], slices: [], unvaluedCount: 2 });
    expect(holdingAllocation([], "fund", {})).toMatchObject({ total: 0, entries: [], pendingCount: 0 });
  });
});
