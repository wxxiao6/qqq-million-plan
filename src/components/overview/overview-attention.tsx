import { QuotaReviewDialog } from "@/components/dca/quota-reviews";
import type { QuotaReview } from "@/server/dca/quota-review";
import Link from "@/components/site-navigation";
import { ArrowUpRight, ChevronDown, Clock3 } from "lucide-react";
import { parseRecordFilters, recordsHref } from "@/lib/record-filters";
import type { InvestmentOverview } from "@/server/overview/model";
import { OverviewMoney } from "./overview-values";

const pendingHref = recordsHref(parseRecordFilters({ status: "pending" }));

export function OverviewAttention({ portfolio, pendingChannels = [], reviews = [] }: Pick<InvestmentOverview, "portfolio"> & {
  pendingChannels?: InvestmentOverview["pendingChannels"]; reviews?: QuotaReview[];
}) {
  return <>
    {reviews.length > 0 && <QuotaReviewDialog title="今日注意事项" rows={reviews} />}
    {portfolio.pendingCount > 0 && <PendingSummary portfolio={portfolio} pendingChannels={pendingChannels} />}
  </>;
}

function PendingSummary({ portfolio, pendingChannels }: Pick<InvestmentOverview, "portfolio" | "pendingChannels">) {
  return <details className="group border-0 text-sm">
    <summary className="flex list-none items-center justify-between gap-2 py-1">
      <span className="inline-flex items-center gap-2"><Clock3 className="size-4 text-primary" aria-hidden />待确认申购 · {portfolio.pendingCount} 笔</span>
      <span className="inline-flex items-center gap-2 font-semibold"><OverviewMoney value={portfolio.pendingCash} /><ChevronDown className="size-4 group-open:rotate-180" aria-hidden /></span>
    </summary>
    <div className="mt-3 space-y-2 border-l-2 border-border pl-3 text-xs">
      {pendingChannels.map(row => <div key={row.channel} className="flex justify-between"><span>{row.channel === "direct" ? "直销" : "代销"} · {row.count} 笔</span><OverviewMoney value={row.amount} /></div>)}
      <p className="text-muted-foreground">待确认金额未计入持仓市值或目标。</p>
      <Link href={pendingHref} className="inline-flex items-center gap-1 text-primary hover:underline">查看待确认记录<ArrowUpRight className="size-3.5" aria-hidden /></Link>
    </div>
  </details>;
}
