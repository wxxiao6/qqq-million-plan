import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import type { PortfolioSummary } from "@/server/overview/model";
import { OverviewReturns } from "./overview-returns";
import { OverviewMoney } from "./overview-values";

export function OverviewHero({ portfolio, goal }: { portfolio: PortfolioSummary; goal?: ReactNode }) {
  return <section aria-labelledby="overview-market-value" className="min-w-0 rounded-3xl border border-copper/25 bg-card p-6 shadow-sm lg:p-7">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="overview-market-value" className="text-base font-semibold">{portfolio.unvaluedCount ? "投资市值 · 已估值部分" : "我的投资市值"}</h2>
        {portfolio.estimatedCount > 0 ? <span className="rounded-full bg-limit-wash px-2 py-0.5 text-xs font-medium text-limit">含净值估算</span> : null}
      </div>
      <Link href="/holdings" className="inline-flex items-center gap-1 text-sm font-medium hover:text-copper">
        收益与持仓 <ArrowUpRight className="size-4" aria-hidden />
      </Link>
    </div>
    <p className="my-4 text-[clamp(2.25rem,4.6vw,3.65rem)] font-semibold leading-none tracking-tight">
      <OverviewMoney value={portfolio.marketValue} />
    </p>
    <p className="mb-5 text-xs leading-relaxed text-muted-foreground">
      {portfolio.unvaluedCount > 0 ? `${portfolio.unvaluedCount} 笔持仓缺少可用净值或份额。` :
        portfolio.settledCount ? `覆盖 ${portfolio.settledCount} 笔持仓。` : "录入已有持仓后，这里会显示投资市值。"}
      {portfolio.navAsOf ? <> 所用净值最早为 <time dateTime={portfolio.navAsOf}>{portfolio.navAsOf}</time>。</> : null}
    </p>
    <OverviewReturns portfolio={portfolio} />
    {goal}
  </section>;
}
