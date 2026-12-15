import { expect, it } from "vitest";
import type { DcaPlanView } from "./dca";
import { nextQuotaInstallments, type DatedQuotaRule } from "./quota-impact";
import { planQuotaWarnings } from "./plan-quota-warnings";

const today = "2026-12-14";
const rule: DatedQuotaRule = { kind: "daily", state: "limited", effectiveOn: today, limit: 50, currency: "CNY",
  sourceUrl: "https://example.test/current", locator: null, pool: null };
const plan: DcaPlanView = { id: 1, name: "测试基金", symbol: "016452", shareClass: "A", channelKind: "agency", account: "jd",
  status: "active", exposure: "nasdaq", nextDebitDate: today, frequency: "daily", amount: 80, weekday: null, monthDay: null,
  startDate: today, dueToday: true, frequencyLabel: "每日", investedTotal: 0, fundInvestedTotal: 0, feeKind: null, feeValue: null, note: null, channelWarning: null };
function check(plans: DcaPlanView[], rows: DatedQuotaRule[], records: Parameters<typeof nextQuotaInstallments>[1] = []) {
  const installments = nextQuotaInstallments(plans, records, today);
  return planQuotaWarnings({ today, installments, rules: { "016452:agency": rows } }, plans, records);
}

it("reports reductions and pauses, clears after adjustment and never treats missing evidence as a zero cap", () => {
  expect(check([plan], [rule])).toMatchObject([{ excess: 30, referenceOnly: false }]);
  expect(check([plan], [{ ...rule, state: "paused", limit: 0 }])[0].rule.state).toBe("paused");
  expect(check([{ ...plan, amount: 50 }], [rule])).toEqual([]);
  expect(check([plan], [])).toEqual([]);
  expect(check([plan], [{ ...rule, currency: "USD" }])).toEqual([]);
  expect(check([plan], [{ ...rule, state: "open", limit: null }])).toEqual([]);
  expect(check([{ ...plan, status: "ended" }, { ...plan, id: 2, status: "paused" }], [rule])).toEqual([]);
});
it("checks an announced cut after a safe next debit, with scheduled changes and already booked dates respected", () => {
  const effectiveOn = "2026-12-16";
  const rules = [{ ...rule, limit: 100 }, { ...rule, kind: "announced" as const, effectiveOn }];
  expect(check([plan], rules)).toMatchObject([{ quotaDate: effectiveOn, excess: 30, referenceOnly: false }]);
  expect(check([plan], rules, [{ planId: 1, recordedOn: effectiveOn, executionOn: null, status: "pending" }])[0].quotaDate).toBe("2026-12-17");
  expect(check([{ ...plan, schedule: { base: plan, revisions: [{ ...plan, effectiveOn, amount: 50 }] } }], rules)).toEqual([]);
});
it("flags a future mismatch as a reference only and combines a documented same-day pool once", () => {
  const first = { ...plan, amount: 30, nextDebitDate: "2026-12-18" };
  const second = { ...first, id: 2, account: "alipay" };
  expect(check([first, second], [{ ...rule, pool: "pool" }])).toMatchObject([{ referenceOnly: true, total: 60, excess: 10 }]);
  expect(check([first, { ...second, nextDebitDate: "2026-12-17" }], [rule])).toEqual([]);
});
it("uses the Friday after-cutoff order for a Monday reduction even when Monday's order is safe", () => {
  const friday = "2026-12-18", monday = "2026-12-21";
  const late = { ...plan, cutoffPeriod: "after_15" as const };
  const scheduled = { ...late, schedule: { base: late, revisions: [{ ...late, effectiveOn: monday, amount: 20 }] } };
  const warnings = check([scheduled], [{ ...rule, kind: "announced", effectiveOn: monday }]);
  expect(warnings).toMatchObject([{ quotaDate: monday, plans: [{ date: friday, amount: 80 }] }]);
});
