import Link from "next/link";
import { ArrowRight, Radar, Wallet } from "lucide-react";

export function OverviewStart() {
  return <section aria-labelledby="overview-start" className="rounded-3xl border border-border bg-card px-6 py-6 lg:px-7">
    <h2 id="overview-start" className="text-xl font-semibold tracking-tight">开始你的跨平台投资账本</h2>
    <p className="mt-1.5 text-sm text-muted-foreground">可先汇总已经买入的基金，也可以从今天可投的基金开始。</p>
    <div className="mt-4 grid gap-3 lg:grid-cols-2">
      <Link href="/holdings" className="group flex items-center gap-3 rounded-2xl border border-border px-4 py-3 hover:border-copper/60">
        <Wallet className="size-5 shrink-0 text-copper" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">录入已有持仓</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">录入各平台的份额与成本，或导入持仓 CSV。</span>
        </span>
        <ArrowRight className="size-4 shrink-0 text-muted-foreground group-hover:text-copper" aria-hidden />
      </Link>
      <Link href="/quota" className="group flex items-center gap-3 rounded-2xl border border-border px-4 py-3 hover:border-copper/60">
        <Radar className="size-5 shrink-0 text-copper" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">从额度雷达开始</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">先看渠道与今日额度，再选择基金添加定投。</span>
        </span>
        <ArrowRight className="size-4 shrink-0 text-muted-foreground group-hover:text-copper" aria-hidden />
      </Link>
    </div>
  </section>;
}
