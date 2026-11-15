import Link from "next/link";
import { redirect } from "next/navigation";
import { Plus } from "lucide-react";
import { HoldingReturnTrend } from "@/components/holdings/return-trend";
import { HoldingsDataDialog } from "@/components/holdings/holdings-forms";
import { OverviewAttention } from "@/components/overview/overview-attention";
import { OverviewGoal } from "@/components/overview/overview-goal";
import { OverviewHero } from "@/components/overview/overview-hero";
import { OverviewPlatforms } from "@/components/overview/overview-platforms";
import { OverviewRhythm } from "@/components/overview/overview-rhythm";
import { OverviewStart } from "@/components/overview/overview-start";
import { PageHeader } from "@/components/region";
import { Button } from "@/components/ui/button";
import { loginHref } from "@/lib/auth-navigation";
import { beijingTodayISO } from "@/lib/format";
import { getCurrentUser } from "@/server/auth/context";
import { fundDatabase } from "@/server/funds/database";
import { readPortfolioGoal } from "@/server/overview/portfolio-goal";
import { loadInvestmentOverview } from "@/server/overview/read";
import { loadHoldingReturnHistory } from "@/server/returns/read";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const owner = await getCurrentUser();
  if (!owner) redirect(loginHref("/"));
  const valuationDay = beijingTodayISO();
  const [{ today, portfolio, dca, platforms, empty, quotaImpacts }, goal, history] = await Promise.all([
    loadInvestmentOverview(valuationDay),
    fundDatabase().then((db) => readPortfolioGoal(db, owner.id)),
    loadHoldingReturnHistory(owner.id, valuationDay),
  ]);
  return <>
    <PageHeader title="每一笔投入，都在向前" lead="在一处看清各购买平台的持仓收益和定投节奏。"
      meta={<>北京时间 <time dateTime={today}>{today}</time></>}
      aside={<div className="flex items-center gap-2">
        <HoldingsDataDialog kind="positions" />
        <Button asChild size="sm"><Link href="/dca"><Plus aria-hidden />前往新增定投</Link></Button>
      </div>} />
    <div className="space-y-5">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.8fr)_minmax(20rem,1fr)]">
        <OverviewHero portfolio={portfolio} goal={<OverviewGoal goal={goal}
          marketValue={portfolio.marketValue} unvaluedCount={portfolio.unvaluedCount} />} />
        <OverviewRhythm dca={dca} />
      </div>
      <div className="grid items-stretch gap-5 lg:grid-cols-[minmax(0,1.8fr)_minmax(20rem,1fr)]">
        <HoldingReturnTrend history={history} />
        {empty ? <OverviewStart /> : <OverviewPlatforms platforms={platforms} />}
      </div>
      <OverviewAttention portfolio={portfolio} quotaImpacts={quotaImpacts} />
    </div>
  </>;
}
