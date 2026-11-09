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
  positions, names: {}, managers: {}, qdiiFunds: {}, fundCategories: {}, pendingNames: {}, syncErrors: {},
});

describe("投资总览", () => {
  it("按购买平台合并不同基金，单列在途现金并保留缺失估值", () => {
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
    expect(overview.platforms).toMatchObject([
      { account: "alipay", holdingsHref: "/holdings?account=alipay", dcaHref: null, holdings: { unvaluedCount: 1 } },
      { account: "cmb", holdingsHref: null, dcaHref: "/dca?planChannel=agency&platform=cmb", holdings: { marketValue: null } },
      { account: "jd", holdingsHref: "/holdings?account=jd", dcaHref: "/dca?planChannel=agency&platform=jd",
        planCount: 2, todayPeriods: 1, holdings: { marketValue: 120, pendingCount: 1 } },
    ]);
  });

  it("空账本和只有定投的账本分别识别", () => {
    expect(buildInvestmentOverview(holdings(row(1, { status: "failed" })), [], [], {}, date)).toMatchObject({
      empty: true, platforms: [], portfolio: { marketValue: null, pendingCount: 0 },
    });
    expect(buildInvestmentOverview(holdings(), [plan(1)], [], {}, date)).toMatchObject({
      empty: false, portfolio: { marketValue: null, holdingPnl: null },
      dca: { todayPlanned: 10, todayRecorded: 0 }, platforms: [{ holdingsHref: null, dcaHref: expect.any(String) }],
    });
  });

  it("基金公司直销聚合管理人，历史不匹配计划仍可按原渠道找到", () => {
    const direct = { account: "gf_direct", channelKind: "direct" } as const;
    const plans = [plan(1, direct), plan(2, { ...direct, symbol: "019547" }), plan(3, { account: "gf_direct" })];
    const managers = { "016452": "南方基金", "019547": "广发基金" };
    expect(buildInvestmentOverview(holdings(row(1, { account: "gf_direct" })), plans, [], managers, date).platforms).toMatchObject([
      { account: "gf_direct", planCount: 2, holdingsHref: "/holdings?account=gf_direct", dcaHref: "/dca?planChannel=direct" },
      { label: "平台待核实", planCount: 1, holdingsHref: null, dcaHref: "/dca?planChannel=agency&platform=gf_direct" },
    ]);
  });
});
