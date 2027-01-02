import { FundMark } from "@/components/opaline/fund-mark";
import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { DcaAmount } from "@/components/dca/dca-amount";
import { dcaStatusLabel } from "@/components/labels";
import Link from "@/components/site-navigation";
import type { DcaPlanView } from "@/lib/dca";
import type { DcaScheduleRevision } from "@/lib/dca-schedule";
import { planLinks, type ReviewRow } from "@/lib/plan-review";

export function MobilePlanCard({ plan, platform, today, nextDate, amount, frequency, adjustment, review, quota, extraBadge, channelNote, totals, actions, pendingDetail }: {
  plan: DcaPlanView; platform: string; today: string; nextDate?: string; amount: number; frequency: string;
  adjustment?: DcaScheduleRevision; review?: ReviewRow; actions: ReactNode;
  pendingDetail?: ReactNode; quota: ReactNode; extraBadge: ReactNode; channelNote: string | null;
  totals?: { monthProjected: number; monthRecorded: number; monthPending: number; monthVerifiedDebit: number; monthSettled: number };
}) {
  const links = review && planLinks(review.plan);
  return <article className="plan-item" data-quota-state={review?.state}>
    <header><FundMark name={plan.name ?? plan.symbol} index={Number(plan.symbol)} /><h3>{plan.name ?? plan.symbol}</h3><strong className="text-right"><small>每期</small> <DcaAmount value={amount} />{quota}</strong></header>
    <p>{plan.symbol} · {platform} · {frequency}</p>
    <div data-label="下次安排" className="next-plan">
      <span>{plan.status === "active" ? `下次 ${nextDate ?? "待定"}` : dcaStatusLabel(plan.status)}</span>
      {pendingDetail}
      {extraBadge}
    </div>
    {adjustment && <p>{adjustment.effectiveOn} 起 <DcaAmount value={adjustment.amount} /></p>}
    {plan.status === "active" && plan.nextDebitDate && plan.nextDebitDate <= today && <p className="phone-warning">{plan.nextDebitDate < today ? `${plan.nextDebitDate.slice(5)} 起有待记账期次` : "待自动记账"}</p>}
    {channelNote && <p className="phone-warning">{channelNote}</p>}
    <div className="plan-actions justify-between">{actions}</div>
    <details><summary>本月投入 <ChevronDown size={15} /></summary>
      <dl className="month-totals">
        <div><dt>预计投入</dt><dd><DcaAmount value={totals?.monthProjected} /></dd></div>
        <div><dt>已核实实扣</dt><dd><DcaAmount value={totals?.monthVerifiedDebit} /></dd></div>
        <div><dt>在途金额</dt><dd><DcaAmount value={totals?.monthPending} /></dd></div>
        <div><dt>已入账</dt><dd><DcaAmount value={totals?.monthSettled} /></dd></div>
      </dl>
      <p>已记账 <DcaAmount value={totals?.monthRecorded} />，含在途和已入账。</p>
      {links && <p className="flex gap-4 text-primary"><Link href={links.holdings}>持仓收益 ↗</Link><Link href={links.records}>申购记录 ↗</Link></p>}
    </details>
  </article>;
}
