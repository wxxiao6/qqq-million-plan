import { advanceDebitDate, deriveNextDebitDate, type DcaFeeKind, type DcaFrequency, type DcaPlanView } from "./dca";
import type { ApplicationAttribution } from "./subscription-date";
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
export type DcaSchedule = { first?: ApplicationAttribution; closedDays?: string[]; base: DcaTerms; revisions: DcaScheduleRevision[] };
export type DcaInstallment = DcaTerms & { date: string; applicationOn?: string; tDate?: string; tDateSource?: ApplicationAttribution["source"] };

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
  const first = schedule.first;
  if (first && first.executionOn > from) from = first.executionOn;
  const terms = [schedule.base, ...schedule.revisions];
  const recorded = new Set(recordedDates);
  for (const [index, term] of terms.entries()) {
    if ((term.frequency === "weekly" || term.frequency === "biweekly") && (term.weekday ?? 1) > 5) continue;
    const end = schedule.revisions[index]?.effectiveOn;
    if (end && end <= from) continue;
    const segmentStart = index ? schedule.revisions[index - 1].effectiveOn : from;
    const start = segmentStart > from ? segmentStart : from;
    if (through && start > through) return;
    let date = deriveNextDebitDate({ ...term, accountedThrough: shiftISO(start, -1) });
    while ((!end || date < end) && (!through || date <= through)) {
      if (!recorded.has(date) && !scheduledMarketClosure(date) && !schedule.closedDays?.includes(date)) {
        yield date === first?.executionOn
          ? { ...term, date, applicationOn: first.day, tDate: first.tDate, tDateSource: first.source, cutoffPeriod: first.cutoff }
          : { ...term, date };
      }
      date = advanceDebitDate({ frequency: term.frequency, lastDue: date, monthDay: term.monthDay });
    }
  }
}

export function nextDcaScheduleInstallment(schedule: DcaSchedule, from: string, recordedDates?: readonly string[]): DcaInstallment | null {
  return dcaInstallments(schedule, from, undefined, recordedDates).next().value ?? null;
}

/** Outstanding installment from the supplied date for an active plan. */
export function nextDcaInstallment(plan: DcaPlanView, from?: string, recordedDates?: readonly string[]): DcaInstallment | null {
  if (plan.status !== "active" || !plan.nextDebitDate) return null;
  if (plan.handledDates) recordedDates = [...(recordedDates ?? []), ...plan.handledDates];
  const first = from && from > plan.nextDebitDate ? from : plan.nextDebitDate;
  if (plan.schedule) return nextDcaScheduleInstallment(plan.schedule, first, recordedDates);
  if ((plan.frequency === "weekly" || plan.frequency === "biweekly") && (plan.weekday ?? 1) > 5) return null;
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
