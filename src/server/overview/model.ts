import { PLATFORM_ORDER, accountLabel, type AccountKey } from "@/components/labels";
import { summarizeDcaPlans, type DcaSummaryRecord } from "@/lib/dca-dashboard";
import { dcaFilterHref } from "@/lib/dca-navigation";
import { sumMoney } from "@/lib/decimal";
import type { DcaPlanView } from "@/lib/dca";
import { groupNasdaqHoldings, summarizeNasdaqHoldings } from "@/lib/holdings-dashboard";
import { UNKNOWN_SALES_DETAIL } from "@/lib/sales-channel-filter";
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
  const holdingPositions = groups.flatMap((group) => group.positions);
  const portfolio = summarizeNasdaqHoldings(groups);
  const dca = summarizeDcaPlans(plans, records, managers, today);
  // Holdings uses one direct-sales account. Its matching DCA destination is
  // the full direct-sales view, which further breaks down plans by manager.
  const invalidAgencyDirect = "agency:gf_direct";
  const planAccount = (platform: typeof dca.platforms[number]) => {
    if (platform.channel === "direct") return "gf_direct";
    return platform.detail === "gf_direct" ? invalidAgencyDirect : platform.detail;
  };
  const accounts = new Set<string>([
    ...holdingPositions.map((position) => position.account),
    ...dca.platforms.map(planAccount),
  ]);
  const platforms = [...new Set([...PLATFORM_ORDER, ...accounts])].filter((account) => accounts.has(account)).map((account) => {
    const accountGroups = groupNasdaqHoldings(holdingPositions.filter((position) => position.account === account), names, qdiiFunds, fundCategories);
    const holdings = summarizeNasdaqHoldings(accountGroups);
    const platformPlans = dca.platforms.filter((platform) => planAccount(platform) === account);
    const dcaPlatform = platformPlans[0];
    return {
      account,
      label: account === UNKNOWN_SALES_DETAIL || account === invalidAgencyDirect ? "平台待核实" : accountLabel(account),
      holdings,
      holdingsHref: accountGroups.length && PLATFORM_ORDER.includes(account as AccountKey) ? `/holdings?account=${account}` : null,
      planCount: platformPlans.reduce((sum, platform) => sum + platform.count, 0),
      activePlanCount: platformPlans.reduce((sum, platform) => sum + platform.activeCount, 0),
      todayPeriods: platformPlans.reduce((sum, platform) => sum + platform.todayPeriods, 0),
      monthProjected: sumMoney(platformPlans.map((platform) => platform.monthProjected)),
      dcaHref: dcaPlatform ? dcaFilterHref(dcaPlatform.channel === "direct"
        ? { channel: "direct" } : { channel: "agency", detail: dcaPlatform.detail }) : null,
    };
  });

  return {
    today,
    portfolio,
    dca: {
      planCount: dca.planCount,
      activeCount: dca.activeCount,
      todayPlanned: dca.todayPlanned,
      todayRecorded: dca.todayRecorded,
      todayPeriods: dca.todayPeriods,
      todayPlatformCount: platforms.filter((platform) => platform.todayPeriods > 0).length,
      weekPlanned: dca.weekPlanned,
      weekPeriods: dca.weekPeriods,
      monthProjected: dca.monthProjected,
    },
    platforms,
    empty: groups.length === 0 && dca.planCount === 0,
  };
}

export type InvestmentOverview = ReturnType<typeof buildInvestmentOverview>;
