import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isolatedLedger } from '@/test/isolated-ledger';
import { localFundDatabase } from '../funds/database';
import { reconcileDueDcaPlan } from '../ledger/recent-pending';
import { reconcileDueDcaPlanD1 } from '../ledger/reconcile-d1';
import { listQuotaReviews, resolveQuotaReview } from './quota-review';
import { createDcaPlanD1 } from './create-d1';

const fixture = isolatedLedger();
const day = '2026-11-30';
function setup() {
  const db = fixture.db;
  db.prepare("INSERT INTO users(id,email,password_hash,role,created_at) VALUES ('owner','owner@test','fixture','admin',?)").run(day);
  db.prepare(`INSERT INTO quota_ingestion_runs(idempotency_key,source_provider,observed_at,payload_hash,item_count,accepted_count,status,created_at)
    VALUES ('fixture','test',?,'fixture',2,2,'accepted',?)`).run(day,day);
  for (const [code,share] of [['000834','A'],['008971','C']]) {
    db.prepare(`INSERT INTO quota_observations(idempotency_key,code,share_class,channel_kind,status,daily_limit,currency,effective_on,observed_at,source_url,source_provider,created_at)
      VALUES ('fixture',?,?,'direct','limited',50,'CNY',?,?,'https://example.test/quote','test',?)`).run(code,share,day,day+'T01:00:00Z',day);
  }
  return localFundDatabase(db);
}
function plan(code: string, share: string) {
  return Number(fixture.db.prepare(`INSERT INTO dca_plans(symbol,share_class,channel_kind,account,amount,frequency,start_date,status,updated_at)
    VALUES (?,?,'direct','gf_direct',100,'daily',?,'active',?)`).run(code,share,day,day).lastInsertRowid);
}

describe('quota review lifecycle',()=>{
  it('retains both missed installments across retries and days, and independently resolves actual cash or no debit', async()=>{
    const db=setup(), a=plan('000834','A'), c=plan('008971','C');
    reconcileDueDcaPlan(a,day);
    await reconcileDueDcaPlanD1(db,c,day);
    await reconcileDueDcaPlanD1(db,c,day);
    const rows=await listQuotaReviews(db,'owner','2026-12-01');
    expect(rows.map(r=>[r.planId,r.planned,r.cap,r.cash])).toEqual([[a,100,50,null],[c,100,50,null]]);
    expect(await listQuotaReviews(db,'another',day)).toEqual([]);
    expect((await resolveQuotaReview(db,'another',{...rows[0],cash:40})).ok).toBe(false);
    expect((await resolveQuotaReview(db,'owner',{...rows[0],cash:40})).ok).toBe(true);
    expect((await resolveQuotaReview(db,'owner',{...rows[0],cash:45})).ok).toBe(false);
    expect((await resolveQuotaReview(db,'owner',{...rows[1],cash:null})).ok).toBe(true);
    expect(fixture.db.prepare('SELECT cash_debited,status,shares FROM positions').all()).toEqual([{cash_debited:40,status:'pending',shares:null}]);
    expect(fixture.db.prepare('SELECT next_debit_date,invested_total FROM dca_plans ORDER BY id').all()).toEqual([{next_debit_date:'2026-12-01',invested_total:40},{next_debit_date:'2026-12-01',invested_total:0}]);
    expect((await listQuotaReviews(db,'owner',day)).map(r=>r.outcome)).toEqual(['debited','not_debited']);
    expect((await listQuotaReviews(db,'owner','2026-12-01')).map(r=>[r.outcome,r.cash])).toEqual([['debited',40],['not_debited',null]]);
    expect(await listQuotaReviews(db,'another','2026-12-01')).toEqual([]);
    expect(await listQuotaReviews(db,'owner','2026-11-29')).toEqual([]);
  });
  it('recovers the two provisional debits in migration and corrects the same ledger IDs and net totals',async()=>{
    const db=setup();
    for (const [code,share] of [['000834','A'],['008971','C']]) {
      const id=plan(code,share);
      fixture.db.prepare("UPDATE dca_plans SET invested_total=1950,next_debit_date='2026-12-01' WHERE id=?").run(id);
      fixture.db.prepare(`INSERT INTO positions(account,exposure,symbol,cost,status,note,recorded_on,execution_on,updated_at,dca_plan_id,cash_debited,fee_amount,cutoff_period,order_origin,auto_generated)
        VALUES ('gf_direct','nasdaq',?,50,'pending','按当日直销上限补记，实际扣款待核对',?,?,?,?,50,0,'before_15','dca',1)`).run(code,day,day,day,id);
    }
    fixture.db.exec('DROP TABLE dca_quota_reviews');
    fixture.db.exec(readFileSync('db/migrations/054_dca_quota_reviews.sql','utf8'));
    const [a,c]=await listQuotaReviews(db,'owner',day);
    expect([a.cash,c.cash,a.planned,c.cap]).toEqual([50,50,100,50]);
    expect((await resolveQuotaReview(db,'owner',{...a,cash:45,version:'stale'})).ok).toBe(false);
    expect((await resolveQuotaReview(db,'owner',{...a,cash:45})).ok).toBe(true);
    expect((await resolveQuotaReview(db,'owner',{...c,cash:null})).ok).toBe(true);
    expect(fixture.db.prepare('SELECT id,status,cash_debited FROM positions ORDER BY id').all()).toEqual([{id:a.recordId,status:'pending',cash_debited:45},{id:c.recordId,status:'cancelled',cash_debited:50}]);
    expect(fixture.db.prepare('SELECT invested_total FROM dca_plans ORDER BY id').all()).toEqual([{invested_total:1945},{invested_total:1900}]);
  });
  it('also preserves an over-limit installment at plan creation without treating the cap as a debit',async()=>{
    const db=setup();
    const result=await createDcaPlanD1(db,{symbol:'000834',shareClass:'A',channelKind:'direct',account:'gf_direct',amount:100,frequency:'daily',startDate:day},day,'owner');
    expect(result).toMatchObject({ok:true});
    expect(await listQuotaReviews(db,'owner',day)).toMatchObject([{planned:100,cap:50,cash:null}]);
  });
});
