import { expect, it, vi } from 'vitest';
import { isolatedLedger } from '@/test/isolated-ledger';
import { localFundDatabase } from './database';
import { listNasdaqFunds } from './catalog';
import { ingestQuotaPayload } from './quota-ingestion';
import { readQuotaChanges } from './quota-changes';

const ledger = isolatedLedger();
vi.stubEnv('QUOTA_SOURCE_HOSTS', 'example.test');
const today = '2026-12-15';
function observe(day: string, limit: number, effectiveOn = day, hour = '01') {
  ingestQuotaPayload(ledger.db, { schemaVersion: 1, observedAt: `${day}T${hour}:00:00Z`, sourceProvider: 'fixture',
    items: [{ fundCode: '016452', shareClass: 'A', channel: 'agency', status: 'limited', dailyLimit: limit,
      currency: 'CNY', effectiveOn, sourceType: 'announcement_pdf', sourceUrl: `https://example.test/${day}.pdf` }] }, `sample-${day}-${hour}`);
}
function setup() {
  ledger.db.prepare("DELETE FROM quota_current WHERE code='016452' AND channel_kind='agency'").run();
  const row = listNasdaqFunds(ledger.db).find(fund => fund.code === '016452')!;
  return { ...row, agencyStatus: 'verified' as const, agencyTradeStatus: 'limited' as const, agencyDailyLimit: 500,
    agencyQuoteObservedAt: '2026-12-15T01:00:00Z', agencyQuoteEffectiveOn: today, agencyQuoteSourceUrl: 'https://example.test/today' };
}

it('compares the last applicable observation and ignores future notices, missing quotes and other currencies', async () => {
  const row = setup();
  observe('2026-12-11', 200);
  observe('2026-12-14', 1000);
  observe('2026-12-14', 50, '2026-12-16', '02');
  const db = localFundDatabase(ledger.db);
  expect(await readQuotaChanges(db, [row], today)).toMatchObject([{ code: '016452', day: '2026-12-14', channel: 'agency', before: '¥1,000', after: '¥500' }]);
  expect(await readQuotaChanges(db, [{ ...row, currency: 'USD' }], today)).toEqual([]);
  expect(await readQuotaChanges(db, [{ ...row, agencyQuoteObservedAt: null }], today)).toEqual([]);
  expect(await readQuotaChanges(db, [{ ...row, agencyDailyLimit: 1000 }], today)).toEqual([]);
  expect(await readQuotaChanges(db, [{ ...row, agencyTradeStatus: 'paused' }], today)).toMatchObject([{ after: '暂停申购' }]);
});
it('does not present an old or missing quote as a change', async () => {
  const row = setup();
  observe('2026-12-07', 1000);
  expect(await readQuotaChanges(localFundDatabase(ledger.db), [row], today)).toEqual([]);
});
