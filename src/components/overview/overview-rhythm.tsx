import Link from "next/link";
import { ArrowRight, CalendarDays } from "lucide-react";
import { dcaFilterHref } from "@/lib/dca-navigation";
import type { InvestmentOverview } from "@/server/overview/model";
import { OverviewMoney } from "./overview-values";

export function OverviewRhythm({ dca }: { dca: InvestmentOverview["dca"] }) {
  return <section aria-labelledby="overview-rhythm" className="min-w-0 rounded-2xl border border-border bg-gradient-to-br from-card via-card to-secondary/70 p-6 shadow-sm lg:p-7">
    <div className="flex items-center gap-2.5">
      <span className="rounded-xl bg-secondary p-2.5"><CalendarDays className="size-5 text-copper" aria-hidden /></span>
      <h2 id="overview-rhythm" className="font-semibold">今天的投入安排</h2>
    </div>
    <p className="mt-3 text-xs text-muted-foreground">今日待记账</p>
    <p className="mt-1 text-3xl font-semibold tracking-tight">
      <OverviewMoney value={dca.planCount ? dca.todayPlanned : null} />
    </p>
    <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
      {dca.activeCount ? `${dca.todayPeriods} 期待记账 · ${dca.todayPlatformCount} 个平台` : "当前没有进行中的定投计划"}
      {dca.planCount > 0 ? <> · 今日已记账 <OverviewMoney value={dca.todayRecorded} /></> : null}
    </p>
    {dca.planCount > 0 ? <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-3">
      <div>
        <dt className="text-xs text-muted-foreground">未来七天安排</dt>
        <dd className="mt-1 text-sm font-medium">
          <OverviewMoney value={dca.weekPlanned} />
          <span className="mt-1 block text-xs font-normal text-muted-foreground">自明日起 · {dca.weekPeriods} 期</span>
        </dd>
      </div>
      <div>
        <dt className="text-xs text-muted-foreground">本月预计投入</dt>
        <dd className="mt-1 text-sm font-medium">
          <OverviewMoney value={dca.monthProjected} />
          <span className="mt-1 block text-xs font-normal text-muted-foreground">已记账与待记账安排</span>
        </dd>
      </div>
    </dl> : null}
    <Link href={dca.todayPeriods ? dcaFilterHref({ scope: "today" }) + "#dca-plans" : "/dca"}
      className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium hover:text-copper">
      {dca.todayPeriods ? "查看今日计划" : "前往我的定投"} <ArrowRight className="size-4" aria-hidden />
    </Link>
  </section>;
}
