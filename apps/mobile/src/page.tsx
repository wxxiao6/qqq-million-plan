import { Suspense } from "react";
import { ArrowUpRight, ChevronDown, ChartNoAxesCombined, Target } from "lucide-react";
import Link from "@/components/site-navigation";
import { HoldingsDataDialog } from "@/components/holdings/holdings-forms";
import { OverviewAttention } from "@/components/overview/overview-attention";
import { OverviewGoal } from "@/components/overview/overview-goal";
import { OverviewReturns } from "@/components/overview/overview-returns";
import { HoldingClock } from "@/components/overview/holding-clock";
import { OverviewRhythm } from "@/components/overview/overview-rhythm";
import { OverviewStart } from "@/components/overview/overview-start";
import { OverviewTrend } from "@/components/overview/overview-trend";
import { OverviewMoney } from "@/components/overview/overview-values";
import { PlanQuotaAlert } from "@/components/quota/plan-quota-alert";
import { QuotaNoticeDialog } from "@/components/quota/quota-notice";
import { QuotaRefresh } from "@/components/quota/quota-refresh";
import { MarketSummary } from "@/components/market/market-summary";
import { TemperatureLink } from "@/components/market/temperature-link";
import { loadOverviewPage } from "@/server/pages/overview";

export default async function HomePage() {
  const { overview, goal, history, notice, holdingStart } = await loadOverviewPage("mobile");
  const { today, portfolio, dca, empty, quotaImpacts, quotaAssessments, contributions, settledFunds, pendingChannels, warnings } = overview;
  return <article className="phone-home phone-stack">
    <QuotaRefresh />
    <section className="wallet" aria-labelledby="wallet-heading">
      <header className="flex items-center justify-between gap-2">
        <h1 id="wallet-heading">持仓市值{portfolio.unvaluedCount ? "（已估值部分）" : ""}</h1>
        <Link href="/holdings">收益与持仓 <ArrowUpRight size={15} aria-hidden /></Link>
      </header>
      <strong className="wallet-amount"><OverviewMoney value={portfolio.marketValue} /></strong>
      <p className="text-xs text-muted-foreground">{settledFunds ? `${settledFunds} 只基金` : "录入持仓后查看市值和收益"}
        {portfolio.navAsOf && ` · 最早净值日 ${portfolio.navAsOf}`}
        {portfolio.estimatedCount > 0 && ` · ${portfolio.estimatedCount} 笔估算`}
        {portfolio.unvaluedCount > 0 && ` · ${portfolio.unvaluedCount} 笔缺少净值或份额`}
      </p>
      <OverviewReturns portfolio={portfolio} contributions={contributions} settledFunds={settledFunds} />
    </section>
    <section aria-labelledby="tasks-title" className="workspace-panel today-board">
      <header><h2 id="tasks-title">今日待办</h2><time dateTime={today}>{today} · 北京时间</time></header>
      <PlanQuotaAlert warnings={warnings} /><QuotaNoticeDialog notice={notice} />
      {dca.planCount > 0 && <Link href="/dca?scope=today#dca-plans" className="flex items-center justify-between gap-2">
        <span>待记账 · {dca.todayPeriods} 期</span><strong className="inline-flex items-center gap-1"><OverviewMoney value={dca.todayPlanned} /><ArrowUpRight size={15} aria-hidden /></strong>
      </Link>}
      <OverviewAttention {...{ portfolio, pendingChannels }} />
      {empty && <OverviewStart />}
      <div className="today-actions"><HoldingsDataDialog kind="positions" /><Link href="/dca">管理定投</Link><Link href="/records">申购记录</Link></div>
    </section>
    <section className="workspace-panel market-brief" aria-label="行情速览">
      <Suspense fallback={<Link href="/market">查看纳指行情</Link>}><MarketSummary /></Suspense>
      <Suspense fallback={<Link href="/market/temperature">纳指温度计</Link>}><TemperatureLink /></Suspense>
    </section>
    <OverviewTrend compact history={history} />
    <section className="workspace-panel goal-panel"><HoldingClock {...holdingStart} today={today} />
      <OverviewGoal goal={goal} marketValue={portfolio.marketValue} unvaluedCount={portfolio.unvaluedCount} /></section>
    <details className="mobile-disclosure"><summary><ChartNoAxesCombined size={16} />定投进度与额度<ChevronDown size={16} /></summary>
      <div className="pb-3"><p className="mb-2 text-sm">今日已记账 <OverviewMoney value={dca.todayRecorded} /></p>
        <OverviewRhythm today={today} dca={dca} assessments={quotaAssessments} impacts={quotaImpacts} />
        <Link href="/quota" className="inline-flex min-h-10 items-center gap-2 text-sm text-primary"><Target size={16} />查看额度</Link></div>
    </details>
  </article>;
}
