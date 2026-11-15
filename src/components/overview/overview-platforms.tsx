import Link from "next/link";
import { ArrowRight, ArrowUpRight, Landmark } from "lucide-react";
import type { InvestmentOverview } from "@/server/overview/model";
import { OverviewMoney } from "./overview-values";

export function OverviewPlatforms({ platforms }: { platforms: InvestmentOverview["platforms"] }) {
  if (!platforms.length) return null;
  return <section aria-labelledby="overview-platforms" className="flex min-w-0 flex-col rounded-2xl border border-border bg-card p-5 shadow-sm lg:p-6">
    <header className="mb-3 flex items-center justify-between gap-3">
      <h2 id="overview-platforms" className="text-base font-semibold">我的平台</h2>
      <Link href="/holdings" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary">查看全部 <ArrowRight className="size-3.5" aria-hidden /></Link>
    </header>
    <div className="divide-y divide-border">
      {platforms.map(({ account, label, holdings, holdingsHref, planCount, activePlanCount, monthProjected, dcaHref, recordsHref }) =>
        <article key={account} aria-label={label} className="flex min-w-0 items-center gap-3 py-4 first:pt-2 last:pb-2">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary text-primary"><Landmark className="size-4" aria-hidden /></span>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-sm font-medium">{label}</h3>
            <p className="mt-1 truncate text-xs text-muted-foreground">
              {planCount ? `${activePlanCount} 项定投 · 本月计划` : holdings.settledCount ? `${holdings.settledCount} 笔持仓` : "还没有投资记录"}
              {holdings.pendingCount > 0 ? ` · ${holdings.pendingCount} 笔待确认` : ""}
            </p>
          </div>
          <div className="text-right">
            <p className="text-sm font-semibold tabular-nums"><OverviewMoney value={planCount ? monthProjected : holdings.marketValue} /></p>
            <p className="mt-1 text-[11px] text-muted-foreground">{planCount ? "本月计划" : holdings.unvaluedCount ? "已估值部分" : "当前市值"}</p>
          </div>
          <Link href={holdingsHref ?? dcaHref ?? recordsHref ?? "/holdings"} aria-label={`查看${label}`} className="rounded-md p-1 text-muted-foreground hover:text-primary">
            <ArrowUpRight className="size-4" aria-hidden />
          </Link>
        </article>)}
    </div>
    <p className="mt-3 rounded-lg bg-muted px-3 py-2.5 text-xs text-muted-foreground">一个平台，一份完整的投资视图。</p>
  </section>;
}
