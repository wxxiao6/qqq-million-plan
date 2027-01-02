import { editableExecution } from "./editable-execution";
import { previewDcaCreation } from "@/lib/dca-creation";
import { investedTotalDeltaSql } from "@/lib/sql-money";
import { decimal, estimateFundShares, isMoneyAmount, roundMoney, sumMoney } from "@/lib/decimal";
import { reconcileDueDcaPlan, updateAutoPendingEstimates } from "../ledger/recent-pending";
import {
  dcaChannelWarning,
  dcaEditIdentityError,
  dcaFrequencyLabel,
  deriveNextDebitDate,
  calculateDcaFee,
  dcaPostNote,
  normalizeDcaFee,
  roundDcaMoney,
  resolveDcaDestination,
  validateDcaInput,
  type DcaBoard,
  type DcaChannelKind,
  type DcaFeeKind,
  type DcaFrequency,
  type DcaInput,
  type DcaExecutionInput,
  type DcaPlanStatus,
  type DcaPlanView,
  type DcaShareCandidate,
  type DcaShareClass,
} from "@/lib/dca";
import { getDb } from "../db";
import { listNasdaqFunds, type CatalogRow } from "../funds/catalog";
import { quotaScopes } from "@/lib/quota-trial";
import { currentQuotaRows, documentedQuotaPool, quotaEvidenceUrl } from "@/lib/nasdaq-quota-summary";
import { scheduledMarketClosure } from "@/lib/us-stock-session";
import { beijingDateISOFromInstant, beijingTodayISO, isISODate, shiftISO } from "@/lib/format";
import { createPendingSubscription } from "../ledger/pending";
import { dcaTermsOn, nextDcaScheduleInstallment } from "@/lib/dca-schedule";
import { closuresSql, dcaRevisionsSql, readDcaSchedule, type StoredDcaSchedule } from "./revision-storage";
import { INVALID_PLATFORM } from "../platforms/named";

export type { DcaBoard, DcaPlanView as DcaPlan, DcaShareCandidate };

function validateExecution(input: DcaExecutionInput | null | undefined): string | null {
  if (!input || input.status === "not_bought") return null;
  if (!isISODate(input.executionDate ?? "")) return "请输入实际买入日期";
  if (input.actualCashDebited != null && (!Number.isFinite(input.actualCashDebited) || input.actualCashDebited <= 0)) return "实际扣款金额不合法";
  if (input.actualFeeAmount != null && (!Number.isFinite(input.actualFeeAmount) || input.actualFeeAmount < 0)) {
    return "实际手续费不合法";
  }
  if ((input.actualCashDebited != null && !isMoneyAmount(input.actualCashDebited)) || (input.actualFeeAmount != null && !isMoneyAmount(input.actualFeeAmount))) return "扣款金额和手续费最多保留两位小数";
  return null;
}

export type PlanRow = {
  id: number;
  exposure: "nasdaq";
  symbol: string;
  share_class: DcaShareClass;
  name: string | null;
  channel_kind: DcaChannelKind;
  account: string | null;
  platform_key?: string | null;
  amount: number;
  invested_total: number;
  fee_kind: DcaFeeKind | null;
  fee_value: number | null;
  frequency: DcaFrequency;
  weekday: number | null;
  month_day: number | null;
  start_date: string;
  next_debit_date: string | null;
  imported_through: string | null;
  cutoff_period: "before_15" | "after_15";
  status: "active" | "paused";
  ended_at: string | null;
  note: string | null;
  schedule_revision?: number;
  revisions_json?: string;
  closures_json?: string;
  first_t_date?: string | null;
  first_application_on?: string | null;
  first_execution_on?: string | null;
  first_cutoff_period?: "before_15" | "after_15" | null;
};

export type UniverseRow = {
  symbol: string;
  share_class: DcaShareClass;
  name: string;
  currency: "CNY" | "USD";
  market_type: "otc" | "etf" | "lof";
  market_closed?: string;
  direct_closed?: string;
  agency_closed?: string;
};

export const DCA_UNIVERSE_SQL = `SELECT code AS symbol, share_class, name,
        (SELECT json_group_array(substr(key,18)) FROM app_kv WHERE key LIKE 'us-market-closed:%') AS market_closed,
        ${closuresSql("f.code", "f.share_class", "'direct'")} AS direct_closed,
        ${closuresSql("f.code", "f.share_class", "'agency'")} AS agency_closed
       FROM nasdaq_funds f
       WHERE currency = 'CNY' AND market_type = 'otc'
       ORDER BY code, share_class`;

function loadCandidates(): DcaShareCandidate[] {
  const universe = getDb().prepare(DCA_UNIVERSE_SQL).all() as UniverseRow[];
  return buildDcaCandidates(universe, listNasdaqFunds(getDb()));
}

export function buildDcaCandidates(universe: UniverseRow[], funds: CatalogRow[], today = beijingTodayISO()): DcaShareCandidate[] {
  const closed = scheduledMarketClosure(today) || JSON.parse(universe[0]?.market_closed ?? "[]").includes(today);
  const quotes = currentQuotaRows(funds.filter(f => f.venue === "otc" && f.currency === "CNY"), today);
  const scopes = quotaScopes(quotes);
  const byKey = new Map(quotes.map(f => [`${f.code}:${f.shareClass}`, f]));
  return universe.map(row => {
    const key = `${row.symbol}:${row.share_class}`;
    const fund = byKey.get(key);
    const evidence: DcaShareCandidate["evidence"] = {};
    for (const channel of ["direct", "agency"] as const) {
      if (closed || !fund?.[`${channel}TradeStatus`]) continue;
      const source = quotaEvidenceUrl(fund[`${channel}QuoteSourceUrl`]);
      const pool = documentedQuotaPool(fund, channel);
      if (source) evidence[channel] = { source, shared: (scopes.get(pool ?? "")?.length ?? 0) > 1 };
    }
    return {
      key, symbol: row.symbol, shareClass: row.share_class, name: row.name,
      closedDays: { direct: JSON.parse(row.direct_closed ?? "[]"), agency: JSON.parse(row.agency_closed ?? "[]") },
      quotaDate: today, marketClosed: closed, evidence,
      // Recording historical purchases is independent of today's limit.
      historyChannels: (["direct", "agency"] as const).filter(channel => fund && fund[`${channel}Status`] !== "unavailable"),
      directStatus: closed ? null : fund?.directTradeStatus ?? null,
      agencyStatus: closed ? null : fund?.agencyTradeStatus ?? null,
      directDailyLimit: closed ? null : fund?.directDailyLimit ?? null,
      agencyDailyLimit: closed ? null : fund?.agencyDailyLimit ?? null,
    };
  });
}

function cellStatusFor(
  candidates: DcaShareCandidate[],
  symbol: string,
  shareClass: string,
  channelKind: DcaChannelKind,
): string | null {
  const found = candidates.find(
    (row) => row.symbol === symbol && row.shareClass === shareClass,
  );
  if (!found) return null;
  return channelKind === "direct" ? found.directStatus : found.agencyStatus;
}

function mapPlan(row: PlanRow, candidates: DcaShareCandidate[], recordedDates: string[]): DcaPlanView {
  const status = cellStatusFor(
    candidates,
    row.symbol,
    row.share_class,
    row.channel_kind,
  );
  const schedule = readDcaSchedule(row);
  const today = beijingTodayISO();
  const terms = dcaTermsOn(schedule, (row.ended_at && beijingDateISOFromInstant(row.ended_at)) || today);
  const from = row.imported_through ? shiftISO(row.imported_through, 1) : row.start_date;
  const nextDebitDate = nextDcaScheduleInstallment(schedule, from, recordedDates)?.date ?? null;
  const handledDates = nextDebitDate ? recordedDates.filter(date => date > nextDebitDate) : [];
  return {
    id: row.id,
    exposure: row.exposure ?? "nasdaq",
    symbol: row.symbol,
    shareClass: row.share_class,
    name: row.name,
    channelKind: row.channel_kind,
    account: row.account,
    ...(row.platform_key && { platformKey: row.platform_key }),
    amount: terms.amount,
    investedTotal: roundMoney(row.invested_total),
    fundInvestedTotal: roundMoney(row.invested_total),
    feeKind: terms.feeKind,
    feeValue: terms.feeValue,
    frequency: terms.frequency,
    weekday: terms.weekday,
    monthDay: terms.monthDay,
    startDate: row.start_date,
    nextDebitDate,
    ...(row.imported_through && { importedThrough: row.imported_through }),
    ...(handledDates.length && { handledDates }),
    cutoffPeriod: terms.cutoffPeriod,
    dueToday: row.status === "active" && nextDebitDate === today,
    status: row.ended_at ? "ended" : row.status,
    note: terms.note,
    frequencyLabel: dcaFrequencyLabel(terms.frequency, terms.weekday, terms.monthDay),
    schedule: schedule.revisions.length || schedule.first || schedule.closedDays ? schedule : undefined,
    scheduleRevision: row.schedule_revision ?? 0,
    channelWarning:
      (row.exposure ?? "nasdaq") === "nasdaq" && !candidates[0]?.marketClosed ? dcaChannelWarning(status) : null,
  };
}

export function listDcaShareCandidates(): DcaShareCandidate[] {
  return loadCandidates();
}

export const dcaPlansSql = (scoped: boolean, includeClosures = true) => `SELECT p.id, p.exposure, p.symbol, p.share_class, f.name, p.channel_kind, p.account, p.platform_key,
              p.amount, p.invested_total, p.fee_kind, p.fee_value, p.frequency, p.weekday,
              p.month_day, p.start_date, p.next_debit_date, p.imported_through, p.cutoff_period, p.status, p.ended_at, p.note, p.schedule_revision,
              p.first_t_date,p.first_t_source,p.first_application_on,p.first_execution_on,p.first_cutoff_period, ${dcaRevisionsSql("p")} AS revisions_json, ${includeClosures ? closuresSql() : "NULL"} AS closures_json
       FROM dca_plans p LEFT JOIN nasdaq_funds f ON f.code = p.symbol
       WHERE p.exposure = 'nasdaq' ${scoped ? 'AND p.user_id=?' : ''} ORDER BY p.id`;
export const dcaRecordedDatesSql = (scoped: boolean) => `SELECT dca_plan_id, COALESCE(execution_on, recorded_on) AS date
    FROM positions WHERE dca_plan_id IS NOT NULL ${scoped ? "AND user_id=?" : ""}
    UNION SELECT r.plan_id,r.execution_on FROM dca_quota_reviews r
    ${scoped ? "JOIN dca_plans p ON p.id=r.plan_id WHERE p.user_id=?" : ""}`;
export type DcaRecordedDate = { dca_plan_id: number; date: string | null };

export function listDcaPlans(userId?: string, candidates = loadCandidates()): DcaPlanView[] {
  const scoped = userId !== undefined;
  const rows = getDb().prepare(dcaPlansSql(scoped)).all(...(scoped ? [userId] : [])) as PlanRow[];
  const executions = getDb().prepare(dcaRecordedDatesSql(scoped)).all(...(scoped ? [userId, userId] : [])) as DcaRecordedDate[];
  return buildDcaPlans(rows, candidates, executions);
}

export function buildDcaPlans(rows: PlanRow[], candidates: DcaShareCandidate[], executions: DcaRecordedDate[]): DcaPlanView[] {
  const recordedDates = new Map<number, string[]>();
  for (const execution of executions) {
    if (!execution.date) continue;
    const dates = recordedDates.get(execution.dca_plan_id) ?? [];
    dates.push(execution.date);
    recordedDates.set(execution.dca_plan_id, dates);
  }
  const plans = rows.map((row) => mapPlan(row, candidates, recordedDates.get(row.id) ?? []));
  const totals = new Map<string, number>();
  for (const plan of plans) {
    const key = `${plan.exposure}:${plan.symbol}:${plan.shareClass}`;
    totals.set(key, (totals.get(key) ?? 0) + plan.investedTotal);
  }
  return plans.map((plan) => ({
    ...plan,
    fundInvestedTotal:
      totals.get(`${plan.exposure}:${plan.symbol}:${plan.shareClass}`) ?? 0,
  }));
}

export function getDcaBoard(userId?: string): DcaBoard {
  const candidates = loadCandidates();
  const plans = listDcaPlans(userId, candidates);
  return {
    plans,
    candidates,
    activeCount: plans.filter((plan) => plan.status === "active").length,
    totalInvested: sumMoney(plans.map((plan) => plan.investedTotal)),
    emptyUniverse: candidates.length === 0,
  };
}

export type DcaFeeDetail = {
  positionId: number;
  planId: number;
  symbol: string;
  account: string;
  platformKey?: string | null;
  recordedOn: string | null;
  tDate: string | null;
  applicationOn?: string | null;
  executionOn: string | null;
  cashDebited: number;
  feeAmount: number;
  subscriptionAmount: number;
  autoGenerated: boolean;
  debitVerified?: boolean;
  cutoffPeriod: "before_15" | "after_15" | null;
  status: "pending" | "settled" | "failed" | "cancelled";
};

export function listDcaFeeDetails(): DcaFeeDetail[] {
  return listDcaExecutionHistory().filter((record) => record.status === "pending" || record.status === "settled");
}

export const dcaHistorySql = (scoped: boolean) => `SELECT p.id AS position_id, p.dca_plan_id, p.symbol, p.account, p.platform_key,
              p.recorded_on, p.t_date, p.execution_on, p.application_on, COALESCE(p.cash_debited, p.cost) AS cash_debited,
              COALESCE(p.fee_amount, 0) AS fee_amount, p.cost AS subscription_amount,
              p.status, p.auto_generated, (p.auto_generated=0 AND p.cash_debited IS NOT NULL) AS debit_verified, p.cutoff_period
       FROM positions p
       JOIN dca_plans d ON d.id = p.dca_plan_id AND d.exposure = 'nasdaq'
       WHERE p.status IN ('pending', 'settled', 'failed', 'cancelled')
         ${scoped ? "AND p.user_id=? AND d.user_id=p.user_id" : ""}
       ORDER BY COALESCE(p.execution_on, p.recorded_on) DESC, p.id DESC`;

export function listDcaExecutionHistory(userId?: string): DcaFeeDetail[] {
  const scoped = userId !== undefined;
  return mapDcaHistory(getDb().prepare(dcaHistorySql(scoped)).all(...(scoped ? [userId] : [])));
}

export function mapDcaHistory(rows: unknown[]): DcaFeeDetail[] {
  return rows.map((row) => {
      const value = row as {
        position_id: number;
        dca_plan_id: number;
        symbol: string;
        account: string;
        platform_key?: string | null;
        recorded_on: string | null;
        t_date: string | null;
        application_on: string | null;
        execution_on: string | null;
        cash_debited: number;
        fee_amount: number;
        subscription_amount: number;
        auto_generated: number;
        debit_verified: number;
        cutoff_period: "before_15" | "after_15" | null;
        status: DcaFeeDetail["status"];
      };
      return {
        positionId: value.position_id,
        planId: value.dca_plan_id,
        symbol: value.symbol,
        account: value.account,
        ...(value.platform_key && { platformKey: value.platform_key }),
        recordedOn: value.recorded_on,
        tDate: value.t_date,
        applicationOn: value.application_on ?? value.execution_on,
        executionOn: value.execution_on,
        cashDebited: value.cash_debited,
        feeAmount: value.fee_amount,
        subscriptionAmount: value.subscription_amount,
        autoGenerated: value.auto_generated === 1,
        debitVerified: value.debit_verified === 1,
        cutoffPeriod: value.cutoff_period,
        status: value.status,
      };
    });
}

export function getDcaFeeTotal(): number {
  const row = getDb()
    .prepare(
      `SELECT COALESCE(SUM(COALESCE(p.fee_amount, 0)), 0) AS total
       FROM positions p JOIN dca_plans d ON d.id = p.dca_plan_id AND d.exposure = 'nasdaq'
       WHERE p.status IN ('pending', 'settled')`,
    )
    .get() as { total: number };
  return roundMoney(row.total);
}

export type DcaWriteResult =
  | { ok: true; id: number }
  | { ok: false; error: string };

export function upsertDcaPlan(
  input: DcaInput & { id?: number },
  options?: { importPastPending: boolean; userId?: string },
): DcaWriteResult {
  try {
    return getDb().transaction(() => {
      const result = upsertDcaPlanInternal(input, options !== undefined, options?.userId);
      if (!result.ok) throw new Error(result.error);
      getDb().prepare('UPDATE dca_plans SET cutoff_period=? WHERE id=?').run(input.cutoffPeriod ?? 'before_15', result.id);
      if (!input.id && options?.importPastPending) {
        reconcileDueDcaPlan(result.id, beijingTodayISO());
      }
      return result;
    }).immediate();
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "定投计划保存失败" };
  }
}

function upsertDcaPlanInternal(
  input: DcaInput & { id?: number },
  reconcileBeforeEdit: boolean,
  userId?: string,
): DcaWriteResult {
  const error = validateDcaInput(input);
  if (error) return { ok: false, error };
  const executionError = validateExecution(input.execution);
  if (executionError) return { ok: false, error: executionError };

  let existing: (Pick<DcaPlanView, "symbol" | "shareClass" | "channelKind" | "account" | "platformKey"> & { endedAt: string | null; scheduleRevision: number }) | undefined;
  if (input.id) {
    existing = getDb().prepare(
      `SELECT symbol, share_class AS shareClass, channel_kind AS channelKind, account, platform_key AS platformKey, ended_at AS endedAt, schedule_revision AS scheduleRevision
       FROM dca_plans WHERE id = ? AND exposure = 'nasdaq'`,
    ).get(input.id) as typeof existing;
    if (!existing) return { ok: false, error: "找不到该定投计划" };
    if (existing.endedAt) return { ok: false, error: "已结束的计划不可修改" };
    if (existing.scheduleRevision || existing.platformKey) return { ok: false, error: "请选择调整生效日期" };
    const identityError = dcaEditIdentityError(existing, input);
    if (identityError) return { ok: false, error: identityError };
  }

  const symbol = existing?.symbol ?? input.symbol.trim();
  const shareClass = existing?.shareClass ?? input.shareClass;
  const channelKind = existing?.channelKind ?? input.channelKind as DcaChannelKind;
  const platformKey = existing?.platformKey ?? input.platformKey ?? null;
  const resolvedAccount = resolveDcaDestination(channelKind, existing?.account ?? input.account, platformKey);
  if (!resolvedAccount.ok) return { ok: false, error: resolvedAccount.error };
  if (platformKey && (!userId || !getDb().prepare("SELECT 1 FROM purchase_platforms WHERE key=? AND user_id=?").get(platformKey, userId))) {
    return { ok: false, error: INVALID_PLATFORM };
  }
  const fee = normalizeDcaFee(input.feeKind, input.feeValue);
  if (!fee.ok) return { ok: false, error: fee.error };

  const candidates = loadCandidates();
  const inUniverse = candidates.some(
    (row) =>
      row.symbol === symbol && row.shareClass === shareClass,
  );
  if (!inUniverse) {
    return { ok: false, error: "请选择支持定投的人民币场外份额" };
  }

  const duplicate = getDb().prepare(
    "SELECT id FROM dca_plans WHERE exposure = 'nasdaq' AND symbol = ? AND COALESCE(platform_key,account) = ? AND ended_at IS NULL AND id <> ? LIMIT 1",
  ).get(symbol, platformKey ?? resolvedAccount.account, input.id ?? -1);
  if (duplicate) return { ok: false, error: "该购买平台已存在此基金的定投计划，请编辑或恢复已有计划" };

  const frequency = input.frequency as DcaFrequency;
  const weekday =
    frequency === "weekly" || frequency === "biweekly"
      ? (input.weekday ?? null)
      : null;
  const monthDay = frequency === "monthly" ? (input.monthDay ?? null) : null;
  const nextDebitDate = deriveNextDebitDate({
    frequency,
    startDate: input.startDate,
    weekday,
    monthDay,
  });
  const now = new Date().toISOString();
  const account = resolvedAccount.account;
  const note = input.note?.trim() || null;

  if (input.id) {
    // Reconcile using the old terms after validating the edit, in the same transaction.
    if (reconcileBeforeEdit) reconcileDueDcaPlan(input.id);
    getDb()
      .prepare(
        `UPDATE dca_plans
         SET amount = ?, fee_kind = ?, fee_value = ?, frequency = ?,
             weekday = ?, month_day = ?, start_date = ?, next_debit_date = ?,
             note = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        input.amount,
        fee.feeKind,
        fee.feeValue,
        frequency,
        weekday,
        monthDay,
        input.startDate,
        nextDebitDate,
        note,
        now,
        input.id,
      );
    const execution = recordDcaExecution({
      planId: input.id,
      symbol,
      account,
      amount: input.amount,
      feeKind: fee.feeKind,
      feeValue: fee.feeValue,
      execution: input.execution,
      frequency,
      monthDay,
    });
    return execution.ok ? { ok: true, id: input.id } : execution;
  }

  const result = getDb()
    .prepare(
      `INSERT INTO dca_plans (
         exposure, symbol, share_class, channel_kind, account, amount, fee_kind, fee_value,
         frequency, weekday, month_day, start_date, next_debit_date, status,
         note, updated_at, platform_key, user_id
       ) VALUES ('nasdaq', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`,
    )
    .run(
      symbol,
      shareClass,
      channelKind,
      account,
      input.amount,
      fee.feeKind,
      fee.feeValue,
      frequency,
      weekday,
      monthDay,
      input.startDate,
      nextDebitDate,
      note,
      now,
      platformKey,
      platformKey ? userId ?? null : null,
    );
  const id = Number(result.lastInsertRowid);
  if (reconcileBeforeEdit || input.appliedAt || input.tDate || input.startDate === beijingTodayISO(new Date(now))) {
    const { days } = getDb().prepare(`SELECT ${closuresSql()} AS days FROM dca_plans p WHERE id=?`).get(id) as { days: string };
    const created = new Date(now);
    const preview = previewDcaCreation(input, beijingTodayISO(created), JSON.parse(days), created);
    if (!preview.ok) return preview;
    const { first } = preview;
    getDb().prepare(`UPDATE dca_plans SET first_application_on=?, first_cutoff_period=?, first_t_date=?,
      first_execution_on=?, first_t_source=?, next_debit_date=? WHERE id=?`).run(first?.day ?? null, first?.cutoff ?? null, first?.tDate ?? null,
      first?.executionOn ?? null, first?.source ?? null, preview.firstDate, id);
  }
  const execution = recordDcaExecution({
    planId: id,
    symbol,
    account,
    amount: input.amount,
    feeKind: fee.feeKind,
    feeValue: fee.feeValue,
    execution: input.execution,
    frequency,
    monthDay,
  });
  return execution.ok ? { ok: true, id } : execution;
}

function recordDcaExecution(input: {
  planId: number;
  symbol: string;
  account: string;
  amount: number;
  feeKind: DcaFeeKind | null;
  feeValue: number | null;
  execution: DcaExecutionInput | null | undefined;
  frequency: DcaFrequency;
  monthDay: number | null;
}): DcaWriteResult {
  const execution = input.execution;
  if (!execution || execution.status === "not_bought") return { ok: true, id: input.planId };
  const executionDate = execution.executionDate as string;
  const cashDebited = execution.actualCashDebited ?? input.amount;
  const feeAmount = calculateDcaFee(
    cashDebited,
    input.feeKind,
    input.feeValue,
    execution.actualFeeAmount,
  );
  const subscriptionAmount = roundDcaMoney(decimal(cashDebited).minus(feeAmount).toNumber());
  if (subscriptionAmount <= 0) return { ok: false, error: "手续费不能大于等于定投金额" };
  return createPendingSubscription({
    symbol: input.symbol, account: input.account as "alipay" | "gf_direct" | "cmb" | "jd" | "other",
    executionOn: executionDate, tDate: execution.tDate, appliedAt: execution.appliedAt,
    cutoffPeriod: execution.status === "bought_before_cutoff" ? "before_15" : "after_15",
    cashDebited, feeAmount, dcaPlanId: input.planId,
    note: dcaPostNote(executionDate),
  });
}

/** 已有计划的真实扣款单独记录，不触碰计划配置。 */
export function recordPlanExecution(planId: number, execution: DcaExecutionInput, userId?: string): DcaWriteResult {
  if (execution.status !== "bought_before_cutoff" && execution.status !== "bought_after_cutoff") {
    return { ok: false, error: "请选择 15:00 前或后" };
  }
  const error = validateExecution(execution);
  if (error) return { ok: false, error };
  const db = getDb();
  return db.transaction(() => {
    const plan = db.prepare(`SELECT p.*, ${dcaRevisionsSql("p")} AS revisions_json, ${closuresSql()} AS closures_json
      FROM dca_plans p WHERE id=? AND exposure='nasdaq'`).get(planId) as
      (StoredDcaSchedule & { id: number; symbol: string; account: string | null; ended_at: string | null; platform_key?: string | null; user_id?: string | null }) | undefined;
    if (!plan?.account) return { ok: false as const, error: "找不到该纳指定投计划" };
    if (plan.platform_key && userId && plan.user_id !== userId) return { ok: false as const, error: INVALID_PLATFORM };
    if (plan.ended_at) return { ok: false as const, error: "已结束的计划不可记录扣款" };
    const schedule = readDcaSchedule(plan);
    const terms = dcaTermsOn(schedule, schedule.first && schedule.first.day === execution.executionDate
      ? schedule.first.executionOn : execution.executionDate!);
    return recordDcaExecution({
      ...terms, planId: plan.id, symbol: plan.symbol, account: plan.account, execution,
    });
  }).immediate();
}

export function setDcaPlanStatus(
  id: number,
  status: DcaPlanStatus,
): DcaWriteResult {
  if (status !== "active" && status !== "paused" && status !== "ended") {
    return { ok: false, error: "状态不合法" };
  }
  const db = getDb();
  try {
    db.transaction(() => {
      const existing = db.prepare("SELECT id, status, ended_at FROM dca_plans WHERE id = ? AND exposure = 'nasdaq'")
        .get(id) as { id: number; status: "active" | "paused"; ended_at: string | null } | undefined;
      if (!existing) throw new Error("找不到该定投计划");
      if (existing.ended_at) throw new Error("计划已结束，无法更改状态");
      if (existing.status === "active" && status !== "active") reconcileDueDcaPlan(id);
      const now = new Date().toISOString();
      if (existing.status === "paused" && status === "active") {
        const duplicate = db.prepare(`SELECT 1 FROM dca_plans other JOIN dca_plans current ON current.id = ?
          WHERE other.id <> current.id AND other.exposure = 'nasdaq' AND other.symbol = current.symbol
            AND COALESCE(other.platform_key,other.account) = COALESCE(current.platform_key,current.account) AND other.ended_at IS NULL LIMIT 1`).get(id);
        if (duplicate) throw new Error("该购买平台已存在此基金的定投计划，请先处理重复计划");
        const yesterday = shiftISO(beijingTodayISO(), -1);
        db.prepare("UPDATE dca_plans SET imported_through = CASE WHEN imported_through IS NULL OR imported_through < ? THEN ? ELSE imported_through END WHERE id = ?").run(yesterday, yesterday, id);
      }
      db.prepare("UPDATE dca_plans SET status = ?, ended_at = ?, updated_at = ? WHERE id = ?")
        .run(status === "active" ? "active" : "paused", status === "ended" ? now : null, now, id);
      if (status === "ended") {
        const removed = db.prepare("DELETE FROM dca_plan_revisions WHERE plan_id=? AND effective_on>?").run(id, beijingTodayISO());
        if (removed.changes) db.prepare("UPDATE dca_plans SET schedule_revision=schedule_revision+1 WHERE id=?").run(id);
      }
      if (existing.status === "paused" && status === "active") reconcileDueDcaPlan(id);
    }).immediate();
  } catch (error) { return { ok: false, error: error instanceof Error ? error.message : "计划状态更新失败" }; }
  return { ok: true, id };
}

export function removeDcaPlan(id: number): DcaWriteResult {
  const existing = getDb()
    .prepare("SELECT id FROM dca_plans WHERE id = ? AND exposure = 'nasdaq'")
    .get(id) as { id: number } | undefined;
  if (!existing) return { ok: false, error: "找不到该定投计划" };
  if (getDb().prepare("SELECT 1 FROM positions WHERE dca_plan_id = ? UNION ALL SELECT 1 FROM dca_quota_reviews WHERE plan_id=? LIMIT 1").get(id, id)) {
    return { ok: false, error: "计划已有记账或核对记录，请暂停计划以保留账本关联" };
  }
  getDb().prepare("DELETE FROM dca_plans WHERE id = ?").run(id);
  return { ok: true, id };
}

/** 修正已自动记账的金额，或将该笔标为失败／撤单。 */
export function correctDcaExecution(input: { id: number; cashDebited: number; feeAmount: number; outcome: "keep" | "failed" | "cancelled" }, userId?: string): DcaWriteResult {
  if (!Number.isFinite(input.cashDebited) || input.cashDebited <= 0) return { ok: false, error: "记账金额必须大于 0" };
  if (!Number.isFinite(input.feeAmount) || input.feeAmount < 0 || input.feeAmount >= input.cashDebited) return { ok: false, error: "手续费须小于记账金额" };
  if (!isMoneyAmount(input.cashDebited) || !isMoneyAmount(input.feeAmount)) return { ok: false, error: "扣款金额和手续费最多保留两位小数" };
  if (!["keep", "failed", "cancelled"].includes(input.outcome)) return { ok: false, error: "处理方式不合法" };
  const db = getDb();
  try {
    return db.transaction(() => {
      const row = db.prepare(`SELECT symbol, dca_plan_id, status, cost, t_nav, shares, t_date < COALESCE(application_on,execution_on) AS reversed
        FROM positions WHERE id=? AND ${editableExecution}`).get(input.id, userId ?? null) as {
          symbol: string; dca_plan_id: number; status: string; cost: number; reversed: number | null; t_nav: number | null; shares: number | null;
        } | undefined;
      if (!row || (row.status !== "pending" && row.status !== "settled")) return { ok: false as const, error: "找不到可修正的定投记录" };
      const cost = roundDcaMoney(decimal(input.cashDebited).minus(input.feeAmount).toNumber());
      const removed = input.outcome !== "keep";
      if (!removed && row.reversed) return { ok: false as const, error: "申购归属日早于申请日，请先核对原笔" };
      const shares = row.t_nav && row.t_nav > 0 ? estimateFundShares(cost, row.t_nav) : row.shares;
      db.prepare(`UPDATE positions SET auto_generated=0, cash_debited=?, fee_amount=?, cost=?, shares=?, status=?, closed_on=?, updated_at=? WHERE id=?`)
        .run(input.cashDebited, input.feeAmount, cost, shares, removed ? input.outcome : row.status, removed ? beijingTodayISO() : null, new Date().toISOString(), input.id);
      db.prepare(`UPDATE dca_plans SET invested_total=MAX(0, ${investedTotalDeltaSql()}), updated_at=? WHERE id=?`)
        .run(removed ? -row.cost : cost - row.cost, new Date().toISOString(), row.dca_plan_id);
      if (!removed && row.status === "pending") updateAutoPendingEstimates(row.symbol);
      return { ok: true as const, id: input.id };
    })();
  } catch (error) { return { ok: false, error: error instanceof Error ? error.message : "修正记账失败" }; }
}
