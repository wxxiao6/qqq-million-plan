import { HoldingClock } from "./holding-clock";
import Link from "@/components/site-navigation";
import { ArrowUpRight } from "lucide-react";
import type { InvestmentOverview } from "@/server/overview/model";
import { OverviewReturns } from "./overview-returns";

export function OverviewHero(
  props: Pick<InvestmentOverview, "portfolio" | "contributions" | "settledFunds" | "today"> & {
    holdingStart: { ledger: string | null; custom: string | null };
  }
) {
  const { portfolio, settledFunds } = props;
  const { incomeDate, navAsOf } = portfolio;
  return (
    <section aria-labelledby="overview-daily-income" className="asset-hero min-w-0 wrap-anywhere">
      <div className="flex flex-wrap items-center gap-x-3">
        <h2 id="overview-daily-income">单日收益</h2>
        <span className="order-last w-full text-sm text-muted-foreground pc:order-none pc:w-auto">收益展示日 {incomeDate ? <time dateTime={incomeDate}>{incomeDate}</time> : "—"}</span>
        <Link href="/holdings" className="ml-auto inline-flex min-h-11 items-center gap-1 text-sm text-primary hover:underline">
          收益与持仓 <ArrowUpRight className="size-4" aria-hidden />
        </Link>
      </div>
      <div className="asset-balance">
        <OverviewReturns portfolio={portfolio} contributions={props.contributions} settledFunds={settledFunds} />
        <HoldingClock {...props.holdingStart} today={props.today} />
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-3 text-xs text-muted-foreground">
        <span>{settledFunds ? `${settledFunds} 只基金 · ${portfolio.settledCount} 笔持仓` : "录入持仓后查看市值和收益"}</span>
        {navAsOf && <span>最早净值日 <time dateTime={navAsOf}>{navAsOf}</time></span>}
        {portfolio.estimatedCount > 0 && <span className="text-limit">含 {portfolio.estimatedCount} 笔估算</span>}
        {portfolio.unvaluedCount > 0 && <span className="text-limit">{portfolio.unvaluedCount} 笔缺少净值或份额</span>}
      </div>
    </section>
  );
}
