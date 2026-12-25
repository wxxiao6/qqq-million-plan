import Link from "next/link";
import { Suspense } from "react";
import { MarketSummary } from "@/components/market/market-summary";
import { redirect } from "next/navigation";
import { Plus } from "lucide-react";
import { HoldingReturnTrend } from "@/components/holdings/return-trend";
import { HoldingsDataDialog } from "@/components/holdings/holdings-forms";
import { OverviewAttention } from "@/components/overview/overview-attention";
import { OverviewGoal } from "@/components/overview/overview-goal";
import { OverviewHero } from "@/components/overview/overview-hero";
import { OverviewRhythm } from "@/components/overview/overview-rhythm";
import { OverviewStart } from "@/components/overview/overview-start";
import { QuotaNoticeDialog } from "@/components/quota/quota-notice";
import { PageHeader } from "@/components/region";
import { Button } from "@/components/ui/button";
import { beijingTodayISO } from "@/lib/format";
import { getCurrentUser } from "@/server/auth/context";
import { fundDatabase } from "@/server/funds/database";
import { readPortfolioGoal } from "@/server/overview/portfolio-goal";
import { loadInvestmentOverview } from "@/server/overview/read";
import { loadHoldingReturnHistory } from "@/server/returns/read";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const owner = await getCurrentUser();
  if (!owner) redirect("/market");
  const valuationDay = beijingTodayISO();
  const [{ today, portfolio, dca, empty, quotaImpacts, reviews }, goal, history] = await Promise.all([
    loadInvestmentOverview(valuationDay),
    fundDatabase().then((db) => readPortfolioGoal(db, owner.id)),
    loadHoldingReturnHistory(owner.id, valuationDay),
  ]);
  return <>
    <QuotaNoticeDialog />
    <PageHeader title="每一笔投入，都在向前" lead="在一处看清各购买平台的持仓收益和定投节奏。"
      meta={<span className="inline-flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <span>北京时间 <time dateTime={today}>{today}</time></span>
        <Suspense fallback={<Link href="/market">查看纳指行情 →</Link>}><MarketSummary /></Suspense>
      </span>}
      aside={<div className="flex flex-wrap items-center gap-2">
        <OverviewAttention portfolio={portfolio} quotaImpacts={quotaImpacts} reviews={reviews} />
        <HoldingsDataDialog kind="positions" />
        <Button asChild size="sm"><Link href="/dca"><Plus aria-hidden />前往新增定投</Link></Button>
      </div>} />
    <div className="space-y-5">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.8fr)_minmax(20rem,1fr)]">
        <OverviewHero portfolio={portfolio} goal={<OverviewGoal goal={goal}
          marketValue={portfolio.marketValue} unvaluedCount={portfolio.unvaluedCount} />} />
        <OverviewRhythm dca={dca} />
      </div>
      <div className={empty ? "grid items-stretch gap-5 lg:grid-cols-[minmax(0,1.8fr)_minmax(20rem,1fr)]" : undefined}>
        <HoldingReturnTrend history={history} />
        {empty ? <OverviewStart /> : null}
      </div>
    </div>
  </>;
}
