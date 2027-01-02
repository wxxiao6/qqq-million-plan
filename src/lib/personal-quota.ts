import type { DcaFrequency } from "./dca";
import { dcaInstallments, dcaTermsOn, type DcaSchedule } from "./dca-schedule";
import { shiftISO } from "./format";
import { subscriptionDate } from "./subscription-date";
import { decimal, roundMoney, sumMoney } from "./decimal";
import { currentQuotaRows, documentedQuotaPool, type QuotaSummaryRow } from "./nasdaq-quota-summary";

export type PersonalQuotaFund = QuotaSummaryRow & { currency: string; name: string };
export type QuotaPlan = {
  id: number; symbol: string; currency: string; channel: "direct" | "agency";
  account: string | null; platformKey?: string | null; amount: number; frequency: DcaFrequency; weekday: number | null;
  monthDay: number | null; startDate: string; importedThrough: string | null;
  cutoff: "before_15" | "after_15";
  schedule?: DcaSchedule;
  handledDates?: string[];
  reviews?: { executionOn: string; tDate: string | null; planned: number; outcome: "pending" | "debited" | "not_debited" }[];
};
export type QuotaOrder = {
  id: number; symbol: string; currency: string; account: string; platformKey?: string | null; planId: number | null;
  executionOn: string; tDate: string | null; cutoff: "before_15" | "after_15" | null;
  cash: number; status: "pending" | "settled" | "failed" | "cancelled";
};
export type PersonalQuota = {
  ownPlanCount: number; shared: boolean; currency: string;
  state: "ready" | "paused" | "unknown";
  remaining: number | null; excess: number; recorded: number; scheduled: number; pendingReview: number;
  details: { symbol: string; name: string; account: string | null; platformKey?: string; recorded: number; scheduled: number }[];
};

/** Read-only estimate. Never multiply an investor's quota by their account count. */
export function buildPersonalQuota(funds: PersonalQuotaFund[], plans: QuotaPlan[], orders: QuotaOrder[], today: string): Record<string, PersonalQuota> {
  const nodes = currentQuotaRows(funds, today).flatMap((fund, index) => (["direct", "agency"] as const).map((channel) => ({
    fund, channel, key: `${fund.code}:${channel}`,
    pool: documentedQuotaPool(funds[index], channel),
  })));
  const parent = nodes.map((_, i) => i);
  const root = (i: number): number => parent[i] === i ? i : (parent[i] = root(parent[i]));
  const scopes = new Map<string, number>();
  nodes.forEach(({ pool }, i) => {
    if (!pool) return;
    const previous = scopes.get(pool);
    if (previous == null) scopes.set(pool, i);
    else parent[root(i)] = root(previous);
  });
  const result: Record<string, PersonalQuota> = {};
  const names = new Map(funds.map(fund => [fund.code, fund.name]));
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const members = nodes.filter((_, j) => root(j) === root(i));
    const memberKeys = new Set(members.map((member) => member.key));
    const poolPlans = plans.filter((plan) => plan.currency === node.fund.currency && memberKeys.has(`${plan.symbol}:${plan.channel}`));
    if (!poolPlans.length) continue;
    const usage = quotaPoolUsage(memberKeys, node.fund.currency, poolPlans, orders, today, names);
    const { recorded, scheduled, pendingReview, details } = usage;
    // Stale members cannot support a numeric remaining amount for this pool.
    const uncertain = usage.uncertain || members.some(({ fund, channel }) => fund[`${channel}TradeStatus`] == null);
    const status = node.fund[`${node.channel}TradeStatus`];
    const limit = node.fund[`${node.channel}DailyLimit`];
    const state = status === "paused" ? "paused" : uncertain || status !== "limited" || limit == null ? "unknown" : "ready";
    const balance = state === "ready" && limit != null ? roundMoney(decimal(limit).minus(recorded).minus(scheduled).toNumber()) : null;
    result[node.key] = { ownPlanCount: poolPlans.filter((plan) => plan.symbol === node.fund.code && plan.channel === node.channel).length,
      shared: members.length > 1, currency: node.fund.currency, state, remaining: balance == null ? null : Math.max(0, balance),
      excess: balance != null && balance < 0 ? -balance : 0, recorded, scheduled, pendingReview, details };
  }
  return result;
}

/** T-day usage shared by the radar and the in-memory schedule preview. */
export function quotaPoolUsage(memberKeys: ReadonlySet<string>, currency: string, poolPlans: QuotaPlan[],
  orders: QuotaOrder[], today: string, names: ReadonlyMap<string, string> = new Map()) {
  const planById = new Map(poolPlans.map(plan => [plan.id, plan]));
  const orderChannel = (account: string, platformKey?: string | null) => account === "gf_direct" ? "direct" : platformKey || ["alipay", "cmb", "jd"].includes(account) ? "agency" : null;
  const details = new Map<string, PersonalQuota["details"][number]>();
  const add = (symbol: string, account: string | null, recorded: number, scheduled: number, platformKey?: string | null) => {
    const key = `${symbol}:${platformKey ?? account}`;
    const detail = details.get(key) ?? { symbol, account, ...(platformKey && { platformKey }), name: names.get(symbol) ?? symbol, recorded: 0, scheduled: 0 };
    detail.recorded = sumMoney([detail.recorded, recorded]); detail.scheduled = sumMoney([detail.scheduled, scheduled]);
    details.set(key, detail);
  };
  let uncertain = false;
  let pendingReview = 0;
  for (const order of orders) {
    if (order.currency !== currency || !["pending", "settled"].includes(order.status)) continue;
    const plan = order.planId == null ? undefined : planById.get(order.planId);
    const day = order.tDate ?? (order.cutoff ? subscriptionDate(order.executionOn, order.cutoff, plan?.schedule?.closedDays) : null);
    const channel = orderChannel(order.account, order.platformKey);
    const relevant = channel ? memberKeys.has(`${order.symbol}:${channel}`) : ["direct", "agency"].some(kind => memberKeys.has(`${order.symbol}:${kind}`));
    if (!relevant || (day && day !== today)) continue;
    if (!day || !channel) { uncertain = true; continue; }
    add(order.symbol, order.account, order.cash, 0, order.platformKey);
  }
  for (const plan of poolPlans) {
    // Friday after-cutoff orders can occupy Monday's quota. Inspect each
    // possible execution date, anchored to the plan's original cadence.
    let earliest = shiftISO(today, -1);
    while (subscriptionDate(earliest, "before_15", plan.schedule?.closedDays) === today) earliest = shiftISO(earliest, -1);
    const from = plan.importedThrough && plan.importedThrough >= earliest ? shiftISO(plan.importedThrough, 1) : earliest;
    const schedule = plan.schedule ?? { base: { ...plan, cutoffPeriod: plan.cutoff, feeKind: null, feeValue: null, note: null }, revisions: [] };
    // Match by occurrence first. A review can have a different T from the
    // current schedule, and a verified non-debit need not have any order.
    const byDate = new Map(orders.filter(order => order.planId === plan.id).map(order => [order.executionOn, order]));
    const handled = new Set([...byDate.keys(), ...(plan.handledDates ?? [])]);
    for (const review of plan.reviews ?? []) {
      const date = review.executionOn;
      handled.add(date);
      const order = byDate.get(date);
      if (review.outcome === "not_debited" || order?.status === "cancelled" || order?.status === "failed") continue;
      if (review.outcome === "debited" && order) continue;
      const first = schedule.first?.executionOn === date ? schedule.first : undefined;
      const cutoff = order?.cutoff ?? first?.cutoff ?? dcaTermsOn(schedule, date).cutoffPeriod ?? plan.cutoff;
      const day = order?.tDate ?? review.tDate ?? first?.tDate ?? subscriptionDate(date, cutoff, schedule.closedDays);
      if (day !== today) continue;
      // Provisional entries are already in "recorded". This is a flag for
      // unresolved exposure, never another subtraction or proof of debit.
      pendingReview = sumMoney([pendingReview, review.planned]);
      uncertain = true;
    }
    for (const { date: executionOn, amount, cutoffPeriod, tDate } of dcaInstallments(schedule, from, today, [...handled])) {
      if ((tDate ?? subscriptionDate(executionOn, cutoffPeriod ?? plan.cutoff, schedule.closedDays)) !== today) continue;
      if (!plan.account || orderChannel(plan.account, plan.platformKey) !== plan.channel) uncertain = true;
      add(plan.symbol, plan.account, 0, amount, plan.platformKey);
    }
  }
  const recorded = sumMoney([...details.values()].map((detail) => detail.recorded));
  const scheduled = sumMoney([...details.values()].map((detail) => detail.scheduled));
  return { recorded, scheduled, pendingReview, uncertain, details: [...details.values()] };
}
