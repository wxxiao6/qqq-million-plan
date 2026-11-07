import { describe, expect, it } from "vitest";
import type { DcaPlanView } from "./dca";
import { parseDcaMonthlyBudget, summarizeDcaBudget } from "./dca-budget";

const plan = (id: number, nextDebitDate: string, status: "active" | "paused" = "active", amount = 100) => ({
  id, symbol: `00000${id}`, nextDebitDate, status, amount, frequency: "weekly", monthDay: null,
}) as DcaPlanView;

describe("定投月预算", () => {
  it("分开核算本月已确认、待确认和今日起的未记账计划", () => {
    const result = summarizeDcaBudget(1000, [
      { ...plan(1, "2026-11-09", "active", 100), frequency: "weekly" },
      { ...plan(2, "2026-11-03", "active", 50), frequency: "weekly" },
      plan(3, "2026-11-10", "paused", 500),
    ], [
      { planId: 1, executionOn: "2026-11-02", recordedOn: "2026-11-02", cashDebited: 90, status: "settled" },
      { planId: 2, executionOn: "2026-11-03", recordedOn: "2026-11-03", cashDebited: 40, status: "pending" },
      { planId: 1, executionOn: "2026-10-26", recordedOn: "2026-10-26", cashDebited: 100, status: "pending" },
      { planId: 1, executionOn: "2026-11-04", recordedOn: "2026-11-04", cashDebited: 300, status: "failed" },
    ], "2026-11-03");
    expect(result).toMatchObject({ month: "2026-11", budget: 1000, confirmed: 90, pending: 40, planned: 550, occupied: 680, remaining: 320, overBy: 0, usagePercent: 68 });
  });

  it("未设置预算不展示使用率，超额显示负剩余和超出金额", () => {
    const noBudget = summarizeDcaBudget(null, [], [], "2026-11-03");
    expect(noBudget).toMatchObject({ budget: null, occupied: 0, remaining: null, usagePercent: null });
    const over = summarizeDcaBudget(100, [], [
      { planId: 1, executionOn: "2026-11-01", recordedOn: null, cashDebited: 120, status: "settled" },
    ], "2026-11-03");
    expect(over).toMatchObject({ occupied: 120, remaining: -20, overBy: 20, usagePercent: 120 });
  });

  it("预算金额只接受有限且在支持范围内的正数", () => {
    expect(parseDcaMonthlyBudget(1000.129)).toBe(1000.13);
    for (const value of [0, -1, Number.NaN, Infinity, 1_000_000_001, "1000"]) expect(parseDcaMonthlyBudget(value)).toBeNull();
  });
});
