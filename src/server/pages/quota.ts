import { matchFundQuery } from "@/lib/fund-search";
import { readQuotaHistory } from "@/server/funds/quota-history";
import { readQuotaChanges } from "@/server/funds/quota-changes";
import { fundDatabase } from "@/server/funds/database";
import { readQuotaDailyStatus } from "@/server/jobs/quota-status";
import type { FundTheme } from "@/lib/fund-theme";
import { type FundSort, type SalesChannel } from "@/lib/nasdaq-fund-sort";
import { currentQuotaRows } from "@/lib/nasdaq-quota-summary";
import { quotaScopes } from "@/lib/quota-trial";
import { namedPlatformNames } from "@/lib/named-platform";
import { loadNamedPlatforms } from "@/server/platforms/read";
import { assessQuotaImpacts, nextQuotaInstallments } from "@/lib/quota-impact";
import { readQuotaImpactRules } from "@/server/funds/quota-impact";
import { loadOverviewDca } from "@/server/overview/read";
import type { CatalogRow } from "@/server/funds/catalog";
import { listNasdaqFundsForRuntime } from "@/server/funds/catalog-runtime";
import { FUND_THEME_LABELS as THEME } from "@/lib/fund-theme";
import { getCurrentUser } from "@/server/auth/context";
import { readPersonalQuota } from "@/server/funds/personal-quota";

type FundTypeFilterValue = "all" | FundTheme;

function availableTypes(rows: CatalogRow[]): FundTheme[] {
  const present = new Set(rows.filter((row) => row.venue === "otc").map((row) => row.theme));
  return (Object.keys(THEME) as FundTheme[]).filter((type) => present.has(type));
}

type StatusFilter = "all" | "open" | "unknown" | "paused";
export type QuotaQuery = { currency?: "CNY" | "USD"; channel: SalesChannel; usdChannel: SalesChannel; sort: FundSort; type: FundTypeFilterValue; status: StatusFilter; q: string };

type QuotaParams = Record<string, string | string[] | undefined>;

// Only use the rows normalized by currentQuotaRows. A receipt alone does not
// establish a usable rule, and a verified pause is a valid result.
function unverifiedShareCount(rows: CatalogRow[]) {
  const verified = new Map<string, boolean>();
  for (const row of rows) {
    const key = `${row.code}:${row.shareClass}:${row.currency}`;
    verified.set(key, Boolean(verified.get(key) || row.directTradeStatus || row.agencyTradeStatus));
  }
  return [...verified.values()].filter((covered) => !covered).length;
}

export type QuotaCoverage = { scope: string; missingCny: number; missingUsd: number };

export async function loadQuotaPage(params: QuotaParams, indexed = true) {
  try {
    return await loadLiveQuota(params, indexed);
  } catch (error) {
    if (process.env.CLOUDFLARE_RUNTIME !== "1" || !(error instanceof Error) ||
        !/D1_ERROR:.*daily row read limit/i.test(error.message)) throw error;
    return null;
  }
}

async function loadLiveQuota(params: QuotaParams, indexed: boolean) {
  const database = fundDatabase();
  const [user, quotaStatus] = await Promise.all([getCurrentUser(), database.then(db => readQuotaDailyStatus(db))]);
  const mode = quotaStatus.marketClosed ? "historical" : "radar";
  const dca = user ? await loadOverviewDca(user.id, mode) : null;
  // Without a stable post-migration marker, a guest historical lookup can
  // cost more than a single grouped pass over all sellers on the old schema.
  const allFunds = dca?.catalog ?? await listNasdaqFundsForRuntime(!indexed && mode === "historical" ? "full" : mode);
  const today = quotaStatus.date;
  const typeOptions = availableTypes(allFunds);
  const defaultType: FundTypeFilterValue = typeOptions.includes("nasdaq_100") ? "nasdaq_100" : "all";
  const type = params.type === "all" ? "all" : typeOptions.find((option) => option === params.type) ?? defaultType;
  const query: QuotaQuery = {
    ...(params.currency === "USD" || params.currency === "CNY" ? { currency: params.currency } : {}),
    channel: params.channel === "direct" ? "direct" : "agency",
    usdChannel: params.usdChannel === "direct" ? "direct" : "agency",
    sort: params.sort === "quota_asc" || params.sort === "tracking_asc" || params.sort === "tracking_desc" ? params.sort : "quota",
    type,
    status: !quotaStatus.marketClosed && (params.status === "open" || params.status === "unknown" || params.status === "paused") ? params.status : "all",
    q: typeof params.q === "string" ? params.q.trim().slice(0, 100) : "",
  };
  const db = await database;
  const [personal, rules, named, history] = await Promise.all([
    user ? readPersonalQuota(db, user.id, allFunds, today, dca?.calendar) : {},
    readQuotaImpactRules(db, allFunds, today),
    user ? loadNamedPlatforms(user.id) : [],
    quotaStatus.marketClosed ? readQuotaHistory(db, allFunds, today) : null,
  ]);
  const installments = dca ? nextQuotaInstallments(dca.plans, dca.records, today, dca.managers, namedPlatformNames(named)) : [];
  const { impacts, assessments } = assessQuotaImpacts({ today, rules, installments });
  const funds = currentQuotaRows(allFunds, today);
  const changes = !quotaStatus.marketClosed && funds.some(row => row.venue === "otc" && (row.directTradeStatus || row.agencyTradeStatus))
    ? await readQuotaChanges(db, funds.filter(fund => fund.venue === "otc"), today).catch(() => null) : [];
  const sourceRows = new Map(allFunds.map((fund) => [fund.code, fund]));
  const scopes = quotaScopes(funds);

  const byType = funds.filter((fund) => type === "all" || fund.theme === type);
  const cnyOtc = byType.filter((fund) => fund.venue === "otc" && fund.currency === "CNY");
  const matches = matchFundQuery(query.q);
  const matchesSearch = ({ code, name, manager, shareClass }: Pick<CatalogRow, "code" | "name" | "manager" | "shareClass">) => matches({ symbol: code, name, manager, shareClass });
  const visibleOn = (channel: SalesChannel) => (fund: CatalogRow) => {
    if (fund[`${channel}Status`] === "unavailable") return false;
    const status = fund[`${channel}TradeStatus`];
    const matchesStatus = query.status === "all" || (query.status === "open" ? status === "open" || status === "limited" :
      query.status === "unknown" ? status == null : status === "paused");
    return matchesStatus && matchesSearch(fund);
  };
  const visibleOnEitherCnyChannel = (fund: CatalogRow) => visibleOn("agency")(fund) || visibleOn("direct")(fund);
  const visibleCny = cnyOtc.filter(visibleOnEitherCnyChannel);
  const cnyIndex = visibleCny.filter((fund) => fund.productType !== "active");
  const cnyActive = visibleCny.filter((fund) => fund.productType === "active");
  const usd = byType.filter((fund) => fund.currency === "USD" && fund.venue === "otc");
  const visibleUsd = usd.filter(visibleOn(query.usdChannel));
  const count = visibleCny.length + visibleUsd.length;
  const coverage: QuotaCoverage | null = count ? {
    scope: `${type === "all" ? "全部类型" : THEME[type]} · ${query.q || query.status !== "all" ? "当前筛选" : "场外基金"}`,
    missingCny: unverifiedShareCount(visibleCny),
    missingUsd: unverifiedShareCount(visibleUsd),
  } : null;
  const showCny = visibleCny.length > 0;
  const showUsd = visibleUsd.length > 0 || usd.some(visibleOn(query.usdChannel === "agency" ? "direct" : "agency"));
  const otherTypes = !count && type !== "all" && query.q && funds.some(fund => {
    if (fund.theme === type) return false;
    return fund.currency === "CNY"
      ? visibleOnEitherCnyChannel(fund)
      : visibleOn(query.usdChannel)(fund);
  });
  // Resolve the full historical pool before applying search/type filters.
  const historical = history && { ...history, rows: history.rows.filter(row =>
    (type === "all" || row.theme === type) && matchesSearch(row) &&
    (row.currency === "USD" ? row[`${query.usdChannel}Status`] !== "unavailable" :
      row.agencyStatus !== "unavailable" || row.directStatus !== "unavailable")) };
  const table = { query, today, sourceRows, scopes, personal, rules, impacts, assessments, marketClosed: quotaStatus.marketClosed };

  return {
    user, quotaStatus, historical, coverage, funds, changes, rules, today, allFunds, type, query, typeOptions,
    defaultType, count, showCny, showUsd, otherTypes, cnyOtc, visibleCny, cnyIndex, cnyActive,
    table, visibleUsd, usd,
  };
}
