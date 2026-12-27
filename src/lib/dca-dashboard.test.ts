import { describe, expect, it } from "vitest";
import type { DcaPlanView } from "./dca";
import { filterDcaBySalesChannel, plannedDcaDates, plannedDcaEntries, summarizeDcaPlans } from "./dca-dashboard";

const plan = (id: number, nextDebitDate: string, status: "active" | "paused" = "active") => ({
  id, nextDebitDate, status, amount: 10, frequency: "daily",
}) as DcaPlanView;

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
    expect(summarizeDcaPlans(selected.plans, selected.records, managers, "2026-11-03"))
      .toMatchObject({ monthSettled: 100, monthPending: 200 });
  });

  it("已记账、暂停和逾期计划不重复列为今日待记账", () => {
    const plans = [plan(1, "2026-10-09"), plan(2, "2026-10-09"), plan(3, "2026-10-12"),
      plan(4, "2026-10-09", "paused"), plan(5, "2026-10-08")];
    const records = [1, 5].map(planId => ({ planId, executionOn: "2026-10-09", recordedOn: "2026-10-10", cashDebited: 10, status: "pending" }));
    const summary = summarizeDcaPlans(plans, records, {}, "2026-10-09");
    expect(summary).toMatchObject({ todayPlanned: 10, todayPeriods: 1, todayRecorded: 20 });
    expect(summary.perPlan.get(5)?.monthPlanned).toBeGreaterThan(0);
  });
});

describe("月度计划日期", () => {
  it("从最早未记录期次推算并跳过之后已记录的日期", () => {
    const weekly = { ...plan(1, "2026-09-28"), frequency: "weekly" as const };
    expect(plannedDcaDates(weekly, "2026-10", ["2026-10-12"])).toEqual(["2026-10-05", "2026-10-19", "2026-10-26"]);
    expect(plannedDcaDates({ ...weekly, status: "paused" }, "2026-10")).toEqual([]);
  });
  it("每日计划仅按既有工作日规则推进并跨年", () => {
    expect(plannedDcaDates(plan(1, "2026-12-31"), "2027-01").slice(0, 3)).toEqual(["2027-01-04", "2027-01-05", "2027-01-06"]);
  });
  it("美股全天休市日不生成定投期次", () => {
    expect(plannedDcaDates(plan(1, "2026-12-25"), "2026-12")).not.toContain("2026-12-25");
  });
});


describe("日、月定投金额", () => {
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
    expect(summarizeDcaPlans(selected.plans, selected.records, {}, "2026-10-09"))
      .toMatchObject({ todayPlanned: 100, monthProjected: 490, monthRecorded: 90, activeCount: 1 });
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
    expect(summarizeDcaPlans([active, paused], records, {}, "2026-10-09")).toMatchObject({ todayRecorded: 100, monthProjected: 400, monthRecorded: 100 });
  });
  it("今日计划尚未记账时按计划金额计入日和月，不计入累计", () => {
    expect(summarizeDcaPlans([{ ...plan(1, "2026-10-09"), frequency: "weekly", amount: 100 }], [], {}, "2026-10-09"))
      .toMatchObject({ todayPlanned: 100, monthProjected: 400, monthRecorded: 0 });
  });
  it("休市日不新增排期，已存在的历史账目照常汇总", () => {
    expect(summarizeDcaPlans([{ ...plan(1, "2026-12-25") }], [{
      planId: 1, executionOn: "2026-12-25", recordedOn: "2026-12-25", cashDebited: 100, status: "pending", autoGenerated: true,
    }], {}, "2026-12-25")).toMatchObject({ todayPlanned: 0, todayRecorded: 100, monthProjected: 140, monthRecorded: 100, monthPending: 100 });
  });
});

describe("定投计划摘要", () => {
  const makePlan = (id: number, account: string, next = "2026-11-30") =>
    ({ ...plan(id, next), symbol: String(id), account, channelKind: "agency" as const });
  it("15 项计划按平台汇总，未来七天从明日算起且跨月", () => {
    const plans = Array.from({ length: 15 }, (_, index) => makePlan(index + 1, index < 5 ? "jd" : "alipay"));
    const summary = summarizeDcaPlans(plans, [], {}, "2026-11-30");
    expect(summary).toMatchObject({
      planCount: 15, fundCount: 15, platformCount: 2, todayPlanned: 150, todayRecorded: 0, todayPeriods: 15,
      monthPlanned: 150, monthRecorded: 0, monthProjected: 150, weekPlanned: 750, weekPeriods: 75,
    });
    expect(summary.platforms.map(({ detail, count, todayPlanned }) => [detail, count, todayPlanned]))
      .toEqual([["jd", 5, 50], ["alipay", 10, 100]]);
    expect(plannedDcaEntries(plans, [], "2026-11").map(({ amount }) => amount)).toEqual(Array(15).fill(10));
  });
  it("独立显示已记录、自动来源、在途与计划，失败期次不计金额或重复安排", () => {
    const plans = [makePlan(1, "jd"), makePlan(2, "alipay"), makePlan(3, "alipay"),
      { ...makePlan(4, "alipay"), status: "paused" as const }];
    const record = (planId: number, status: string, cashDebited: number, autoGenerated = false) =>
      ({ planId, status, cashDebited, autoGenerated, executionOn: "2026-11-30", recordedOn: "2026-11-30" });
    const records = [record(1, "settled", 9), record(2, "settled", 8, true), record(3, "failed", 7), record(4, "pending", 6)];
    expect(summarizeDcaPlans(plans, records, {}, "2026-11-30")).toMatchObject({
      todayPlanned: 0, todayRecorded: 23, monthProjected: 23, monthVerifiedDebit: 15, monthSettled: 17, monthPending: 6,
    });
    expect(plannedDcaEntries(plans, records, "2026-11")).toEqual([]);
  });
  it("80 项计划各自计算周期，状态为结束或暂停时无后续安排", () => {
    const plans = Array.from({ length: 80 }, (_, index) => ({
      ...makePlan(index + 1, index % 2 ? "jd" : "alipay", "2026-11-02"),
      status: index < 2 ? "ended" as const : index < 4 ? "paused" as const : "active" as const,
      frequency: "weekly" as const,
    }));
    const summary = summarizeDcaPlans(plans, [], {}, "2026-11-02");
    expect(summary).toMatchObject({ activeCount: 76, planCount: 80, weekPeriods: 76, todayPeriods: 76, monthPlanned: 3800 });
  });
});
