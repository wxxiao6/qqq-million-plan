import { describe, expect, it } from "vitest";
import type { DcaPlanView } from "./dca";
import { dcaAmountBreakdown, filterDcaBySalesChannel, filterDcaToFund, plannedDcaDates, summarizeDcaAmounts, summarizeDcaSchedule, summarizeDcaProgress, summarizeDcaNextSevenDays, summarizeDcaPlanScale } from "./dca-dashboard";

it("额度雷达基金链接让计划列表和账本统计使用同一基金范围", () => {
  const plans = [{ ...plan(1, "2026-11-04"), symbol: "A" }, { ...plan(2, "2026-11-05"), symbol: "B" }];
  const records = [{ planId: 1, symbol: "A", status: "pending" }, { planId: 2, symbol: "B", status: "settled" }];
  expect(filterDcaToFund(plans, records, "A")).toEqual({ plans: [plans[0]], records: [records[0]] });
});

const plan = (id: number, nextDebitDate: string, status: "active" | "paused" = "active") => ({
  id, nextDebitDate, status, amount: 10, frequency: "daily",
}) as DcaPlanView;

it("本月已确认按申购月份统计，待确认跨月累计，失败撤单不计入", () => {
  const record = (status: string, executionOn: string | null, cashDebited: number, recordedOn = "2026-11-03") => ({ status, executionOn, cashDebited, recordedOn });
  expect(summarizeDcaProgress([
    record("settled", "2026-11-02", 100), record("settled", "2026-10-30", 200),
    record("pending", "2026-10-30", 30), record("pending", "2026-11-03", 40),
    record("settled", null, 50), record("failed", "2026-11-03", 500), record("cancelled", "2026-11-03", 600),
  ], "2026-11-03")).toEqual({ monthlyConfirmed: 150, pendingCount: 2, pendingAmount: 70 });
  expect(summarizeDcaProgress([], "2026-11-03")).toEqual({ monthlyConfirmed: 0, pendingCount: 0, pendingAmount: 0 });
});

it("扣款汇总对待确认和已确认的小额记录使用精确金额累加", () => {
  const records = [
    { status: "pending", executionOn: "2026-11-03", recordedOn: "2026-11-03", cashDebited: 0.1 },
    { status: "pending", executionOn: "2026-11-03", recordedOn: "2026-11-03", cashDebited: 0.2 },
    { status: "settled", executionOn: "2026-11-03", recordedOn: "2026-11-03", cashDebited: 0.1 },
    { status: "failed", executionOn: "2026-11-03", recordedOn: "2026-11-03", cashDebited: 9.99 },
  ];
  expect(summarizeDcaProgress(records, "2026-11-03")).toEqual({ monthlyConfirmed: 0.1, pendingCount: 2, pendingAmount: 0.3 });
});

describe("定投管理今日安排", () => {
  it("大成公司筛选合并两地直销中心的计划、执行记录与金额统计", () => {
    const plans = [
      { ...plan(1, "2026-11-04"), symbol: "000834", channelKind: "direct" as const },
      { ...plan(2, "2026-11-04"), symbol: "008971", channelKind: "direct" as const },
      { ...plan(3, "2026-11-04"), symbol: "016452", channelKind: "direct" as const },
    ];
    const records = [
      { planId: 1, executionOn: "2026-11-02", recordedOn: "2026-11-02", cashDebited: 100, status: "settled" },
      { planId: 2, executionOn: "2026-11-03", recordedOn: "2026-11-03", cashDebited: 200, status: "pending" },
      { planId: 3, executionOn: "2026-11-03", recordedOn: "2026-11-03", cashDebited: 300, status: "pending" },
    ];
    const managers = { "000834": "大成基金上海投资理财中心", "008971": "大成基金深圳投资理财中心", "016452": "南方基金" };
    const selected = filterDcaBySalesChannel(plans, records, managers, "direct", "大成基金");
    expect(selected.plans.map((item) => item.id)).toEqual([1, 2]);
    expect(selected.records.map((item) => item.planId)).toEqual([1, 2]);
    expect(summarizeDcaProgress(selected.records, "2026-11-03")).toEqual({ monthlyConfirmed: 100, pendingCount: 1, pendingAmount: 200 });
  });

  it("已记录执行的计划不再显示为待处理，暂停计划不计入", () => {
    const summary = summarizeDcaSchedule([
      plan(1, "2026-10-09"), plan(2, "2026-10-09"),
      plan(3, "2026-10-10"), plan(4, "2026-10-09", "paused"),
    ], [{ planId: 1, executionOn: "2026-10-09", recordedOn: "2026-10-10" }], "2026-10-09");
    expect(summary.due.map((item) => item.id)).toEqual([2]);
    expect(summary.completed.map((item) => item.id)).toEqual([1]);
    expect(summary.next.map((item) => item.id)).toEqual([3]);
    expect(summary.dueAmount).toBe(10);
  });
  it("扣款后计划日期推进，今天仍显示为已记录", () => {
    const summary = summarizeDcaSchedule([plan(1, "2026-10-10")], [{ planId: 1, executionOn: "2026-10-09", recordedOn: "2026-10-09" }], "2026-10-09");
    expect(summary.completed.map((item) => item.id)).toEqual([1]);
    expect(summary.due).toHaveLength(0);
  });
});

it("过去未记录的计划进入待补录，即使今天有另一笔扣款", () => {
  const summary = summarizeDcaSchedule([plan(1, "2026-10-08"), plan(2, "2026-10-12")],
    [{ planId: 1, executionOn: "2026-10-11", recordedOn: "2026-10-11" }], "2026-10-11");
  expect(summary.overdue.map((item) => item.id)).toEqual([1]);
  expect(summary.pendingAmount).toBe(10);
  expect(summary.due).toHaveLength(0);
});


describe("月度计划日期", () => {
  it("从最早未记录期次推算并跳过之后已记录的日期", () => {
    const weekly = { ...plan(1, "2026-09-28"), frequency: "weekly" as const };
    expect(plannedDcaDates(weekly, "2026-10", ["2026-10-12"])).toEqual(["2026-10-05", "2026-10-19", "2026-10-26"]);
    expect(plannedDcaDates({ ...weekly, status: "paused" }, "2026-10")).toEqual([]);
  });
  it("每日计划仅按既有工作日规则推进并跨年", () => {
    expect(plannedDcaDates(plan(1, "2026-12-31"), "2027-01").slice(0, 3)).toEqual(["2027-01-01", "2027-01-04", "2027-01-05"]);
  });
});




describe("日、月和累计定投金额", () => {
  it("账户筛选同时限定计划、执行记录和统计范围", () => {
    const plans = [
      { ...plan(1, "2026-10-09"), account: "alipay", frequency: "weekly" as const, amount: 100 },
      { ...plan(2, "2026-10-09"), account: "jd", frequency: "weekly" as const, amount: 200 },
      { ...plan(3, "2026-10-09", "paused"), account: "alipay" },
    ];
    const records = [
      { planId: 1, executionOn: "2026-10-02", recordedOn: "2026-10-02", cashDebited: 90, status: "settled" },
      { planId: 2, executionOn: "2026-10-02", recordedOn: "2026-10-02", cashDebited: 180, status: "settled" },
      { planId: 3, executionOn: "2026-10-02", recordedOn: "2026-10-02", cashDebited: 10, status: "failed" },
    ];
    const selected = filterDcaBySalesChannel(plans, records, {}, "agency", "alipay");
    expect(selected.plans.map((item) => item.id)).toEqual([1, 3]);
    expect(selected.records.map((item) => item.planId)).toEqual([1, 3]);
    expect(summarizeDcaAmounts(selected.plans, selected.records, "2026-10-09"))
      .toEqual({ daily: 100, monthly: 490, total: 90 });
    expect(summarizeDcaSchedule(selected.plans, selected.records, "2026-10-09").active).toHaveLength(1);
    expect(filterDcaBySalesChannel(plans, records, {}, "all", "all").records).toHaveLength(3);
  });
  it("本月合并已记账与后续期次，今日不重复计算，失败记录不计入", () => {
    const active = { ...plan(1, "2026-10-16"), frequency: "weekly" as const, amount: 100 };
    const paused = plan(2, "2026-10-16", "paused");
    const records = [
      { planId: 1, executionOn: "2026-10-09", recordedOn: "2026-10-09", cashDebited: 90, status: "pending" },
      { planId: 2, executionOn: "2026-10-09", recordedOn: "2026-10-09", cashDebited: 10, status: "settled" },
      { planId: 1, executionOn: "2026-10-02", recordedOn: "2026-10-02", cashDebited: 100, status: "failed" },
      { planId: 1, executionOn: "2026-09-25", recordedOn: "2026-09-25", cashDebited: 100, status: "settled" },
    ];
    expect(summarizeDcaAmounts([active, paused], records, "2026-10-09")).toEqual({ daily: 100, monthly: 400, total: 200 });
  });
  it("今日计划尚未记账时按计划金额计入日和月，不计入累计", () => {
    expect(summarizeDcaAmounts([{ ...plan(1, "2026-10-09"), frequency: "weekly", amount: 100 }], [], "2026-10-09"))
      .toEqual({ daily: 100, monthly: 400, total: 0 });
  });

  it("金额下钻与统计总额一致，并区分已确认、待确认和未记账期次", () => {
    const plans = [
      { ...plan(1, "2026-10-09"), frequency: "weekly" as const, amount: 100, symbol: "A", channelKind: "agency" as const, account: "alipay" },
      { ...plan(2, "2026-10-09"), frequency: "weekly" as const, amount: 50, symbol: "B", channelKind: "agency" as const, account: "jd" },
    ];
    const records = [
      { planId: 1, symbol: "A", executionOn: "2026-10-09", recordedOn: "2026-10-09", cashDebited: 95, status: "settled" },
      { planId: 2, symbol: "B", executionOn: "2026-10-09", recordedOn: "2026-10-09", cashDebited: 48, status: "pending" },
      { planId: 1, symbol: "A", executionOn: "2026-10-02", recordedOn: "2026-10-02", cashDebited: 90, status: "failed" },
    ];
    const daily = dcaAmountBreakdown(plans, records, "2026-10-09", "today");
    const monthly = dcaAmountBreakdown(plans, records, "2026-10-09", "month");
    expect(daily.amount).toBe(143);
    expect(daily.entries.map((entry) => [entry.source, entry.status, entry.amount])).toEqual([
      ["record", "settled", 95], ["record", "pending", 48],
    ]);
    expect(daily.amount).toBe(summarizeDcaAmounts(plans, records, "2026-10-09").daily);
    expect(monthly.amount).toBe(summarizeDcaAmounts(plans, records, "2026-10-09").monthly);
    expect(monthly.entries.filter((entry) => entry.source === "plan")).toHaveLength(6);
    expect(monthly.entries.some((entry) => entry.amount === 90)).toBe(false);
  });
});

describe("未来七天定投统计", () => {
  it("统计明日起七个自然日内未记账的有效计划，跨月并跳过已记账和暂停计划", () => {
    const plans = [
      { ...plan(1, "2026-11-01"), frequency: "daily" as const, amount: 10 },
      { ...plan(2, "2026-11-01"), frequency: "weekly" as const, amount: 30 },
      { ...plan(3, "2026-11-02", "paused"), amount: 50 },
    ];
    const summary = summarizeDcaNextSevenDays(plans, [
      { planId: 1, executionOn: "2026-11-02", recordedOn: "2026-11-02", status: "settled" },
      { planId: 1, executionOn: "2026-11-03", recordedOn: "2026-11-03", status: "failed" },
    ], "2026-10-31");
    expect(summary).toMatchObject({ first: "2026-11-01", last: "2026-11-07", amount: 80 });
    expect(summary.entries.map(({ plan: entryPlan, date }) => [entryPlan.id, date])).toEqual([
      [1, "2026-11-01"], [2, "2026-11-01"], [1, "2026-11-03"], [1, "2026-11-04"], [1, "2026-11-05"], [1, "2026-11-06"],
    ]);
  });

  it("按当前筛选范围统计计划、基金和购买平台，代销账户及直销公司分别计数", () => {
    const plans = [
      { ...plan(1, "2026-11-01"), symbol: "A", channelKind: "agency" as const, account: "alipay" },
      { ...plan(2, "2026-11-01"), symbol: "B", channelKind: "agency" as const, account: "alipay" },
      { ...plan(3, "2026-11-01"), symbol: "C", channelKind: "agency" as const, account: "jd" },
      { ...plan(4, "2026-11-01"), symbol: "D", channelKind: "direct" as const, account: "gf_direct" },
      { ...plan(5, "2026-11-01"), symbol: "E", channelKind: "direct" as const, account: "gf_direct" },
    ];
    expect(summarizeDcaPlanScale(plans, { D: "大成基金上海投资理财中心", E: "大成基金深圳投资理财中心" }))
      .toEqual({ planCount: 5, fundCount: 5, platformCount: 3 });
  });
});
