import { existingApplication, applicationEvidenceSql, confirmationError, type ApplicationEvidence, reviewOriginal, verifyApplication } from "./application";
import { executionAttribution, validSubscriptionDate } from "@/lib/subscription-date";
import { isQdiiFund } from "@/lib/holdings-dashboard";
import { investedTotalDeltaSql } from "@/lib/sql-money";
import { decimal, isMoneyAmount } from "@/lib/decimal";
import { roundDcaMoney } from "@/lib/dca";
import { beijingTodayISO, isISODate, shiftISO } from "@/lib/format";
import { portfolioSnapshotStatement } from "../market/nav-d1";
import type { CutoffPeriod } from "./index";
import type { PendingInput, PendingResult } from "./pending";
import { autoEstimateStatement, type D1Statement, type ReconcileD1 } from "./reconcile-d1";
import { closuresSql, dcaRevisionsSql, readDcaSchedule, type StoredDcaSchedule } from "../dca/revision-storage";
import { INVALID_PLATFORM, resolveNamedPlatform } from "../platforms/named";
import { nextDcaScheduleInstallment } from "@/lib/dca-schedule";

type Plan = StoredDcaSchedule & { symbol: string; exposure: string; account: string | null; ended_at: string | null; updated_at: string; platform_key?: string | null; user_id?: string | null };
type ResolveInput = { id: number; outcome: "settled" | "failed" | "cancelled"; shares?: number; confirmedOn?: string; tDate?: string; executionOn?: string; cutoffPeriod?: CutoffPeriod };
const POSITION_SIGNATURE = `SELECT json_array(id,status,execution_on,application_on,t_date,t_date_source,cutoff_period,dca_plan_id,cost,shares,updated_at) FROM positions WHERE id=?`;

export async function createPendingSubscriptionD1(db: ReconcileD1, input: PendingInput, userId?: string, expected?: { updated_at: string; schedule_revision?: number }): Promise<PendingResult> {
  if (!["alipay", "gf_direct", "cmb", "jd", "other"].includes(input.account)) return { ok: false, error: "账户不合法" };
  if (!isISODate(input.executionOn)) return { ok: false, error: "请输入实际申购日期" };
  if (input.cutoffPeriod !== "before_15" && input.cutoffPeriod !== "after_15") return { ok: false, error: "请选择 15:00 前或 15:00 起" };
  if (!Number.isFinite(input.cashDebited) || input.cashDebited <= 0) return { ok: false, error: "实际扣款金额必须大于 0" };
  if (!Number.isFinite(input.feeAmount) || input.feeAmount < 0 || input.feeAmount >= input.cashDebited) return { ok: false, error: "手续费须小于扣款金额" };
  if (!isMoneyAmount(input.cashDebited) || !isMoneyAmount(input.feeAmount)) return { ok: false, error: "扣款金额和手续费最多保留两位小数" };
  const symbol = input.symbol.trim();
  if (!symbol) return { ok: false, error: "请选择基金" };
  const planId = input.dcaPlanId ?? null;
  if (planId != null && (!Number.isInteger(planId) || planId <= 0)) return { ok: false, error: "定投计划的基金或账户不一致" };
  const bind = (sql: string, ...values: (string | number | null)[]) => db.prepare(sql).bind(...values);
  const [funds, plans, duplicates] = await db.batch([
    bind("SELECT is_nasdaq,name,fund_type FROM funds WHERE code=? AND currency='CNY' AND venue='otc'", symbol),
    bind(`SELECT p.*, ${dcaRevisionsSql("p")} AS revisions_json, ${closuresSql()} AS closures_json FROM dca_plans p WHERE id=?`, planId),
    bind(existingApplication, planId, input.executionOn),
  ]);
  const fund = funds.results[0] as { is_nasdaq: number; name: string; fund_type: string | null } | undefined;
  if (!fund) return { ok: false, error: "请选择已添加的人民币场外基金" };
  const exposure = fund.is_nasdaq ? "nasdaq" : "fund";
  const plan = plans.results[0] as Plan | undefined;
  if (planId != null && (!plan || plan.exposure !== exposure || plan.symbol !== symbol || plan.account !== input.account)) return { ok: false, error: "定投计划的基金或账户不一致" };
  if (plan && ((input.platformKey !== undefined && (input.platformKey ?? null) !== (plan.platform_key ?? null)) ||
      (userId && plan.platform_key && plan.user_id !== userId))) return { ok: false, error: INVALID_PLATFORM };
  const attribution = executionAttribution(input.executionOn, input.cutoffPeriod, input, plan && readDcaSchedule(plan));
  if ("error" in attribution) return { ok: false, error: attribution.error };
  const platformKey = plan ? plan.platform_key ?? null : input.platformKey ?? null;
  const owner = platformKey ? plan?.user_id ?? userId ?? null : null;
  if (!plan) {
    const destination = await resolveNamedPlatform(db, userId, input.account, platformKey);
    if (!destination.ok) return destination;
  }
  if (plan?.ended_at) return { ok: false, error: "已结束的计划不可记录扣款" };
  if (expected && (expected.updated_at !== plan?.updated_at || expected.schedule_revision !== plan?.schedule_revision))
    return { ok: false, error: "计划已变化，请刷新后重试" };
  const now = new Date().toISOString();
  const verifyExisting = async (matches: unknown[]): Promise<PendingResult> => {
    if (matches.length !== 1) return { ok: false, error: reviewOriginal };
    const { id } = matches[0] as { id: number };
    const check = verifyApplication(input, attribution, id, now);
    try {
      await db.batch([
        bind(check.sql, ...check.values),
        bind("INSERT INTO app_kv(key,value) SELECT '__verify_guard__',NULL WHERE changes()<>1"),
        autoEstimateStatement(db, symbol, beijingTodayISO(), now),
        portfolioSnapshotStatement(db, beijingTodayISO()) as D1Statement,
      ]);
      return { ok: true, id };
    } catch { return { ok: false, error: reviewOriginal }; }
  };
  if (planId != null && duplicates.results.length) return verifyExisting(duplicates.results);
  const cost = roundDcaMoney(decimal(input.cashDebited).minus(input.feeAmount).toNumber());
  const statements = [bind(`INSERT INTO app_kv(key,value) SELECT '__pending_guard__',NULL WHERE
    NOT EXISTS (SELECT 1 FROM funds WHERE code=? AND currency='CNY' AND venue='otc' AND is_nasdaq IS ?) OR (? IS NOT NULL AND (
      NOT EXISTS (SELECT 1 FROM dca_plans WHERE id=? AND exposure=? AND symbol IS ? AND account IS ? AND platform_key IS ? AND user_id IS ? AND frequency IS ? AND month_day IS ? AND ended_at IS NULL AND updated_at IS ? AND schedule_revision=?)
      OR EXISTS (SELECT 1 FROM positions WHERE dca_plan_id=? AND execution_on=? AND status IN ('pending','settled'))))`,
  symbol, fund.is_nasdaq, planId, planId, exposure, plan?.symbol ?? null, plan?.account ?? null, plan?.platform_key ?? null, plan?.user_id ?? null, plan?.frequency ?? null, plan?.month_day ?? null, plan?.updated_at ?? null, plan?.schedule_revision ?? 0, planId, attribution.executionOn),
  bind(`INSERT INTO positions (account,exposure,symbol,shares,cost,status,note,recorded_on,application_on,execution_on,updated_at,dca_plan_id,cash_debited,fee_amount,cutoff_period,t_date,t_date_source,recorded_at,order_origin,platform_key,user_id)
    VALUES (?,?,?,NULL,?,'pending',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, input.account, exposure, symbol, cost, input.note?.trim() || null,
  input.executionOn, input.executionOn, attribution.executionOn, now, planId, input.cashDebited, input.feeAmount, attribution.cutoff, plan || input.tDate ? attribution.tDate : null, plan ? attribution.source : null, now, planId == null ? "manual" : "dca", platformKey, owner)];
  if (plan && planId != null) {
    const schedule = readDcaSchedule(plan);
    const nextDate = nextDcaScheduleInstallment(schedule, shiftISO(attribution.executionOn, 1))?.date ?? null;
    statements.push(bind(`UPDATE dca_plans SET invested_total=${investedTotalDeltaSql()},next_debit_date=?,updated_at=? WHERE id=?`,
      cost, nextDate, now, planId));
  }
  if (plan || !isQdiiFund(fund.name, fund.fund_type, !!fund.is_nasdaq)) statements.push(autoEstimateStatement(db, symbol, beijingTodayISO(), now));
  statements.push(portfolioSnapshotStatement(db, beijingTodayISO()) as D1Statement);
  try {
    const result = await db.batch(statements);
    return { ok: true, id: (result[1].results[0] as { id: number }).id };
  } catch {
    // A scheduler may have booked the missing period between the read and
    // the atomic insert. Recheck its exact original, never retry the insert.
    if (planId != null && plan) {
      const [concurrent] = await db.batch([bind(`${existingApplication}
        AND EXISTS (SELECT 1 FROM dca_plans d WHERE d.id=positions.dca_plan_id AND d.schedule_revision=?
          AND d.symbol=? AND d.account=? AND d.platform_key IS ? AND d.user_id IS ?)`,
        planId, input.executionOn, plan.schedule_revision ?? 0, symbol, input.account, platformKey, plan.user_id ?? null)]).catch(() => []);
      if (concurrent?.results.length) return verifyExisting(concurrent.results);
    }
    return { ok: false, error: "实际申购保存失败，请刷新后重试" };
  }
}

export async function resolvePendingSubscriptionD1(db: ReconcileD1, input: ResolveInput): Promise<PendingResult> {
  if (!["settled", "failed", "cancelled"].includes(input.outcome)) return { ok: false, error: "处理结果不合法" };
  const [rows] = await db.batch([db.prepare(`SELECT id,COALESCE(application_on,execution_on) AS application_on,cutoff_period,dca_plan_id,cost,(${POSITION_SIGNATURE}) AS fingerprint,
    ${applicationEvidenceSql} FROM positions p WHERE id=? AND status='pending'`).bind(input.id, input.id)]);
  const row = rows.results[0] as ApplicationEvidence & { id: number; application_on: string | null; cutoff_period: CutoffPeriod | null; dca_plan_id: number | null; cost: number; fingerprint: string } | undefined;
  if (!row) return { ok: false, error: "找不到这笔在途申购，或已处理" };
  const executionOn = row.application_on ?? input.executionOn;
  const cutoff = row.cutoff_period ?? input.cutoffPeriod;
  if (input.outcome === "settled") {
    if (input.executionOn && input.executionOn !== executionOn) return { ok: false, error: "实际申购日期与原记录不一致" };
    if (!isISODate(executionOn ?? "")) return { ok: false, error: "请补齐实际申购日期" };
    if (cutoff !== "before_15" && cutoff !== "after_15") return { ok: false, error: "请补齐 15:00 前后信息" };
    if (!Number.isFinite(input.shares) || (input.shares ?? 0) <= 0) return { ok: false, error: "确认份额必须大于 0" };
    if (!isISODate(input.tDate ?? "") || !isISODate(input.confirmedOn ?? "")) return { ok: false, error: "请填写 T 日和份额确认日期" };
    if (!validSubscriptionDate(executionOn!, input.tDate!)) return { ok: false, error: "T 日不能早于申购日期" };
    const conflict = confirmationError(row, executionOn!, input.cutoffPeriod ?? cutoff, input.tDate!, beijingTodayISO());
    if (conflict) return { ok: false, error: conflict };
    if (input.confirmedOn! < input.tDate!) return { ok: false, error: "确认日期不能早于 T 日" };
  }
  const now = new Date().toISOString();
  const statements = [db.prepare(`INSERT INTO app_kv(key,value) SELECT '__pending_resolve_guard__',NULL WHERE (${POSITION_SIGNATURE}) IS NOT ?`).bind(input.id, row.fingerprint)];
  if (input.outcome === "settled") {
    statements.push(db.prepare(`UPDATE positions SET status='settled',auto_generated=0,t_nav=NULL,shares=?,execution_on=COALESCE(execution_on,?),cutoff_period=?,t_date=?,t_date_source=CASE WHEN dca_plan_id IS NOT NULL THEN 'platform' END,recorded_on=?,confirmed_on=?,updated_at=? WHERE id=?`)
      .bind(input.shares!, executionOn!, cutoff!, input.tDate!, input.tDate!, input.confirmedOn!, now, input.id));
  } else {
    statements.push(db.prepare("UPDATE positions SET status=?,closed_on=?,updated_at=? WHERE id=?").bind(input.outcome, beijingTodayISO(), now, input.id));
    if (row.dca_plan_id != null) statements.push(db.prepare(`UPDATE dca_plans SET invested_total=MAX(0,${investedTotalDeltaSql("subtract")}) WHERE id=?`).bind(row.cost, row.dca_plan_id));
  }
  statements.push(portfolioSnapshotStatement(db, beijingTodayISO()) as D1Statement);
  try { await db.batch(statements); return { ok: true, id: input.id }; }
  catch { return { ok: false, error: "处理在途申购失败，请刷新后重试" }; }
}
