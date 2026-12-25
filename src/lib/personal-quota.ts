import type { DcaFrequency } from "./dca";
import { dcaInstallments, type DcaSchedule } from "./dca-schedule";
import { advanceWeekdays, shiftISO } from "./format";
import { decimal, roundMoney, sumMoney } from "./decimal";
import { currentQuotaRows, documentedQuotaPool, type QuotaSummaryRow } from "./nasdaq-quota-summary";

export type PersonalQuotaFund = QuotaSummaryRow & { currency: string; name: string };
export type QuotaPlan = {
  id: number; symbol: string; currency: string; channel: "direct" | "agency";
  account: string | null; platformKey?: string | null; amount: number; frequency: DcaFrequency; weekday: number | null;
  monthDay: number | null; startDate: string; importedThrough: string | null;
  cutoff: "before_15" | "after_15";
  schedule?: DcaSchedule;
};
export type QuotaOrder = {
  id: number; symbol: string; currency: string; account: string; platformKey?: string | null; planId: number | null;
  executionOn: string; tDate: string | null; cutoff: "before_15" | "after_15" | null;
  cash: number; status: "pending" | "settled" | "failed" | "cancelled";
};
export type PersonalQuota = {
  ownPlanCount: number; shared: boolean; currency: string;
  state: "ready" | "paused" | "unknown";
  remaining: number | null; excess: number; recorded: number; scheduled: number;
  details: { symbol: string; name: string; account: string | null; platformKey?: string; recorded: number; scheduled: number }[];
};

/** Same weekday convention as the ledger; an actual T date takes precedence. */
export function quotaOrderDay(date: string, cutoff: QuotaPlan["cutoff"] | null) {
  if (cutoff === "after_15") return advanceWeekdays(date, 1);
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return weekday === 6 ? shiftISO(date, 2) : weekday === 0 ? shiftISO(date, 1) : date;
}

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
  const orderChannel = (account: string, platformKey?: string | null) => account === "gf_direct" ? "direct" : platformKey || ["alipay", "cmb", "jd"].includes(account) ? "agency" : null;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const members = nodes.filter((_, j) => root(j) === root(i));
    const memberKeys = new Set(members.map((member) => member.key));
    const poolPlans = plans.filter((plan) => plan.currency === node.fund.currency && memberKeys.has(`${plan.symbol}:${plan.channel}`));
    if (!poolPlans.length) continue;
    const details = new Map<string, PersonalQuota["details"][number]>();
    const add = (symbol: string, account: string | null, recorded: number, scheduled: number, platformKey?: string | null) => {
      const key = `${symbol}:${platformKey ?? account}`;
      const detail = details.get(key) ?? { symbol, account, ...(platformKey && { platformKey }), name: funds.find((fund) => fund.code === symbol)?.name ?? symbol, recorded: 0, scheduled: 0 };
      detail.recorded = sumMoney([detail.recorded, recorded]); detail.scheduled = sumMoney([detail.scheduled, scheduled]);
      details.set(key, detail);
    };
    // A stale member still identifies a potential overlap, but cannot support
    // a numeric remaining amount for the rest of its documented pool.
    let uncertain = members.some(({ fund, channel }) => fund[`${channel}TradeStatus`] == null);
    for (const order of orders) {
      if (order.currency !== node.fund.currency || !["pending", "settled"].includes(order.status)) continue;
      const day = order.tDate ?? (order.cutoff ? quotaOrderDay(order.executionOn, order.cutoff) : null);
      const channel = orderChannel(order.account, order.platformKey);
      const relevant = channel ? memberKeys.has(`${order.symbol}:${channel}`) : members.some((member) => member.fund.code === order.symbol);
      if (!relevant || (day && day !== today)) continue;
      if (!day || !channel) { uncertain = true; continue; }
      add(order.symbol, order.account, order.cash, 0, order.platformKey);
    }
    for (const plan of poolPlans) {
      // Friday after-cutoff orders can occupy Monday's quota. Inspect each
      // possible execution date, anchored to the plan's original cadence.
      const earliest = shiftISO(today, -3);
      const from = plan.importedThrough && plan.importedThrough >= earliest ? shiftISO(plan.importedThrough, 1) : earliest;
      const schedule = plan.schedule ?? { base: { ...plan, cutoffPeriod: plan.cutoff, feeKind: null, feeValue: null, note: null }, revisions: [] };
      for (const { date: executionOn, amount, cutoffPeriod } of dcaInstallments(schedule, from, today)) {
        if (quotaOrderDay(executionOn, cutoffPeriod ?? plan.cutoff) !== today) continue;
        // Any recorded outcome resolves this occurrence. Failed/cancelled
        // orders release capacity; successful orders are counted above.
        if (orders.some((order) => order.planId === plan.id && order.executionOn === executionOn)) continue;
        if (!plan.account || orderChannel(plan.account, plan.platformKey) !== plan.channel) uncertain = true;
        add(plan.symbol, plan.account, 0, amount, plan.platformKey);
      }
    }
    const recorded = sumMoney([...details.values()].map((detail) => detail.recorded));
    const scheduled = sumMoney([...details.values()].map((detail) => detail.scheduled));
    const status = node.channel === "direct" ? node.fund.directTradeStatus : node.fund.agencyTradeStatus;
    const verified = node.channel === "direct" ? node.fund.directStatus : node.fund.agencyStatus;
    const limits = members.flatMap(({ fund, channel }) => {
      const limit = channel === "direct" ? fund.directDailyLimit : fund.agencyDailyLimit;
      const valid = channel === "direct" ? fund.directStatus : fund.agencyStatus;
      const trade = channel === "direct" ? fund.directTradeStatus : fund.agencyTradeStatus;
      return valid === "verified" && trade === "limited" && limit != null && Number.isFinite(limit) && limit >= 0 ? [limit] : [];
    });
    const ownLimit = node.channel === "direct" ? node.fund.directDailyLimit : node.fund.agencyDailyLimit;
    const state = status === "paused" ? "paused" : uncertain || verified !== "verified" || status !== "limited" || ownLimit == null || !Number.isFinite(ownLimit) || ownLimit < 0 || !limits.length ? "unknown" : "ready";
    const balance = state === "ready" ? roundMoney(decimal(Math.min(...limits)).minus(recorded).minus(scheduled).toNumber()) : null;
    result[node.key] = { ownPlanCount: poolPlans.filter((plan) => plan.symbol === node.fund.code && plan.channel === node.channel).length,
      shared: members.length > 1, currency: node.fund.currency, state, remaining: balance == null ? null : Math.max(0, balance),
      excess: balance != null && balance < 0 ? -balance : 0, recorded, scheduled, details: [...details.values()] };
  }
  return result;
}
