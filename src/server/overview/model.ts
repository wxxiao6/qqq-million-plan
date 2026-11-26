import { summarizeDcaPlans, type DcaSummaryRecord } from "@/lib/dca-dashboard";
import type { DcaPlanView } from "@/lib/dca";
import { groupNasdaqHoldings, summarizeNasdaqHoldings } from "@/lib/holdings-dashboard";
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

  return {
    today,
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
    },
    empty: groups.length === 0 && dca.planCount === 0,
  };
}

export type InvestmentOverview = ReturnType<typeof buildInvestmentOverview>;
