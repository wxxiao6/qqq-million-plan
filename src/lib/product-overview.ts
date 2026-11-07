import { sumMoney } from "./decimal";
import { groupNasdaqHoldings, marketValueIncludingPending, summarizeNasdaqHoldings } from "./holdings-dashboard";
import { summarizeDcaAmounts } from "./dca-dashboard";
import { advanceDebitDate } from "./dca";
import type { DcaFeeDetail } from "@/server/dca";
import type { DcaPlanView } from "./dca";
import type { PositionDetail } from "@/server/ledger";

export function buildProductOverview(input: {
  positions: PositionDetail[];
  names: Record<string, string>;
  qdiiFunds: Record<string, boolean>;
  fundCategories: Record<string, "nasdaq" | "sp500" | "gold" | "fund">;
  managers: Record<string, string>;
  plans: DcaPlanView[];
  records: DcaFeeDetail[];
  today: string;
}) {
  const { positions, names, qdiiFunds, fundCategories, managers, plans, records, today } = input;
  const holdings = summarizeNasdaqHoldings(groupNasdaqHoldings(positions, names, qdiiFunds, fundCategories));
  const schedule = summarizeDcaAmounts(plans, records, today);
  const recordDates = new Map<number, string[]>();
  for (const record of records) {
    if (record.status !== "pending" && record.status !== "settled") continue;
    const date = record.executionOn ?? record.recordedOn;
    if (!date) continue;
    recordDates.set(record.planId, [...(recordDates.get(record.planId) ?? []), date]);
  }
  const weekEnd = new Date(`${today}T12:00:00Z`);
  weekEnd.setUTCDate(weekEnd.getUTCDate() + 7);
  const end = weekEnd.toISOString().slice(0, 10);
  const upcoming: number[] = [];
  for (const plan of plans.filter((item) => item.status === "active" && item.nextDebitDate)) {
    const recorded = new Set(recordDates.get(plan.id) ?? []);
    let date = plan.nextDebitDate!;
    while (date <= end) {
      if (date > today && !recorded.has(date)) upcoming.push(plan.amount);
      date = advanceDebitDate({ frequency: plan.frequency, lastDue: date, monthDay: plan.monthDay });
    }
  }
  const active = plans.filter((plan) => plan.status === "active");
  const platforms = new Set(active.map((plan) => plan.channelKind === "direct"
    ? managers[plan.symbol] ?? "基金公司直销" : plan.account).filter((account): account is string => Boolean(account)));
  return {
    holdings,
    marketValue: marketValueIncludingPending(holdings.marketValue, holdings.pendingCash),
    schedule,
    nextSevenDays: sumMoney(upcoming),
    planCount: plans.length,
    activeCount: active.length,
    fundCount: new Set(active.map((plan) => plan.symbol)).size,
    platformCount: platforms.size,
    flaggedCount: active.filter((plan) => plan.channelWarning !== null).length,
  };
}

export type ProductOverview = ReturnType<typeof buildProductOverview>;
