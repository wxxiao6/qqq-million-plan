import { expect, it } from 'vitest';
import { assessQuotaImpacts, quotaInstallment, type DatedQuotaRule } from './quota-impact';
import { planQuotaWarnings } from './plan-quota-warnings';
import { planLinks, reviewPlans } from './plan-review';

const date = '2026-12-15';
const plan = quotaInstallment({ id: 7, symbol: '016452', name: '测试基金', account: 'alipay', channelKind: 'agency' }, { date, amount: 800 });
const rule: DatedQuotaRule = { kind: 'daily', effectiveOn: date, sourceUrl: 'https://example.test/quote', currency: 'CNY', limit: 800, pool: null, state: 'limited', locator: null };
const context = { today: date, rules: { '016452:agency': [rule] } };
const tomorrow = '2026-12-16';
const next = { ...plan, date: tomorrow, quotaDate: tomorrow };

function review(rules: DatedQuotaRule[], installments = [next]) {
  const input = { today: date, rules: { '016452:agency': rules }, installments };
  const { assessments } = assessQuotaImpacts(input);
  return reviewPlans(assessments, planQuotaWarnings(input, [], []), input);
}

it('distinguishes known limits, missing evidence, open limits and other currencies', () => {
  const entries = [rule, null, { ...rule, limit: null, state: 'open' as const }, { ...rule, currency: 'USD' }];
  expect(reviewPlans(entries.map(rule => ({ plan, rule })), [], context).map(row => row.state)).toEqual(['within','unknown','unknown','unknown']);
  expect(review([rule], [plan])[0]).toMatchObject({ reason: '今日限额 ¥800', referenceOnly: false });
});

it('shows a verified daily limit without applying it to a future installment', () => {
  expect(review([rule])[0]).toMatchObject({
    state: 'unknown', reason: '今日限额 ¥800', rule: null, basis: rule, referenceOnly: true,
  });
  expect(review([{ ...rule, limit: 800.5 }])[0].reason).toBe('今日限额 ¥800.50');
  const announced = { ...rule, kind: 'announced' as const, effectiveOn: tomorrow, limit: 850 };
  expect(review([rule, announced])[0]).toMatchObject({
    state: 'within', reason: '本期限额内', rule: announced, basis: announced, referenceOnly: false,
  });
  expect(review([rule, { ...announced, limit: 50 }])[0]).toMatchObject({
    state: 'attention', reason: '计划超限', referenceOnly: false, warning: { excess: 750 },
  });
});

it('rejects stale, missing, cross-channel and invalid-platform references and keeps unknown limits separate', () => {
  for (const item of [review([]), review([{ ...rule, effectiveOn: '2026-12-14' }]),
    review([rule], [{ ...next, channelKind: 'direct', account: 'gf_direct' }])]) {
    expect(item[0]).toMatchObject({ state: 'unknown', reason: '该期额度待核实', referenceOnly: false });
    expect(item[0].basis).toBeUndefined();
  }
  expect(review([rule], [{ ...next, account: 'gf_direct' }])[0]).toMatchObject({ state: 'unknown', reason: '购买渠道需核对' });
  expect(review([{ ...rule, currency: 'USD' }])[0]).toMatchObject({ state: 'unknown', reason: '币种需核对' });
  expect(review([{ ...rule, state: 'open', limit: null }])[0]).toMatchObject({ state: 'unknown', reason: '上限未披露' });
});

it('keeps pauses, projected excess and same-day shared excess ahead of the daily label', () => {
  expect(review([{ ...rule, state: 'paused', limit: 0 }])[0]).toMatchObject({ state: 'attention', reason: '今日暂停申购' });
  expect(review([{ ...rule, limit: 750 }])[0]).toMatchObject({
    state: 'attention', reason: '按今日限额预计超限', referenceOnly: true, warning: { excess: 50 },
  });
  const shared = review([{ ...rule, pool: 'pool' }], [next, { ...next, id: 8, account: 'jd' }]);
  expect(shared.map(row => row.reason)).toEqual(['按今日共享限额预计超限', '按今日共享限额预计超限']);
});

it('keeps shared warnings attached to both plans even if they would fit individually', () => {
  const second = { ...plan, id: 8 };
  const warning = { rule, key: 'shared', plans: [plan, second], total: 1600, excess: 800, quotaDate: date, referenceOnly: false };
  const rows = reviewPlans([plan, second].map(plan => ({ plan, rule })), [warning], context);
  expect(rows.map(row => row.reason)).toEqual(['共用额度超限', '共用额度超限']);
});

it('retains the purchase channel in all personal drilldowns', () => {
  expect(planLinks(plan)).toMatchObject({ holdings: '/holdings?fund=016452&account=alipay', records: '/records?fund=016452&account=alipay' });
  expect(planLinks(plan).dca).toContain('planChannel=agency&platform=alipay&q=016452');
  const direct = quotaInstallment({ ...plan, account: 'gf_direct', channelKind:'direct' }, plan);
  expect(planLinks(direct).quota).toContain('channel=direct');
  expect(planLinks(direct).holdings).toContain('account=direct%3A__unknown__');
});
