import { bookingCommands, existingPlan, type LedgerCommand } from "./booking-quota";
import { calculateDcaFee, type DcaFeeKind, type DcaFrequency } from "@/lib/dca";
import { beijingTodayISO, isISODate, shiftISO } from "@/lib/format";
import { dcaInstallments } from "@/lib/dca-schedule";
import { closuresSql, dcaRevisionsSql, readDcaSchedule, type StoredDcaSchedule } from "../dca/revision-storage";

export type D1Statement = { bind(...values: (string | number | null)[]): D1Statement };
export type ReconcileD1 = { prepare(sql: string): D1Statement; batch(statements: D1Statement[]): Promise<Array<{ results: unknown[] }>> };
export type ReconcilePlan = StoredDcaSchedule & {
  id: number; symbol: string; account: string | null; platform_key?: string | null; user_id?: string | null; start_date: string; frequency: DcaFrequency;
  weekday: number | null; month_day: number | null; amount: number; fee_kind: DcaFeeKind | null;
  fee_value: number | null; cutoff_period: string; imported_through: string | null;
  status: string; ended_at: string | null; invested_total: number; updated_at: string;
};

type QueryResult = { results: unknown[] };

function reconciliationQueries(db: ReconcileD1, planId: number): D1Statement[] {
  return [
    db.prepare(`SELECT id,first_t_date,first_t_source,first_application_on,first_execution_on,first_cutoff_period,symbol,account,platform_key,user_id,start_date,frequency,weekday,month_day,amount,fee_kind,fee_value,cutoff_period,imported_through,status,ended_at,invested_total,updated_at,schedule_revision,
      ${dcaRevisionsSql("p")} AS revisions_json, ${closuresSql()} AS closures_json FROM dca_plans p WHERE id=? AND exposure='nasdaq'`).bind(planId),
    db.prepare("SELECT f.code FROM nasdaq_funds f JOIN dca_plans p ON p.symbol=f.code WHERE p.id=? AND f.currency='CNY' AND f.share_class=p.share_class AND f.market_type='otc'").bind(planId),
    db.prepare(`SELECT 1 FROM dca_plans other JOIN dca_plans current ON current.id=?
      WHERE other.id<>current.id AND other.exposure='nasdaq' AND other.symbol=current.symbol
      AND COALESCE(other.platform_key,other.account)=COALESCE(current.platform_key,current.account) AND other.ended_at IS NULL LIMIT 1`).bind(planId),
  ];
}

/** Reconcile one plan in a D1 transaction. A stale plan causes the batch to
 * abort rather than applying a calculation based on outdated plan terms. */
export async function prepareDcaReconciliationD1(db: ReconcileD1, planId: number, today = beijingTodayISO(), transition?: "active" | "paused" | "ended", loaded?: QueryResult[]) {
  if (!Number.isInteger(planId) || planId <= 0 || !isISODate(today)) throw new Error("定投计划或日期不合法");
  const prepare = (sql: string, ...args: (string | number | null)[]) => db.prepare(sql).bind(...args);
  const [plans, funds, duplicates] = loaded ?? await db.batch(reconciliationQueries(db, planId));
  const original = plans.results[0] as ReconcilePlan | undefined;
  if (!original) { if (transition) throw new Error("找不到该定投计划"); return; }
  if (original.ended_at) { if (transition) throw new Error("计划已结束，无法更改状态"); return; }
  if (!transition && original.status !== "active") return;
  const resume = original.status === "paused" && transition === "active";
  if (resume && duplicates.results.length) throw new Error("该购买平台已存在此基金的定投计划，请先处理重复计划");
  const reconcile = !transition || (original.status === "active" && transition !== "active") || resume;
  const yesterday = shiftISO(today, -1);
  const plan = resume ? { ...original, imported_through: original.imported_through && original.imported_through > yesterday ? original.imported_through : yesterday } : original;
  if (reconcile && !plan.account) throw new Error(`${plan.symbol} 定投计划缺少购买账户`);
  const from = plan.imported_through ? shiftISO(plan.imported_through, 1) : plan.start_date;
  const schedule = readDcaSchedule(plan);
  const installments = dcaInstallments(schedule, from);
  const due = [];
  let next = installments.next().value;
  while (reconcile && next && next.date <= today) {
    const fee = calculateDcaFee(next.amount, next.feeKind, next.feeValue);
    if (!funds.results.length || !plan.account || !["alipay", "gf_direct", "cmb", "jd", "other"].includes(plan.account) ||
        !Number.isFinite(next.amount) || next.amount <= 0 || !Number.isFinite(fee) || fee < 0 || fee >= next.amount ||
        (next.cutoffPeriod !== "before_15" && next.cutoffPeriod !== "after_15")) throw new Error(`${plan.symbol} 定投计划数据不合法`);
    due.push({ ...next, fee, cutoffPeriod: next.cutoffPeriod });
    if (due.length > 1000) throw new Error("待补记期数过多，请分批处理");
    next = installments.next().value;
  }
  const date = next?.date ?? null;
  const now = new Date().toISOString();
  // value is NOT NULL. This statement writes nothing when the plan matches;
  // otherwise the constraint violation rolls back the entire batch.
  const statements = [prepare(`INSERT INTO app_kv(key,value) SELECT '__dca_plan_guard__', NULL
    WHERE NOT EXISTS (SELECT 1 FROM dca_plans WHERE id=? AND exposure='nasdaq' AND symbol IS ? AND account IS ? AND platform_key IS ? AND user_id IS ?
      AND start_date IS ? AND frequency IS ? AND weekday IS ? AND month_day IS ? AND amount IS ?
      AND fee_kind IS ? AND fee_value IS ? AND cutoff_period IS ? AND imported_through IS ?
      AND status IS ? AND ended_at IS NULL AND invested_total IS ? AND updated_at IS ? AND schedule_revision=?
      AND (?=0 OR EXISTS (SELECT 1 FROM nasdaq_funds WHERE code=? AND currency='CNY')))`,
    planId, original.symbol, original.account, original.platform_key ?? null, original.user_id ?? null, original.start_date, original.frequency, original.weekday, original.month_day, original.amount,
    original.fee_kind, original.fee_value, original.cutoff_period, original.imported_through, original.status, original.invested_total, original.updated_at, original.schedule_revision ?? 0, due.length, original.symbol)];
  if (resume) {
    statements.push(prepare(`INSERT INTO app_kv(key,value) SELECT '__dca_duplicate_guard__', NULL WHERE EXISTS (
      SELECT 1 FROM dca_plans other WHERE other.id<>? AND other.exposure='nasdaq' AND other.symbol=? AND COALESCE(other.platform_key,other.account) IS ? AND other.ended_at IS NULL)`,
      planId, plan.symbol, plan.platform_key ?? plan.account));
    statements.push(prepare("UPDATE dca_plans SET status='active',ended_at=NULL,imported_through=?,updated_at=? WHERE id=?", plan.imported_through, now, planId));
  }
  for (const { sql, values } of bookingCommands(existingPlan(planId), due, now, schedule.closedDays)) {
    statements.push(prepare(sql, ...values));
  }
  if (reconcile) {
    statements.push(prepare("UPDATE dca_plans SET imported_through=?, next_debit_date=? WHERE id=?",
      plan.imported_through && plan.imported_through > today ? plan.imported_through : today, date, planId));
    statements.push(autoEstimateStatement(db, plan.symbol, today, now));
  }
  if (transition && !resume) statements.push(prepare("UPDATE dca_plans SET status=?,ended_at=?,updated_at=? WHERE id=?",
    transition === "active" ? "active" : "paused", transition === "ended" ? now : null, now, planId));
  if (transition === "ended") {
    statements.push(prepare("DELETE FROM dca_plan_revisions WHERE plan_id=? AND effective_on>?", planId, today));
    statements.push(prepare("UPDATE dca_plans SET schedule_revision=schedule_revision+1 WHERE id=? AND changes()>0", planId));
  }
  return { statements, original, due: due.map((installment) => installment.date), nextDebitDate: date };
}

/** Execute the prepared statements together; callers may compose them with
 * other guarded writes in one D1 batch. */
export async function reconcileDueDcaPlanD1(db: ReconcileD1, planId: number, today = beijingTodayISO(), transition?: "active" | "paused" | "ended") {
  const prepared = await prepareDcaReconciliationD1(db, planId, today, transition);
  if (prepared) await db.batch(prepared.statements);
}

/** Read and apply all active plans using a bounded number of D1 calls. A
 * changed plan aborts the shared batch and is reported for a later retry. */
export async function reconcileDueDcaPlansD1(db: ReconcileD1, today = beijingTodayISO()): Promise<string[]> {
  const [active] = await db.batch([db.prepare("SELECT id,symbol FROM dca_plans WHERE exposure='nasdaq' AND status='active' AND ended_at IS NULL ORDER BY id").bind()]);
  const plans = active.results as Array<{ id: number; symbol: string }>;
  if (!plans.length) return [];
  const loaded = await db.batch(plans.flatMap((plan) => reconciliationQueries(db, plan.id)));
  const errors: string[] = [];
  const statements: D1Statement[] = [];
  for (let i = 0; i < plans.length; i++) {
    try {
      const prepared = await prepareDcaReconciliationD1(db, plans[i].id, today, undefined, loaded.slice(i * 3, i * 3 + 3));
      if (prepared) statements.push(...prepared.statements);
    } catch (error) {
      errors.push(`${plans[i].symbol}：${error instanceof Error ? error.message : "自动记账失败"}`);
    }
  }
  if (statements.length) {
    try { await db.batch(statements); }
    catch (error) {
      // A concurrent scheduler may already have committed this entire window.
      // Report any outstanding plan so a genuine write failure is not hidden.
      if (!(error instanceof Error) || !/NOT NULL constraint failed: app_kv\.value/i.test(error.message)) {
        errors.push("自动记账遇到数据库错误，请稍后重试");
        return errors;
      }
      const [outstanding] = await db.batch([db.prepare(`SELECT 1 FROM dca_plans WHERE exposure='nasdaq'
        AND status='active' AND ended_at IS NULL AND (imported_through IS NULL OR imported_through<?) LIMIT 1`).bind(today)]);
      if (outstanding.results.length) errors.push("自动记账遇到并发修改或数据库错误，请刷新页面重试");
    }
  }
  return errors;
}

/** Confirm automatic lots and non-QDII subscriptions once their matching NAV exists. */
export function autoEstimateStatement(db: ReconcileD1, symbol: string, today: string, now: string): D1Statement {
  const { sql, values } = settlementCommand(symbol, today, now);
  return db.prepare(sql).bind(...values);
}

export function settlementCommand(symbol: string, today: string, now: string): LedgerCommand {
  // Integer long division computes cents * 10^8 / NAV-units without a large
  // intermediate product or a binary-floating half-cent tie. Eight steps keep
  // the update atomic even when NAVs were inserted earlier in the same batch.
  const sql = `WITH RECURSIVE history AS MATERIALIZED (
      SELECT as_of,nav FROM nav_snapshots WHERE symbol=? AND as_of<=? AND nav>0 ORDER BY as_of DESC LIMIT 3
    ), chosen AS MATERIALIZED (
      SELECT p.id,p.cost,
        CASE WHEN p.t_date IS NOT NULL THEN p.t_date
          WHEN p.exposure='nasdaq' AND p.cutoff_period='before_15' THEN p.execution_on
          WHEN p.exposure='fund' AND p.execution_on >= (SELECT MIN(as_of) FROM history)
            THEN (SELECT MIN(as_of) FROM history WHERE CASE WHEN p.cutoff_period='after_15' THEN as_of>p.execution_on ELSE as_of>=p.execution_on END)
        END AS selected_date
      FROM positions p WHERE p.symbol=? AND p.status='pending' AND p.cost>0
        AND (p.dca_plan_id IS NULL OR p.execution_on IS NULL OR p.execution_on<=?)
        AND (p.t_date IS NULL OR p.t_date>=COALESCE(p.application_on,p.execution_on,p.t_date)) AND (
        (p.exposure='nasdaq' AND (p.auto_generated=1 OR p.dca_plan_id IS NOT NULL)
          AND EXISTS (
            SELECT 1 FROM nasdaq_funds f JOIN funds c ON c.code=f.code AND c.currency=f.currency AND c.venue='otc'
            LEFT JOIN dca_plans d ON d.id=p.dca_plan_id
            WHERE f.code=p.symbol AND f.currency='CNY' AND f.market_type='otc'
              AND (p.dca_plan_id IS NULL OR (d.symbol=p.symbol AND d.share_class=f.share_class))
          )
          AND NOT EXISTS (SELECT 1 FROM dca_quota_reviews r WHERE r.plan_id=p.dca_plan_id
            AND r.execution_on=p.execution_on AND r.outcome<>'debited'))
        OR (p.exposure='fund' AND p.execution_on IS NOT NULL AND p.cutoff_period IN ('before_15','after_15')
          AND EXISTS (SELECT 1 FROM funds f WHERE f.code=p.symbol AND f.currency='CNY' AND f.venue='otc'
            AND f.is_nasdaq=0 AND UPPER(f.name || ' ' || COALESCE(f.fund_type,'')) NOT LIKE '%QDII%'))
      )
    ), resolved AS MATERIALIZED (
      SELECT c.*,n.nav AS selected_nav FROM chosen c JOIN nav_snapshots n
        ON n.symbol=? AND n.as_of=c.selected_date AND n.as_of<=?
    ), scaled AS MATERIALIZED (
      SELECT *,CAST(ROUND(cost*100,0) AS INTEGER) AS cents,
        CAST(ROUND(selected_nav*100000000,0) AS INTEGER) AS nav_units FROM resolved
      WHERE selected_nav>0 AND ROUND(cost,2)=cost
        AND selected_nav=ROUND(selected_nav,8)
    ), division(id,selected_nav,selected_date,denominator,quotient,remainder,step) AS (
      SELECT id,selected_nav,selected_date,nav_units,cents/nav_units,cents%nav_units,0 FROM scaled
      WHERE nav_units BETWEEN 1 AND 900719925474099 AND cents BETWEEN 0 AND 9007199254740991
      UNION ALL
      SELECT id,selected_nav,selected_date,denominator,
        quotient*10+(remainder*10)/denominator,(remainder*10)%denominator,step+1 FROM division
      WHERE step<8 AND quotient<=900719925474099
    )
    UPDATE positions SET shares=(division.quotient+CASE WHEN division.remainder>=(division.denominator+1)/2 THEN 1 ELSE 0 END)/100.0,
      t_nav=division.selected_nav,t_date=division.selected_date, status='settled', recorded_on=division.selected_date,
      confirmed_on=?, nav_received_at=COALESCE(
        (SELECT n.received_at FROM nav_snapshots n WHERE n.symbol=positions.symbol AND n.as_of=division.selected_date),
        (SELECT MAX(h.fetched_at) FROM fund_nav_history h
        WHERE h.code=positions.symbol AND h.nav_date=division.selected_date AND h.nav=division.selected_nav)), updated_at=?
    FROM division WHERE positions.id=division.id AND positions.status='pending' AND division.step=8
      AND division.quotient+CASE WHEN division.remainder>=(division.denominator+1)/2 THEN 1 ELSE 0 END<=9007199254740991`;
  return { sql, values: [symbol, today, symbol, today, symbol, today, today, now] };
}
