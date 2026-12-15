import { expect, it } from 'vitest';
import { quotaInstallment, type DatedQuotaRule } from './quota-impact';
import { planLinks, reviewPlans } from './plan-review';

const date = '2026-12-15';
const plan = quotaInstallment({ id: 7, symbol: '016452', name: '测试基金', account: 'alipay', channelKind: 'agency' }, { date, amount: 800 });
const rule: DatedQuotaRule = { kind: 'daily', effectiveOn: date, sourceUrl: 'https://example.test/quote', currency: 'CNY', limit: 800, pool: null, state: 'limited', locator: null };

it('distinguishes known limits, missing evidence, open limits and other currencies', () => {
  const entries = [rule, null, { ...rule, limit: null, state: 'open' as const }, { ...rule, currency: 'USD' }];
  expect(reviewPlans(entries.map(rule => ({ plan, rule })), []).map(row => row.state)).toEqual(['within','unknown','unknown','unknown']);
});

it('keeps shared warnings attached to both plans even if they would fit individually', () => {
  const second = { ...plan, id: 8 };
  const warning = { rule, key: 'shared', plans: [plan, second], total: 1600, excess: 800, quotaDate: date, referenceOnly: false };
  const rows = reviewPlans([plan, second].map(plan => ({ plan, rule })), [warning]);
  expect(rows.map(row => row.reason)).toEqual(['共用额度超限', '共用额度超限']);
  expect(reviewPlans([{ plan, rule: null }], [{ ...warning, referenceOnly: true }])[0].reason).toBe('按今日规则需复核');
});

it('retains the purchase channel in all personal drilldowns', () => {
  expect(planLinks(plan)).toMatchObject({ holdings: '/holdings?fund=016452&account=alipay', records: '/records?fund=016452&account=alipay' });
  expect(planLinks(plan).dca).toContain('planChannel=agency&platform=alipay&q=016452');
  const direct = quotaInstallment({ ...plan, account: 'gf_direct', channelKind:'direct' }, plan);
  expect(planLinks(direct).quota).toContain('channel=direct');
  expect(planLinks(direct).holdings).toContain('account=direct%3A__unknown__');
});
