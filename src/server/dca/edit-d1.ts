import { investedTotalDeltaSql } from "@/lib/sql-money";
import { decimal, isMoneyAmount } from "@/lib/decimal";
import { advanceDebitDate, calculateDcaFee, dcaEditIdentityError, dcaPostNote, deriveNextDebitDate, normalizeDcaFee, roundDcaMoney, validateDcaInput,
  type DcaFrequency, type DcaInput, type DcaPlanView } from "@/lib/dca";
import { beijingTodayISO, isISODate } from "@/lib/format";
import { prepareDcaReconciliationD1, type ReconcileD1 } from "../ledger/reconcile-d1";
import type { DcaWriteResult } from "./index";

const PLAN_JSON = `SELECT json_array(id,symbol,share_class,channel_kind,account,amount,fee_kind,fee_value,frequency,weekday,month_day,start_date,next_debit_date,status,ended_at,note,updated_at,invested_total,imported_through,cutoff_period,schedule_revision,platform_key) FROM dca_plans WHERE id=? AND exposure='nasdaq'`;
type Plan = Pick<DcaPlanView, "symbol" | "shareClass" | "channelKind" | "account"> & {
  endedAt: string | null;
  fingerprint: string;
  scheduleRevision?: number;
  platformKey?: string | null;
};
export async function editDcaPlanD1(db: ReconcileD1, input: DcaInput & { id: number }, today = beijingTodayISO()): Promise<DcaWriteResult> {
  const error = validateDcaInput(input);
  if (error) return { ok: false, error };
  if (!Number.isInteger(input.id) || input.id <= 0 || !isISODate(today)) return { ok: false, error: "找不到该定投计划" };
  const execution = input.execution;
  if (execution && execution.status !== "not_bought") {
    if (!isISODate(execution.executionDate ?? "")) return { ok: false, error: "请输入实际买入日期" };
    if (execution.actualCashDebited != null && (!Number.isFinite(execution.actualCashDebited) || execution.actualCashDebited <= 0)) return { ok: false, error: "实际扣款金额不合法" };
    if (execution.actualFeeAmount != null && (!Number.isFinite(execution.actualFeeAmount) || execution.actualFeeAmount < 0)) return { ok: false, error: "实际手续费不合法" };
    if ((execution.actualCashDebited != null && !isMoneyAmount(execution.actualCashDebited)) || (execution.actualFeeAmount != null && !isMoneyAmount(execution.actualFeeAmount))) return { ok: false, error: "扣款金额和手续费最多保留两位小数" };
  }
  const fee = normalizeDcaFee(input.feeKind, input.feeValue);
  if (!fee.ok) return fee;
  const bind = (sql: string, ...args: (string | number | null)[]) => db.prepare(sql).bind(...args);
  const [plans, funds, duplicates] = await db.batch([
    bind(`SELECT symbol, share_class AS shareClass, channel_kind AS channelKind, account, ended_at AS endedAt, schedule_revision AS scheduleRevision, platform_key AS platformKey,
      (${PLAN_JSON}) AS fingerprint FROM dca_plans WHERE id=? AND exposure='nasdaq'`, input.id, input.id),
    bind("SELECT 1 FROM nasdaq_funds WHERE code=? AND share_class=? AND currency='CNY' AND market_type='otc'", input.symbol.trim(), input.shareClass),
    bind(`SELECT 1 FROM dca_plans other JOIN dca_plans current ON current.id=?
      WHERE other.id<>current.id AND other.exposure='nasdaq' AND other.symbol=current.symbol
      AND COALESCE(other.platform_key,other.account)=COALESCE(current.platform_key,current.account) AND other.ended_at IS NULL LIMIT 1`, input.id),
  ]);
  const plan = plans.results[0] as Plan | undefined;
  if (!plan) return { ok: false, error: "找不到该定投计划" };
  if (plan.endedAt) return { ok: false, error: "已结束的计划不可修改" };
  if (plan.scheduleRevision || plan.platformKey) return { ok: false, error: "请选择调整生效日期" };
  const identityError = dcaEditIdentityError(plan, input);
  if (identityError) return { ok: false, error: identityError };
  if (!funds.results.length) return { ok: false, error: "请选择支持定投的人民币场外份额" };
  if (duplicates.results.length) return { ok: false, error: "该购买平台已存在此基金的定投计划，请编辑或恢复已有计划" };
  const { symbol, shareClass, account } = plan;
  let prepared;
  try { prepared = await prepareDcaReconciliationD1(db, input.id, today); }
  catch { return { ok: false, error: "补记到期计划失败，请刷新后重试" }; }
  const frequency = input.frequency as DcaFrequency;
  const weekday = frequency === "weekly" || frequency === "biweekly" ? input.weekday ?? null : null;
  const monthDay = frequency === "monthly" ? input.monthDay ?? null : null;
  const nextDate = deriveNextDebitDate({ frequency, startDate: input.startDate, weekday, monthDay });
  const now = new Date().toISOString();
  const statements = [bind(`INSERT INTO app_kv(key,value) SELECT '__dca_edit_guard__',NULL WHERE (${PLAN_JSON}) IS NOT ?
      OR NOT EXISTS (SELECT 1 FROM nasdaq_funds WHERE code=? AND share_class=? AND currency='CNY' AND market_type='otc')
      OR EXISTS (SELECT 1 FROM dca_plans WHERE exposure='nasdaq' AND symbol=? AND COALESCE(platform_key,account)=? AND ended_at IS NULL AND id<>?)`,
    input.id, plan.fingerprint, symbol, shareClass, symbol, account, input.id),
    ...(prepared?.statements ?? [])];
  if (execution && execution.status !== "not_bought") statements.push(bind(`INSERT INTO app_kv(key,value) SELECT '__dca_edit_execution_guard__',NULL WHERE EXISTS
    (SELECT 1 FROM positions WHERE dca_plan_id=? AND execution_on=? AND status IN ('pending','settled'))`, input.id, execution.executionDate!));
  statements.push(bind(`UPDATE dca_plans SET amount=?,fee_kind=?,fee_value=?,frequency=?,weekday=?,month_day=?,
    start_date=?,next_debit_date=?,note=?,updated_at=?,cutoff_period=? WHERE id=?`,
  input.amount, fee.feeKind, fee.feeValue, frequency, weekday, monthDay,
  input.startDate, nextDate, input.note?.trim() || null, now, input.cutoffPeriod ?? "before_15", input.id));
  if (execution && execution.status !== "not_bought") {
    const executionDate = execution.executionDate!;
    const cash = execution.actualCashDebited ?? input.amount;
    const manualFee = calculateDcaFee(cash, fee.feeKind, fee.feeValue, execution.actualFeeAmount);
    const cost = roundDcaMoney(decimal(cash).minus(manualFee).toNumber());
    if (cost <= 0) return { ok: false, error: "手续费不能大于等于定投金额" };
    statements.push(bind(`INSERT INTO positions (account,exposure,symbol,shares,cost,status,note,recorded_on,execution_on,updated_at,dca_plan_id,cash_debited,fee_amount,cutoff_period,order_origin)
      VALUES (?,'nasdaq',?,NULL,?,'pending',?,?,?,?,?,?,?,?,'dca')`,
    account, symbol, cost, dcaPostNote(executionDate), executionDate, executionDate, now, input.id, cash, manualFee,
    execution.status === "bought_before_cutoff" ? "before_15" : "after_15"));
    statements.push(bind(`UPDATE dca_plans SET invested_total=${investedTotalDeltaSql()},next_debit_date=?,updated_at=? WHERE id=?`,
      cost, advanceDebitDate({ frequency, lastDue: executionDate, monthDay }), now, input.id));
  }
  try { await db.batch(statements); return { ok: true, id: input.id }; }
  catch { return { ok: false, error: "定投计划保存失败，请刷新后重试" }; }
}
