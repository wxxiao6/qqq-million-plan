import Link from "@/components/site-navigation";
import { ArrowRight, Radar, Wallet } from "lucide-react";

export function OverviewStart() {
  return <section aria-labelledby="overview-start" className="flex min-w-0 flex-col rounded-2xl border border-border bg-card px-5 py-5 shadow-sm pc:px-6">
    <h2 id="overview-start" className="text-base font-semibold">开始记录</h2>
    <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">把已有持仓或计划加入账本，这里会汇总各平台的进度。</p>
    <div className="mt-4 grid gap-2">
      <Link href="/holdings" className="group flex items-center gap-3 rounded-xl border border-border px-3 py-3 hover:border-primary/50 hover:bg-secondary/40">
        <Wallet className="size-5 shrink-0 text-copper" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">录入已有持仓</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">录入各平台的份额与成本，或导入持仓 CSV。</span>
        </span>
        <ArrowRight className="size-4 shrink-0 text-muted-foreground group-hover:text-copper" aria-hidden />
      </Link>
      <Link href="/quota" className="group flex items-center gap-3 rounded-xl border border-border px-3 py-3 hover:border-primary/50 hover:bg-secondary/40">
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
