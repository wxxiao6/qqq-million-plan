import type { PlanQuotaWarning } from './plan-quota-warnings';
import { hasValidQuotaPlatform, quotaImpactKey, type QuotaAssessment, type QuotaImpactContext } from './quota-impact';
import { formatMoney } from './format';
import { dcaFilterHref } from './dca-navigation';
import { purchaseAccountFilter } from './purchase-platform';

export const reviewLabels = { attention: '需核对', unknown: '待核实', within: '限额内' } as const;
export type ReviewState = keyof typeof reviewLabels;
export function reviewPlans(assessments: QuotaAssessment[], warnings: PlanQuotaWarning[],
  { today, rules }: Pick<QuotaImpactContext, 'today' | 'rules'>) {
  const byId = new Map<number, PlanQuotaWarning>();
  for (const warning of warnings) for (const member of warning.plans) {
    if (!byId.has(member.id)) byId.set(member.id, warning);
  }
  return assessments.map(({ plan, rule }) => {
    const warning = byId.get(plan.id);
    // Today's quote is display evidence only. Leave the future assessment and booking rules untouched.
    const legal = hasValidQuotaPlatform(plan);
    const reference = !warning && !rule && legal && plan.quotaDate > today
      ? rules[quotaImpactKey(plan.symbol, plan.channelKind)]?.find(r => r.kind === 'daily' && r.effectiveOn === today)
      : undefined;
    const basis = warning?.rule ?? rule ?? reference;
    const referenceOnly = warning?.referenceOnly ?? Boolean(reference);
    const state: ReviewState = warning || basis?.state === 'paused' ? 'attention'
      : referenceOnly || !basis || basis.currency !== 'CNY' || basis.limit == null ? 'unknown' : 'within';
    let reason: string;
    if (!legal) reason = '购买渠道需核对';
    else if (!basis) reason = '该期额度待核实';
    else if (basis.state === 'paused') reason = referenceOnly ? '今日暂停申购' : '暂停申购';
    else if (warning) {
      const shared = warning.plans.length > 1;
      reason = referenceOnly ? (shared ? '按今日共享限额预计超限' : '按今日限额预计超限')
        : shared ? '共用额度超限' : '计划超限';
    } else if (basis.currency !== 'CNY') reason = '币种需核对';
    else if (basis.limit == null) reason = '上限未披露';
    else if (basis.kind === 'daily') reason = `今日限额 ${formatMoney(basis.limit, Number.isInteger(basis.limit) ? 0 : 2)}`;
    else reason = '本期限额内';
    return { plan, rule, state, reason, warning, basis, referenceOnly };
  });
}
export type ReviewRow = ReturnType<typeof reviewPlans>[number];
export function planLinks(plan: QuotaAssessment['plan']) {
  const account = purchaseAccountFilter(plan.platform.key);
  const params = new URLSearchParams({ fund: plan.symbol });
  if (account) params.set('account', account);
  return {
    dca: dcaFilterHref({ status: 'active', query: plan.symbol, channel: plan.channelKind, detail: plan.platform.detail }) + '#dca-plans',
    holdings: `/holdings?${params}`,
    records: `/records?${params}`,
    quota: `/quota?type=all&channel=${plan.channelKind}&q=${plan.symbol}#quota-results`,
  };
}
