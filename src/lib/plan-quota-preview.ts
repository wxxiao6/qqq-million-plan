import type { DcaPlanView } from "./dca";
import { nextDcaInstallment, nextDcaScheduleInstallment, type DcaScheduleRevision } from "./dca-schedule";
import { decimal, roundMoney, sumMoney } from "./decimal";
import { shiftISO } from "./format";
import { quotaPoolUsage, type QuotaOrder, type QuotaPlan } from "./personal-quota";
import { hasValidQuotaPlatform, quotaImpactKey, quotaInstallment, ruleOn, type QuotaImpactContext, type QuotaInstallment } from "./quota-impact";

export type PlanQuotaContext = QuotaImpactContext & {
  plans: DcaPlanView[];
  orders: QuotaOrder[];
  reviews: { planId: number; date: string; tDate: string | null; planned: number; outcome: "pending" | "debited" | "not_debited" }[];
};

function assessPeriod(context: PlanQuotaContext, plans: DcaPlanView[], item: QuotaInstallment, shareClass: string) {
  const { today, rules, orders, reviews } = context;
  const { quotaDate } = item;
  const key = quotaImpactKey(item.symbol, item.channelKind);
  const rule = ruleOn(rules[key] ?? [], quotaDate, today);
  const unknown = { item, rule: null, recorded: null, total: null, balance: null };
  if (!rule || (rule.kind === "daily" && rule.effectiveOn !== today) || rule.currency !== "CNY" || (rule.shareClass && rule.shareClass !== shareClass) || !hasValidQuotaPlatform(item)) return unknown;
  const members = new Set([key]);
  if (rule.pool) {
    for (const [cell, candidates] of Object.entries(rules)) {
      const peer = ruleOn(candidates, quotaDate, today);
      if (peer?.pool !== rule.pool || peer.currency !== rule.currency || peer.state !== rule.state) continue;
      if (peer.limit !== rule.limit) return unknown;
      members.add(cell);
    }
  }
  const group: QuotaPlan[] = [];
  for (const plan of plans) {
    const cell = quotaImpactKey(plan.symbol, plan.channelKind);
    if (plan.status !== "active" || !members.has(cell)) continue;
    const peer = ruleOn(rules[cell] ?? [], quotaDate, today);
    if (peer?.shareClass && peer.shareClass !== plan.shareClass) return unknown;
    // A settled review can have no ledger order. Don't resurrect a date the
    // schedule has already passed, including a Friday whose T is Monday.
    const through = plan.nextDebitDate ? shiftISO(plan.nextDebitDate, -1) : null;
    group.push({
      ...plan, currency: rule.currency, channel: plan.channelKind, cutoff: plan.cutoffPeriod ?? "before_15",
      importedThrough: through ?? plan.importedThrough ?? null,
      reviews: reviews.filter(r => r.planId === plan.id).map(r => ({ ...r, executionOn: r.date })),
    });
  }
  const usage = quotaPoolUsage(members, rule.currency, group, orders, quotaDate);
  if (usage.uncertain) return { ...unknown, rule };
  const total = sumMoney([usage.scheduled, usage.recorded]);
  const balance = rule.state === "limited" && rule.limit != null ? roundMoney(decimal(rule.limit).minus(total)) : null;
  return { item, rule, recorded: usage.recorded, total, balance };
}

export type QuotaPeriod = ReturnType<typeof assessPeriod>;

/** Read-only projection. Saving replaces any pending revision, keeping settled terms and handled occurrences. */
export function planQuotaPreview(context: PlanQuotaContext, plan: DcaPlanView, revision?: DcaScheduleRevision) {
  const { today, plans, orders, reviews } = context;
  const existing = context.installments.find(item => item.id === plan.id);
  if (!existing || plan.status !== "active") return [];
  const handled = [
    ...(plan.handledDates ?? []),
    ...orders.filter(order => order.planId === plan.id).map(order => order.executionOn),
    ...reviews.filter(r => r.planId === plan.id).map(r => r.date),
  ];
  if (!revision) {
    // Pausing reconciles dues through today. Show the original schedule for
    // the first later occurrence which would be skipped while still paused.
    const periods = [existing];
    if (existing.date === today) {
      const affected = nextDcaInstallment(plan, shiftISO(today, 1), handled);
      if (affected) periods.push(quotaInstallment(plan, affected, existing.platform));
    }
    return periods.map(period => assessPeriod(context, plans, period, plan.shareClass));
  }
  const current = plan.schedule ?? { base: plan, revisions: [] };
  const schedule = { ...current, revisions: [...current.revisions.filter(r => r.effectiveOn <= today), revision] };
  // Replacing future cadence can bring a date forward. Today and earlier
  // never change, even when the old schedule has already advanced past today.
  const from = existing.date > today ? shiftISO(today, 1) : today;
  const start = plan.importedThrough && plan.importedThrough >= from ? shiftISO(plan.importedThrough, 1) : from;
  const next = nextDcaScheduleInstallment(schedule, start, handled);
  const changed = nextDcaScheduleInstallment(schedule, revision.effectiveOn > start ? revision.effectiveOn : start, handled);
  if (!next || !changed) return [];
  const nextDebitDate = plan.nextDebitDate && plan.nextDebitDate < today ? plan.nextDebitDate : next.date;
  const revised = { ...plan, schedule, nextDebitDate };
  const projected = plans.map(p => p.id === plan.id ? revised : p);
  const periods = next.date === changed.date ? [changed] : [next, changed];
  return periods.map(period => assessPeriod(context, projected, quotaInstallment(revised, period, existing.platform), plan.shareClass));
}
