import { describe, expect, it } from "vitest";
import { quotaRule, type QuotaSummaryRow } from "./nasdaq-quota-summary";
import { calculateTrial, parseTrialCents, trialDayIssue, trialRule } from "./quota-trial";

const day = "2026-12-30";
const fund: QuotaSummaryRow = {
  code: "016452", shareClass: "A", currency: "CNY",
  agencyStatus: "verified", agencyTradeStatus: "limited", agencyDailyLimit: 100,
  agencyQuoteSourceUrl: "https://example.test/rule", agencyLimitScope: null,
  agencyQuoteObservedAt: day + "T01:00:00Z", agencyQuoteEffectiveOn: "2026-12-01",
  directStatus: "verified", directTradeStatus: "limited", directDailyLimit: 60,
  directQuoteSourceUrl: "https://example.test/rule", directLimitScope: null,
  directQuoteObservedAt: day + "T01:00:00Z", directQuoteEffectiveOn: day,
};

describe("访客单只基金试算", () => {
  it.each(["", " ", "-1", "+1", "1e2", "1.001", "1.", "1,000", "NaN", "12345678901234"])(
    "不把无效输入 %j 当成金额", value => expect(parseTrialCents(value)).toBeNull(),
  );

  it("按十进制分相加，只有超限且未占满时给出重算金额", () => {
    expect(parseTrialCents(" 0 ")).toBe(0);
    expect(parseTrialCents("0.29")).toBe(29);
    expect(parseTrialCents("40.01")).toBe(4001);
    expect(parseTrialCents("01.2")).toBe(120);
    expect(calculateTrial(10000, 6000, 6000)).toEqual({ total: 12000, over: 2000, remaining: 0, adjustment: 4000 });
    expect(calculateTrial(10000, 6000, 4000)).toEqual({ total: 10000, over: 0, remaining: 0, adjustment: null });
    expect(calculateTrial(10000, 6000, 4001)).toMatchObject({ over: 1, adjustment: 4000 });
    expect(calculateTrial(10000, 0, 9999)).toMatchObject({ remaining: 1, adjustment: null });
    expect(calculateTrial(10000, 10000, 1)).toMatchObject({ over: 1, adjustment: null });
    expect(calculateTrial(10000, 10001, 1)).toMatchObject({ over: 2, adjustment: null });
  });

  it("以北京时间为准，截止后、跨日、休市和日期不明都不套用今日额度", () => {
    const before = new Date(day + "T06:59:59.999Z");
    expect(trialDayIssue(day, false, before)).toBeNull();
    expect(trialDayIssue(day, false, new Date(day + "T07:00:00Z"))).toMatchObject({ title: "已过当日受理时间" });
    expect(trialDayIssue(day, true, before)).toMatchObject({ title: "当日休市" });
    expect(trialDayIssue("2027-01-02", false, new Date("2027-01-02T01:00:00Z"))).toMatchObject({ title: "当日休市" });
    expect(trialDayIssue(day, false, new Date(day + "T16:00:00Z"))).toMatchObject({ title: "适用日待确认" });
    expect(trialDayIssue("", false, before)).toMatchObject({ title: "适用日待确认" });
  });

  it("只显示选中渠道的上限，明确的共用范围只列出已核实的配对", () => {
    const agency = quotaRule(fund, "agency", day);
    const direct = quotaRule(fund, "direct", day);
    expect(trialRule(agency, day, true, "agency")).toMatchObject({ kind: "reference", limitCents: 10000 });
    expect(trialRule(direct, day, true, "direct")).toMatchObject({ kind: "reference", limitCents: 6000 });
    const first = { code: "016452", shareClass: "A", channel: "agency" as const, limit: 100 };
    const second = { code: "016453", shareClass: "C", channel: "direct" as const, limit: 100 };
    expect(trialRule(agency, day, true, "agency", [first, second])).toEqual({
      kind: "reference", limitCents: 10000, scope: "共用额度 · 016452 A 代销、016453 C 直销",
    });
    expect(trialRule(agency, day, true, "agency", [first, { ...second, limit: 70 }]))
      .toMatchObject({ kind: "unavailable", title: "共用额度待核实" });
  });

  it.each<[Partial<QuotaSummaryRow>, string]>([
    [{ agencyTradeStatus: "paused" }, "暂停申购"],
    [{ agencyStatus: "unverified" }, "销售渠道待核实"],
    [{ agencyQuoteSourceUrl: null }, "额度待核实"],
    [{ agencyQuoteObservedAt: "2026-12-29T07:00:00Z" }, "额度已过期"],
    [{ agencyQuoteEffectiveOn: "2026-12-31" }, "额度待核实"],
    [{ agencyTradeStatus: "open", agencyDailyLimit: null }, "上限未披露"],
    [{ agencyDailyLimit: null }, "额度待核实"],
    [{ agencyDailyLimit: 0 }, "当日限额为零"],
    [{ agencyDailyLimit: 12.345 }, "额度待核实"],
  ])("不使用无效上限 %j", (patch, title) => {
    const row = { ...fund, ...patch };
    const result = trialRule(quotaRule(row, "agency", day), day, row.agencyStatus === "verified", "agency");
    expect(result).toMatchObject({ kind: "unavailable", title });
    expect(result).not.toHaveProperty("limitCents");
  });
});
