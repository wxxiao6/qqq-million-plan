import { HoldingClock } from "./holding-clock";
import Link from "@/components/site-navigation";
import { ArrowUpRight } from "lucide-react";
import type { InvestmentOverview } from "@/server/overview/model";
import { OverviewReturns } from "./overview-returns";
import { OverviewMoney } from "./overview-values";

export function OverviewHero(
  props: Pick<InvestmentOverview, "portfolio" | "contributions" | "settledFunds" | "today"> & {
    holdingStart: { ledger: string | null; custom: string | null };
  }
) {
  const { portfolio, settledFunds } = props;
  const valuationDate = portfolio.navAsOf;
  return (
    <section aria-labelledby="overview-market-value" className="asset-hero min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="overview-market-value" className="text-base font-semibold">
          持仓市值{portfolio.unvaluedCount ? "（已估值部分）" : ""}
        </h2>
        <Link href="/holdings" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
          收益与持仓
          <ArrowUpRight className="size-4" aria-hidden />
        </Link>
      </div>
      <div className="asset-balance">
        <div>
          <p className="overview-amount mt-1 text-[clamp(2.4rem,4vw,3.6rem)] font-semibold leading-[1.15] tracking-tight">
            <OverviewMoney value={portfolio.marketValue} />
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span>
              {settledFunds ? `${settledFunds} 只基金 · ${portfolio.settledCount} 笔持仓` : "录入持仓后查看市值和收益"}
            </span>
            {valuationDate && (
              <span>
                最早净值日 <time dateTime={valuationDate}>{valuationDate}</time>
              </span>
            )}
            {portfolio.estimatedCount > 0 && <span className="text-limit">含 {portfolio.estimatedCount} 笔估算</span>}
            {portfolio.unvaluedCount > 0 && <span className="text-limit">{portfolio.unvaluedCount} 笔缺少净值或份额</span>}
          </div>
        </div>
        <HoldingClock {...props.holdingStart} today={props.today} />
      </div>
      <OverviewReturns portfolio={portfolio} contributions={props.contributions} settledFunds={settledFunds} />
    </section>
  );
}
