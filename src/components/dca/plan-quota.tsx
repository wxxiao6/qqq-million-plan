import { DcaAmount } from "./dca-amount";
import { dcaChannelWarningLabel, type DcaPlanView } from "@/lib/dca";
import Link from "@/components/site-navigation";
import { hasValidQuotaPlatform } from "@/lib/quota-impact";
import { planLinks, type ReviewRow } from "@/lib/plan-review";
import { scheduledMarketClosure } from "@/lib/us-stock-session";

// Only the assessment's rule belongs to the next installment. The detail's
// basis can instead be today's reference or a warning for a later installment.
export function PlanQuota({ review, today }: { review: ReviewRow; today: string }) {
  const { plan, rule, basis, referenceOnly } = review;
  const current = rule ?? (referenceOnly ? basis : null);
  if (!current || current.currency !== "CNY" || !hasValidQuotaPlatform(plan) ||
    plan.quotaDate < today || scheduledMarketClosure(plan.quotaDate)) return null;
  const reference = !rule;
  if (current.kind === "daily"
    ? current.effectiveOn !== today || scheduledMarketClosure(today) || (!reference && plan.quotaDate !== today)
    : reference || current.effectiveOn < today || current.effectiveOn > plan.quotaDate) return null;

  const { state, limit } = current;
  const paused = state === "paused";
  if (!paused && (state !== "limited" || limit == null || !Number.isFinite(limit) || limit < 0 || limit === plan.amount)) return null;
  const over = !paused && limit != null && plan.amount > limit;
  const label = paused ? "暂停申购" : reference ? "限额" : over ? "超限 · 限额" : "低于限额";
  return <Link href={planLinks(plan).quota} title="查看渠道额度"
    className={`mt-1 block text-xs leading-relaxed hover:underline ${!reference && (paused || over) ? "font-semibold text-destructive" : "font-normal text-muted-foreground"}`}
    data-plan-quota={reference ? "reference" : paused ? "paused" : over ? "over" : "below"}>
    {reference ? "今日" : plan.date !== plan.quotaDate && <time dateTime={plan.quotaDate}>{plan.quotaDate.slice(5)} </time>}
    {label}{!paused && <> <DcaAmount value={limit} fractionDigits={Number.isInteger(limit) ? 0 : 2} /></>}
    {reference && <span className="block">下次待核实</span>}
  </Link>;
}

export function planChannelNote(plan: DcaPlanView, review?: ReviewRow) {
  // The catalog's raw channelWarning can be from an older observation.
  return plan.status === "active" && plan.channelWarning === "no_cell" && !review?.basis ? dcaChannelWarningLabel(plan.channelWarning) : null;
}
