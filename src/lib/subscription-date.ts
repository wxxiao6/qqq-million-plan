import { beijingTodayISO, isISODate, shiftISO } from "./format";
import { beijingClock } from "./job-schedule";
import { scheduledMarketClosure } from "./us-stock-session";

type Cutoff = "before_15" | "after_15";
export function subscriptionDate(day: string, cutoff: Cutoff | null, closedDays: readonly string[] = []) {
  let date = cutoff === "after_15" ? shiftISO(day, 1) : day;
  while (scheduledMarketClosure(date) || closedDays.includes(date)) date = shiftISO(date, 1);
  return date;
}

/** datetime-local inputs denote Beijing time, even if the browser is abroad. */
export function applicationTime(value: string) {
  if (!/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?$/.test(value) || !isISODate(value.slice(0, 10))) return null;
  const time = new Date(/(?:Z|[+-]\d\d:\d\d)$/.test(value) ? value : value + "+08:00");
  if (!Number.isFinite(time.getTime())) return null;
  const cutoff: Cutoff = beijingClock(time).hour < 15 ? "before_15" : "after_15";
  return { day: beijingTodayISO(time), cutoff };
}

export type TDateSource = "platform" | "inferred";
export type ApplicationAttribution = { day: string; cutoff: Cutoff; tDate: string; executionOn: string; source: TDateSource | null };

export function validSubscriptionDate(day: string, tDate: string) {
  return isISODate(day) && isISODate(tDate) && tDate >= day;
}

export const firstApplicationConflict = "实际申购日、时段或归属日与计划首期不一致，请核对原笔。额外申购请勿关联该计划。";

export function matchesFirstApplication(first: ApplicationAttribution, day: string, cutoff: Cutoff, tDate?: string | null) {
  return day === first.day && cutoff === first.cutoff && (!tDate || tDate === first.tDate);
}

/** The plan reserves both the first application and its installment, even
 * before a ledger row exists. Later applications keep their own period. */
export function executionAttribution(day: string, period: Cutoff, evidence: { appliedAt?: string | null; tDate?: string | null },
  schedule?: { first?: ApplicationAttribution; closedDays?: string[] }): ApplicationAttribution | { error: string } {
  const applied = evidence.appliedAt ? applicationTime(evidence.appliedAt) : null;
  if (!isISODate(day) || (evidence.appliedAt && applied?.day !== day) ||
    (evidence.tDate && !validSubscriptionDate(day, evidence.tDate))) return { error: "实际申购日期、申请时间或申购归属日不合法" };
  const first = schedule?.first;
  const cutoff = applied?.cutoff ?? period;
  if (first && (day === first.day || day === first.executionOn)) {
    if (!matchesFirstApplication(first, day, cutoff, evidence.tDate)) return { error: firstApplicationConflict };
    // The date can stay the same while its evidence changes.
    return evidence.tDate ? { ...first, source: "platform" } : first;
  }
  const tDate = evidence.tDate || subscriptionDate(day, cutoff, schedule?.closedDays);
  // Older plans can have T alone. Do not invent an earlier application for that T.
  if (first && day < first.executionOn && tDate === first.tDate) return { error: firstApplicationConflict };
  return { day, cutoff, tDate, executionOn: day, source: evidence.tDate ? "platform" : "inferred" };
}
