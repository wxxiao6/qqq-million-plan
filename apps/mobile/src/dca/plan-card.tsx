import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { DcaAmount } from "@/components/dca/dca-amount";
import { dcaStatusLabel } from "@/components/labels";
import { ReviewBadge } from "@/components/quota/plan-review";
import Link from "@/components/site-navigation";
import { dcaChannelWarningLabel, type DcaPlanView } from "@/lib/dca";
import type { DcaScheduleRevision } from "@/lib/dca-schedule";
import { planLinks, type ReviewRow } from "@/lib/plan-review";

export function MobilePlanCard({ plan, platform, today, nextDate, amount, frequency, adjustment, review, quotaState, totals, actions }: {
  plan: DcaPlanView; platform: string; today: string; nextDate?: string; amount: number; frequency: string;
  adjustment?: DcaScheduleRevision; review?: ReviewRow; quotaState?: ReviewRow["state"]; actions: ReactNode;
  totals?: { monthProjected: number; monthRecorded: number; monthPending: number };
}) {
  const links = review && planLinks(review.plan);
  return <article className="plan-item" data-quota-state={quotaState}>
    <header><h3>{plan.name ?? plan.symbol}</h3><strong><DcaAmount value={amount} /></strong></header>
    <p>{plan.symbol} · {platform} · {frequency}</p>
    <div data-label="下次安排" className="next-plan">
      <span>{plan.status === "active" ? `下次 ${nextDate ?? "待定"}` : dcaStatusLabel(plan.status)}</span>
      {links && review && <Link href={links.quota}><ReviewBadge row={review} /></Link>}
    </div>
    {adjustment && <p>{adjustment.effectiveOn} 起 <DcaAmount value={adjustment.amount} /></p>}
    {plan.status === "active" && plan.nextDebitDate && plan.nextDebitDate <= today && <p className="phone-warning">{plan.nextDebitDate < today ? `${plan.nextDebitDate.slice(5)} 起有待记账期次` : "待自动记账"}</p>}
    {plan.status === "active" && dcaChannelWarningLabel(plan.channelWarning) && <p className="phone-warning">{dcaChannelWarningLabel(plan.channelWarning)}</p>}
    <details><summary>本月投入与计划管理 <ChevronDown size={15} /></summary>
      <p>预计 <DcaAmount value={totals?.monthProjected} /> · 已投入 <DcaAmount value={totals?.monthRecorded} />
        {totals && totals.monthPending > 0 && <> · 含待确认 <DcaAmount value={totals.monthPending} /></>}</p>
      {links && <p className="flex gap-4 text-primary"><Link href={links.holdings}>持仓收益 ↗</Link><Link href={links.records}>申购记录 ↗</Link></p>}
      <div className="plan-actions">{actions}</div>
    </details>
  </article>;
}
