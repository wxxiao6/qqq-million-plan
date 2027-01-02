import { dcaEditIdentityError, normalizeDcaFee, validateDcaInput, type DcaInput, type DcaPlanView } from "@/lib/dca";
import { type DcaScheduleRevision, dcaTermsOn, nextDcaScheduleInstallment, pendingDcaRevision, revisedDcaTerms } from "@/lib/dca-schedule";
import { beijingTodayISO, isISODate, shiftISO } from "@/lib/format";
import type { ReconcileD1 } from "../ledger/reconcile-d1";
import type { DcaWriteResult } from "./index";
import { resolveNamedPlatform } from "../platforms/named";
import { closuresSql, dcaRevisionsSql, readDcaSchedule, type StoredDcaSchedule } from "./revision-storage";

export type DcaRevisionEdit = DcaInput & { id: number; effectiveOn: string; expectedRevision: number };

type RevisionChange = {
  id: number;
  expectedRevision: number;
  effectiveOn: string;
  edit?: DcaRevisionEdit;
};
type RevisionPlan = StoredDcaSchedule & Pick<DcaPlanView, "symbol" | "shareClass" | "channelKind" | "account" | "platformKey"> & {
  ended_at: string | null;
  status: string;
  updated_at: string;
  imported_through: string | null;
  eligible: number;
  schedule_revision: number;
};

const STALE = "计划已更新，请刷新后重新调整";

async function changeRevision(db: ReconcileD1, change: RevisionChange, today: string, userId?: string): Promise<DcaWriteResult> {
  const { id, effectiveOn, expectedRevision, edit } = change;
  if (!Number.isSafeInteger(id) || id <= 0) return { ok: false, error: "找不到该定投计划" };
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) return { ok: false, error: STALE };
  if (!isISODate(effectiveOn) || effectiveOn <= today) return { ok: false, error: "请选择今天之后的生效日期" };
  const bind = (sql: string, ...args: (string | number | null)[]) => db.prepare(sql).bind(...args);
  const [plans] = await db.batch([bind(`SELECT p.*, p.share_class AS shareClass, p.channel_kind AS channelKind, p.platform_key AS platformKey,
    ${dcaRevisionsSql("p")} AS revisions_json, ${closuresSql()} AS closures_json,
    EXISTS (SELECT 1 FROM nasdaq_funds f WHERE f.code=p.symbol AND f.share_class=p.share_class AND f.currency='CNY' AND f.market_type='otc') AS eligible
    FROM dca_plans p WHERE p.id=? AND p.exposure='nasdaq' AND (? IS NULL OR p.user_id=?)`, id, userId ?? null, userId ?? null)]);
  const plan = plans.results[0] as RevisionPlan | undefined;
  if (!plan) return { ok: false, error: "找不到该定投计划" };
  if (plan.ended_at) return { ok: false, error: "已结束的计划不可修改" };
  const destination = await resolveNamedPlatform(db, userId, plan.account ?? "", plan.platformKey);
  if (!destination.ok) return destination;
  const schedule = readDcaSchedule(plan);
  const pending = pendingDcaRevision(schedule, today);
  schedule.revisions = schedule.revisions.filter((revision) => revision.effectiveOn <= today);
  let revision: DcaScheduleRevision | undefined;
  if (edit) {
    if (effectiveOn < plan.start_date) return { ok: false, error: "生效日期不能早于原计划起始日" };
    const error = validateDcaInput({ ...edit, startDate: plan.start_date }) || dcaEditIdentityError(plan, edit);
    if (error) return { ok: false, error };
    if ((edit.frequency === "weekly" || edit.frequency === "biweekly") && !Number.isInteger(edit.weekday)) return { ok: false, error: "请选择周几" };
    if (edit.frequency === "monthly" && !Number.isInteger(edit.monthDay)) return { ok: false, error: "请选择几号（1–28）" };
    if (!plan.eligible) return { ok: false, error: "请选择支持定投的人民币场外份额" };
    if (edit.execution && edit.execution.status !== "not_bought") return { ok: false, error: "请通过扣款记录录入实际交易" };
    const fee = normalizeDcaFee(edit.feeKind, edit.feeValue);
    if (!fee.ok) return fee;
    const frequency = edit.frequency as StoredDcaSchedule["frequency"];
    const previous = dcaTermsOn(schedule, effectiveOn);
    revision = revisedDcaTerms(previous, {
      startDate: plan.start_date,
      amount: edit.amount,
      frequency,
      weekday: frequency === "weekly" || frequency === "biweekly" ? edit.weekday ?? null : null,
      monthDay: frequency === "monthly" ? edit.monthDay ?? null : null,
      feeKind: fee.feeKind,
      feeValue: fee.feeValue,
      cutoffPeriod: edit.cutoffPeriod ?? previous.cutoffPeriod ?? "before_15",
      note: edit.note?.trim() || null,
    }, effectiveOn);
  }

  const samePending = Boolean(revision && pending && Object.entries(revision).every(([key, value]) => pending[key as keyof typeof pending] === value));
  if (plan.schedule_revision !== expectedRevision) {
    if (plan.schedule_revision === expectedRevision + 1 && (samePending || (!edit && !pending))) return { ok: true, id };
    return { ok: false, error: STALE };
  }
  if (samePending || (!edit && !pending)) return { ok: true, id };
  if (!edit && pending?.effectiveOn !== effectiveOn) return { ok: false, error: STALE };
  if (revision) schedule.revisions.push(revision);
  const from = plan.imported_through ? shiftISO(plan.imported_through, 1) : plan.start_date;
  const nextDate = nextDcaScheduleInstallment(schedule, from)?.date ?? null;
  const statements = [
    bind(`INSERT INTO app_kv(key,value) SELECT '__dca_revision_guard__',NULL WHERE NOT EXISTS (
      SELECT 1 FROM dca_plans WHERE id=? AND schedule_revision=? AND ended_at IS NULL AND status=?
        AND updated_at IS ? AND imported_through IS ? AND symbol IS ? AND account IS ? AND platform_key IS ?)`,
      id, expectedRevision, plan.status, plan.updated_at, plan.imported_through, plan.symbol, plan.account, plan.platformKey ?? null),
    bind("DELETE FROM dca_plan_revisions WHERE plan_id=? AND effective_on>?", id, today),
  ];
  if (revision) statements.push(bind(`INSERT INTO dca_plan_revisions
    (plan_id,effective_on,schedule_start_on,amount,frequency,weekday,month_day,fee_kind,fee_value,cutoff_period,note)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    id, effectiveOn, revision.startDate, revision.amount, revision.frequency, revision.weekday, revision.monthDay,
    revision.feeKind, revision.feeValue, revision.cutoffPeriod ?? "before_15", revision.note));
  statements.push(bind("UPDATE dca_plans SET schedule_revision=schedule_revision+1, next_debit_date=?, updated_at=? WHERE id=?",
    nextDate, new Date().toISOString(), id));
  try { await db.batch(statements); }
  catch { return { ok: false, error: STALE }; }
  return { ok: true, id };
}

export async function saveDcaRevision(db: ReconcileD1, edit: DcaRevisionEdit, today = beijingTodayISO(), userId?: string): Promise<DcaWriteResult> {
  return changeRevision(db, { id: edit.id, expectedRevision: edit.expectedRevision, effectiveOn: edit.effectiveOn, edit }, today, userId);
}

export async function cancelDcaRevision(db: ReconcileD1, id: number, effectiveOn: string, expectedRevision: number, today = beijingTodayISO(), userId?: string): Promise<DcaWriteResult> {
  return changeRevision(db, { id, effectiveOn, expectedRevision }, today, userId);
}
