import Link from "@/components/site-navigation";
import { ArrowUpRight, TriangleAlert } from "lucide-react";
import { OverviewMoney } from "@/components/overview/overview-values";
import { dcaFilterHref } from "@/lib/dca-navigation";
import type { PlanQuotaWarning } from "@/lib/plan-quota-warnings";
import { QuotaRuleBasis } from "./quota-impact-details";

export function PlanQuotaAlert({ warnings }: { warnings: PlanQuotaWarning[] }) {
  if (!warnings.length) return null;
  const count = new Set(warnings.flatMap(item => item.plans.map(plan => plan.id))).size;
  const first = warnings[0];
  const paused = first.rule.state === "paused";
  return <section role="alert" aria-label="定投额度提醒" className="rounded-lg border border-[#eddbb6] bg-[#fff8eb] px-4 py-3.5 text-sm text-[#714914]">
    <h3 className="flex items-center gap-2 font-semibold"><TriangleAlert className="size-4 shrink-0" aria-hidden />{count} 项定投需核对额度</h3>
    <p className="mt-1.5 leading-relaxed">{first.plans[0].name || first.plans[0].symbol}{first.plans.length > 1 ? "等计划共用额度" : ""} · {first.referenceOnly ? "按今日规则，" : `${first.quotaDate} `}
      {paused ? "暂停申购" : <>计划超出限额 <OverviewMoney value={first.excess} /></>}{first.referenceOnly && "，执行日需再核实"}。</p>
    <details className="mt-2 border-0">
      <summary className="w-fit font-medium underline underline-offset-4">核对计划与依据</summary>
      <div className="mt-3 max-h-80 space-y-3 overflow-y-auto text-foreground">
        {warnings.map(item => <div key={`${item.key}:${item.rule.effectiveOn}`} className="space-y-2 border-t border-[#eddbb6] pt-3">
          <p className="text-xs">{item.referenceOnly ? "仅与今日额度比较，执行日规则待核实" : `额度适用日 ${item.quotaDate}`} · {item.rule.state === "paused" ? "暂停申购" : <>{item.plans.length > 1 ? "合计" : "计划"}超出 <OverviewMoney value={item.excess} /></>}</p>
          {item.plans.map(plan => <Link key={plan.id} className="block text-sm hover:underline" href={`${dcaFilterHref({ status: "active", query: plan.symbol, channel: plan.channelKind, detail: plan.platform.detail })}#dca-plans`}>
            {plan.name}（{plan.symbol}）<ArrowUpRight className="inline size-3.5" aria-hidden />
            <span className="mt-1 block text-xs">{plan.date} · {plan.platform.label} · {plan.channelKind === "direct" ? "直销" : "代销"} · <OverviewMoney value={plan.amount} /></span>
          </Link>)}
          <QuotaRuleBasis rule={item.rule} />
        </div>)}
        <p className="text-xs leading-relaxed">请到购买平台核对实际扣款，再决定是否调整计划。本站不会自动修改计划。</p>
      </div>
    </details>
  </section>;
}
