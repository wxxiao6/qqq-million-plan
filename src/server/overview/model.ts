import { summarizeDcaPlans, type DcaSummaryRecord } from "@/lib/dca-dashboard";
import type { DcaPlanView } from "@/lib/dca";
import { groupNasdaqHoldings, summarizeNasdaqHoldings } from "@/lib/holdings-dashboard";
import { sumMoney } from "@/lib/decimal";
import { HOLDING_FUND_LABELS, type HoldingFundCategory } from "@/lib/fund-category";
import { purchaseChannel } from "@/lib/purchase-platform";
import type { loadFundHoldings } from "@/server/holdings/read";

export type PortfolioSummary = ReturnType<typeof summarizeNasdaqHoldings>;

export function buildInvestmentOverview(
  holdings: Awaited<ReturnType<typeof loadFundHoldings>>,
  plans: DcaPlanView[],
  records: DcaSummaryRecord[],
  managers: Record<string, string>,
  today: string,
) {
  const { positions, names, qdiiFunds, fundCategories } = holdings;
  const groups = groupNasdaqHoldings(positions, names, qdiiFunds, fundCategories);
  const portfolio = summarizeNasdaqHoldings(groups);
  const dca = summarizeDcaPlans(plans, records, { ...holdings.managers, ...managers }, today);

  // Match the holdings summary's income day. A fund with older quotes cannot explain this day's P&L.
  const income = groups.filter(group => group.today != null && group.incomeDate === portfolio.incomeDate);
  const contributions = (Object.keys(HOLDING_FUND_LABELS) as HoldingFundCategory[]).flatMap(category => {
    const funds = income.filter(group => group.category === category)
      .map(group => ({ symbol: group.symbol, name: group.name, amount: group.today!, navDate: group.navAsOf, isQdii: group.isQdii }))
      .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
    return funds.length ? [{ category, funds, amount: sumMoney(funds.map(fund => fund.amount)) }] : [];
  }).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  const pending = groups.flatMap(group => group.positions.filter(row => row.status === "pending"));
  const pendingChannels = (["direct", "agency"] as const).flatMap(channel => {
    const rows = pending.filter(row => purchaseChannel(row) === channel);
    return rows.length ? [{ channel, count: rows.length, amount: sumMoney(rows.map(row => row.cashDebited)) }] : [];
  });
  const settledFunds = groups.filter(group => group.settledCount > 0).length;

  return {
    today,
    distribution: {
      holdings: groups.flatMap(group => group.marketValue != null && group.marketValue > 0
        ? [{ symbol: group.symbol, name: group.name, amount: group.marketValue }] : [])
        .sort((a,b) => b.amount - a.amount),
      plans: plans.filter(plan => plan.status === "active")
        .map(plan => ({ symbol: plan.symbol, name: plan.name ?? plan.symbol, amount: plan.amount })),
    },
    contributions,
    settledFunds,
    pendingChannels,
    portfolio,
    dca: {
      planCount: dca.planCount,
      activeCount: dca.activeCount,
      todayPlanned: dca.todayPlanned,
      todayRecorded: dca.todayRecorded,
      todayPeriods: dca.todayPeriods,
      todayPlatformCount: dca.platforms.filter((platform) => platform.todayPeriods > 0).length,
      weekPlanned: dca.weekPlanned,
      weekPeriods: dca.weekPeriods,
      monthProjected: dca.monthProjected,
      monthRecorded: dca.monthRecorded,
      monthPlanned: dca.monthPlanned,
    },
    empty: groups.length === 0 && dca.planCount === 0,
  };
}

export type InvestmentOverview = ReturnType<typeof buildInvestmentOverview>;
