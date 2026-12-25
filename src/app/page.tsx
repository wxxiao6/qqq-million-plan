import { readHoldingStart } from "@/server/overview/holding-start";
import { TemperatureLink } from "@/components/market/temperature-link";
import { QuotaRefresh } from "@/components/quota/quota-refresh";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ArrowUpRight, Plus, Radar } from "lucide-react";
import { HoldingsDataDialog } from "@/components/holdings/holdings-forms";
import { OverviewAttention } from "@/components/overview/overview-attention";
import { OverviewGoal } from "@/components/overview/overview-goal";
import { OverviewHero } from "@/components/overview/overview-hero";
import { OverviewRhythm } from "@/components/overview/overview-rhythm";
import { OverviewStart } from "@/components/overview/overview-start";
import { OverviewTrend } from "@/components/overview/overview-trend";
import { OverviewMoney } from "@/components/overview/overview-values";
import { PlanQuotaAlert } from "@/components/quota/plan-quota-alert";
import { QuotaNoticeDialog } from "@/components/quota/quota-notice";
import { Button } from "@/components/ui/button";
import { MarketSummary } from "@/components/market/market-summary";
import { beijingTodayISO } from "@/lib/format";
import { getCurrentUser } from "@/server/auth/context";
import { fundDatabase } from "@/server/funds/database";
import { readQuotaNotice } from "@/server/jobs/quota-notice";
import { readPortfolioGoal } from "@/server/overview/portfolio-goal";
import { loadInvestmentOverview } from "@/server/overview/read";
import { loadHoldingReturnHistory } from "@/server/returns/read";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const owner = await getCurrentUser();
  if (!owner) redirect("/market");
  const valuationDay = beijingTodayISO();
  const database = fundDatabase();
  const [overview, goal, history, notice, holdingStart] = await Promise.all([
    loadInvestmentOverview(valuationDay),
    database.then((db) => readPortfolioGoal(db, owner.id)),
    loadHoldingReturnHistory(owner.id, valuationDay).catch(() => null),
    database.then(db => readQuotaNotice(db, owner.id)).catch(() => null),
    database.then(db => readHoldingStart(db, owner.id, valuationDay)),
  ]);
  const { today, portfolio, dca, empty, quotaImpacts, quotaAssessments, contributions, settledFunds, pendingChannels, warnings } = overview;
  return <article className="investment-overview">
    <QuotaRefresh />
    <header className="workspace-heading flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">投资总览</h1>
        <span className="overview-calendar text-xs text-muted-foreground">北京时间 <time dateTime={today}>{today}</time></span>
        <span className="border-l border-border pl-5 text-xs text-muted-foreground"><Suspense fallback={<Link href="/market">查看纳指行情 →</Link>}><MarketSummary /></Suspense></span>
        <Suspense fallback={<Link href="/market/temperature" className="text-xs text-primary">纳指温度计 ↗</Link>}><TemperatureLink /></Suspense>
      </div>
      <div className="flex items-center gap-2"><HoldingsDataDialog kind="positions" />
        <Button asChild size="sm"><Link href="/dca"><Plus aria-hidden />前往新增定投</Link></Button>
      </div>
    </header>
    <div className="review-grid">
      <div className="overview-review flex min-w-0 flex-col">
        <OverviewHero {...{ portfolio, contributions, settledFunds, holdingStart, today }} />
        <OverviewTrend history={history} />
        <div className="workspace-panel goal-panel"><OverviewGoal goal={goal} marketValue={portfolio.marketValue} unvaluedCount={portfolio.unvaluedCount} /></div>
      </div>
      <aside aria-label="定投与待确认申购" className="review-aside min-w-0">
        <section aria-labelledby="tasks-title" className="workspace-panel space-y-4">
          <div className="flex items-center justify-between"><h2 id="tasks-title" className="text-lg font-semibold">今日待办</h2><Link href="/quota" className="inline-flex items-center gap-1 text-xs font-medium text-primary">查看额度<Radar size={15} aria-hidden /></Link></div>
          <PlanQuotaAlert warnings={warnings} />
          <QuotaNoticeDialog notice={notice} />
          {dca.todayPeriods > 0 && <Link href="/dca?scope=today#dca-plans" className="block text-sm hover:text-primary">
            <span className="flex items-center justify-between gap-2"><span>今日待记账 · {dca.todayPeriods} 期</span><strong className="inline-flex items-center gap-1.5"><OverviewMoney value={dca.todayPlanned} /><ArrowUpRight className="size-4" aria-hidden /></strong></span>
          </Link>}
          <OverviewAttention {...{ portfolio, pendingChannels, reviews: overview.reviews }} />
          {empty && <OverviewStart />}
        </section>
        <OverviewRhythm today={today} dca={dca} assessments={quotaAssessments} impacts={quotaImpacts} />
      </aside>
    </div>
  </article>;
}
