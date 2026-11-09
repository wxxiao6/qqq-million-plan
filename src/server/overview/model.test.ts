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

  it("基金公司直销按两家管理人的合计分别导航，缺失管理人仍可查询", () => {
    const direct = { account: "gf_direct", channelKind: "direct" } as const;
    const managers = { "016452": "南方基金", "016453": "南方基金管理股份有限公司", "019547": "广发基金", "019548": "广发基金管理有限公司" };
    const fundCodes = Object.keys(managers);
    const plans = [
      ...fundCodes.map((symbol, index) => plan(index + 1, { ...direct, symbol })),
      plan(5, { account: "gf_direct" }),
    ];
    const positions = holdings(...[...fundCodes, "999993"].map((symbol, index) =>
      row(index + 1, { account: "gf_direct", symbol })));
    const { platforms } = buildInvestmentOverview(positions, plans, [], managers, date);
    const byAccount = Object.fromEntries(platforms.map((item) => [item.account, item]));
    for (const company of ["南方基金", "广发基金"]) {
      const key = `direct:${company}`;
      const account = new URLSearchParams({ account: key });
      expect(byAccount[key]).toMatchObject({
        label: company, planCount: 2, holdings: { marketValue: 240, fundCount: 2 },
        holdingsHref: `/holdings?${account}`, recordsHref: `/records?${account}`,
        dcaHref: `/dca?${new URLSearchParams({ planChannel: "direct", platform: key })}`,
      });
    }
    expect(byAccount["direct:__unknown__"]).toMatchObject({ label: "未识别基金公司", holdings: { marketValue: 120, fundCount: 1 } });
    expect(byAccount["agency:gf_direct"]).toMatchObject({ label: "平台待核实", planCount: 1, holdingsHref: null, dcaHref: "/dca?planChannel=agency&platform=gf_direct" });
  });
});
