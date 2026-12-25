import type { PlanQuotaWarning } from './plan-quota-warnings';
import type { QuotaAssessment } from './quota-impact';
import { dcaFilterHref } from './dca-navigation';
import { purchaseAccountFilter } from './purchase-platform';

export const reviewLabels = { attention: '需核对', unknown: '待核实', within: '限额内' } as const;
export type ReviewState = keyof typeof reviewLabels;
export function reviewPlans(assessments: QuotaAssessment[], warnings: PlanQuotaWarning[]) {
  const byId = new Map<number, PlanQuotaWarning>();
  for (const warning of warnings) for (const member of warning.plans) {
    if (!byId.has(member.id)) byId.set(member.id, warning);
  }
  return assessments.map(({ plan, rule }) => {
    const warning = byId.get(plan.id);
    const state: ReviewState = warning || rule?.state === 'paused' ? 'attention'
      : !rule || rule.currency !== 'CNY' || rule.limit == null ? 'unknown' : 'within';
    const reason = warning ? warning.referenceOnly ? '按今日规则需复核' : warning.rule.state === 'paused' ? '暂停申购'
      : warning.plans.length > 1 ? '共用额度超限' : '计划超限'
      : rule?.state === 'paused' ? '暂停申购' : !rule ? '缺少适用额度' : rule.currency !== 'CNY' ? '币种需核对'
      : rule.limit == null ? '上限未披露' : '本期限额内';
    return { plan, rule, state, reason, warning };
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
