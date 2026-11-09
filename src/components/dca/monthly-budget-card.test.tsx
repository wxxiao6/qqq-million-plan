import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MonthlyBudgetCard } from "./monthly-budget-card";
import { summarizeDcaBudget } from "@/lib/dca-budget";

vi.mock("@/server/dca/actions", () => ({ saveDcaMonthlyBudget: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

describe("月预算卡片", () => {
  it("未设置时不展示百分比，说明预算由用户设定", () => {
    const summary = summarizeDcaBudget(null, [], [], "2026-11-08");
    const html = renderToStaticMarkup(<MonthlyBudgetCard summary={summary} />);
    expect(html).toContain("设置每月投入上限");
    expect(html).toContain("未设置时不计算使用率");
    expect(html).toContain("预算按日历月统计");
    expect(html).not.toContain("NaN%");
  });

  it("显示跨账户预算拆分与超额提醒，不暗示控制外部计划", () => {
    const summary = summarizeDcaBudget(100, [], [
      { planId: 1, executionOn: "2026-11-01", recordedOn: null, cashDebited: 120, status: "settled" },
    ], "2026-11-08");
    const html = renderToStaticMarkup(<MonthlyBudgetCard summary={summary} />);
    expect(html).toContain("全部账户定投预算");
    expect(html).toContain("已确认扣款");
    expect(html).toContain("待确认扣款");
    expect(html).toContain("未来计划");
    expect(html).toContain("今日及之后当前计划的估算金额");
    expect(html).toContain("计划估算不代表实际扣款，也不需要逐日手动确认");
    expect(html).toContain("批量核对平台流水");
    expect(html).toContain("预计超出");
    expect(html).toContain("超过预算只提示，不限制计划");
  });
});
