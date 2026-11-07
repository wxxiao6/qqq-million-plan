import { decimal, roundMoney, sumMoney } from "./decimal";
import { plannedDcaDates } from "./dca-dashboard";
import type { DcaPlanView } from "./dca";

export type DcaBudgetRecord = {
  planId: number;
  executionOn: string | null;
  recordedOn: string | null;
  cashDebited: number;
  status: string;
};

export function summarizeDcaBudget(
  budget: number | null,
  plans: DcaPlanView[],
  records: DcaBudgetRecord[],
  today: string,
) {
  const month = today.slice(0, 7);
  const inMonth = records.filter((record) => (record.executionOn ?? record.recordedOn)?.startsWith(month));
  const confirmed = sumMoney(inMonth.filter((record) => record.status === "settled").map((record) => record.cashDebited));
  const pending = sumMoney(inMonth.filter((record) => record.status === "pending").map((record) => record.cashDebited));
  const validRecords = records.filter((record) => record.status === "pending" || record.status === "settled");
  let planned = 0;
  for (const plan of plans) {
    const recordedDates = validRecords.filter((record) => record.planId === plan.id)
      .map((record) => record.executionOn ?? record.recordedOn)
      .filter((date): date is string => Boolean(date));
    const futureDates = plannedDcaDates(plan, month, recordedDates).filter((date) => date >= today);
    planned = decimal(planned).plus(decimal(plan.amount).times(futureDates.length)).toNumber();
  }
  const occupied = roundMoney(decimal(confirmed).plus(pending).plus(planned).toNumber());
  const remaining = budget == null ? null : roundMoney(decimal(budget).minus(occupied).toNumber());
  const usagePercent = budget == null || budget <= 0 ? null : roundMoney(decimal(occupied).dividedBy(budget).times(100).toNumber());
  return { month, budget, confirmed, pending, planned: roundMoney(planned), occupied, remaining, overBy: remaining != null && remaining < 0 ? -remaining : 0, usagePercent };
}

export type DcaBudgetSummary = ReturnType<typeof summarizeDcaBudget>;

export function parseDcaMonthlyBudget(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 1 || value > 1_000_000_000) return null;
  return roundMoney(value);
}
