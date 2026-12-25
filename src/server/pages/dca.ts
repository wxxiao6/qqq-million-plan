import { listQuotaReviews } from "@/server/dca/quota-review";
import { quotaBookingStart, scheduledMarketClosure } from "@/lib/us-stock-session";
import { readDcaBudget } from "@/server/dca/budget";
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
import { quotaRule } from "@/lib/nasdaq-quota-summary";
import { salesDetails } from "@/lib/sales-channel-filter";
import { getDcaBoard, listDcaExecutionHistory } from "@/server/dca";
import { listNasdaqHoldingManagers } from "@/server/ledger";
import { readDcaDashboardD1, type ReadD1 } from "@/server/dca/read-d1";
import { fundDatabase } from "@/server/funds/database";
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
  const today = beijingTodayISO();
  const database = fundDatabase();
  const budget = database.then((db) => readDcaBudget(db, owner.id));
  const data = process.env.CLOUDFLARE_RUNTIME === "1" ? (async () => {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    return readDcaDashboardD1((getCloudflareContext().env as unknown as { DB: ReadD1 }).DB);
  })() : (() => {
    const board = getDcaBoard();
    const planIds = new Set(board.plans.map((plan) => plan.id));
    return { board, records: listDcaExecutionHistory().filter((record) => planIds.has(record.planId)), managers: listNasdaqHoldingManagers() };
  })();
  const [{ board, records, managers }, monthlyBudget, named, reviews] = await Promise.all([data, budget, loadNamedPlatforms(owner.id),database.then(db=>listQuotaReviews(db,owner.id,today))]);
  const db = await database;
  const marketClosed = scheduledMarketClosure(today) || (today >= quotaBookingStart &&
    (await db.batch([db.prepare('SELECT 1 FROM app_kv WHERE key=?').bind('us-market-closed:'+today)]))[0].results.length > 0);
  const installments = nextQuotaInstallments(board.plans, records, today, managers, namedPlatformNames(named));
  const funds = params.add === "1" || installments.length ? await listNasdaqFundsForRuntime() : [];
  const rules = installments.length ? await readQuotaImpactRules(await database, funds, today) : {};
  const prefill = resolveDcaAddPrefill(params, board.candidates, (candidate, channel) => {
    const fund = funds.find((row) => row.code === candidate.symbol && row.shareClass === candidate.shareClass);
    if (marketClosed || !fund || fund.venue !== "otc" || fund.currency !== "CNY" || !isDcaShareSelectable(candidate, channel)) return false;
    const rule = quotaRule(fund, channel, today);
    return rule.state === "open" || (rule.state === "limited" && (rule.limit ?? 0) > 0);
  });
  const filters = readDcaFilters(params);
  const context = { today, rules, installments };
  const warnings = planQuotaWarnings(context, board.plans, records);
  const planReviews = reviewPlans(assessQuotaImpacts(context).assessments, warnings, context);
  if (filters.channel !== "direct" && !isNamedPlatformKey(filters.detail) && filters.detail !== "all" && !salesDetails(board.plans, managers, filters.channel).includes(filters.detail)) filters.detail = "all";

  return { params, board, managers, records, today, requestedRecordId, filters, prefill, warnings, context, reviews, planReviews, marketClosed, monthlyBudget };
}
