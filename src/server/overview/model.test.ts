import { describe, expect, it } from "vitest";
import type { DcaPlanView } from "@/lib/dca";
import { summarizeDcaPlans } from "@/lib/dca-dashboard";
import type { PositionDetail } from "@/server/ledger";
import { buildInvestmentOverview } from "./model";

const date = "2026-11-09";
const row = (id: number, fields: Partial<PositionDetail> = {}): PositionDetail => ({
  id, account: "jd", exposure: "nasdaq", symbol: "016452", shares: 100, cost: 100, status: "settled",
  note: null, recordedOn: null, expectedConfirmOn: null, dcaPlanId: null, cashDebited: 100, feeAmount: 0,
  tNav: null, confirmedOn: null, executionOn: null, cutoffPeriod: null, tDate: null, orderOrigin: null,
  closedOn: null, nav: 1.2, navAsOf: "2026-11-06", marketValue: 120, holdingPnl: 20, today: 2, ...fields,
});

const plan = (id: number, fields: Partial<DcaPlanView> = {}): DcaPlanView => ({
  id, exposure: "nasdaq", symbol: "016452", shareClass: "A", name: null, channelKind: "agency",
  account: "jd", amount: 10, investedTotal: 0, fundInvestedTotal: 0, feeKind: null, feeValue: null,
  frequency: "daily", weekday: null, monthDay: null, startDate: date, nextDebitDate: date, dueToday: true,
  status: "active", note: null, frequencyLabel: "每日", channelWarning: null, ...fields,
});

const holdings = (...positions: PositionDetail[]) => ({
  positions, names: {}, managers: {}, shareClasses: {}, qdiiFunds: {}, fundCategories: {}, pendingNames: {}, syncErrors: {},
});

describe("投资总览", () => {
  it("汇总跨平台持仓和定投，单列在途现金并保留缺失估值", () => {
    const positions = holdings(
      row(1),
      row(2, { symbol: "019547", status: "pending", shares: null, marketValue: null, cashDebited: 30 }),
      row(3, { symbol: "019441", account: "alipay", nav: null, navAsOf: null, marketValue: null }),
    );
    const plans = [plan(1), plan(2, { symbol: "019547" }), plan(3, { account: "cmb", amount: 20 })];
    const records = [{ planId: 2, cashDebited: 13, status: "pending", executionOn: date, recordedOn: date }];
    const overview = buildInvestmentOverview(positions, plans, records, {}, date);
    expect(overview.portfolio).toMatchObject({
      marketValue: 120, holdingPnl: 20, gainRate: null, unvaluedCount: 1, pendingCash: 30,
    });
    expect(overview.dca).toMatchObject({
      todayPlanned: 30, todayRecorded: 13, todayPeriods: 2, todayPlatformCount: 2,
      monthProjected: summarizeDcaPlans(plans, records, {}, date).monthProjected,
    });
  });

  it("空账本和只有定投的账本分别识别", () => {
    expect(buildInvestmentOverview(holdings(row(1, { status: "failed" })), [], [], {}, date)).toMatchObject({
      empty: true, portfolio: { marketValue: null, pendingCount: 0 },
    });
    expect(buildInvestmentOverview(holdings(), [plan(1)], [], {}, date)).toMatchObject({
      empty: false, portfolio: { marketValue: null, holdingPnl: null },
      dca: { todayPlanned: 10, todayRecorded: 0, todayPlatformCount: 1 },
    });
  });

  it("今日定投平台数按归一后的基金公司分别统计", () => {
    const direct = { account: "gf_direct", channelKind: "direct" } as const;
    const managers = { "016452": "南方基金", "016453": "南方基金管理股份有限公司", "019547": "广发基金", "019548": "广发基金管理有限公司" };
    const fundCodes = Object.keys(managers);
    const plans = [
      ...fundCodes.map((symbol, index) => plan(index + 1, { ...direct, symbol })),
      plan(5, { account: "gf_direct" }),
    ];
    const { dca } = buildInvestmentOverview(holdings(), plans, [], managers, date);
    expect(dca).toMatchObject({ todayPeriods: 5, todayPlatformCount: 3 });
  });
});

it("按持仓页收益日拆分单日贡献，剔除旧日和无收益的基金，在途按渠道单列", () => {
  const input = holdings(
    row(1, { today: -10.25 }), row(2, { account: "alipay", today: 0.15 }),
    row(3, { symbol: "008986", exposure: "fund", navAsOf: "2026-11-09", today: 3.12 }),
    row(4, { symbol: "019547", navAsOf: "2026-11-05", today: 999 }),
    row(5, { symbol: "019548", today: null }),
    row(6, { status: "pending", cashDebited: 12.34, account: "gf_direct" }),
    row(7, { status: "pending", cashDebited: 56.78, account: "jd" }),
  );
  input.fundCategories = { "008986": "gold" };
  const result = buildInvestmentOverview(input, [], [], {}, date);
  expect(result.portfolio).toMatchObject({ incomeDate: "2026-11-09", today: -6.98, pendingCash: 69.12 });
  expect(result.contributions).toMatchObject([{ category: "nasdaq", amount: -10.1, funds: [{ symbol: "016452" }] }, { category: "gold", amount: 3.12 }]);
  expect(result.settledFunds).toBe(4);
  expect(result.pendingChannels).toEqual([{ channel: "direct", count: 1, amount: 12.34 }, { channel: "agency", count: 1, amount: 56.78 }]);
  expect(buildInvestmentOverview(holdings(), [], [], {}, date).contributions).toEqual([]);
});

it("周五 QDII 收益展示日与计入净值日分列，缺估值只限制持仓收益率", () => {
  const lots = [
    row(1, { symbol: "019547", tNav: 2, executionOn: "2026-09-28", navAsOf: "2026-10-09", today: 10 }),
    row(2, { symbol: "016452", tNav: 2, executionOn: "2026-09-28", cost: 300, marketValue: 360, navAsOf: "2026-10-08", today: 60 }),
  ];
  const full = buildInvestmentOverview(holdings(...lots), [], [], {}, date);
  expect(full.portfolio).toMatchObject({ cost: 400, incomeDate: "2026-10-12", today: 10, incomeFundCount: 1, gainRate: 0.2, navAsOf: "2026-10-08" });
  expect(full.settledFunds).toBe(2);
  expect(full.contributions).toMatchObject([{ amount: 10, funds: [{ symbol: "019547", navDate: "2026-10-09", isQdii: true }] }]);
  const missing = row(3, { symbol: "019441", nav: null, navAsOf: null, today: null, marketValue: null });
  expect(buildInvestmentOverview(holdings(...lots, missing), [], [], {}, date).portfolio).toMatchObject({
    cost: 500, marketValue: 480, holdingPnl: 80, unvaluedCount: 1, estimatedCount: 2, gainRate: null,
  });
});
