import Link from "next/link";
import { dcaFilterHref } from "@/lib/dca-navigation";
import { formatMoney } from "@/lib/format";
import type { DatedQuotaRule, QuotaAssessment, QuotaImpact } from "@/lib/quota-impact";
import { dcaAccountLabel } from "@/components/labels";
import { OverviewMoney } from "@/components/overview/overview-values";

export function QuotaRuleBasis({ rule }: { rule: DatedQuotaRule }) {
  const amount = rule.state === "paused" ? "暂停申购" : rule.limit == null ? "开放申购，上限未披露" :
    `日限额 ${rule.currency === "USD" ? formatMoney(rule.limit).replace("¥", "$") : formatMoney(rule.limit)}`;
  return <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-muted-foreground">
    <span>{rule.kind === "announced" ? "公告生效日" : "当日核验规则"} <time dateTime={rule.effectiveOn}>{rule.effectiveOn}</time></span>
    <span>{amount}</span>
    {rule.locator ? <span>{rule.locator}</span> : null}
    <a href={rule.sourceUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">查看规则依据</a>
  </div>;
}

function planFilter(plan: QuotaAssessment["plan"]) {
  return dcaFilterHref({ status: "active", query: plan.symbol, channel: plan.channelKind,
    detail: plan.channelKind === "agency" ? plan.account ?? "all" : "all" });
}

export function QuotaImpactDetails({ impact, links = false }: { impact: QuotaImpact; links?: boolean }) {
  const shared = impact.plans.length > 1;
  return <div className="space-y-2">
    <p className="text-sm font-medium text-loss">
      {shared ? "共用额度 · " : ""}<time dateTime={impact.quotaDate}>{impact.quotaDate}</time> 预计超出 <OverviewMoney value={impact.excess} />
    </p>
    <p className="text-xs text-muted-foreground">
      {impact.plans.length} 项计划 · 同日下一期合计 <OverviewMoney value={impact.total} />
    </p>
    <QuotaRuleBasis rule={impact.rule} />
    {links ? <ul className="space-y-1 text-xs">
      {impact.plans.map((plan) => <li key={plan.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <Link href={planFilter(plan) + "#dca-plans"} className="underline underline-offset-2 hover:text-copper">
          {plan.name ?? plan.symbol} · {plan.account ? dcaAccountLabel(plan.account) : "平台待核实"}
        </Link>
        <time dateTime={plan.date} className="text-muted-foreground">{plan.date}</time>
        <OverviewMoney value={plan.amount} />
      </li>)}
    </ul> : null}
  </div>;
}

export function QuotaInsufficient({ assessment }: { assessment: QuotaAssessment }) {
  return <p className="text-xs leading-relaxed text-muted-foreground">
    {assessment.plan.quotaDate} 额度信息不足，{assessment.rule ? "已核实开放申购，额度上限未披露。" : "缺少该期适用的已核实生效规则。"}
  </p>;
}
