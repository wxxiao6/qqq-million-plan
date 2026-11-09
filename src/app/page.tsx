import Link from "next/link";
import { redirect } from "next/navigation";
import { Plus } from "lucide-react";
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
import { getCurrentUser } from "@/server/auth/context";
import { fundDatabase } from "@/server/funds/database";
import { readPortfolioGoal } from "@/server/overview/portfolio-goal";
import { loadInvestmentOverview } from "@/server/overview/read";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const owner = await getCurrentUser();
  if (!owner) redirect(loginHref("/"));
  const [{ today, portfolio, dca, platforms, empty, quotaImpacts }, goal] = await Promise.all([
    loadInvestmentOverview(),
    fundDatabase().then((db) => readPortfolioGoal(db, owner.id)),
  ]);
  return <>
    <PageHeader title="每一笔投入，都在向前" lead="在一处看清各购买平台的持仓收益和定投节奏。"
      meta={<>北京时间 <time dateTime={today}>{today}</time></>}
      aside={<div className="flex items-center gap-2">
        <HoldingsDataDialog kind="positions" />
        <Button asChild size="sm"><Link href="/dca"><Plus aria-hidden />前往新增定投</Link></Button>
      </div>} />
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <OverviewHero portfolio={portfolio} goal={<OverviewGoal goal={goal}
          marketValue={portfolio.marketValue} unvaluedCount={portfolio.unvaluedCount} />} />
        <OverviewRhythm dca={dca} />
      </div>
      {empty ? <OverviewStart /> : <OverviewPlatforms platforms={platforms} />}
      <OverviewAttention portfolio={portfolio} quotaImpacts={quotaImpacts} />
    </div>
  </>;
}
