import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, expect, it, vi } from 'vitest';
import { POST } from './route';
import { getDb } from '@/server/db';
import { recordQuotaCollection, readQuotaDailyStatus } from '@/server/jobs/quota-status';
import { localFundDatabase } from '@/server/funds/database';

const dir = mkdtempSync(path.join(tmpdir(), 'quota-booking-'));
vi.stubEnv('P0_TEST_DB', path.join(dir, 'test.sqlite'));
vi.stubEnv('QUOTA_INGEST_TOKEN', 'fixture');
vi.stubEnv('QUOTA_SOURCE_HOSTS', 'pdf.dfcfw.com');
afterAll(() => { vi.useRealTimers(); rmSync(dir, {recursive:true, force:true}); });

it('books only after the trading day result, once per affordable channel, and skips closures and historical retries', async () => {
  vi.useFakeTimers({toFake:['Date']});
  const db = getDb();
  const plan = db.prepare(`INSERT INTO dca_plans(symbol,share_class,channel_kind,account,amount,frequency,start_date,status,updated_at)
    VALUES('016452','A',?,?,?,'daily','2026-11-24','active','2026-11-24')`);
  for (const [channel,account,amount] of [['direct','gf_direct',10],['agency','jd',10],['agency','alipay',30]]) plan.run(channel,account,amount);
  const send = async (day:string, channel:string, status:string) => {
    const body = {schemaVersion:1, sourceProvider:'test', observedAt:day+'T01:00:00Z',items:[{fundCode:'016452',shareClass:'A',channel,status,dailyLimit:status==='limited'?20:null,currency:'CNY',effectiveOn:'2026-11-24',sourceUrl:'https://pdf.dfcfw.com/test.pdf'}]};
    const res = await POST(new Request('https://test.invalid/api/ingestion/quota',{method:'POST',headers:{Authorization:'Bearer fixture','Idempotency-Key':day+channel},body:JSON.stringify(body)}));
    expect(await res.json()).toMatchObject({ok:true});
  };
  const records = () => db.prepare('SELECT execution_on, account FROM positions ORDER BY id').all();
  vi.setSystemTime(new Date('2026-11-26T02:00:00Z'));
  await send('2026-11-26','agency','open');
  expect(records()).toEqual([]);
  vi.setSystemTime(new Date('2026-11-27T02:00:00Z'));
  await send('2026-11-26','agency','open');
  await send('2026-11-27','direct','paused');
  expect(records()).toEqual([]);
  await send('2026-11-27','agency','limited');
  await send('2026-11-27','agency','limited');
  expect(records()).toEqual([{execution_on:'2026-11-27',account:'jd'}]);
  expect(db.prepare('SELECT SUM(invested_total) AS total FROM dca_plans').get()).toEqual({total:10});
  const now = new Date('2026-11-30T02:00:00Z'); vi.setSystemTime(now);
  const runId = crypto.randomUUID(), binding = localFundDatabase(db);
  await recordQuotaCollection(binding,{action:'start',runId},now);
  await recordQuotaCollection(binding,{action:'finish',runId,status:'collected',collectedCount:0,marketSession:{date:'2026-11-30',status:'closed',sourceUrl:'https://www.nyse.com/test'}},now);
  expect((await readQuotaDailyStatus(binding,now)).marketClosed).toBe(true);
  await send('2026-11-30','agency','open');
  expect(records()).toHaveLength(1);
  expect(db.prepare('SELECT execution_on,planned_amount,daily_limit,outcome FROM dca_quota_reviews').all())
    .toEqual([{execution_on:'2026-11-27',planned_amount:30,daily_limit:20,outcome:'pending'}]);
});
