import Link from "next/link";
import { ArrowUpRight, Landmark } from "lucide-react";
import type { InvestmentOverview } from "@/server/overview/model";
import { OverviewMoney } from "./overview-values";

export function OverviewPlatforms({ platforms }: { platforms: InvestmentOverview["platforms"] }) {
  if (!platforms.length) return null;
  return <section aria-labelledby="overview-platforms" className="space-y-3">
    <div className="flex items-baseline justify-between gap-3">
      <h2 id="overview-platforms" className="text-xl font-semibold tracking-tight">我的平台</h2>
      <p className="text-sm text-muted-foreground">{platforms.length} 个购买平台</p>
    </div>
    <div className="grid gap-3 lg:grid-cols-3">
      {platforms.map(({ account, label, holdings, holdingsHref, planCount, activePlanCount, monthProjected, dcaHref, recordsHref }) =>
        <article key={account} aria-label={label} className="flex min-w-0 flex-col rounded-2xl border border-border bg-card p-5">
          <h3 className="flex items-center gap-2 font-semibold">
            <span className="rounded-lg bg-secondary p-2 text-copper"><Landmark className="size-4" aria-hidden /></span>{label}
          </h3>
          <dl className="mt-4 grid grid-cols-2 gap-3">
            <div>
              <dt className="text-xs text-muted-foreground">{holdings.unvaluedCount ? "市值 · 已估值部分" : "持仓市值"}</dt>
              <dd className="mt-1 text-sm font-medium">
                <OverviewMoney value={holdings.marketValue} />
                <span className="mt-1 block text-xs font-normal text-muted-foreground">
                  {holdings.settledCount ? `${holdings.settledCount} 笔持仓` : "暂无持仓"}
                  {holdings.pendingCount > 0 ? ` · ${holdings.pendingCount} 笔待确认` : null}
                </span>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">本月预计投入</dt>
              <dd className="mt-1 text-sm font-medium">
                <OverviewMoney value={planCount ? monthProjected : null} />
                <span className="mt-1 block text-xs font-normal text-muted-foreground">
                  {planCount ? `${activePlanCount} 项进行中 · ${planCount} 项计划` : "暂无定投计划"}
                </span>
              </dd>
            </div>
          </dl>
          <div className="mt-auto flex flex-wrap gap-4 pt-4">
            {holdingsHref ? <Link href={holdingsHref} aria-label={`查看${label}持仓`} className="inline-flex items-center gap-1 text-xs font-medium hover:text-copper">
              查看持仓 <ArrowUpRight className="size-3.5" aria-hidden />
            </Link> : null}
            {dcaHref ? <Link href={dcaHref} aria-label={`查看${label}定投`} className="inline-flex items-center gap-1 text-xs font-medium hover:text-copper">
              查看定投 <ArrowUpRight className="size-3.5" aria-hidden />
            </Link> : null}
            {recordsHref ? <Link href={recordsHref} aria-label={`查看${label}投资记录`} className="inline-flex items-center gap-1 text-xs font-medium hover:text-copper">
              投资记录 <ArrowUpRight className="size-3.5" aria-hidden />
            </Link> : null}
          </div>
        </article>)}
    </div>
  </section>;
}
