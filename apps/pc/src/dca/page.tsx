import { QuotaReviews } from "@/components/dca/quota-reviews";
import { QuotaRefresh } from "@/components/quota/quota-refresh";
import { PlanQuotaAlert } from "@/components/quota/plan-quota-alert";
import { DcaDashboard } from "@/components/dca/dca-dashboard";
import { DcaQuotaProvider } from "@/components/quota/dca-quota-context";
import { DcaPlanToolbar } from "@/components/dca/plan-toolbar";
import { DcaPlanForm } from "@/components/holdings/dca-forms";
import { PageHeader } from "@/components/region";
import { dcaFilterHref } from "@/lib/dca-navigation";
import { loadDcaPage } from "@/server/pages/dca";

export default async function DcaPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { params, board, managers, records, today, requestedRecordId, filters, prefill, warnings, context, reviews, quotaReviews } = await loadDcaPage("pc", searchParams);
  const blank = params.add === "1" && params.symbol == null && params.channel == null && params.account == null;
  return <>
    <PageHeader title="我的定投" lead="查看当日定投与本月投入，按平台管理计划。"
      aside={<DcaPlanToolbar add={<DcaPlanForm key={prefill ? `${prefill.key}:${prefill.channel}:${prefill.account}` : blank ? "blank" : "new"} initiallyOpen={blank}
        candidates={board.candidates} emptyUniverse={board.emptyUniverse} managers={managers} existingPlans={board.plans}
        prefill={prefill ?? undefined} dismissHref={dcaFilterHref(filters)} triggerLabel="新增定投" prominent />} />} />
    {params.add === "1" && !blank && !prefill ? <p role="status" className="mb-4 rounded-xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
      这条雷达链接的基金、渠道或今日额度暂无法核实。请重新从额度雷达选择，或打开新增定投查看可用份额。
    </p> : null}
    <QuotaRefresh />
    <QuotaReviews rows={quotaReviews} />
    <div className="empty:hidden mb-4"><PlanQuotaAlert warnings={warnings} /></div>
    <DcaQuotaProvider context={context}>
      <DcaDashboard reviews={reviews} key={`${requestedRecordId ?? "overview"}:${dcaFilterHref(filters)}`} requestedRecordId={requestedRecordId} plans={board.plans} candidates={board.candidates}
      emptyUniverse={board.emptyUniverse} records={records} managers={managers} today={today} filters={filters} />
    </DcaQuotaProvider>
  </>;
}
