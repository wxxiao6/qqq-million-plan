import { shiftISO } from "./format";
import type { DcaPlanView } from "./dca";
import { assessQuotaImpacts, nextQuotaInstallments, quotaImpactKey, type QuotaImpact, type QuotaImpactContext, type QuotaInstallment } from "./quota-impact";

export type PlanQuotaWarning = QuotaImpact & { referenceOnly: boolean };

/** A change can take effect after the next debit. Check the first scheduled
 * occurrence under each announced rule, using that date's revised terms. */
export function planQuotaWarnings({ today, rules, installments }: QuotaImpactContext,
  plans: DcaPlanView[], records: Parameters<typeof nextQuotaInstallments>[1]) {
  const platforms = new Map(installments.map(item => [item.id, item.platform]));
  const dates = new Set<string>();
  for (const item of installments) {
    for (const rule of rules[quotaImpactKey(item.symbol, item.channelKind)] ?? []) {
      if (rule.kind === "announced" && rule.effectiveOn > item.quotaDate) dates.add(rule.effectiveOn);
    }
  }
  const warnings: PlanQuotaWarning[] = [];
  const seen = new Set<string>();
  function add(impacts: QuotaImpact[], referenceOnly: boolean) {
    for (const impact of impacts) {
      const key = JSON.stringify([impact.rule.sourceUrl, impact.rule.effectiveOn, impact.rule.state,
        impact.rule.limit, impact.plans.map(plan => plan.id).sort()]);
      if (seen.has(key)) continue;
      seen.add(key);
      warnings.push({ ...impact, referenceOnly });
    }
  }
  const next = assessQuotaImpacts({ today, rules, installments });
  add(next.impacts, false);
  for (const date of [...dates].sort()) {
    // An after-cutoff Friday order can consume Monday's limit. Pick each plan's
    // first applicable quota day rather than starting at the announcement date.
    const future = new Map<number, QuotaInstallment>();
    for (let offset = -3; offset <= 0; offset++) {
      const from = shiftISO(date, offset);
      if (from < today) continue;
      for (const item of nextQuotaInstallments(plans, records, from)) {
        if (item.quotaDate < date || future.has(item.id)) continue;
        future.set(item.id, { ...item, platform: platforms.get(item.id) ?? item.platform });
      }
    }
    add(assessQuotaImpacts({ today, rules, installments: [...future.values()] }).impacts, false);
  }
  // A daily quote is not evidence for a future order. Flag a mismatch for review
  // separately, without changing the actual assessment or projecting a debit.
  const upcoming = next.assessments.filter(({ plan, rule }) => !rule && plan.quotaDate > today);
  for (const date of new Set(upcoming.map(({ plan }) => plan.quotaDate))) {
    const sameDay = upcoming.filter(({ plan }) => plan.quotaDate === date).map(({ plan }) => plan);
    const daily = Object.fromEntries(sameDay.map(plan => {
      const key = quotaImpactKey(plan.symbol, plan.channelKind);
      return [key, (rules[key] ?? []).filter(rule => rule.kind === "daily" && rule.effectiveOn === today)];
    }));
    add(assessQuotaImpacts({ today: date, rules: daily, installments: sameDay }).impacts, true);
  }
  return warnings.sort((a, b) => Number(a.referenceOnly) - Number(b.referenceOnly) || a.quotaDate.localeCompare(b.quotaDate));
}
