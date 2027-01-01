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
    <dl className="op-mobile-stats">
      <div className="dark-metric">
        <dt>当日定投金额</dt>
        <dd><DcaAmount value={sumMoney([s.todayRecorded, s.todayPlanned])} /></dd>
        <small><time dateTime={today}>{today}</time></small>
      </div>
      <div><dt>执行中</dt><dd>{s.activeCount} 项</dd><small>{scope} · {s.fundCount} 只基金</small></div>
    </dl>
    <div className="flex flex-wrap justify-between gap-1 px-3 py-2 text-xs">
      <span>已记账 <DcaAmount value={s.todayRecorded} /></span>
      {scheduledMarketClosure(today)
        ? <span>美股休市，今日不执行定投</span>
        : <Link href={todayHref} className="inline-flex items-center">待记账 {s.todayPeriods} 期 · <DcaAmount value={s.todayPlanned} /><ChevronRight size={14} aria-hidden /></Link>}
    </div>
    <details className="asset-notes">
      <summary>本月预计 <DcaAmount value={s.monthProjected} /> · 明细<ChevronDown size={14} /></summary>
      <dl className="month-totals">
        <div><dt>本月已核实实扣</dt><dd><DcaAmount value={s.monthVerifiedDebit} /></dd></div>
        <div><dt>本月在途金额</dt><dd><DcaAmount value={s.monthPending} /></dd></div>
        <div><dt>本月已入账</dt><dd><DcaAmount value={s.monthSettled} /></dd></div>
      </dl>
      <p className="ledger-note">实扣与在途、已入账可能重叠，请勿相加。</p>
      <p>{scope} · {s.planCount} 项计划</p>
      <p>{s.fundCount} 只基金 · {s.platformCount} 个平台</p>
      <p>本月已记账 <DcaAmount value={s.monthRecorded} /> · 待记账 <DcaAmount value={s.monthPlanned} /></p>
      <p>按归属日净值自动入账，系统记账不代表平台实扣。</p>
    </details>
    <div className="plan-tools">{tools}</div>
  </section>;
}
