import { PLATFORM_ORDER } from "@/components/labels";
import { summarizeDcaPlans, type DcaSummaryRecord } from "@/lib/dca-dashboard";
import { dcaFilterHref } from "@/lib/dca-navigation";
import { purchaseAccountFilter, purchasePlatform, salesPlatform } from "@/lib/purchase-platform";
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
  platformNames: Record<string, string> = {},
) {
  const { positions, names, qdiiFunds, fundCategories } = holdings;
  const groups = groupNasdaqHoldings(positions, names, qdiiFunds, fundCategories);
  const holdingPositions = groups.flatMap((group) => group.positions);
  const portfolio = summarizeNasdaqHoldings(groups);
  const platformManagers = { ...holdings.managers, ...managers };
  const dca = summarizeDcaPlans(plans, records, platformManagers, today);
  const holdingRows = new Map<string, typeof holdingPositions>();
  const destinations = new Map<string, ReturnType<typeof purchasePlatform>>();
  for (const position of holdingPositions) {
    const platform = purchasePlatform(position, platformManagers, platformNames);
    destinations.set(platform.key, platform);
    const rows = holdingRows.get(platform.key) ?? [];
    rows.push(position);
    holdingRows.set(platform.key, rows);
  }
  const planGroups = new Map<string, typeof dca.platforms[number]>();
  for (const planGroup of dca.platforms) {
    const platform = salesPlatform(planGroup.channel, planGroup.detail, platformNames);
    destinations.set(platform.key, platform);
    planGroups.set(platform.key, planGroup);
  }

  const platformOrder = new Map<string, number>(PLATFORM_ORDER.map((account, index) => [account, index]));
  const sortRank = (platform: ReturnType<typeof purchasePlatform>) =>
    platformOrder.get(platform.channel === "direct" ? "gf_direct" : platform.key) ?? PLATFORM_ORDER.length;
  const platforms = [...destinations.values()].sort((a, b) => sortRank(a) - sortRank(b) || a.label.localeCompare(b.label, "zh-CN")).map((platform) => {
    const account = platform.key;
    const query = purchaseAccountFilter(account) ? new URLSearchParams({ account }).toString() : null;
    const accountGroups = groupNasdaqHoldings(holdingRows.get(account) ?? [], names, qdiiFunds, fundCategories);
    const holdings = summarizeNasdaqHoldings(accountGroups);
    const planGroup = planGroups.get(account);
    return {
      account,
      label: platform.label,
      holdings,
      holdingsHref: query && accountGroups.length ? `/holdings?${query}` : null,
      recordsHref: query ? `/records?${query}` : null,
      planCount: planGroup?.count ?? 0,
      activePlanCount: planGroup?.activeCount ?? 0,
      todayPeriods: planGroup?.todayPeriods ?? 0,
      monthProjected: planGroup?.monthProjected ?? 0,
      dcaHref: planGroup ? dcaFilterHref({ channel: platform.channel, detail: platform.detail }) : null,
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
