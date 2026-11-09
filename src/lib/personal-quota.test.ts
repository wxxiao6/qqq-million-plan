import { describe, expect, it } from "vitest";
import { buildPersonalQuota, quotaOrderDay, type PersonalQuotaFund, type QuotaPlan, type QuotaOrder } from "./personal-quota";

const today = "2026-11-04";
const fund = (code = "A", override: Partial<PersonalQuotaFund> = {}): PersonalQuotaFund => ({ code, name: code, currency: "CNY", shareClass: "A",
  directStatus: "verified", agencyStatus: "verified", directTradeStatus: "limited", agencyTradeStatus: "limited",
  directDailyLimit: 100, agencyDailyLimit: 100, directLimitScope: null, agencyLimitScope: null,
  directQuoteSourceUrl: "https://official.test/notice", agencyQuoteSourceUrl: "https://official.test/notice",
  directQuoteEffectiveOn: today, agencyQuoteEffectiveOn: today,
  directQuoteObservedAt: `${today}T01:00:00.000Z`, agencyQuoteObservedAt: `${today}T01:00:00.000Z`, ...override });
const plan = (override: Partial<QuotaPlan> = {}): QuotaPlan => ({ id: 1, symbol: "A", currency: "CNY", channel: "agency", account: "alipay", amount: 20,
  frequency: "daily", weekday: null, monthDay: null, startDate: "2026-11-02", importedThrough: null, cutoff: "before_15", ...override });
const order = (override: Partial<QuotaOrder> = {}): QuotaOrder => ({ id: 1, symbol: "A", currency: "CNY", account: "alipay", planId: null,
  executionOn: today, tDate: null, cutoff: "before_15", cash: 10, status: "pending", ...override });
const estimate = (plans: QuotaPlan[], orders: QuotaOrder[] = [], funds = [fund()], day = today) => buildPersonalQuota(funds, plans, orders, day);

describe("personal daily quota", () => {
  it("leaves public rows unchanged without a matching plan or channel", () => {
    expect(estimate([])).toEqual({});
    const result = estimate([plan()]);
    expect(result["A:agency"]).toMatchObject({ remaining: 80, scheduled: 20, recorded: 0 });
    expect(result["A:direct"]).toBeUndefined();
  });
  it("does not estimate against stale limits or treat stale pause data as current", () => {
    const stale = fund("A", { directQuoteEffectiveOn: "2026-11-03", directQuoteObservedAt: "2026-11-03T01:00:00.000Z",
      agencyQuoteEffectiveOn: "2026-11-03", agencyQuoteObservedAt: "2026-11-03T01:00:00.000Z", agencyTradeStatus: "paused" });
    expect(estimate([plan()], [], [stale])["A:agency"]).toMatchObject({ state: "unknown", remaining: null });
  });
  it("counts pending/settled actual cash once, replacing the same planned occurrence", () => {
    expect(estimate([plan()], [order({ planId: 1, cash: 18 }), order({ id: 2, cash: 7, status: "settled" })])["A:agency"])
      .toMatchObject({ remaining: 75, recorded: 25, scheduled: 0 });
  });
  it("ignores old pending balances and releases failed/cancelled occurrences", () => {
    const rows = [order({ id: 1, executionOn: "2026-11-03", cash: 40 }), order({ id: 2, planId: 1, status: "cancelled", cash: 20 }), order({ id: 3, status: "failed" })];
    expect(estimate([plan()], rows)["A:agency"]).toMatchObject({ remaining: 100, recorded: 0, scheduled: 0 });
  });
  it("preserves weekly, biweekly and monthly cadence and future start dates", () => {
    expect(estimate([plan({ frequency: "weekly", weekday: 1 })])["A:agency"].scheduled).toBe(0);
    expect(estimate([plan({ frequency: "biweekly", weekday: 3, startDate: "2026-10-28" })])["A:agency"].scheduled).toBe(0);
    expect(estimate([plan({ frequency: "biweekly", weekday: 3, startDate: "2026-10-21" })])["A:agency"].scheduled).toBe(20);
    expect(estimate([plan({ frequency: "monthly", monthDay: 4 })])["A:agency"].scheduled).toBe(20);
    expect(estimate([plan({ startDate: "2026-11-05" })])["A:agency"].scheduled).toBe(0);
    expect(estimate([plan({ importedThrough: today })])["A:agency"].scheduled).toBe(0);
  });
  it("uses the order's T day, handles Friday after-cutoff, and does not move confirmed dates", () => {
    expect(quotaOrderDay("2026-11-06", "after_15")).toBe("2026-11-09");
    expect(estimate([plan({ cutoff: "after_15" })], [], [fund()], "2026-11-09")["A:agency"].scheduled).toBe(20);
    expect(estimate([plan()], [order({ executionOn: "2026-11-03", cutoff: "after_15", cash: 30 })])["A:agency"].recorded).toBe(30);
    expect(estimate([plan()], [order({ tDate: "2026-11-05", cash: 30 })])["A:agency"].recorded).toBe(0);
  });
  it("shares one documented pool across share classes/channels and combines accounts conservatively", () => {
    const funds = [fund("A", { agencyLimitScope: "combined", directLimitScope: "combined" }), fund("C", { agencyLimitScope: "combined", directLimitScope: "combined" })];
    const plans = [plan(), plan({ id: 2, symbol: "C", account: "jd", amount: 30 }), plan({ id: 3, channel: "direct", account: "gf_direct", amount: 10 })];
    const result = estimate(plans, [order({ cash: 15, symbol: "C" })], funds);
    for (const row of Object.values(result)) expect(row).toMatchObject({ shared: true, remaining: 25, scheduled: 60, recorded: 15, pressure: "none", affectedPlanCount: 0 });
    expect(result["C:direct"].ownPlanCount).toBe(0);
    expect(result["A:agency"].details).toHaveLength(4);
  });
  it("never joins distinct evidence or currencies merely because scope text matches", () => {
    const funds = [fund("A", { agencyLimitScope: "combined" }), fund("USD", { currency: "USD", agencyLimitScope: "combined" }),
      fund("C", { agencyLimitScope: "combined", agencyQuoteSourceUrl: "https://other.test/notice" })];
    expect(estimate([plan()], [], funds)["USD:agency"]).toBeUndefined();
    expect(estimate([plan()], [], funds)["C:agency"]).toBeUndefined();
  });
  it("does decimal subtraction and reports excess without a negative remaining amount", () => {
    expect(estimate([plan({ amount: 0.2 })], [order({ cash: 0.1 })], [fund("A", { agencyDailyLimit: 0.3 })])["A:agency"])
      .toMatchObject({ remaining: 0, excess: 0, pressure: "none", affectedPlanCount: 0 });
    expect(estimate([plan({ amount: 110 })])["A:agency"]).toMatchObject({ remaining: 0, excess: 10, pressure: "over_limit", affectedPlanCount: 1, plannedAmount: 110 });
  });
  it("does not invent a numeric balance for paused/unverified/unlimited/unknown-account rows", () => {
    for (const override of [{ agencyTradeStatus: "paused" }, { agencyStatus: "unverified" }, { agencyTradeStatus: "open" }, { agencyDailyLimit: null }] as Partial<PersonalQuotaFund>[]) {
      expect(estimate([plan()], [], [fund("A", override)])["A:agency"].remaining).toBeNull();
    }
    expect(estimate([plan()], [order({ account: "other" })])["A:agency"]).toMatchObject({ state: "unknown", remaining: null });
    expect(estimate([plan()], [order({ cutoff: null })])["A:agency"]).toMatchObject({ state: "unknown", remaining: null });
    for (const account of [null, "gf_direct"]) {
      expect(estimate([plan({ account })])["A:agency"]).toMatchObject({ state: "unknown", remaining: null });
    }
  });
  it("counts DCA orders and plans from the other-platform agency account", () => {
    const scheduled = estimate([plan({ account: "other", amount: 20 })])["A:agency"];
    expect(scheduled).toMatchObject({ state: "ready", recorded: 0, scheduled: 20, remaining: 80, pressure: "none" });
    expect(scheduled.details).toEqual([expect.objectContaining({ account: "other", recorded: 0, scheduled: 20 })]);
    const recorded = estimate([plan({ account: "other", amount: 20 })], [order({ account: "other", planId: 1, cash: 10 })])["A:agency"];
    expect(recorded).toMatchObject({ state: "ready", recorded: 10, scheduled: 0, remaining: 90, pressure: "none" });
  });
  it("marks paused and unknown pools for review without claiming an external debit failed", () => {
    expect(estimate([plan()], [], [fund("A", { agencyTradeStatus: "paused" })])["A:agency"])
      .toMatchObject({ state: "paused", pressure: "paused", pausedScope: "pool", pauseIsShared: false, affectedPlanCount: 1 });
    expect(estimate([plan()], [], [fund("A", { agencyQuoteEffectiveOn: "2026-11-03" })])["A:agency"])
      .toMatchObject({ state: "unknown", pressure: "unknown", affectedPlanCount: 1 });
  });
  it("does not call a shared pool paused when only one member fund is paused", () => {
    const funds = [fund("A", { agencyLimitScope: "combined" }), fund("C", { agencyLimitScope: "combined", agencyTradeStatus: "paused" })];
    const plans = [plan(), plan({ id: 2, symbol: "C", account: "jd", amount: 30 })];
    const result = estimate(plans, [], funds);
    expect(result["C:agency"]).toMatchObject({ state: "paused", pressure: "paused", pausedScope: "member", affectedPlanCount: 1 });
    expect(result["A:agency"]).toMatchObject({ state: "ready", pressure: "none", affectedPlanCount: 0 });
  });
  it("marks pool-wide pause explicitly only when every current member is paused", () => {
    const funds = [fund("A", { agencyLimitScope: "combined", agencyTradeStatus: "paused" }), fund("C", { agencyLimitScope: "combined", agencyTradeStatus: "paused" })];
    const result = estimate([plan(), plan({ id: 2, symbol: "C", account: "jd" })], [], funds);
    expect(result["A:agency"]).toMatchObject({ pressure: "paused", pausedScope: "pool", pauseIsShared: true, affectedPlanCount: 2 });
    expect(result["C:agency"]).toMatchObject({ pressure: "paused", pausedScope: "pool", pauseIsShared: true, affectedPlanCount: 2 });
  });
  it("keeps an 80-plan shared-pool estimate consistent across Alipay and JD accounts", () => {
    const funds = [
      fund("A", { agencyLimitScope: "nasdaq-pool", agencyDailyLimit: 1000 }),
      fund("C", { agencyLimitScope: "nasdaq-pool", agencyDailyLimit: 1000 }),
    ];
    const plans = Array.from({ length: 80 }, (_, index) => plan({
      id: index + 1,
      symbol: index % 2 === 0 ? "A" : "C",
      account: index % 2 === 0 ? "alipay" : "jd",
      amount: 10,
    }));
    const orders = [
      order({ id: 1001, symbol: "A", account: "alipay", cash: 150, tDate: today }),
      order({ id: 1002, symbol: "C", account: "jd", cash: 100, tDate: today }),
    ];
    const result = estimate(plans, orders, funds);
    for (const row of Object.values(result)) {
      expect(row).toMatchObject({ shared: true, recorded: 250, scheduled: 800, remaining: 0, excess: 50, pressure: "over_limit", affectedPlanCount: 80 });
      expect(row.plans).toHaveLength(80);
      expect(row.details.map((detail) => detail.account).sort()).toEqual(["alipay", "jd"]);
    }
    expect(result["A:agency"].details).toHaveLength(2);
    expect(result["C:agency"].details).toHaveLength(2);
  });
  it("does not claim an unchanged amount when either limited value is missing", () => {
    const row = buildPersonalQuota([fund()], [plan()], [], today, [{ code: "A", shareClass: "A", channel: "agency", previousStatus: "limited", previousLimit: null, previousEffectiveOn: "2026-11-03", previousObservedAt: "2026-11-03T01:00:00Z" }])["A:agency"];
    expect(row.quotaChange).toMatchObject({ kind: "comparison_unavailable", previousLimit: null, currentLimit: 100 });
  });
  it("does not apply a history row from another share class", () => {
    const row = buildPersonalQuota([fund()], [plan()], [], today, [{ code: "A", shareClass: "C", channel: "agency", previousStatus: "limited", previousLimit: 50, previousEffectiveOn: "2026-11-03", previousObservedAt: "2026-11-03T01:00:00Z" }])["A:agency"];
    expect(row.quotaChange).toBeNull();
  });
});
