import Link from "next/link";
import { ArrowRight, Clock3 } from "lucide-react";
import { parseRecordFilters, recordsHref } from "@/lib/record-filters";
import type { PortfolioSummary } from "@/server/overview/model";
import { OverviewMoney } from "./overview-values";

const pendingHref = recordsHref(parseRecordFilters({ status: "pending" }));

export function OverviewAttention({ portfolio }: { portfolio: PortfolioSummary }) {
  if (!portfolio.pendingCount) return null;
  return <section aria-labelledby="overview-attention" className="space-y-3">
    <h2 id="overview-attention" className="text-xl font-semibold tracking-tight">值得看一眼</h2>
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-5 py-4">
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
    </div>
  </section>;
}
