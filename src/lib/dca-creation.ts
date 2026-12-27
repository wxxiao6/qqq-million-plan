import { DCA_FREQUENCIES, roundDcaMoney, type DcaFrequency, type DcaInput } from "./dca";
import { beijingTodayISO, isISODate } from "./format";
import { applicationTime, executionAttribution, subscriptionDate, validSubscriptionDate, type ApplicationAttribution } from "./subscription-date";
import { beijingClock } from "./job-schedule";
import { dcaInstallments } from "./dca-schedule";

export type DcaCreationMode = "now" | "history";
type Schedule = Pick<DcaInput, "frequency" | "startDate" | "weekday" | "monthDay" | "amount" | "appliedAt" | "tDate" | "cutoffPeriod" | "execution">;

/** Uses the ledger recurrence, including today's due period and scheduled US market closures. */
export function previewDcaCreation(input: Schedule, today: string, closedDays: string[] = [], now = new Date()) {
  if (!isISODate(input.startDate) || !isISODate(today)) return { ok: false as const, error: "请选择有效的起始日期" };
  if (!DCA_FREQUENCIES.includes(input.frequency as DcaFrequency)) return { ok: false as const, error: "请选择投入频率" };
  if ((input.frequency === "weekly" || input.frequency === "biweekly") && (!Number.isInteger(input.weekday) || input.weekday! < 1 || input.weekday! > 5)) return { ok: false as const, error: "请选择周几" };
  if (input.frequency === "monthly" && (!Number.isInteger(input.monthDay) || input.monthDay! < 1 || input.monthDay! > 28)) return { ok: false as const, error: "请选择每月 1–28 号" };
  if (!Number.isFinite(input.amount) || input.amount <= 0) return { ok: false as const, error: "请填写每期投入金额" };
  const frequency = input.frequency as DcaFrequency;
  const execution = input.execution;
  const purchase = execution && execution.status !== "not_bought" && execution.executionDate === input.startDate ? execution : null;
  if (purchase?.tDate && input.tDate && purchase.tDate !== input.tDate)
    return { ok: false as const, error: "首期申购归属日与扣款记录不一致" };
  const platformDate = input.tDate || purchase?.tDate;
  if (platformDate && !isISODate(platformDate)) return { ok: false as const, error: "请选择有效的平台申购归属日" };
  const appliedAt = input.appliedAt || purchase?.appliedAt;
  const applied = appliedAt ? applicationTime(appliedAt) : purchase ? {
    day: input.startDate, cutoff: purchase.status === "bought_before_cutoff" ? "before_15" as const : "after_15" as const,
  } : null;
  if (appliedAt && !applied) return { ok: false as const, error: "请输入有效的申请时间" };
  if (platformDate && !validSubscriptionDate(applied?.day ?? input.startDate, platformDate))
    return { ok: false as const, error: "申购归属日不能早于实际申请日" };
  if (applied && applied.day < input.startDate) return { ok: false as const, error: "首期申请不能早于计划起始日" };
  // Explicit backfill keeps its original start and cadence. The creation
  // clock only supplies missing first-period evidence for a new plan.
  const cutoff: "after_15" | "before_15" = beijingTodayISO(now) === today && beijingClock(now).hour >= 15 ? "after_15" : "before_15";
  const from = platformDate || (applied ? subscriptionDate(applied.day, applied.cutoff, closedDays)
    : input.startDate < today ? input.startDate : subscriptionDate(today, cutoff, closedDays));
  const terms = { ...input, frequency, weekday: input.weekday ?? null, monthDay: input.monthDay ?? null,
    feeKind: null, feeValue: null, note: null };
  const periods = dcaInstallments({ base: terms, revisions: [], closedDays }, from);
  let date = periods.next().value!.date;
  const firstDate = date;
  // An explicit platform T survives calendar differences. An inferred date
  // is pinned only for the matching period, never for a later weekly slot.
  const useCreationTime = input.startDate === today && (frequency === "daily" || from > today);
  let first: ApplicationAttribution | undefined;
  if (platformDate || ((applied || useCreationTime) && firstDate === from)) {
    first = { day: applied?.day ?? input.startDate, executionOn: firstDate, tDate: from, source: platformDate ? "platform" : "inferred",
      cutoff: applied?.cutoff ?? (input.startDate === today ? cutoff : input.cutoffPeriod ?? "before_15") };
  } else if (applied || useCreationTime) {
    // No matching period at the inferred T. Keep the original frequency.
    first = { day: firstDate, executionOn: firstDate, source: "inferred", cutoff: input.cutoffPeriod ?? "before_15",
      tDate: subscriptionDate(firstDate, input.cutoffPeriod ?? "before_15", closedDays) };
  }
  if (execution && execution.status !== "not_bought") {
    const attribution = executionAttribution(execution.executionDate ?? "",
      execution.status === "bought_before_cutoff" ? "before_15" : "after_15", execution, { closedDays, first });
    if ("error" in attribution) return { ok: false as const, error: attribution.error };
  }
  const dates: string[] = [];
  while (date <= today) {
    dates.push(date);
    if (dates.length > 1000) return { ok: false as const, error: "待补记期数超过 1000 笔，请缩小补录范围" };
    date = periods.next().value!.date;
  }
  const total = roundDcaMoney(dates.length * input.amount);
  if (!Number.isFinite(total)) return { ok: false as const, error: "合计金额超出有效范围" };
  return { ok: true as const, dates, count: dates.length, historicalCount: dates.filter((item) => item < today).length, total, firstDate, nextDate: date, ...(first && { first }) };
}

export function validateDcaCreation(input: Schedule & { creationMode?: DcaCreationMode; confirmedBackfill?: { count: number; total: number; through: string } }, today: string, closedDays?: string[], now?: Date): string | null {
  if (input.creationMode !== "now" && input.creationMode !== "history") return "请选择从现在开始或补录已有定投";
  const preview = previewDcaCreation(input, today, closedDays, now);
  if (!preview.ok) return preview.error;
  if (input.creationMode === "now" && input.startDate < today) return "从现在开始的起始日不能早于今天，请重新选择日期";
  if (input.creationMode === "history" && input.startDate > today) return "补录起始日不能晚于今天";
  if (input.creationMode === "history" && (preview.count > 0 || input.confirmedBackfill) &&
    (input.confirmedBackfill?.count !== preview.count || input.confirmedBackfill.total !== preview.total || input.confirmedBackfill.through !== today)) return "补录预览已变化，请重新核对笔数和金额后保存";
  return null;
}
