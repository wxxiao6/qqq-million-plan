import { sumMoney, roundMoney, decimal } from "./decimal";
import { advanceDebitDate, DCA_SHARE_CLASSES, type DcaPlanView } from "./dca";
import { dcaInstallments, dcaTermsOn, nextDcaInstallment } from "./dca-schedule";
import { shiftISO } from "./format";
import { filterBySalesChannel, rowSalesChannel, salesDetail, type SalesChannelFilter } from "./sales-channel-filter";

type Execution = { planId: number; executionOn: string | null; recordedOn: string | null };

export function matchDcaFundQuery(query: string) {
  const terms = query.normalize("NFKC").toLowerCase().trim().split(/\s+/).filter(Boolean);
  return (plan: Pick<DcaPlanView, "symbol" | "name" | "shareClass">) => {
    const name = (plan.name ?? "").normalize("NFKC").toLowerCase();
    return terms.every((term) => /^\d{6}$/.test(term) ? plan.symbol === term
      : DCA_SHARE_CLASSES.some((share) => share.toLowerCase() === term) ? plan.shareClass.toLowerCase() === term
      : name.includes(term) || plan.symbol.includes(term));
  };
}

/** Pending includes earlier months and paused/ended plans; failed/cancelled never count as assets. */
export function summarizeDcaProgress(records: Array<{ status: string; executionOn: string | null; recordedOn: string | null; cashDebited: number }>, today: string) {
  const pending = records.filter((record) => record.status === "pending");
  const monthlyConfirmed = sumMoney(records.filter((record) => record.status === "settled" && (record.executionOn ?? record.recordedOn)?.startsWith(today.slice(0, 7))).map((record) => record.cashDebited));
  return { monthlyConfirmed, pendingCount: pending.length, pendingAmount: sumMoney(pending.map((record) => record.cashDebited)) };
}

export function filterDcaBySalesChannel<T extends { planId: number }>(
  plans: DcaPlanView[],
  records: T[],
  managers: Record<string, string>,
  channel: SalesChannelFilter,
  detail: string,
) {
  const selectedPlans = filterBySalesChannel(plans, managers, channel, detail);
  const planIds = new Set(selectedPlans.map((plan) => plan.id));
  return { plans: selectedPlans, records: records.filter((record) => planIds.has(record.planId)) };
}

export function summarizeDcaSchedule(plans: DcaPlanView[], executions: Execution[], today: string) {
  const active = plans.filter((plan) => plan.status === "active");
  const completedIds = new Set(executions
    .filter((item) => item.executionOn === today || (!item.executionOn && item.recordedOn === today))
    .map((item) => item.planId));
  const scheduledToday = active.filter((plan) => plan.nextDebitDate === today);
  const due = scheduledToday.filter((plan) => !completedIds.has(plan.id));
  const overdue = active.filter((plan) => plan.nextDebitDate && plan.nextDebitDate < today);
  const pending = [...overdue, ...due].sort((a, b) => a.nextDebitDate!.localeCompare(b.nextDebitDate!) || a.id - b.id);
  const completed = active.filter((plan) => completedIds.has(plan.id));
  const next = active.filter((plan) => plan.nextDebitDate && plan.nextDebitDate > today)
    .sort((a, b) => a.nextDebitDate!.localeCompare(b.nextDebitDate!) || a.id - b.id);
  return {
    active,
    due,
    overdue,
    pending,
    pendingAmount: sumMoney(pending.map((plan) => nextDcaInstallment(plan)?.amount ?? plan.amount)),
    completed,
    next,
    dueAmount: sumMoney(due.map((plan) => nextDcaInstallment(plan)?.amount ?? plan.amount)),
  };
}

/** Outstanding plan dates within a month, using the same recurrence as the ledger. */
export function plannedDcaDates(plan: DcaPlanView, month: string, recordedDates: readonly string[] = []): string[] {
  if (plan.status !== "active" || !plan.nextDebitDate) return [];
  const first = `${month}-01`;
  const [year, monthNumber] = month.split("-").map(Number);
  const nextMonth = monthNumber === 12 ? `${year + 1}-01-01` : `${year}-${String(monthNumber + 1).padStart(2, "0")}-01`;
  const from = plan.nextDebitDate > first ? plan.nextDebitDate : first;
  if (plan.schedule) return Array.from(dcaInstallments(plan.schedule, from, shiftISO(nextMonth, -1), recordedDates),
    (installment) => installment.date);
  const dates: string[] = [];
  const recorded = new Set(recordedDates);
  for (let date = plan.nextDebitDate; date < nextMonth; date = advanceDebitDate({ frequency: plan.frequency, lastDue: date, monthDay: plan.monthDay })) {
    if (date >= first && !recorded.has(date)) dates.push(date);
  }
  return dates;
}


/** 已记账金额与当前计划中本月尚未记账的期次合计；不折算日均。 */
export function summarizeDcaAmounts(
  plans: DcaPlanView[],
  records: Array<{ planId: number; executionOn: string | null; recordedOn: string | null; cashDebited: number; status: string }>,
  today: string,
) {
  const valid = records.filter((record) => record.status === "pending" || record.status === "settled");
  const month = today.slice(0, 7);
  let daily = 0;
  let monthly = 0;
  let total = 0;
  for (const record of valid) {
    const date = record.executionOn ?? record.recordedOn;
    total = decimal(total).plus(record.cashDebited).toNumber();
    if (date?.startsWith(month)) monthly = decimal(monthly).plus(record.cashDebited).toNumber();
    if (date === today) daily = decimal(daily).plus(record.cashDebited).toNumber();
  }
  for (const plan of plans) {
    const recordedDates = valid.filter((record) => record.planId === plan.id)
      .map((record) => record.executionOn ?? record.recordedOn)
      .filter((date): date is string => Boolean(date));
    for (const date of plannedDcaDates(plan, month, recordedDates)) {
      const amount = plan.schedule ? dcaTermsOn(plan.schedule, date).amount : plan.amount;
      monthly = decimal(monthly).plus(amount).toNumber();
      if (date === today) daily = decimal(daily).plus(amount).toNumber();
    }
  }
  return { daily: roundMoney(daily), monthly: roundMoney(monthly), total: roundMoney(total) };
}

export type DcaSummaryRecord = Execution & {
  cashDebited: number;
  status: string;
  autoGenerated?: boolean;
};

export function plannedDcaEntries(plans: DcaPlanView[], records: DcaSummaryRecord[], month: string) {
  const recordedDates = new Map<number, string[]>();
  for (const record of records) {
    const date = record.executionOn ?? record.recordedOn;
    if (!date) continue;
    const dates = recordedDates.get(record.planId) ?? [];
    dates.push(date);
    recordedDates.set(record.planId, dates);
  }
  return plans.flatMap((plan) => plannedDcaDates(plan, month, recordedDates.get(plan.id))
    .map((date) => ({ date, plan, amount: plan.schedule ? dcaTermsOn(plan.schedule, date).amount : plan.amount })));
}

type PlanTotals = {
  todayPlanned: number;
  todayRecorded: number;
  todayPeriods: number;
  weekPlanned: number;
  weekPeriods: number;
  monthPlanned: number;
  monthRecorded: number;
  monthProjected: number;
  monthConfirmed: number;
  monthEstimated: number;
  monthPending: number;
};

function sumPlanTotals(rows: PlanTotals[]): PlanTotals {
  return {
    todayPlanned: sumMoney(rows.map((row) => row.todayPlanned)),
    todayRecorded: sumMoney(rows.map((row) => row.todayRecorded)),
    todayPeriods: rows.reduce((total, row) => total + row.todayPeriods, 0),
    weekPlanned: sumMoney(rows.map((row) => row.weekPlanned)),
    weekPeriods: rows.reduce((total, row) => total + row.weekPeriods, 0),
    monthPlanned: sumMoney(rows.map((row) => row.monthPlanned)),
    monthRecorded: sumMoney(rows.map((row) => row.monthRecorded)),
    monthProjected: sumMoney(rows.map((row) => row.monthProjected)),
    monthConfirmed: sumMoney(rows.map((row) => row.monthConfirmed)),
    monthEstimated: sumMoney(rows.map((row) => row.monthEstimated)),
    monthPending: sumMoney(rows.map((row) => row.monthPending)),
  };
}

/** The schedule is projected using each installment’s effective terms. Historical cash comes only from the ledger. */
export function summarizeDcaPlans(plans: DcaPlanView[], records: DcaSummaryRecord[], managers: Record<string, string>, today: string) {
  const month = today.slice(0, 7);
  const weekEnd = shiftISO(today, 7);
  const monthEntries = plannedDcaEntries(plans, records, month);
  const weekEntries = weekEnd.startsWith(month) ? monthEntries :
    [...monthEntries, ...plannedDcaEntries(plans, records, weekEnd.slice(0, 7))];
  const perPlan = new Map<number, PlanTotals>();
  const active = plans.filter((plan) => plan.status === "active");
  const byPlatform = new Map<string, { channel: "direct" | "agency"; detail: string; plans: DcaPlanView[] }>();
  const recordsByPlan = new Map<number, DcaSummaryRecord[]>();
  for (const record of records) {
    if (record.status !== "pending" && record.status !== "settled") continue;
    const items = recordsByPlan.get(record.planId) ?? [];
    items.push(record);
    recordsByPlan.set(record.planId, items);
  }
  for (const plan of plans) {
    const channel = rowSalesChannel(plan);
    const detail = salesDetail(plan, managers);
    const key = JSON.stringify([channel, detail]);
    const platform = byPlatform.get(key) ?? { channel, detail, plans: [] };
    platform.plans.push(plan);
    byPlatform.set(key, platform);

    const scheduled = monthEntries.filter((entry) => entry.plan.id === plan.id);
    const todayEntries = scheduled.filter((entry) => entry.date === today);
    const week = weekEntries.filter((entry) => entry.plan.id === plan.id && entry.date > today && entry.date <= weekEnd);
    const booked = recordsByPlan.get(plan.id) ?? [];
    const inMonth = booked.filter((record) => (record.executionOn ?? record.recordedOn)?.startsWith(month));
    const monthPlanned = sumMoney(scheduled.map((entry) => entry.amount));
    const monthRecorded = sumMoney(inMonth.map((record) => record.cashDebited));
    perPlan.set(plan.id, {
      todayPlanned: sumMoney(todayEntries.map((entry) => entry.amount)),
      todayRecorded: sumMoney(booked.filter((record) => (record.executionOn ?? record.recordedOn) === today).map((record) => record.cashDebited)),
      todayPeriods: todayEntries.length,
      weekPlanned: sumMoney(week.map((entry) => entry.amount)),
      weekPeriods: week.length,
      monthPlanned,
      monthRecorded,
      monthProjected: sumMoney([monthPlanned, monthRecorded]),
      monthConfirmed: sumMoney(inMonth.filter((record) => record.status === "settled" && !record.autoGenerated).map((record) => record.cashDebited)),
      monthEstimated: sumMoney(inMonth.filter((record) => record.status === "settled" && record.autoGenerated).map((record) => record.cashDebited)),
      monthPending: sumMoney(inMonth.filter((record) => record.status === "pending").map((record) => record.cashDebited)),
    });
  }
  const platforms = [...byPlatform.values()].map(({ channel, detail, plans: group }) => ({
    ...sumPlanTotals(group.map((plan) => perPlan.get(plan.id)!)),
    channel, detail, count: group.length, activeCount: group.filter((plan) => plan.status === "active").length,
  }));
  return {
    ...sumPlanTotals([...perPlan.values()]),
    planCount: plans.length,
    activeCount: active.length,
    fundCount: new Set(plans.map((plan) => plan.symbol)).size,
    platformCount: platforms.length,
    platforms,
    perPlan,
  };
}
