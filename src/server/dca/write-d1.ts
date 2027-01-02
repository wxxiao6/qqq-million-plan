import { editableExecution } from "./editable-execution";
import { createPendingSubscriptionD1 } from "../ledger/pending-d1";
import type { Account } from "../ledger";
import { investedTotalDeltaSql } from "@/lib/sql-money";
import { decimal, isMoneyAmount, estimateFundShares } from "@/lib/decimal";
import { calculateDcaFee, dcaPostNote, roundDcaMoney, type DcaExecutionInput } from "@/lib/dca";
import { beijingTodayISO, isISODate } from "@/lib/format";
import { autoEstimateStatement, reconcileDueDcaPlanD1, type D1Statement, type ReconcileD1 } from "../ledger/reconcile-d1";
import type { DcaWriteResult } from "./index";
import { dcaTermsOn } from "@/lib/dca-schedule";
import { INVALID_PLATFORM } from "../platforms/named";
import { closuresSql, dcaRevisionsSql, readDcaSchedule, type StoredDcaSchedule } from "./revision-storage";

type Correction = { id: number; cashDebited: number; feeAmount: number; outcome: "keep" | "failed" | "cancelled" };
type Position = { reversed: number | null; symbol: string; dca_plan_id: number; status: string; cost: number; auto_generated: number; t_nav: number | null; shares: number | null; updated_at: string; cash_debited: number | null; fee_amount: number | null; closed_on: string | null };

export async function setDcaPlanStatusD1(db: ReconcileD1, id: number, status: "active" | "paused" | "ended"): Promise<DcaWriteResult> {
  if (!["active", "paused", "ended"].includes(status)) return { ok: false, error: "状态不合法" };
  try {
    await reconcileDueDcaPlanD1(db, id, beijingTodayISO(), status);
    return { ok: true, id };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const expected = ["找不到该定投计划", "计划已结束，无法更改状态", "该购买平台已存在此基金的定投计划，请先处理重复计划"];
    return { ok: false, error: expected.includes(message) || message.includes("定投计划缺少购买账户") || message.includes("定投计划数据不合法") || message.includes("待补记期数过多") ? message : "计划状态更新失败，请刷新后重试" };
  }
}

type ExecutionPlan = StoredDcaSchedule & { symbol: string; account: string | null; ended_at: string | null; updated_at: string; platform_key?: string | null; user_id?: string | null };

/** Record a manual debit and advance the plan within the same transaction. */
export async function recordPlanExecutionD1(db: ReconcileD1, planId: number, execution: DcaExecutionInput, userId?: string): Promise<DcaWriteResult> {
  if (!execution || (execution.status !== "bought_before_cutoff" && execution.status !== "bought_after_cutoff")) return { ok: false, error: "请选择 15:00 前或 15:00 起" };
  if (!isISODate(execution.executionDate ?? "")) return { ok: false, error: "请输入实际买入日期" };
  if (execution.actualCashDebited != null && (!Number.isFinite(execution.actualCashDebited) || execution.actualCashDebited <= 0)) return { ok: false, error: "实际扣款金额不合法" };
  if (execution.actualFeeAmount != null && (!Number.isFinite(execution.actualFeeAmount) || execution.actualFeeAmount < 0)) return { ok: false, error: "实际手续费不合法" };
    if ((execution.actualCashDebited != null && !isMoneyAmount(execution.actualCashDebited)) || (execution.actualFeeAmount != null && !isMoneyAmount(execution.actualFeeAmount))) return { ok: false, error: "扣款金额和手续费最多保留两位小数" };
  if (!Number.isInteger(planId) || planId <= 0) return { ok: false, error: "找不到该纳指定投计划" };
  const bind = (sql: string, ...values: (number | string | null)[]) => db.prepare(sql).bind(...values);
  const date = execution.executionDate!;
  const [plans] = await db.batch([
    bind(`SELECT p.*, ${dcaRevisionsSql("p")} AS revisions_json, ${closuresSql()} AS closures_json FROM dca_plans p WHERE id=? AND exposure='nasdaq'`, planId),
  ]);
  const plan = plans.results[0] as ExecutionPlan | undefined;
  if (!plan?.account) return { ok: false, error: "找不到该纳指定投计划" };
  if (plan.platform_key && userId && plan.user_id !== userId) return { ok: false, error: INVALID_PLATFORM };
  if (plan.ended_at) return { ok: false, error: "已结束的计划不可记录扣款" };
  if (!["alipay", "gf_direct", "cmb", "jd", "other"].includes(plan.account)) return { ok: false, error: "账户不合法" };
  const schedule = readDcaSchedule(plan);
  const terms = dcaTermsOn(schedule, schedule.first?.day === date ? schedule.first.executionOn : date);
  const cash = execution.actualCashDebited ?? terms.amount;
  const fee = calculateDcaFee(cash, terms.feeKind, terms.feeValue, execution.actualFeeAmount);
  return createPendingSubscriptionD1(db, {
    symbol: plan.symbol, account: plan.account as Account, platformKey: plan.platform_key, dcaPlanId: planId,
    executionOn: date, appliedAt: execution.appliedAt, tDate: execution.tDate,
    cutoffPeriod: execution.status === "bought_before_cutoff" ? "before_15" : "after_15",
    cashDebited: cash, feeAmount: fee, note: dcaPostNote(date),
  }, userId, plan);
}

/** Read, validate and update the execution and its plan as an atomic batch.
 * Optimistic guards reject stale input instead of overwriting another update. */
export async function correctDcaExecutionD1(db: ReconcileD1, input: Correction, prefix: D1Statement[] = [], userId?: string): Promise<DcaWriteResult> {
  if (!Number.isFinite(input.cashDebited) || input.cashDebited <= 0) return { ok: false, error: "记账金额必须大于 0" };
  if (!Number.isFinite(input.feeAmount) || input.feeAmount < 0 || input.feeAmount >= input.cashDebited) return { ok: false, error: "手续费须小于记账金额" };
  if (!isMoneyAmount(input.cashDebited) || !isMoneyAmount(input.feeAmount)) return { ok: false, error: "扣款金额和手续费最多保留两位小数" };
  if (!["keep", "failed", "cancelled"].includes(input.outcome)) return { ok: false, error: "处理方式不合法" };
  if (!Number.isInteger(input.id) || input.id <= 0) return { ok: false, error: "找不到可修正的定投记录" };
  const bind = (sql: string, ...values: (number | string | null)[]) => db.prepare(sql).bind(...values);
  const result = await db.batch([bind(`SELECT symbol,dca_plan_id,status,cost,auto_generated,t_nav,shares,updated_at,cash_debited,fee_amount,closed_on,
    t_date < COALESCE(application_on,execution_on) AS reversed FROM positions WHERE id=? AND ${editableExecution}`, input.id, userId ?? null)]);
  const row = result[0].results[0] as Position | undefined;
  if (!row || (row.status !== "pending" && row.status !== "settled")) return { ok: false, error: "找不到可修正的定投记录" };
  const cost = roundDcaMoney(decimal(input.cashDebited).minus(input.feeAmount).toNumber());
  const removed = input.outcome !== "keep";
  if (!removed && row.reversed) return { ok: false, error: "申购归属日早于申请日，请先核对原笔" };
  const shares = row.t_nav && row.t_nav > 0
    ? estimateFundShares(cost, row.t_nav) : row.shares;
  const now = new Date().toISOString();
  try {
    await db.batch([
      ...prefix,
      // A NOT NULL violation aborts the batch if a concurrent update changed the record.
      bind(`INSERT INTO app_kv(key,value) SELECT '__dca_execution_guard__', NULL WHERE NOT EXISTS
        (SELECT 1 FROM positions WHERE id=? AND dca_plan_id IS ? AND status IS ? AND cost IS ?
        AND (t_date < COALESCE(application_on,execution_on)) IS ? AND auto_generated IS ? AND t_nav IS ? AND shares IS ? AND updated_at IS ? AND cash_debited IS ? AND fee_amount IS ? AND closed_on IS ? AND ${editableExecution})`,
        input.id, row.dca_plan_id, row.status, row.cost, row.reversed, row.auto_generated, row.t_nav, row.shares, row.updated_at, row.cash_debited, row.fee_amount, row.closed_on, userId ?? null),
      bind(`UPDATE positions SET auto_generated=0, cash_debited=?, fee_amount=?, cost=?, shares=?, status=?, closed_on=?, updated_at=? WHERE id=?`,
        input.cashDebited, input.feeAmount, cost, shares, removed ? input.outcome : row.status, removed ? beijingTodayISO() : null, now, input.id),
      bind(`UPDATE dca_plans SET invested_total=MAX(0,${investedTotalDeltaSql()}), updated_at=? WHERE id=?`,
        removed ? -row.cost : cost - row.cost, now, row.dca_plan_id),
      ...(!removed && row.status === "pending" ? [autoEstimateStatement(db, row.symbol, beijingTodayISO(), now)] : []),
    ]);
    return { ok: true, id: input.id };
  } catch {
    return { ok: false, error: "修正记账失败，请刷新后重试" };
  }
}

/** Delete only if no history exists, with the check and delete in one batch. */
export async function removeDcaPlanD1(db: ReconcileD1, id: number): Promise<DcaWriteResult> {
  if (!Number.isInteger(id) || id <= 0) return { ok: false, error: "找不到该定投计划" };
  const result = await db.batch([
    db.prepare("SELECT id FROM dca_plans WHERE id=? AND exposure='nasdaq'").bind(id),
    db.prepare(`DELETE FROM dca_plans WHERE id=? AND exposure='nasdaq'
      AND NOT EXISTS (SELECT 1 FROM positions WHERE dca_plan_id=?)
      AND NOT EXISTS (SELECT 1 FROM dca_quota_reviews WHERE plan_id=?) RETURNING id`).bind(id, id, id),
  ]);
  if (!result[0].results.length) return { ok: false, error: "找不到该定投计划" };
  if (!result[1].results.length) return { ok: false, error: "计划已有记账或核对记录，请暂停计划以保留账本关联" };
  return { ok: true, id };
}
