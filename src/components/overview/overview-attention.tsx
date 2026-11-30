import { QuotaReviews } from "@/components/dca/quota-reviews";
import type { QuotaReview } from "@/server/dca/quota-review";
import Link from "next/link";
import { ArrowRight, Clock3 } from "lucide-react";
import { parseRecordFilters, recordsHref } from "@/lib/record-filters";
import { QuotaImpactDetails } from "@/components/quota/quota-impact-details";
import type { QuotaImpact } from "@/lib/quota-impact";
import type { PortfolioSummary } from "@/server/overview/model";
import { OverviewMoney } from "./overview-values";

const pendingHref = recordsHref(parseRecordFilters({ status: "pending" }));

export function OverviewAttention({ portfolio, quotaImpacts = [], reviews = [] }: { portfolio: PortfolioSummary; quotaImpacts?: QuotaImpact[]; reviews?: QuotaReview[] }) {
  if (!portfolio.pendingCount && !quotaImpacts.length && !reviews.length) return null;
  return <section aria-labelledby="overview-attention" className="space-y-3">
    <h2 id="overview-attention" className="text-xl font-semibold tracking-tight">今日注意事项</h2>
    <QuotaReviews rows={reviews} />
    {quotaImpacts.length ? <div className="grid gap-3 lg:grid-cols-2">
      {quotaImpacts.map((impact) => <article key={impact.key} className="rounded-2xl border border-copper/25 bg-card px-5 py-4">
        <h3 className="mb-2 font-semibold">下一期可能超过额度</h3>
        <QuotaImpactDetails impact={impact} links />
      </article>)}
    </div> : null}
    {portfolio.pendingCount ? <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-5 py-4">
      <div className="flex items-start gap-3">
        <span className="rounded-xl bg-limit-wash p-2 text-limit"><Clock3 className="size-4" aria-hidden /></span>
        <div>
          <h3 className="font-semibold">待确认申购</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {portfolio.pendingCount} 笔 · <OverviewMoney value={portfolio.pendingCash} /> · 未计入持仓市值
          </p>
        </div>
      </div>
      <Link href={pendingHref} className="inline-flex items-center gap-1.5 text-sm font-medium hover:text-copper">
        查看待确认记录 <ArrowRight className="size-4" aria-hidden />
      </Link>
    </div> : null}
  </section>;
}
