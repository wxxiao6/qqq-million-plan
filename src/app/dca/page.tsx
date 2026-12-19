import { QuotaRefresh } from "@/components/quota/quota-refresh";
import { PlanQuotaAlert } from "@/components/quota/plan-quota-alert";
import { planQuotaWarnings } from "@/lib/plan-quota-warnings";
import { DcaDashboard } from "@/components/dca/dca-dashboard";
import { DcaQuotaProvider } from "@/components/quota/dca-quota-context";
import { DcaPlanToolbar } from "@/components/dca/plan-toolbar";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth/context";
import { DcaPlanForm } from "@/components/holdings/dca-forms";
import { PageHeader } from "@/components/region";
import { loginHref } from "@/lib/auth-navigation";
import { dcaFilterHref, readDcaFilters, resolveDcaAddPrefill } from "@/lib/dca-navigation";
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

export const dynamic = "force-dynamic";

export default async function DcaPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const { record } = params;
  const requestedRecordId = typeof record === "string" && /^\d+$/.test(record) && Number.isSafeInteger(Number(record)) && Number(record) > 0 ? Number(record) : null;
  const owner = await getCurrentUser();
  if (!owner) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (typeof value === "string") query.set(key, value);
    redirect(loginHref(`/dca?${query}`));
  }
  const today = beijingTodayISO();
  const data = process.env.CLOUDFLARE_RUNTIME === "1" ? (async () => {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    return readDcaDashboardD1((getCloudflareContext().env as unknown as { DB: ReadD1 }).DB);
  })() : (() => {
    const board = getDcaBoard();
    const planIds = new Set(board.plans.map((plan) => plan.id));
    return { board, records: listDcaExecutionHistory().filter((record) => planIds.has(record.planId)), managers: listNasdaqHoldingManagers() };
  })();
  const [{ board, records, managers }, named] = await Promise.all([data, loadNamedPlatforms(owner.id)]);
  const installments = nextQuotaInstallments(board.plans, records, today, managers, namedPlatformNames(named));
  const funds = params.add === "1" || installments.length ? await listNasdaqFundsForRuntime() : [];
  const rules = installments.length ? await readQuotaImpactRules(await fundDatabase(), funds, today) : {};
  const prefill = resolveDcaAddPrefill(params, board.candidates, (candidate, channel) => {
    const fund = funds.find((row) => row.code === candidate.symbol && row.shareClass === candidate.shareClass);
    if (!fund || fund.venue !== "otc" || fund.currency !== "CNY" || !isDcaShareSelectable(candidate, channel)) return false;
    const rule = quotaRule(fund, channel, today);
    return rule.state === "open" || (rule.state === "limited" && (rule.limit ?? 0) > 0);
  });
  const filters = readDcaFilters(params);
  // Older desktop bookmarks must not silently narrow the list after the week tab is gone.
  if (filters.scope === "week") filters.scope = "all";
  const context = { today, rules, installments };
  const warnings = planQuotaWarnings(context, board.plans, records);
  const reviews = reviewPlans(assessQuotaImpacts(context).assessments, warnings);
  if (filters.channel !== "direct" && !isNamedPlatformKey(filters.detail) && filters.detail !== "all" && !salesDetails(board.plans, managers, filters.channel).includes(filters.detail)) filters.detail = "all";

  return <>
    <PageHeader title="我的定投" lead="查看当日定投与本月投入，按平台管理计划。"
      aside={<DcaPlanToolbar add={<DcaPlanForm key={prefill ? `${prefill.key}:${prefill.channel}:${prefill.account}` : "new"}
        candidates={board.candidates} emptyUniverse={board.emptyUniverse} managers={managers} existingPlans={board.plans}
        prefill={prefill ?? undefined} dismissHref={dcaFilterHref(filters)} triggerLabel="新增定投" prominent />} />} />
    {params.add === "1" && !prefill ? <p role="status" className="mb-4 rounded-xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
      这条雷达链接的基金、渠道或今日额度暂无法核实。请重新从额度雷达选择，或打开新增定投查看可用份额。
    </p> : null}
    <QuotaRefresh />
    <div className="empty:hidden mb-4"><PlanQuotaAlert warnings={warnings} /></div>
    <DcaQuotaProvider context={{ today, rules, installments }}>
      <DcaDashboard reviews={reviews} key={`${requestedRecordId ?? "overview"}:${dcaFilterHref(filters)}`} requestedRecordId={requestedRecordId} plans={board.plans} candidates={board.candidates}
      emptyUniverse={board.emptyUniverse} records={records} managers={managers} syncErrors={[]} today={today} filters={filters} />
    </DcaQuotaProvider>
  </>;
}
