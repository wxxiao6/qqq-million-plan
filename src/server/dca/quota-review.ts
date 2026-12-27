import { subscriptionDate } from '@/lib/subscription-date';
import { calculateDcaFee } from '@/lib/dca';
import { dcaTermsOn } from '@/lib/dca-schedule';
import { decimal, isMoneyAmount, roundMoney } from '@/lib/decimal';
import { beijingTodayISO, isISODate } from '@/lib/format';
import { investedTotalDeltaSql } from '@/lib/sql-money';
import { autoEstimateStatement, type ReconcileD1 } from '../ledger/reconcile-d1';
import { closuresSql, dcaRevisionsSql, readDcaSchedule, type StoredDcaSchedule } from './revision-storage';
import { correctDcaExecutionD1 } from './write-d1';

export type QuotaReview = {
  planId: number; date: string; tDate: string | null; name: string; symbol: string; channel: string; planned: number; cap: number;
  outcome: 'pending' | 'debited' | 'not_debited'; cash: number | null; recordId: number | null; version: string | null;
};
// Keep historical provisional records attached to the same review.
const from = `FROM dca_quota_reviews r JOIN dca_plans p ON p.id=r.plan_id
  LEFT JOIN positions x ON x.id=(SELECT a.id FROM positions a WHERE a.dca_plan_id=p.id AND a.execution_on=r.execution_on
    AND a.user_id=p.user_id AND a.status IN ('pending','settled') ORDER BY a.id DESC LIMIT 1)`;

export async function listQuotaReviews(db: ReconcileD1, userId: string, today: string) {
  const [rows] = await db.batch([db.prepare(`SELECT p.id AS planId,r.execution_on AS date,r.t_date AS tDate,f.name,p.symbol,p.channel_kind AS channel,
    r.planned_amount AS planned,r.daily_limit AS cap,r.outcome,x.cash_debited AS cash,x.id AS recordId,x.updated_at AS version
    ${from} JOIN nasdaq_funds f ON f.code=p.symbol WHERE p.user_id=? AND r.execution_on<=? AND (r.outcome='pending' OR r.execution_on=?)
    ORDER BY r.execution_on DESC,p.id`).bind(userId, today, today)]);
  return rows.results as QuotaReview[];
}
export type ReviewInput = Pick<QuotaReview, 'planId' | 'date' | 'recordId' | 'version'> & { cash: number | null };
const stale = { ok: false as const, error: '这期记录已变更，请刷新后核对。' };

/** A user's debit confirmation, its ledger delta and the review outcome commit together. Never move the schedule. */
export async function resolveQuotaReview(db: ReconcileD1, userId: string, input: ReviewInput) {
  const { planId, date, cash, recordId, version } = input;
  if (!Number.isSafeInteger(planId) || !isISODate(date) || (cash !== null && (!isMoneyAmount(cash) || cash <= 0 || !Number.isSafeInteger(Math.round(cash * 100)))))
    return { ok: false as const, error: '请输入大于零且最多两位小数的实际扣款金额。' };
  const bind = (sql: string, ...args: (string | number | null)[]) => db.prepare(sql).bind(...args);
  const where = `WHERE p.user_id=? AND p.id=? AND r.execution_on=? AND r.outcome='pending' AND x.id IS ? AND x.updated_at IS ?
    AND (SELECT COUNT(*) FROM positions a WHERE a.dca_plan_id=p.id AND a.execution_on=r.execution_on AND a.status IN ('pending','settled'))=CASE WHEN x.id IS NULL THEN 0 ELSE 1 END`;
  const args = [userId, planId, date, recordId, version] as const;
  const [rows] = await db.batch([bind(`SELECT p.*,r.t_date AS tDate,${dcaRevisionsSql('p')} AS revisions_json, ${closuresSql()} AS closures_json,x.cash_debited AS cash,x.fee_amount AS fee,x.auto_generated AS auto,x.status AS record_status
    ${from} ${where}`, ...args)]);
  const plan = rows.results[0] as StoredDcaSchedule & { symbol: string; tDate: string | null; account: string; platform_key: string | null; cash: number | null; fee: number | null; auto: number | null; record_status: string | null; updated_at: string } | undefined;
  if (!plan) return stale;
  const schedule = readDcaSchedule(plan);
  const terms = dcaTermsOn(schedule, date);
  const fee = cash === null || cash === plan.cash ? plan.fee ?? 0 : calculateDcaFee(cash, terms.feeKind, terms.feeValue);
  if (cash !== null && fee >= cash) return { ok: false as const, error: '手续费不能大于等于实际扣款。' };
  const statements = [bind(`INSERT INTO app_kv(key,value) SELECT '__quota_review_guard__',NULL WHERE NOT EXISTS
    (SELECT 1 ${from} ${where} AND p.updated_at=? AND p.schedule_revision=?)`, ...args, plan.updated_at, plan.schedule_revision ?? 0),
  bind(`UPDATE dca_quota_reviews SET outcome=? WHERE plan_id=? AND execution_on=?`, cash === null ? 'not_debited' : 'debited', planId, date)];
  const now = new Date();
  if (recordId !== null && (cash !== plan.cash || plan.auto)) {
    if (plan.record_status === 'settled' && !plan.auto) return { ok: false as const, error: '已有确认份额，请先在账本核对持仓记录。' };
    return correctDcaExecutionD1(db, { id: recordId, cashDebited: cash ?? plan.cash!, feeAmount: fee, outcome: cash === null ? 'cancelled' : 'keep' }, statements);
  }
  if (recordId === null && cash !== null) {
    const cost = roundMoney(decimal(cash).minus(fee));
    const first = schedule.first?.executionOn === date ? schedule.first : undefined;
    const cutoff = first?.cutoff ?? terms.cutoffPeriod ?? 'before_15';
    const tDate = plan.tDate ?? first?.tDate ?? subscriptionDate(date, cutoff, schedule.closedDays);
    if (tDate < (first?.day ?? date)) return { ok: false as const, error: '申购归属日不能早于实际申请日' };
    statements.push(bind(`INSERT INTO positions (account,exposure,symbol,shares,cost,status,note,recorded_on,execution_on,application_on,updated_at,dca_plan_id,
      cash_debited,fee_amount,cutoff_period,t_date,t_date_source,recorded_at,order_origin,platform_key,user_id) VALUES (?,'nasdaq',?,NULL,?,'pending','限额核对：已确认扣款',?,?,?,?,?,?,?,?,?,?,?,'dca',?,?)`,
      plan.account, plan.symbol, cost, date, date, first?.day ?? date, now.toISOString(), planId, cash, fee, cutoff, tDate, first ? first.source : "inferred", now.toISOString(), plan.platform_key, userId),
      bind(`UPDATE dca_plans SET invested_total=${investedTotalDeltaSql()},updated_at=? WHERE id=?`, cost, now.toISOString(), planId),
      autoEstimateStatement(db, plan.symbol, beijingTodayISO(now), now.toISOString()));
  }
  try { await db.batch(statements); return { ok: true as const }; } catch { return stale; }
}
