import { existingApplication, applicationEvidenceSql, confirmationError, type ApplicationEvidence, reviewOriginal, verifyApplication } from "./application";
import { executionAttribution, validSubscriptionDate } from "@/lib/subscription-date";
import { isQdiiFund } from "@/lib/holdings-dashboard";
import { updateAutoPendingEstimates } from "./recent-pending";
import { investedTotalDeltaSql } from "@/lib/sql-money";
import { decimal, isMoneyAmount } from "@/lib/decimal";
import { beijingTodayISO, isISODate, shiftISO } from "@/lib/format";
import { roundDcaMoney } from "@/lib/dca";
import { getDb } from "../db";
import { isNamedPlatformKey } from "@/lib/named-platform";
import { INVALID_PLATFORM } from "../platforms/named";
import { closuresSql, dcaRevisionsSql, readDcaSchedule, type StoredDcaSchedule } from "../dca/revision-storage";
import { nextDcaScheduleInstallment } from "@/lib/dca-schedule";
import type { Account, CutoffPeriod } from "./index";

export type PendingResult = { ok: true; id: number } | { ok: false; error: string };
export type PendingInput = {
  symbol: string;
  account: Account;
  platformKey?: string | null;
  /** Actual application date supplied by the form, before mapping to a plan period. */
  executionOn: string;
  cutoffPeriod: CutoffPeriod;
  cashDebited: number;
  feeAmount: number;
  dcaPlanId?: number | null;
  tDate?: string | null;
  appliedAt?: string | null;
  note?: string;
};

export function createPendingSubscription(input: PendingInput, userId?: string): PendingResult {
  const db = getDb();
  if (!["alipay", "gf_direct", "cmb", "jd", "other"].includes(input.account)) return { ok: false, error: "账户不合法" };
  if (!isISODate(input.executionOn)) return { ok: false, error: "请输入实际申购日期" };
  if (input.cutoffPeriod !== "before_15" && input.cutoffPeriod !== "after_15") return { ok: false, error: "请选择 15:00 前或 15:00 起" };
  if (!Number.isFinite(input.cashDebited) || input.cashDebited <= 0) return { ok: false, error: "实际扣款金额必须大于 0" };
  if (!Number.isFinite(input.feeAmount) || input.feeAmount < 0 || input.feeAmount >= input.cashDebited) return { ok: false, error: "手续费须小于扣款金额" };
  if (!isMoneyAmount(input.cashDebited) || !isMoneyAmount(input.feeAmount)) return { ok: false, error: "扣款金额和手续费最多保留两位小数" };
  const symbol = input.symbol.trim();
  if (!symbol) return { ok: false, error: "请选择基金" };
  const fund = db.prepare("SELECT is_nasdaq,name,fund_type FROM funds WHERE code = ? AND currency = 'CNY' AND venue = 'otc'").get(symbol) as { is_nasdaq: number; name: string; fund_type: string | null } | undefined;
  if (!fund) return { ok: false, error: "请选择已添加的人民币场外基金" };
  const exposure = fund.is_nasdaq ? "nasdaq" : "fund";

  try {
    const id = db.transaction(() => {
      let plan: (StoredDcaSchedule & { symbol: string; account: string | null; ended_at: string | null; platform_key: string | null; user_id: string | null }) | undefined;
      if (input.dcaPlanId != null) {
        plan = db.prepare(`SELECT p.*, ${dcaRevisionsSql("p")} AS revisions_json, ${closuresSql()} AS closures_json FROM dca_plans p WHERE id=? AND exposure=?`).get(input.dcaPlanId, exposure) as typeof plan;
        if (!plan || plan.symbol !== symbol || plan.account !== input.account) throw new Error("定投计划的基金或账户不一致");
        if (input.platformKey !== undefined && (input.platformKey ?? null) !== plan.platform_key) throw new Error(INVALID_PLATFORM);
        if (userId && plan.platform_key && plan.user_id !== userId) throw new Error(INVALID_PLATFORM);
        if (plan.ended_at) throw new Error("已结束的计划不可记录扣款");
      }
      const attribution = executionAttribution(input.executionOn, input.cutoffPeriod, input, plan && readDcaSchedule(plan));
      if ("error" in attribution) throw new Error(attribution.error);
      const platformKey = plan ? plan.platform_key : input.platformKey ?? null;
      const owner = platformKey ? plan?.user_id ?? userId ?? null : null;
      if (!plan && platformKey && (input.account !== "other" || !owner || !isNamedPlatformKey(platformKey) ||
          !db.prepare("SELECT 1 FROM purchase_platforms WHERE key=? AND user_id=?").get(platformKey, owner))) throw new Error(INVALID_PLATFORM);
      const now = new Date().toISOString();
      if (plan && input.dcaPlanId != null) {
        const matches = db.prepare(existingApplication).all(input.dcaPlanId, input.executionOn) as { id: number }[];
        if (matches.length) {
          const check = verifyApplication(input, attribution, matches[0].id, now);
          if (matches.length !== 1 || !db.prepare(check.sql).get(...check.values)) throw new Error(reviewOriginal);
          updateAutoPendingEstimates(symbol);
          return matches[0].id;
        }
      }
      const cost = roundDcaMoney(decimal(input.cashDebited).minus(input.feeAmount).toNumber());
      const result = db.prepare(`INSERT INTO positions
        (account, exposure, symbol, shares, cost, status, note, recorded_on, application_on, execution_on,
         updated_at, dca_plan_id, cash_debited, fee_amount, cutoff_period, t_date, t_date_source, recorded_at, order_origin, platform_key, user_id)
         VALUES (?, ?, ?, NULL, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(input.account, exposure, symbol, cost, input.note?.trim() || null, input.executionOn,
          input.executionOn, attribution.executionOn, now, input.dcaPlanId ?? null, input.cashDebited, input.feeAmount,
          attribution.cutoff, plan || input.tDate ? attribution.tDate : null, plan ? attribution.source : null, now, input.dcaPlanId == null ? "manual" : "dca", platformKey, owner);
      if (plan && input.dcaPlanId != null) {
        const schedule = readDcaSchedule(plan);
        const nextDate = nextDcaScheduleInstallment(schedule, shiftISO(attribution.executionOn, 1))?.date ?? null;
        db.prepare(`UPDATE dca_plans SET invested_total = ${investedTotalDeltaSql()}, next_debit_date = ?, updated_at = ? WHERE id = ?`)
          .run(cost, nextDate, now, input.dcaPlanId);
      }
      if (plan || !isQdiiFund(fund.name, fund.fund_type, !!fund.is_nasdaq)) updateAutoPendingEstimates(symbol);
      return Number(result.lastInsertRowid);
    }).immediate();
    return { ok: true, id };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "在途记录保存失败" };
  }
}

export function resolvePendingSubscription(input: { id: number; outcome: "settled" | "failed" | "cancelled"; shares?: number; confirmedOn?: string; tDate?: string; executionOn?: string; cutoffPeriod?: CutoffPeriod }): PendingResult {
  const db = getDb();
  if (!["settled", "failed", "cancelled"].includes(input.outcome)) return { ok: false, error: "处理结果不合法" };
  const row = db.prepare(`SELECT id, COALESCE(application_on,execution_on) AS application_on, cutoff_period,
    ${applicationEvidenceSql} FROM positions p WHERE id = ? AND status = 'pending'`).get(input.id) as ApplicationEvidence & { id: number; application_on: string | null; cutoff_period: CutoffPeriod | null } | undefined;
  if (!row) return { ok: false, error: "找不到这笔在途申购，或已处理" };
  if (input.outcome === "settled") {
    const executionOn = row.application_on ?? input.executionOn;
    const cutoffPeriod = row.cutoff_period ?? input.cutoffPeriod;
    if (input.executionOn && input.executionOn !== executionOn) return { ok: false, error: "实际申购日期与原记录不一致" };
    if (!isISODate(executionOn ?? "")) return { ok: false, error: "请补齐实际申购日期" };
    if (cutoffPeriod !== "before_15" && cutoffPeriod !== "after_15") return { ok: false, error: "请补齐 15:00 前后信息" };
    if (!Number.isFinite(input.shares) || (input.shares ?? 0) <= 0) return { ok: false, error: "确认份额必须大于 0" };
    if (!isISODate(input.tDate ?? "") || !isISODate(input.confirmedOn ?? "")) return { ok: false, error: "请填写 T 日和份额确认日期" };
    if (!validSubscriptionDate(executionOn!, input.tDate!)) return { ok: false, error: "T 日不能早于申购日期" };
    const conflict = confirmationError(row, executionOn!, input.cutoffPeriod ?? cutoffPeriod, input.tDate!, beijingTodayISO());
    if (conflict) return { ok: false, error: conflict };
    if (input.confirmedOn! < input.tDate!) return { ok: false, error: "确认日期不能早于 T 日" };
    const result = db.prepare("UPDATE positions SET status = 'settled', auto_generated = 0, t_nav = NULL, shares = ?, execution_on = COALESCE(execution_on,?), cutoff_period = ?, t_date = ?, t_date_source = CASE WHEN dca_plan_id IS NOT NULL THEN 'platform' END, recorded_on = ?, confirmed_on = ?, updated_at = ? WHERE id = ? AND status = 'pending' AND t_date IS ? AND t_date_source IS ?")
      .run(input.shares, executionOn, cutoffPeriod, input.tDate, input.tDate, input.confirmedOn, new Date().toISOString(), input.id, row.tDate, row.tDateSource);
    if (!result.changes) return { ok: false, error: "这笔申购已处理，请刷新后核对" };
  } else {
    const closed = db.transaction(() => {
      const position = db.prepare("SELECT dca_plan_id, cost FROM positions WHERE id = ?").get(input.id) as { dca_plan_id: number | null; cost: number };
      const result = db.prepare("UPDATE positions SET status = ?, closed_on = ?, updated_at = ? WHERE id = ? AND status = 'pending'")
        .run(input.outcome, beijingTodayISO(), new Date().toISOString(), input.id);
      if (!result.changes) return false;
      if (position.dca_plan_id != null) db.prepare(`UPDATE dca_plans SET invested_total = MAX(0, ${investedTotalDeltaSql("subtract")}) WHERE id = ?`)
        .run(position.cost, position.dca_plan_id);
      return true;
    }).immediate();
    if (!closed) return { ok: false, error: "这笔申购已处理，请刷新后核对" };
  }
  return { ok: true, id: input.id };
}
