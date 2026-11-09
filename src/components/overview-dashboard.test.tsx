import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OverviewDashboard } from "./overview-dashboard";
import type { ProductOverview } from "@/lib/product-overview";

const data = {
  holdings: { fundCount: 1, settledCount: 1, pendingCount: 0, cost: 100, marketValue: 160, holdingPnl: 60, today: 2, incomeDate: "2026-11-06", incomeFundCount: 1, datedIncomeFundCount: 1, pendingCash: 0, unvaluedCount: 0 },
  marketValue: 160, schedule: { daily: 20, monthly: 100, total: 80 }, nextSevenDays: 40,
  planCount: 1, activeCount: 1, fundCount: 1, platformCount: 1, flaggedCount: 0,
} as ProductOverview;

describe("总览隐私", () => {
  it("server-rendered totals stay masked until the browser preference loads", () => {
    const html = renderToStaticMarkup(<OverviewDashboard data={data} today="2026-11-06" plans={[]} managers={{}}/>);
    expect(html).toContain("金额已隐藏");
    expect(html).not.toContain("160.00");
    expect(html).not.toContain("100.00");
  });

  it("新用户没有账本记录时说明空值不代表平台余额，并提供开始录入入口", () => {
    const empty = {
      ...data,
      holdings: { ...data.holdings, fundCount: 0, settledCount: 0, pendingCount: 0, cost: 0, marketValue: 0, holdingPnl: 0 },
      marketValue: 0,
      schedule: { daily: 0, monthly: 0, total: 0 },
      nextSevenDays: 0,
      planCount: 0,
      activeCount: 0,
      fundCount: 0,
      platformCount: 0,
    } as ProductOverview;
    const html = renderToStaticMarkup(<OverviewDashboard data={empty} today="2026-11-06" plans={[]} managers={{}}/>);
    expect(html).toContain("还没有录入持仓或定投");
    expect(html).toContain("不代表支付宝、京东或其他购买平台的真实余额");
    expect(html).toContain("录入当前持仓");
    expect(html).toContain("建立定投计划");
    expect(html).toContain("尚未录入");
    expect(html).not.toContain(">¥0.00<");
  });

  it("只有持仓数据未录入时仍显示有效的定投安排", () => {
    const plansOnly = { ...data, holdings: { ...data.holdings, fundCount: 0, settledCount: 0, pendingCount: 0 } } as ProductOverview;
    const html = renderToStaticMarkup(<OverviewDashboard data={plansOnly} today="2026-11-06" plans={[]} managers={{}}/>);
    expect(html).not.toContain("还没有录入持仓或定投");
    expect(html.match(/金额已隐藏/g)).toHaveLength(3);
    expect(html).toContain("尚未录入持仓；定投记录仍可单独查看");
  });

  it("只有待确认申购时区分持仓市值和在途扣款", () => {
    const pendingOnly = {
      ...data,
      holdings: { ...data.holdings, fundCount: 1, settledCount: 0, pendingCount: 1, cost: 0, marketValue: null, holdingPnl: null, pendingCash: 40 },
      marketValue: null,
      planCount: 0,
      activeCount: 0,
    } as ProductOverview;
    const html = renderToStaticMarkup(<OverviewDashboard data={pendingOnly} today="2026-11-06" plans={[]} managers={{}}/>);
    expect(html).toContain("待确认资金");
    expect(html).toContain("不计入持仓市值");
    expect(html).not.toContain("¥40.00");
  });

  it("净值覆盖不全时将市值和收益都标为部分估值", () => {
    const partial = { ...data, holdings: { ...data.holdings, unvaluedCount: 2 } } as ProductOverview;
    const html = renderToStaticMarkup(<OverviewDashboard data={partial} today="2026-11-06" plans={[]} managers={{}}/>);
    expect(html).toContain("已估值持仓市值");
    expect(html).toContain("已估值部分收益");
    expect(html).toContain("2 笔缺少有效净值，未计入市值和收益");
  });
});
