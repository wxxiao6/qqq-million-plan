import { dcaFilterHref } from "@/lib/dca-navigation";
import Link from "@/components/site-navigation";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import { QuotaRuleBasis } from "@/components/quota/quota-impact-details";
import type { QuotaAssessment, QuotaImpact } from "@/lib/quota-impact";
import type { InvestmentOverview } from "@/server/overview/model";
import { MonthProgress } from "./month-progress";
import { OverviewMoney } from "./overview-values";

function PlanRow({ assessment: { plan, rule }, impact, today }: { assessment: QuotaAssessment; impact?: QuotaImpact; today: string }) {
  const shared = impact && impact.plans.length > 1;
  const status = rule?.state === "paused" ? "暂停申购" : impact ? (shared ? "共用额度预计超限" : "本期预计超限") :
    !rule ? (plan.quotaDate > today ? "待执行日核验" : "额度待核验") : rule.currency !== "CNY" ? "额度币种待核对" :
    rule.limit == null ? "开放 · 上限未披露" : "计划在限额内";
  return <details className="group border-0 border-t border-border">
    <summary className="cursor-pointer list-none rounded-sm py-3.5 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
      <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <time dateTime={plan.date}>{plan.date === today ? "今天 · " : ""}{plan.date}</time>
        <span className={impact || rule?.state === "paused" ? "font-medium text-limit" : undefined}>{status}</span>
      </span>
      <span className="mt-1.5 flex items-baseline justify-between gap-2 text-sm font-semibold">
        <span className="min-w-0 break-words">{plan.name || plan.symbol}</span><span className="shrink-0"><OverviewMoney value={plan.amount} /></span>
      </span>
      <span className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
        <span>{plan.platform.label} · {plan.channelKind === "direct" ? "直销" : "代销"}</span>
        <span className="inline-flex items-center">本期详情<ChevronDown aria-hidden className="size-3 group-open:rotate-180" /></span>
      </span>
    </summary>
    <div className="mb-3 space-y-2 rounded-lg bg-secondary/55 p-3 text-xs leading-relaxed text-muted-foreground">
      <p>基金 {plan.symbol} · 计划 #{plan.id} · 额度适用日 {plan.quotaDate}</p>
      {rule ? <QuotaRuleBasis rule={rule} /> : <p>尚无适用于该日期和渠道的已核验规则。</p>}
      {rule && rule.currency !== "CNY" ? <p>计划以人民币记账，未与 {rule.currency} 额度换算比较。</p> : null}
      {impact && rule?.state !== "paused" ? <p>{shared ? `${impact.plans.length} 项计划共用同日额度，合计` : "本期计划"}预计超出 <OverviewMoney value={impact.excess} />。</p> : null}
      <div className="flex gap-4 font-medium text-primary">
        <Link href={`${dcaFilterHref({ query: plan.symbol, channel: plan.channelKind, detail: plan.platform.detail })}#dca-plans`}>核对这项计划 ↗</Link>
        <Link href={`/quota?type=all&channel=${plan.channelKind}&q=${plan.symbol}#quota-results`}>查渠道额度 ↗</Link>
      </div>
      {shared ? <ul aria-label="共用额度的计划">{impact.plans.map(member => <li key={member.id}>#{member.id} {member.name || member.symbol} · {member.platform.label} · <OverviewMoney value={member.amount} /></li>)}</ul> : null}
    </div>
  </details>;
}

export function OverviewRhythm({ today, dca, assessments, impacts }: {
  today: string; dca: InvestmentOverview["dca"]; assessments: QuotaAssessment[]; impacts: QuotaImpact[];
}) {
  const byPlan = new Map(impacts.flatMap(impact => impact.plans.map(plan => [plan.id, impact] as const)));
  const urgent = ({ plan, rule }: QuotaAssessment) => byPlan.has(plan.id) || rule?.state === "paused";
  const sorted = [...assessments].sort((a, b) => Number(urgent(b)) - Number(urgent(a)) || a.plan.date.localeCompare(b.plan.date) || a.plan.id - b.plan.id);
  const row = (a: QuotaAssessment) => <PlanRow key={a.plan.id} assessment={a} impact={byPlan.get(a.plan.id)} today={today} />;
  const more = sorted.slice(3), moreUrgent = more.filter(urgent).length;
  return <section aria-labelledby="overview-rhythm" className="workspace-panel min-w-0">
    {dca.planCount > 0 && <p className="mb-3 flex justify-between text-sm">今日已投金额 <OverviewMoney value={dca.todayRecorded} /></p>}
    {dca.planCount > 0 && <MonthProgress dca={dca} today={today} />}
    <header className="mb-3 flex items-center justify-between gap-2 border-t border-border pt-5">
      <h2 id="overview-rhythm" className="font-semibold">近期定投</h2>
      <Link href="/dca" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">全部计划<ArrowUpRight aria-hidden className="size-3.5" /></Link>
    </header>
    {sorted.length ? sorted.slice(0, 3).map(row) : <p className="border-t border-border pt-3 text-sm text-muted-foreground">暂无待执行的定投安排。</p>}
    {more.length ? <details className="border-0 border-t border-border"><summary className="cursor-pointer py-3 text-xs font-medium">其余 {more.length} 项计划{moreUrgent > 0 ? `（含 ${moreUrgent} 项暂停或预计超限）` : ""}</summary>{more.map(row)}</details> : null}
  </section>;
}
