import { advanceDebitDate, deriveNextDebitDate, type DcaFeeKind, type DcaFrequency, type DcaPlanView } from "./dca";
import { shiftISO } from "./format";
import { scheduledMarketClosure } from "./us-stock-session";

export type DcaTerms = {
  amount: number;
  frequency: DcaFrequency;
  weekday: number | null;
  monthDay: number | null;
  startDate: string;
  feeKind: DcaFeeKind | null;
  feeValue: number | null;
  cutoffPeriod?: "before_15" | "after_15";
  note: string | null;
};
export type DcaScheduleRevision = DcaTerms & { effectiveOn: string };
export type DcaSchedule = { base: DcaTerms; revisions: DcaScheduleRevision[] };
export type DcaInstallment = DcaTerms & { date: string };

export function dcaTermsOn(schedule: DcaSchedule, date: string): DcaTerms {
  let terms = schedule.base;
  for (const revision of schedule.revisions) {
    if (revision.effectiveOn > date) break;
    terms = revision;
  }
  return terms;
}

export function revisedDcaTerms(previous: DcaTerms, edited: DcaTerms, effectiveOn: string): DcaScheduleRevision {
  const sameCadence = previous.frequency === edited.frequency &&
    (edited.frequency !== "monthly" || previous.monthDay === edited.monthDay) &&
    ((edited.frequency !== "weekly" && edited.frequency !== "biweekly") || previous.weekday === edited.weekday);
  return { ...edited, effectiveOn, startDate: sameCadence ? previous.startDate : effectiveOn };
}

/** Revisions must be in ascending effective-date order. Each installment uses
 * the terms on its own due date, including when the scheduler catches up. */
export function* dcaInstallments(
  schedule: DcaSchedule,
  from: string,
  through?: string,
  recordedDates: readonly string[] = [],
): Generator<DcaInstallment> {
  const terms = [schedule.base, ...schedule.revisions];
  const recorded = new Set(recordedDates);
  for (const [index, term] of terms.entries()) {
    const end = schedule.revisions[index]?.effectiveOn;
    if (end && end <= from) continue;
    const segmentStart = index ? schedule.revisions[index - 1].effectiveOn : from;
    const start = segmentStart > from ? segmentStart : from;
    if (through && start > through) return;
    let date = deriveNextDebitDate({ ...term, accountedThrough: shiftISO(start, -1) });
    while ((!end || date < end) && (!through || date <= through)) {
      if (!recorded.has(date) && !scheduledMarketClosure(date)) yield { ...term, date };
      date = advanceDebitDate({ frequency: term.frequency, lastDue: date, monthDay: term.monthDay });
    }
  }
}

export function nextDcaScheduleInstallment(schedule: DcaSchedule, from: string, recordedDates?: readonly string[]): DcaInstallment {
  return dcaInstallments(schedule, from, undefined, recordedDates).next().value as DcaInstallment;
}

/** Outstanding installment from the supplied date for an active plan.
 * The current model excludes weekends for daily plans. It has no fund holiday calendar. */
export function nextDcaInstallment(plan: DcaPlanView, from?: string, recordedDates?: readonly string[]): DcaInstallment | null {
  if (plan.status !== "active" || !plan.nextDebitDate) return null;
  const first = from && from > plan.nextDebitDate ? from : plan.nextDebitDate;
  if (plan.schedule) return nextDcaScheduleInstallment(plan.schedule, first, recordedDates);
  const recorded = new Set(recordedDates);
  let date = plan.nextDebitDate;
  while (date < first || recorded.has(date) || scheduledMarketClosure(date)) {
    date = advanceDebitDate({ frequency: plan.frequency, lastDue: date, monthDay: plan.monthDay });
  }
  const { amount, frequency, weekday, monthDay, startDate, feeKind, feeValue, cutoffPeriod, note } = plan;
  return { date, amount, frequency, weekday, monthDay, startDate, feeKind, feeValue, cutoffPeriod, note };
}

export function pendingDcaRevision(schedule: DcaSchedule | undefined, today: string): DcaScheduleRevision | undefined {
  return schedule?.revisions.find((revision) => revision.effectiveOn > today);
}
