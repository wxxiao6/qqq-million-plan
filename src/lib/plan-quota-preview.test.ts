import { expect, it } from "vitest";
import type { DcaPlanView } from "./dca";
import { planQuotaPreview, type PlanQuotaContext } from "./plan-quota-preview";
import { nextQuotaInstallments, type DatedQuotaRule } from "./quota-impact";
import { planQuotaWarnings } from "./plan-quota-warnings";

const today = "2026-12-14";
const effectiveOn = "2026-12-16";
const plan: DcaPlanView = {
  id: 1, exposure: "nasdaq", symbol: "019441", shareClass: "A", name: "合成 A", channelKind: "agency", account: "alipay",
  startDate: today, nextDebitDate: today, amount: 80, frequency: "daily", weekday: null, monthDay: null, status: "active",
  feeKind: null, feeValue: null, investedTotal: 0, fundInvestedTotal: 0, note: null, frequencyLabel: "每日", channelWarning: null, dueToday: true,
};
const daily: DatedQuotaRule = { kind: "daily", effectiveOn: today, limit: 100, state: "limited", currency: "CNY",
  sourceUrl: "https://example.test/quota", pool: "same-source-and-scope", locator: null };
const cut = { ...daily, kind: "announced" as const, effectiveOn, limit: 50 };
function context(plans = [plan], rules: PlanQuotaContext["rules"] = { "019441:agency": [daily, cut] }): PlanQuotaContext {
  return { today, plans, rules, installments: nextQuotaInstallments(plans, [], today), orders: [], reviews: [] };
}

it.each([[50, 0], [60, -10], [40.01, 9.99]])("keeps earlier terms, checks %s against the dated change", (amount, balance) => {
  const input = context();
  const snapshot = structuredClone(input);
  expect(planQuotaPreview(input, plan, { ...plan, amount, effectiveOn })).toMatchObject([
    { item: { date: today, quotaDate: today, amount: 80 }, total: 80, rule: daily, balance: 20 },
    { item: { date: effectiveOn, quotaDate: effectiveOn, amount }, total: amount, rule: cut, balance },
  ]);
  expect(input).toEqual(snapshot);
});

it("does not project current quotes, other currencies, conflicting pools or wrong shares onto a future T", () => {
  for (const rule of [daily, { ...cut, currency: "USD" }, { ...cut, shareClass: "C" }, { ...cut, limit: 40 }]) {
    const input = context([plan], { "019441:agency": [rule], "019442:agency": [cut] });
    expect(planQuotaPreview(input, plan, { ...plan, effectiveOn })[1]).toMatchObject({ rule: null, balance: null });
  }
  expect(planQuotaPreview(context(), plan, { ...plan, effectiveOn: "2026-12-15" })[1]).toMatchObject({
    item: { date: "2026-12-15" }, rule: null, balance: null,
  });
});

it("uses Friday after cutoff and the Monday rule, with one row if next is also first changed", () => {
  const friday = "2026-12-18", monday = "2026-12-21";
  const weekly = { ...plan, startDate: friday, nextDebitDate: friday, frequency: "weekly" as const, weekday: 5 };
  const input = context([weekly], { "019441:agency": [daily, { ...cut, effectiveOn: monday }] });
  const revision = { ...weekly, effectiveOn, cutoffPeriod: "after_15" as const, amount: 60 };
  expect(planQuotaPreview(input, weekly, revision)).toMatchObject([
    { item: { date: friday, quotaDate: monday }, total: 60, balance: -10 },
  ]);
  const closed = { ...weekly, schedule: { base: weekly, revisions: [], closedDays: [monday] } };
  expect(planQuotaPreview(context([closed]), closed, revision)[0].item.quotaDate).toBe("2026-12-22");
});

it("pausing preserves today's due and shows the first later unhandled installment only once", () => {
  const adjusted = { ...plan, handledDates: ["2026-12-15"],
    schedule: { base: plan, revisions: [{ ...plan, amount: 60, effectiveOn }] } };
  expect(planQuotaPreview(context([adjusted]), adjusted)).toMatchObject([
    { item: { date: today, amount: 80 }, total: 80, balance: 20 },
    { item: { date: effectiveOn, amount: 60 }, total: 60, balance: -10 },
  ]);
  const advanced = { ...adjusted, nextDebitDate: effectiveOn };
  expect(planQuotaPreview(context([advanced]), advanced)).toMatchObject([
    { item: { date: effectiveOn, amount: 60 }, total: 60, balance: -10 },
  ]);
});

it("groups two 30 payments once, including a peer whose next date precedes the cut", () => {
  const other = { ...plan, id: 2, symbol: "019442", shareClass: "C" as const, account: "jd", amount: 30 };
  const input = context([plan, other], { "019441:agency": [daily, cut], "019442:agency": [cut] });
  const revision = { ...plan, effectiveOn, amount: 30 };
  expect(planQuotaPreview(input, plan, revision)[1]).toMatchObject({ total: 60, balance: -10 });
  expect(planQuotaPreview(input, plan, { ...revision, amount: 20 })[1]).toMatchObject({ total: 50, balance: 0 });
  const saved = [{ ...plan, schedule: { base: plan, revisions: [revision] } }, other];
  expect(planQuotaWarnings(context(saved, input.rules), saved, [])).toMatchObject([{ quotaDate: effectiveOn, total: 60, excess: 10 }]);
});

it("counts a booked order once and distinguishes an unresolved review from a released installment and a pause", () => {
  const other = { ...plan, id: 2, account: "jd", amount: 30 };
  const input = context([plan, other]);
  const preview = () => planQuotaPreview(input, plan)[0];
  input.orders = [{ id: 1, planId: 2, account: "jd", status: "pending", symbol: plan.symbol, executionOn: today,
    currency: "CNY", tDate: today, cutoff: "before_15", cash: 25 }];
  expect(preview()).toMatchObject({ total: 105, recorded: 25, balance: -5 });
  input.orders = [];
  input.reviews = [{ planId: 2, date: today, tDate: today, planned: 30, outcome: "pending" }];
  expect(preview()).toMatchObject({ total: null, balance: null });
  input.reviews[0].outcome = "not_debited";
  expect(preview()).toMatchObject({ total: 80, balance: 20 });
  input.rules["019441:agency"] = [{ ...daily, state: "paused", limit: 0 }];
  expect(preview()).toMatchObject({ rule: { state: "paused" }, balance: null });
  expect(planQuotaPreview(input, { ...plan, status: "paused" })).toEqual([]);
});

it("replaces pending terms, skipping a handled occurrence on the effective day", () => {
  const edited = { ...plan, handledDates: [effectiveOn],
    schedule: { base: plan, revisions: [{ ...plan, effectiveOn: "2026-12-15", amount: 900 }] } };
  expect(planQuotaPreview(context([edited]), edited, { ...plan, amount: 50, effectiveOn })).toMatchObject([
    { item: { date: today, amount: 80 } }, { item: { date: "2026-12-17", amount: 50 }, balance: 0 },
  ]);
});

it("does not restore a handled Friday non-debit or double count a Friday order for Monday", () => {
  const friday = "2026-12-11";
  const peer = { ...plan, id: 2, account: "jd", startDate: friday, nextDebitDate: today, cutoffPeriod: "after_15" as const };
  const input = context([plan, peer]);
  expect(planQuotaPreview(input, plan)[0]).toMatchObject({ total: 80, recorded: 0 });
  input.orders = [{ id: 12, symbol: plan.symbol, account: "jd", currency: "CNY", planId: peer.id,
    executionOn: friday, cutoff: "after_15", tDate: today, status: "pending", cash: 30 }];
  expect(planQuotaPreview(input, plan)[0]).toMatchObject({ total: 110, balance: -10, recorded: 30 });
});
