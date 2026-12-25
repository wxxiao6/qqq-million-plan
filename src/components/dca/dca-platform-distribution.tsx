"use client";

import Link from "@/components/site-navigation";
import { useAmountVisibility } from "@/components/amount-visibility";
import { DcaAmount } from "@/components/dca/dca-amount";
import type { summarizeDcaPlans } from "@/lib/dca-dashboard";
import { dcaFilterHref, type DcaFilters } from "@/lib/dca-navigation";
import { decimal, sumMoney } from "@/lib/decimal";
import { formatPercent } from "@/lib/format";
import { salesPlatform } from "@/lib/purchase-platform";

type Props = Pick<ReturnType<typeof summarizeDcaPlans>, "platforms" | "monthProjected"> & {
  filters: DcaFilters;
  platformNames: Record<string, string>;
};

const columns = "grid-cols-2 pc:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))]";

export function DcaPlatformDistribution({ platforms, monthProjected, filters, platformNames }: Props) {
  const showAmounts = useAmountVisibility();
  const rows = platforms.filter((item) => item.activeCount > 0 || item.monthProjected > 0)
    .map((item) => ({ ...item, platform: salesPlatform(item.channel, item.detail, platformNames) }))
    .sort((a, b) => (showAmounts ? b.monthProjected - a.monthProjected : 0) || a.platform.label.localeCompare(b.platform.label, "zh-CN"));
  if (!rows.length) return null;

  return <section aria-labelledby="dca-platform-distribution" className="section-band platform-distribution">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h2 id="dca-platform-distribution" className="text-lg font-semibold tracking-tight">定投平台分布</h2>
        <p className="mt-1 text-xs text-muted-foreground">全平台 · 投入包含已记账与待记账计划</p>
      </div>
      {filters.channel !== "all" ? <Link href={dcaFilterHref({ ...filters, channel: "all", detail: "all" }) + "#dca-plans"}
        className="text-xs text-primary underline underline-offset-4">查看全部平台计划</Link> : null}
    </div>
    <div aria-hidden="true" className={`mt-4 hidden gap-x-3 px-3 pb-2 text-xs text-muted-foreground pc:grid ${columns}`}>
      <span>购买平台</span>
      <span className="text-right">当日投入</span>
      <span className="text-right">本月预计投入</span><span className="text-right">占全平台比例</span><span className="text-right">进行中计划</span>
    </div>
    <ul className="mt-3 divide-y divide-border border-t border-border pc:mt-0">
      {rows.map(({ platform, monthProjected: amount, todayRecorded, todayPlanned, activeCount }) => {
        const selected = filters.channel === platform.channel && filters.detail === platform.detail;
        const share = showAmounts && monthProjected > 0 ? formatPercent(decimal(amount).div(monthProjected).times(100).toNumber()) : "—";
        const href = dcaFilterHref({ ...filters, channel: platform.channel, detail: platform.detail }) + "#dca-plans";

        return <li key={platform.key}>
          <Link href={href} aria-current={selected ? "true" : undefined}
            className={`grid items-baseline gap-x-3 gap-y-1 px-3 py-2.5 text-sm hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring ${columns} ${selected ? "bg-muted/70" : ""}`}>
            <span className="col-span-2 break-words font-medium pc:col-span-1">{platform.label}</span>
            <span className="break-all font-medium pc:text-right">
              <span className="block text-xs font-normal text-muted-foreground pc:sr-only">当日投入 </span>
              <DcaAmount value={sumMoney([todayRecorded, todayPlanned])} />
            </span>
            <span className="break-all text-right font-medium">
              <span className="block text-xs font-normal text-muted-foreground pc:sr-only">本月预计投入 </span>
              <DcaAmount value={amount} />
            </span>
            <span className="text-xs text-muted-foreground pc:text-right"><span className="pc:sr-only">占比 </span>{showAmounts && monthProjected > 0 && <span className="mr-3 inline-block h-1.5 w-16 overflow-hidden rounded-full bg-secondary align-middle" aria-hidden><span className="block h-full rounded-full bg-primary" style={{ width: `${Math.min(100,amount/monthProjected*100)}%` }} /></span>}<span className="tabular-nums">{share}</span></span>
            <span className="text-right text-xs text-muted-foreground"><span className="pc:sr-only">进行中 </span>{activeCount} 项</span>
          </Link>
        </li>;
      })}
    </ul>
  </section>;
}
