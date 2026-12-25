import { QuotaReviewDialog } from "./quota-review-dialog";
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
  const { params, board, managers, records, today, requestedRecordId, filters, prefill, warnings, context, reviews, planReviews, marketClosed, monthlyBudget } = await loadDcaPage("pc", searchParams);
  return <>
    <PageHeader title="我的定投" lead="查看今天和接下来一周的安排，按平台整理投入。"
      aside={<DcaPlanToolbar add={<DcaPlanForm key={prefill ? `${prefill.key}:${prefill.channel}:${prefill.account}` : "new"}
        candidates={board.candidates} emptyUniverse={board.emptyUniverse} managers={managers} existingPlans={board.plans}
        prefill={prefill ?? undefined} dismissHref={dcaFilterHref(filters)} triggerLabel="新增定投" prominent />}>
        {reviews.length > 0 && <QuotaReviewDialog title="限额核对" rows={reviews} />}
      </DcaPlanToolbar>} />
    {marketClosed ? <p role="status" className="mb-4 text-sm">美股全天休市，今日全部纳指定投暂停。</p> : null}
    {params.add === "1" && !prefill ? <p role="status" className="mb-4 rounded-xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
      这条雷达链接的基金、渠道或今日额度暂无法核实。请重新从额度雷达选择，或打开新增定投查看可用份额。
    </p> : null}
    <QuotaRefresh />
    <div className="empty:hidden mb-4"><PlanQuotaAlert warnings={warnings} /></div>
    <DcaQuotaProvider context={context}>
      <DcaDashboard reviews={planReviews} key={`${requestedRecordId ?? "overview"}:${dcaFilterHref(filters)}`} requestedRecordId={requestedRecordId} plans={board.plans} candidates={board.candidates}
      marketClosed={marketClosed} emptyUniverse={board.emptyUniverse} records={records} managers={managers} syncErrors={[]} today={today} budget={monthlyBudget} filters={filters} />
    </DcaQuotaProvider>
  </>;
}
