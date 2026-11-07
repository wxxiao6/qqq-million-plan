import { buildPersonalQuota, type PersonalQuotaFund, type QuotaOrder, type QuotaPlan } from "@/lib/personal-quota";
import { beijingTodayISO, shiftISO } from "@/lib/format";
import { sumMoney } from "@/lib/decimal";
import { deriveNextDebitDate } from "@/lib/dca";
import type { ReconcileD1 } from "../ledger/reconcile-d1";

/** User-scoped, bounded reads only. Opening the radar never posts DCA entries. */
export async function readPersonalQuota(db: ReconcileD1, userId: string, funds: PersonalQuotaFund[], today = beijingTodayISO()) {
  const results = await db.batch([
    db.prepare(`SELECT p.id,p.symbol,f.name,f.currency,p.channel_kind AS channel,p.account,p.amount,p.frequency,p.weekday,
      p.month_day AS monthDay,p.start_date AS startDate,p.imported_through AS importedThrough,p.cutoff_period AS cutoff
      FROM dca_plans p JOIN nasdaq_funds f ON f.code=p.symbol
      WHERE p.user_id=? AND p.status='active' AND p.ended_at IS NULL AND f.venue='otc'`).bind(userId),
    db.prepare(`SELECT p.id,p.symbol,f.currency,p.account,p.dca_plan_id AS planId,
      COALESCE(p.execution_on,CASE WHEN p.dca_plan_id IS NOT NULL THEN p.recorded_on END) AS executionOn,
      p.t_date AS tDate,p.cutoff_period AS cutoff,p.cash_debited,p.cost,p.fee_amount,p.status
      FROM positions p JOIN nasdaq_funds f ON f.code=p.symbol
      WHERE p.user_id=? AND COALESCE(p.execution_on,CASE WHEN p.dca_plan_id IS NOT NULL THEN p.recorded_on END) IS NOT NULL
      AND (p.t_date=? OR COALESCE(p.execution_on,CASE WHEN p.dca_plan_id IS NOT NULL THEN p.recorded_on END) BETWEEN ? AND ?)
      ORDER BY p.id`).bind(userId, today, shiftISO(today, -3), today),
    db.prepare(`SELECT dca_plan_id AS planId,COALESCE(execution_on,recorded_on) AS date
      FROM positions WHERE user_id=? AND dca_plan_id IS NOT NULL AND status IN ('pending','settled')
      AND COALESCE(execution_on,recorded_on) IS NOT NULL ORDER BY dca_plan_id,date`).bind(userId),
    db.prepare(`SELECT q.code, q.share_class AS shareClass, q.channel_kind AS channel, previous.status AS previousStatus,
      previous.daily_limit AS previousLimit, previous.effective_on AS previousEffectiveOn, previous.observed_at AS previousObservedAt
      FROM quota_current q JOIN nasdaq_funds f ON f.code=q.code AND f.share_class=q.share_class
      JOIN quota_observations previous ON previous.id=(
        SELECT old.id FROM quota_observations old
        WHERE old.code=q.code AND old.share_class=q.share_class AND old.channel_kind=q.channel_kind AND old.observed_at<q.observed_at
        ORDER BY old.observed_at DESC, old.id DESC LIMIT 1
      ) WHERE q.effective_on=? ORDER BY q.code,q.channel_kind`).bind(today),
  ]);
  const orders = (results[1].results as (Omit<QuotaOrder, "cash"> & { cash_debited: number | null; cost: number; fee_amount: number })[])
    .map((row) => ({ ...row, cash: row.cash_debited ?? sumMoney([row.cost, row.fee_amount]) }));
  const recordedDates = new Map<number, string[]>();
  for (const row of results[2].results as Array<{ planId: number; date: string }>) {
    recordedDates.set(row.planId, [...(recordedDates.get(row.planId) ?? []), row.date]);
  }
  const plans = (results[0].results as QuotaPlan[]).map((plan) => ({ ...plan, nextDebitDate: deriveNextDebitDate({
    frequency: plan.frequency, startDate: plan.startDate, weekday: plan.weekday, monthDay: plan.monthDay,
    recordedDates: recordedDates.get(plan.id) ?? [], accountedThrough: plan.importedThrough,
  }) }));
  return buildPersonalQuota(funds, plans, orders, today, results[3].results as import("@/lib/personal-quota").QuotaHistory[]);
}
