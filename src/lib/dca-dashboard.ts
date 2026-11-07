import { sumMoney } from "./decimal";
import { advanceDebitDate, type DcaPlanView } from "./dca";
import { filterBySalesChannel, normalizeManager, type SalesChannelFilter } from "./sales-channel-filter";

type Execution = { planId: number; executionOn: string | null; recordedOn: string | null };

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

/** Keeps a quota-radar deep link scoped to one fund in both plans and ledger totals. */
export function filterDcaToFund<TPlan extends DcaPlanView, TRecord extends { symbol: string }>(
  plans: TPlan[], records: TRecord[], symbol: string | null | undefined,
) {
  if (!symbol) return { plans, records };
  return { plans: plans.filter((plan) => plan.symbol === symbol), records: records.filter((record) => record.symbol === symbol) };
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
    pendingAmount: sumMoney(pending.map((plan) => plan.amount)),
    completed,
    next,
    dueAmount: sumMoney(due.map((plan) => plan.amount)),
  };
}

/** Outstanding plan dates within a month, using the same recurrence as the ledger. */
export function plannedDcaDates(plan: DcaPlanView, month: string, recordedDates: readonly string[] = []): string[] {
  if (plan.status !== "active" || !plan.nextDebitDate) return [];
  const first = `${month}-01`;
  const [year, monthNumber] = month.split("-").map(Number);
  const nextMonth = monthNumber === 12 ? `${year + 1}-01-01` : `${year}-${String(monthNumber + 1).padStart(2, "0")}-01`;
  let date = plan.nextDebitDate;
  const dates: string[] = [];
  const recorded = new Set(recordedDates);
  while (date < nextMonth) {
    if (date >= first && !recorded.has(date)) dates.push(date);
    date = advanceDebitDate({ frequency: plan.frequency, lastDue: date, monthDay: plan.monthDay });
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
  const monthlyEntries = dcaAmountBreakdown(plans, records, today, "month").entries;
  return {
    daily: sumMoney(monthlyEntries.filter((entry) => entry.date === today).map((entry) => entry.amount)),
    monthly: sumMoney(monthlyEntries.map((entry) => entry.amount)),
    total: sumMoney(valid.map((record) => record.cashDebited)),
  };
}

export type DcaAmountEntry = {
  planId: number;
  date: string;
  amount: number;
  source: "record" | "plan";
  status: "pending" | "settled" | null;
};

/** Explains the mixed record/plan totals shown in the DCA dashboard. */
export function dcaAmountBreakdown(
  plans: DcaPlanView[],
  records: Array<{ planId: number; executionOn: string | null; recordedOn: string | null; cashDebited: number; status: string }>,
  today: string,
  period: "today" | "month",
) {
  const month = today.slice(0, 7);
  const valid = records.filter((record) => record.status === "pending" || record.status === "settled");
  const includesDate = (date: string) => period === "today" ? date === today : date.startsWith(month);
  const entries: DcaAmountEntry[] = valid.flatMap((record) => {
    const date = record.executionOn ?? record.recordedOn;
    return date && includesDate(date) ? [{ planId: record.planId, date, amount: record.cashDebited, source: "record" as const, status: record.status as "pending" | "settled" }] : [];
  });
  for (const plan of plans) {
    const recordedDates = valid.filter((record) => record.planId === plan.id)
      .map((record) => record.executionOn ?? record.recordedOn)
      .filter((date): date is string => Boolean(date));
    for (const date of plannedDcaDates(plan, month, recordedDates)) {
      if (includesDate(date)) entries.push({ planId: plan.id, date, amount: plan.amount, source: "plan", status: null });
    }
  }
  entries.sort((a, b) => a.date.localeCompare(b.date) || a.planId - b.planId || a.source.localeCompare(b.source));
  return { entries, amount: sumMoney(entries.map((entry) => entry.amount)), month };
}

export type UpcomingDcaEntry = { plan: DcaPlanView; date: string };

/** Returns unrecorded active-plan executions for the seven calendar days after today. */
export function summarizeDcaNextSevenDays(
  plans: DcaPlanView[],
  records: Array<{ planId: number; executionOn: string | null; recordedOn: string | null; status: string }>,
  today: string,
) {
  const start = new Date(`${today}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() + 1);
  const first = start.toISOString().slice(0, 10);
  start.setUTCDate(start.getUTCDate() + 6);
  const last = start.toISOString().slice(0, 10);
  const validRecords = records.filter((record) => record.status === "pending" || record.status === "settled");
  const entries: UpcomingDcaEntry[] = [];
  for (const plan of plans) {
    if (plan.status !== "active" || !plan.nextDebitDate || plan.nextDebitDate <= today) continue;
    const recorded = new Set(validRecords.filter((record) => record.planId === plan.id)
      .map((record) => record.executionOn ?? record.recordedOn).filter((date): date is string => Boolean(date)));
    let date = plan.nextDebitDate;
    while (date <= last) {
      if (date >= first && !recorded.has(date)) entries.push({ plan, date });
      date = advanceDebitDate({ frequency: plan.frequency, lastDue: date, monthDay: plan.monthDay });
    }
  }
  entries.sort((a, b) => a.date.localeCompare(b.date) || a.plan.id - b.plan.id);
  return { entries, amount: sumMoney(entries.map(({ plan }) => plan.amount)), first, last };
}

/** Counts the selected plan scope; agency accounts and direct fund-company channels are distinct destinations. */
export function summarizeDcaPlanScale(plans: DcaPlanView[], managers: Record<string, string>) {
  const platforms = new Set(plans.map((plan) => plan.channelKind === "direct"
    ? `direct:${normalizeManager(managers[plan.symbol] ?? "") || plan.symbol}`
    : `agency:${plan.account ?? "unknown"}`));
  return { planCount: plans.length, fundCount: new Set(plans.map((plan) => plan.symbol)).size, platformCount: platforms.size };
}
