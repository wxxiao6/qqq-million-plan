import { pageVersion } from "./version";
import { listQuotaReviews } from "@/server/dca/quota-review";
import { planQuotaWarnings } from "@/lib/plan-quota-warnings";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth/context";
import { loginHref } from "@/lib/auth-navigation";
import { readDcaFilters, resolveDcaAddPrefill } from "@/lib/dca-navigation";
import { isDcaShareSelectable } from "@/lib/dca";
import { beijingTodayISO } from "@/lib/format";
import { isNamedPlatformKey, namedPlatformNames } from "@/lib/named-platform";
import { loadNamedPlatforms } from "@/server/platforms/read";
import { reviewPlans } from "@/lib/plan-review";
import { assessQuotaImpacts, nextQuotaInstallments } from "@/lib/quota-impact";
import { currentQuotaRows, quotaRule } from "@/lib/nasdaq-quota-summary";
import { salesDetails } from "@/lib/sales-channel-filter";
import { getDcaBoard, listDcaExecutionHistory } from "@/server/dca";
import { listNasdaqHoldingManagers } from "@/server/ledger";
import { readDcaDashboardD1, type ReadD1 } from "@/server/dca/read-d1";
import { fundDatabase } from "@/server/funds/database";
import { readUpcomingQuotaOrders } from "@/server/funds/personal-quota";
import { readQuotaImpactRules } from "@/server/funds/quota-impact";
import { listNasdaqFundsForRuntime } from "@/server/funds/catalog-runtime";
import { siteHref, type Site } from "@/lib/site-path";

export async function loadDcaPage(site: Site, searchParams: Promise<Record<string, string | string[] | undefined>>) {
  const params = await searchParams;
  const { record } = params;
  const requestedRecordId = typeof record === "string" && /^\d+$/.test(record) && Number.isSafeInteger(Number(record)) && Number(record) > 0 ? Number(record) : null;
  const owner = await getCurrentUser();
  if (!owner) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (typeof value === "string") query.set(key, value);
    redirect(siteHref(site, loginHref(`/dca?${query}`)));
  }
  const version = await pageVersion();
  const today = beijingTodayISO();
  const data = process.env.CLOUDFLARE_RUNTIME === "1" ? (async () => {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    return readDcaDashboardD1((getCloudflareContext().env as unknown as { DB: ReadD1 }).DB, owner.id, params.add === "1" ? "add" : "view");
  })() : (() => {
    const board = getDcaBoard(owner.id);
    const planIds = new Set(board.plans.map((plan) => plan.id));
    return { board, catalog: undefined, records: listDcaExecutionHistory(owner.id).filter((record) => planIds.has(record.planId)), managers: listNasdaqHoldingManagers() };
  })();
  const database = await fundDatabase();
  const [{ board, records, managers, catalog }, named, quotaReviews] = await Promise.all([
    data, loadNamedPlatforms(owner.id), listQuotaReviews(database, owner.id, today),
  ]);
  const installments = nextQuotaInstallments(board.plans, records, today, managers, namedPlatformNames(named));
  const funds = params.add === "1" || installments.length ? catalog ?? await listNasdaqFundsForRuntime() : [];
  const [rules, orders] = await Promise.all([
    installments.length ? readQuotaImpactRules(database, funds, today) : {},
    installments.length ? readUpcomingQuotaOrders(database, owner.id, today) : [],
  ]);
  const prefill = resolveDcaAddPrefill(params, board.candidates, (candidate, channel) => {
    const fund = currentQuotaRows(funds, today).find((row) => row.code === candidate.symbol && row.shareClass === candidate.shareClass);
    if (!fund || fund.venue !== "otc" || fund.currency !== "CNY" || !isDcaShareSelectable(candidate, channel)) return false;
    const rule = quotaRule(fund, channel, today);
    return rule.state === "open" || (rule.state === "limited" && (rule.limit ?? 0) > 0);
  });
  const filters = readDcaFilters(params);
  // Older desktop bookmarks must not silently narrow the list after the week tab is gone.
  if (site === "pc" && filters.scope === "week") filters.scope = "all";
  const context = { today, rules, installments, plans: board.plans, orders, reviews: quotaReviews };
  const warnings = planQuotaWarnings(context, board.plans, records);
  const reviews = reviewPlans(assessQuotaImpacts(context).assessments, warnings, context);
  if (filters.channel !== "direct" && !isNamedPlatformKey(filters.detail) && filters.detail !== "all" && !salesDetails(board.plans, managers, filters.channel).includes(filters.detail)) filters.detail = "all";

  return { version, params, board, managers, records, today, quotaReviews, requestedRecordId, filters, prefill, warnings, context, reviews };
}
