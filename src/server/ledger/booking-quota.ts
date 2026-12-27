import { decimal, roundMoney } from "@/lib/decimal";
import { investedTotalDeltaSql } from "@/lib/sql-money";
import { subscriptionDate, type TDateSource } from "@/lib/subscription-date";

type Value = number | string | null;
export type LedgerCommand = { sql: string; values: Value[] };
type Due = { date: string; applicationOn?: string; tDate?: string; tDateSource?: TDateSource | null; amount: number; fee: number; cutoffPeriod: "before_15" | "after_15" };
export type PlanKey = { sql: string; values: Value[] };
export const existingPlan = (id: number): PlanKey => ({ sql: "?", values: [id] });

/** Both the local transaction and the cloud batch use the same booking commands.
 * A quota exception occupies its period, but does not imply a debit. */
export function bookingCommands(plan: PlanKey, due: Due[], now: string, closedDays?: string[]) {
  const commands: LedgerCommand[] = [];
  const command = (sql: string, ...values: Value[]) => commands.push({ sql, values });
  for (const { date, amount, fee, cutoffPeriod, applicationOn, tDate: attributed, tDateSource = "inferred" } of due) {
    const cost = roundMoney(decimal(amount).minus(fee));
    const tDate = attributed ?? subscriptionDate(date, cutoffPeriod, closedDays);
    command(`INSERT INTO dca_quota_reviews(plan_id,execution_on,planned_amount,daily_limit,t_date)
      SELECT p.id,?,?,q.daily_limit,? FROM dca_plans p JOIN dca_booking_quotes q
        ON q.code=p.symbol AND q.share_class=p.share_class AND q.channel_kind=p.channel_kind
      WHERE p.id=${plan.sql} AND q.applies_on=?
        AND NOT EXISTS (SELECT 1 FROM positions x WHERE x.dca_plan_id=p.id AND COALESCE(x.execution_on,x.recorded_on)=?)
        AND q.observed_at=(SELECT MAX(b.observed_at) FROM dca_booking_quotes b WHERE b.code=p.symbol
          AND b.share_class=p.share_class AND b.channel_kind=p.channel_kind AND b.applies_on=q.applies_on)
        AND q.status='limited' AND q.daily_limit<?
      ON CONFLICT(plan_id,execution_on) DO NOTHING`, date, amount, tDate, ...plan.values, tDate, date, amount);
    command(`INSERT INTO positions (account,exposure,symbol,shares,cost,status,note,recorded_on,execution_on,application_on,recorded_at,
        updated_at,dca_plan_id,cash_debited,fee_amount,cutoff_period,t_date,t_date_source,order_origin,auto_generated,platform_key,user_id)
      SELECT p.account,'nasdaq',p.symbol,NULL,?,'pending','定投计划自动记账',?,?,?,?,?,p.id,?,?,?,?,?,'dca',1,p.platform_key,p.user_id
      FROM dca_plans p JOIN nasdaq_funds f ON f.code=p.symbol AND f.share_class=p.share_class
        AND f.currency='CNY' AND f.market_type='otc'
      WHERE p.id=${plan.sql} AND p.status='active' AND p.ended_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM positions x WHERE x.dca_plan_id=p.id AND COALESCE(x.execution_on,x.recorded_on)=?)
        AND NOT EXISTS (SELECT 1 FROM dca_quota_reviews r WHERE r.plan_id=p.id AND r.execution_on=?)`,
      cost, date, date, applicationOn ?? date, now, now, amount, fee, cutoffPeriod, tDate, tDateSource, ...plan.values, date, date);
    command(`UPDATE dca_plans SET invested_total=${investedTotalDeltaSql()},updated_at=?
      WHERE id=${plan.sql} AND changes()=1`, cost, now, ...plan.values);
  }
  return commands;
}
