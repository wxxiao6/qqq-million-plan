import { buildPersonalQuota, type PersonalQuotaFund, type QuotaOrder, type QuotaPlan } from "@/lib/personal-quota";
import { beijingTodayISO, shiftISO } from "@/lib/format";
import { scheduledMarketClosure } from "@/lib/us-stock-session";
import { sumMoney } from "@/lib/decimal";
import { planClosures, dcaRevisionsSql, readDcaSchedule, type StoredDcaSchedule } from "../dca/revision-storage";
import type { ReconcileD1 } from "../ledger/reconcile-d1";

/** User-scoped, bounded reads only. Opening the radar never posts DCA entries. */
export async function readPersonalQuota(db: ReconcileD1, userId: string, funds: PersonalQuotaFund[], today = beijingTodayISO(), calendar?: string) {
  let previous = shiftISO(today, -1);
  while (scheduledMarketClosure(previous)) previous = shiftISO(previous, -1);
  if (previous > shiftISO(today, -3)) previous = shiftISO(today, -3);
  const results = await db.batch([
    db.prepare(`SELECT p.id,p.symbol,f.currency,p.channel_kind AS channel,p.account,p.platform_key AS platformKey,p.amount,p.frequency,p.weekday,
      p.month_day AS monthDay,p.start_date AS startDate,p.imported_through AS importedThrough,p.cutoff_period AS cutoff,
      (SELECT json_group_array(json_object('executionOn',r.execution_on,'tDate',r.t_date,
        'outcome',r.outcome,'planned',r.planned_amount)) FROM dca_quota_reviews r
        WHERE r.plan_id=p.id AND (r.t_date=? OR r.execution_on BETWEEN ? AND ? OR r.t_date IS NULL)) AS reviews,
      p.month_day,p.start_date,p.cutoff_period,p.fee_kind,p.fee_value, p.first_t_date,p.first_t_source,p.first_application_on,p.first_execution_on,p.first_cutoff_period, ${dcaRevisionsSql("p")} AS revisions_json, ${planClosures(calendar)} AS closures_json
      FROM dca_plans p JOIN nasdaq_funds f ON f.code=p.symbol AND f.share_class=p.share_class
      WHERE p.user_id=? AND p.status='active' AND p.ended_at IS NULL AND f.venue='otc'`).bind(today, previous, today, ...(calendar ? [calendar] : []), userId),
    quotaOrderQuery(db, userId, today, previous, today),
  ]);
  const orders = mapQuotaOrders(results[1].results);
  const plans = (results[0].results as (Omit<QuotaPlan, "reviews"> & StoredDcaSchedule & { reviews: string })[])
    .map(row => ({ ...row, reviews: JSON.parse(row.reviews) as QuotaPlan["reviews"], schedule: readDcaSchedule(row) }));
  return buildPersonalQuota(funds, plans, orders, today);
}

function quotaOrderQuery(db: ReconcileD1, userId: string, today: string, previous: string, through: string) {
  return db.prepare(`SELECT p.id,p.symbol,f.currency,p.account,p.platform_key AS platformKey,p.dca_plan_id AS planId,
      COALESCE(p.execution_on,CASE WHEN p.dca_plan_id IS NOT NULL THEN p.recorded_on END) AS executionOn,
      COALESCE(p.t_date,r.t_date) AS tDate,p.cutoff_period AS cutoff,p.cash_debited,p.cost,p.fee_amount,p.status
      FROM positions p JOIN nasdaq_funds f ON f.code=p.symbol
      LEFT JOIN dca_plans d ON p.t_date IS NULL AND d.id=p.dca_plan_id AND d.user_id=p.user_id
      LEFT JOIN dca_quota_reviews r ON r.plan_id=d.id AND r.execution_on=COALESCE(p.execution_on,p.recorded_on)
      WHERE p.user_id=? AND p.id IN (
        SELECT id FROM positions WHERE user_id=? AND t_date BETWEEN ? AND ?
        UNION ALL SELECT id FROM positions WHERE user_id=? AND t_date IS NULL AND dca_plan_id IS NOT NULL
        UNION ALL SELECT id FROM positions WHERE user_id=? AND COALESCE(execution_on,recorded_on) BETWEEN ? AND ?
      ) AND COALESCE(p.execution_on,CASE WHEN p.dca_plan_id IS NOT NULL THEN p.recorded_on END) IS NOT NULL
      AND (COALESCE(p.t_date,r.t_date) BETWEEN ? AND ? OR COALESCE(p.execution_on,CASE WHEN p.dca_plan_id IS NOT NULL THEN p.recorded_on END) BETWEEN ? AND ?)
      ORDER BY p.id`).bind(userId, userId, today, through, userId, userId, previous, through, today, through, previous, through);
}

function mapQuotaOrders(rows: unknown[]): QuotaOrder[] {
  return (rows as (Omit<QuotaOrder, "cash"> & { cash_debited: number | null; cost: number; fee_amount: number })[])
    .map((row) => ({ ...row, cash: row.cash_debited ?? sumMoney([row.cost, row.fee_amount]) }));
}

/** Only existing orders which may still occupy this or a later T day. */
export async function readUpcomingQuotaOrders(db: ReconcileD1, userId: string, today: string) {
  let previous = shiftISO(today, -1);
  while (scheduledMarketClosure(previous)) previous = shiftISO(previous, -1);
  const [orders] = await db.batch([quotaOrderQuery(db, userId, today, previous, "9999-12-31")]);
  return mapQuotaOrders(orders.results);
}
