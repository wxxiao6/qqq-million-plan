import type { ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import Link from "@/components/site-navigation";
import { DcaAmount } from "@/components/dca/dca-amount";
import { sumMoney } from "@/lib/decimal";
import { scheduledMarketClosure } from "@/lib/us-stock-session";
import type { summarizeDcaPlans } from "@/lib/dca-dashboard";

export function MobileDcaSummary({ summary: s, today, scope, todayHref, tools }: {
  summary: ReturnType<typeof summarizeDcaPlans>; today: string; scope: string; todayHref: string; tools: ReactNode;
}) {
  return <section aria-label="定投总览" className="phone-panel plan-overview">
    <div className="dark-metric">
      <header><h2>当日定投金额</h2><time dateTime={today}>{today}</time></header>
      <strong><DcaAmount value={sumMoney([s.todayRecorded, s.todayPlanned])} /></strong>
      <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
        <span>已记账 <DcaAmount value={s.todayRecorded} /></span>
        {scheduledMarketClosure(today)
          ? <span>美股休市，今日不执行定投</span>
          : <Link href={todayHref} className="inline-flex min-h-9 items-center">待记账 {s.todayPeriods} 期 · <DcaAmount value={s.todayPlanned} /><ChevronRight size={14} aria-hidden /></Link>}
      </div>
    </div>
    <dl className="month-totals">
      <div><dt>本月预计</dt><dd><DcaAmount value={s.monthProjected} /></dd></div>
      <div><dt>本月已入账</dt><dd><DcaAmount value={s.monthSettled} /></dd></div>
      <div><dt>在途</dt><dd><DcaAmount value={s.monthPending} /></dd></div>
    </dl>
    <p className="mt-2 text-xs">本月已核实实扣 <DcaAmount value={s.monthVerifiedDebit} /></p>
    <details className="asset-notes"><summary>{scope} · {s.planCount} 项计划 <ChevronDown size={14} /></summary>
      <p>{s.fundCount} 只基金 · {s.platformCount} 个平台</p>
      <p>本月已记账 <DcaAmount value={s.monthRecorded} /> · 待记账 <DcaAmount value={s.monthPlanned} /></p>
      <p>按归属日净值自动入账，系统记账不代表平台实扣。</p>
    </details>
    <div className="plan-tools">{tools}</div>
  </section>;
}
