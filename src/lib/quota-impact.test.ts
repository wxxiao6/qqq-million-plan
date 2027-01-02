import { expect, it } from "vitest";
import type { DcaPlanView } from "./dca";
import type { DcaSchedule, DcaTerms } from "./dca-schedule";
import { assessQuotaImpacts, buildQuotaRuleIndex, nextQuotaInstallments, type QuotaObservation } from "./quota-impact";
import { planQuotaPreview } from "./plan-quota-preview";
import { quotaRule } from "./nasdaq-quota-summary";

const today = "2026-11-09";
const tomorrow = "2026-11-10";
const url = "https://example.test/official-notice.pdf";
const terms: DcaTerms = { amount: 100, frequency: "daily", weekday: null, monthDay: null,
  startDate: tomorrow, feeKind: null, feeValue: null, cutoffPeriod: "before_15", note: null };

function plan(fields: Partial<DcaPlanView> = {}): DcaPlanView {
  return { id: 1, exposure: "nasdaq", symbol: "016452", shareClass: "A", name: "测试基金",
    channelKind: "agency", account: "jd", nextDebitDate: tomorrow, status: "active", dueToday: false,
    investedTotal: 0, fundInvestedTotal: 0, frequencyLabel: "每日", channelWarning: null, ...terms, ...fields };
}

function fund(code = "016452") {
  return {
    code, shareClass: "A", name: "测试基金", venue: "otc", currency: "CNY",
    directStatus: null, directTradeStatus: null, directDailyLimit: null, directLimitScope: null, directQuoteSourceUrl: null,
    agencyStatus: "verified" as const, agencyTradeStatus: "limited" as const, agencyDailyLimit: 100, agencyLimitScope: null,
    agencyQuoteSourceUrl: "https://example.test/daily", agencyQuoteEffectiveOn: today, agencyQuoteObservedAt: `${today}T01:00:00Z`,
  };
}

function observation(fields: Partial<QuotaObservation> = {}): QuotaObservation {
  return { code: "016452", shareClass: "A", currency: "CNY", channel: "agency", status: "limited", limit: 10,
    scope: null, effectiveOn: tomorrow, observedAt: `${today}T01:30:00Z`, sourceUrl: url, sourceType: "announcement_pdf",
    publishedAt: null, locator: "第 2 页", ...fields };
}

it("keeps today's rule, calculates the next version's ¥90 difference, and clears after adjusting to ¥10", () => {
  const funds = [fund()];
  const rules = buildQuotaRuleIndex(funds, [observation()], today);
  expect(quotaRule(funds[0], "agency", today).limit).toBe(100);
  const current = plan();
  const context = { today, rules, installments: nextQuotaInstallments([current], [], today) };
  expect(assessQuotaImpacts(context).impacts).toMatchObject([{
    quotaDate: tomorrow, excess: 90, total: 100, rule: { limit: 10, effectiveOn: tomorrow, locator: "第 2 页", sourceUrl: url },
  }]);
  const changed = { ...terms, effectiveOn: tomorrow, amount: 10 };
  expect(planQuotaPreview({ ...context, plans: [current], orders: [], reviews: [] }, current, changed))
    .toMatchObject([{ rule: { limit: 10 }, balance: 0 }]);
  const schedule: DcaSchedule = { base: terms, revisions: [{ ...terms, amount: 10, effectiveOn: tomorrow }] };
  const saved = nextQuotaInstallments([plan({ schedule })], [], today);
  expect(saved[0].amount).toBe(10);
  expect(assessQuotaImpacts({ ...context, installments: saved }).impacts).toEqual([]);
});

it("groups plans on one quota day by matching documented pool, across fund shares and accounts", () => {
  const rules = buildQuotaRuleIndex([fund(), fund("019547")], [
    observation({ limit: 100, scope: "official-pool" }),
    observation({ code: "019547", limit: 100, scope: "official-pool" }),
  ], today);
  const plans = [plan({ amount: 70 }), plan({ id: 2, symbol: "019547", amount: 60, account: "alipay" }),
    plan({ id: 3, amount: 65, cutoffPeriod: "after_15" }), plan({ id: 4, status: "paused" })];
  const installments = nextQuotaInstallments(plans, [], today);
  expect(assessQuotaImpacts({ today, rules, installments }).impacts).toMatchObject([
    { quotaDate: tomorrow, total: 130, excess: 30, plans: [{ id: 1 }, { id: 2 }] },
  ]);
});

it("does not extrapolate today's quote, guess invalid dates, or interpret a future API snapshot as an announcement", () => {
  const rules = buildQuotaRuleIndex([fund()], [
    observation({ effectiveOn: "" }), observation({ effectiveOn: "2026-11-31" }),
    observation({ sourceType: "api" }), observation({ observedAt: `${tomorrow}T01:00:00Z` }),
  ], today);
  const { impacts, assessments } = assessQuotaImpacts({ today, rules, installments: nextQuotaInstallments([plan()], [], today) });
  expect(impacts).toEqual([]);
  expect(assessments).toMatchObject([{ rule: null }]);
});

it("keeps the earlier outstanding occurrence when an adjustment starts after it", () => {
  const current = plan({ startDate: today, nextDebitDate: today, amount: 130 });
  const rules = buildQuotaRuleIndex([fund()], [observation()], today);
  const context = { today, rules, installments: nextQuotaInstallments([current], [], today) };
  expect(planQuotaPreview({ ...context, plans: [current], orders: [], reviews: [] }, current,
    { ...terms, effectiveOn: tomorrow, amount: 10 })).toMatchObject([
      { item: { date: today, amount: 130 }, balance: -30 },
      { item: { date: tomorrow, amount: 10 }, balance: 0 },
    ]);
});
