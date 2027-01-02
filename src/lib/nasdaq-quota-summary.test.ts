import { describe, expect, it } from "vitest";
import { currentQuotaRows, estimatePurchasableQuota, quotaRule, sharedQuotaPools, sumVerifiedQuota, type QuotaSummaryRow } from "./nasdaq-quota-summary";

const notice = "http://eid.csrc.gov.cn/fund/disclose/instance_show_pdf_id.do?instanceid=1";

function row(code: string, limit: number, scope: string | null = null): QuotaSummaryRow {
  return {
    code, directStatus: "verified", agencyStatus: "verified",
    directTradeStatus: "limited", agencyTradeStatus: "limited",
    directDailyLimit: limit, agencyDailyLimit: limit,
    directLimitScope: scope, agencyLimitScope: scope,
    directQuoteSourceUrl: notice, agencyQuoteSourceUrl: notice,
  };
}

describe("人民币场外基金渠道额度合计", () => {
  it("同一份额的直销和代销上限不相加，A/C 各自限额仍分别计算", () => {
    const a = row("016452", 10);
    const c = row("016453", 10);
    expect(estimatePurchasableQuota([a])).toEqual({ total: 10, coveredShares: 1, totalShares: 1 });
    expect(estimatePurchasableQuota([a, c]).total).toBe(20);
  });

  it("跨渠道共用的 A/C/I 额度只计一次；仅直销份额也计入", () => {
    const shared = ["019524", "019525", "022664"].map((code) => row(code, 5, "A/C/I 份额合并"));
    const directOnly = { ...row("021000", 200), agencyStatus: "unavailable" as const,
      agencyTradeStatus: null, agencyDailyLimit: null };
    expect(estimatePurchasableQuota([...shared, directOnly]))
      .toEqual({ total: 205, coveredShares: 4, totalShares: 4 });
  });

  it("渠道上限不同时取较高的可用额度，避免未经证实就相加", () => {
    const different = { ...row("000834", 100), agencyDailyLimit: 10 };
    expect(estimatePurchasableQuota([different]).total).toBe(100);
  });

  it("合并份额只计一次，暂停申购计入覆盖但不计入额度", () => {
    const a = row("019441", 100, "A/C 份额合并");
    const c = row("019442", 100, "A/C 份额合并");
    const separate = row("000834", 50);
    const paused = { ...row("016055", 200), directTradeStatus: "paused" as const,
      agencyTradeStatus: "paused" as const };
    const unverified = { ...row("021000", 200), directStatus: "unverified" as const,
      agencyStatus: "unverified" as const };
    expect(sumVerifiedQuota([a, c, separate, paused, unverified], "direct"))
      .toEqual({ total: 150, quotaGroups: 2, coveredShares: 4, totalShares: 5 });
  });

  it("公告确认暂停申购时，即使销售渠道待核验也计入覆盖", () => {
    const paused = { ...row("016055", 200), directStatus: "unverified" as const,
      directTradeStatus: "paused" as const, directDailyLimit: null };
    expect(sumVerifiedQuota([paused], "direct"))
      .toEqual({ total: 0, quotaGroups: 0, coveredShares: 1, totalShares: 1 });
  });

  it("仅直销份额即使留有旧代销暂停记录也不计入代销覆盖", () => {
    const directOnly = { ...row("021000", 200), agencyStatus: "unavailable" as const,
      agencyTradeStatus: "paused" as const };
    expect(sumVerifiedQuota([directOnly], "agency"))
      .toEqual({ total: 0, quotaGroups: 0, coveredShares: 0, totalShares: 1 });
    expect(sumVerifiedQuota([directOnly], "direct"))
      .toEqual({ total: 200, quotaGroups: 1, coveredShares: 1, totalShares: 1 });
  });

  it("同名的合并范围在不同公告中分别计算", () => {
    const first = row("019441", 100, "A/C 份额合并");
    const second = { ...row("019524", 5, "A/C 份额合并"),
      agencyQuoteSourceUrl: `${notice}2` };
    expect(sumVerifiedQuota([first, second], "agency")).toMatchObject({ total: 105, quotaGroups: 2 });
  });

  it("A/C/I 份额共用一组额度，各渠道分别统计", () => {
    const shares = ["019524", "019525", "022664"].map((code) => row(code, 5, "A/C/I 份额合并"));
    expect(sumVerifiedQuota(shares, "direct")).toMatchObject({ total: 5, quotaGroups: 1, coveredShares: 3 });
    expect(sumVerifiedQuota(shares, "agency")).toMatchObject({ total: 5, quotaGroups: 1, coveredShares: 3 });
  });

  it("代销改用天天基金报价后仍按公告共用范围去重", () => {
    const shares = ["019441", "019442"].map((code) => ({
      ...row(code, 100, "A/C 份额合并"),
      agencyQuoteSourceUrl: `https://fund.eastmoney.com/${code}.html`,
      agencyScopeSourceUrl: notice,
    }));
    expect(sumVerifiedQuota(shares, "agency")).toMatchObject({ total: 100, quotaGroups: 1 });
    expect(estimatePurchasableQuota(shares).total).toBe(100);
  });
});

describe("今日额度口径", () => {
  const today = "2026-11-09";
  const observedAt = "2026-11-08T16:20:00Z"; // 北京时间 11 月 9 日
  function daily(fund: QuotaSummaryRow): QuotaSummaryRow {
    return {
      ...fund, directQuoteObservedAt: observedAt, agencyQuoteObservedAt: observedAt,
      directQuoteEffectiveOn: today, agencyQuoteEffectiveOn: today,
    };
  }

  it("此前生效、今日复核的直销和代销规则保留限额、开放或暂停状态", () => {
    for (const status of ["limited", "open", "paused"] as const) {
      const fund = {
        ...daily(row("019441", 5)),
        directTradeStatus: status, agencyTradeStatus: status,
        directDailyLimit: status === "limited" ? 5 : null,
        agencyDailyLimit: status === "limited" ? 5 : null,
        directQuoteEffectiveOn: "2026-10-21", agencyQuoteEffectiveOn: "2026-10-21",
      };
      for (const channel of ["direct", "agency"] as const) {
        expect(quotaRule(fund, channel, today)).toMatchObject({
          current: true, state: status, limit: status === "limited" ? 5 : null,
        });
      }
    }
  });

  it("万家旧公告今日复核后，A/C各5元代销额度进入列表及汇总", () => {
    const funds = ["019441", "019442"].map((code) => ({
      ...row(code, 100), agencyDailyLimit: 5,
      directQuoteEffectiveOn: "2026-10-21", agencyQuoteEffectiveOn: "2026-10-21",
      directQuoteObservedAt: "2026-11-19T01:55:46.819288Z",
      agencyQuoteObservedAt: "2026-11-19T01:55:46.819288Z",
    }));
    const current = currentQuotaRows(funds, "2026-11-19");
    expect(current.map((fund) => fund.agencyDailyLimit)).toEqual([5, 5]);
    expect(sumVerifiedQuota(current, "agency")).toMatchObject({ total: 10, coveredShares: 2 });
    expect(sumVerifiedQuota(current, "direct").total).toBe(200);
    expect(estimatePurchasableQuota(current).total).toBe(200);
  });

  it("直销 ¥620、代销 ¥380，明确共用的 ¥20 只计一次", () => {
    const direct = daily({ ...row("001001", 600), agencyStatus: "unavailable" });
    const agency = daily({ ...row("001002", 360), directStatus: "unavailable" });
    const shared = daily(row("001003", 20, "共用额度"));
    const funds = currentQuotaRows([direct, agency, shared], today);
    expect(sumVerifiedQuota(funds, "direct").total).toBe(620);
    expect(sumVerifiedQuota(funds, "agency").total).toBe(380);
    expect([...sharedQuotaPools(funds).values()]).toEqual([20]);
    expect(estimatePurchasableQuota(funds).total).toBe(980);
    expect(sumVerifiedQuota(funds, "agency", new Set(["001003"])).total).toBe(20);
  });

  it("北京日期、生效日和有效来源须齐备，昨天采集的暂停记录按待核实展示", () => {
    const fund = daily(row("001003", 20));
    expect(quotaRule(fund, "direct", today)).toMatchObject({ state: "limited", limit: 20 });
    for (const invalid of [
      { directQuoteObservedAt: "2026-11-08T15:59:59Z" },
      { directQuoteEffectiveOn: "2026-11-10" },
      { directQuoteEffectiveOn: "2026-1-01" },
      { directQuoteEffectiveOn: null },
      { directQuoteObservedAt: "invalid" },
      { directQuoteSourceUrl: null },
      { directQuoteSourceUrl: "javascript:alert(1)" },
    ]) expect(quotaRule({ ...fund, ...invalid }, "direct", today)).toMatchObject({ state: "unknown", limit: null });
    expect(quotaRule({ ...fund, directTradeStatus: "paused", directQuoteEffectiveOn: "2026-11-08",
      directQuoteObservedAt: "2026-11-08T15:59:59Z" }, "direct", today).state).toBe("unknown");
  });

  it("共用上限冲突不能用较小值代替核验，隐藏份额后仍待核实", () => {
    const funds = currentQuotaRows([daily(row("001003", 30, "合并")), daily(row("001004", 20, "合并"))], today);
    expect(sumVerifiedQuota(funds, "direct", new Set(["001003"]))).toMatchObject({ quotaGroups: 0, coveredShares: 0 });
    expect(estimatePurchasableQuota(funds)).toMatchObject({ total: 0, coveredShares: 0 });
    expect(sharedQuotaPools(funds).size).toBe(0);
    expect(quotaRule(funds[0], "direct", today)).toMatchObject({ state: "unknown", conflict: true, limit: null });
  });

  it("同名范围不会合并不同币种、来源或陈旧规则", () => {
    const one = daily(row("001003", 20, "合并"));
    const usd = { ...daily(row("001004", 20, "合并")), currency: "USD" };
    const source = { ...daily(row("001005", 20, "合并")), directQuoteSourceUrl: "https://different.test/notice", agencyQuoteSourceUrl: "https://different.test/notice" };
    const old = { ...daily(row("001006", 99, "合并")), directQuoteEffectiveOn: "2026-11-08", agencyQuoteEffectiveOn: "2026-11-08",
      directQuoteObservedAt: "2026-11-08T15:59:59Z", agencyQuoteObservedAt: "2026-11-08T15:59:59Z" };
    const funds = currentQuotaRows([one, usd, source, old], today);
    expect([...sharedQuotaPools(funds).values()]).toEqual([20, 20, 20]);
    expect(sumVerifiedQuota(funds, "direct").quotaGroups).toBe(3);
  });
});
