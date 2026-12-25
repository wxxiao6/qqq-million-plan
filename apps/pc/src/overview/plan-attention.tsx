import { ArrowUpRight, Bell, ChevronRight, ReceiptText } from "lucide-react";
import { OverviewMoney } from "@/components/overview/overview-values";
import Link from "@/components/site-navigation";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { PlanQuotaWarning } from "@/lib/plan-quota-warnings";
import { planLinks } from "@/lib/plan-review";

type AttentionData = {
  warnings: PlanQuotaWarning[];
  reviews?: readonly { outcome: "pending" | "debited" | "not_debited" }[];
};

function warningTitle(item: PlanQuotaWarning) {
  if (item.rule.state === "paused") return item.referenceOnly ? "今日暂停申购" : "暂停申购";
  if (item.referenceOnly) return item.plans.length > 1 ? "按今日共享限额预计超限" : "按今日限额预计超限";
  return item.plans.length > 1 ? "共用额度超限" : "计划超限";
}

function WarningDetails({ item }: { item: PlanQuotaWarning }) {
  const { rule, plans, referenceOnly, quotaDate } = item;
  const shared = plans.length > 1;
  const paused = rule.state === "paused";
  return (
    <article className="rounded-xl border border-border">
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <h3 className="text-sm font-semibold text-limit">{warningTitle(item)}</h3>
        <span className="text-xs text-muted-foreground">
          {referenceOnly ? "请于 " : "额度适用日 "}<time dateTime={quotaDate}>{quotaDate}</time>{referenceOnly && " 再核实"}
        </span>
      </header>
      <ul className="divide-y divide-border px-4">
        {plans.map((plan) => (
          <li key={plan.id} className="flex items-center justify-between gap-4 py-3">
            <div className="min-w-0">
              <p className="break-words font-semibold">{plan.name || plan.symbol}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {plan.symbol} · {plan.platform.label} · {plan.channelKind === "direct" ? "直销" : "代销"} · 计划日 {plan.date}
              </p>
            </div>
            {shared && <span className="ml-auto shrink-0"><OverviewMoney value={plan.amount} /></span>}
            <Link href={planLinks(plan).dca} className="inline-flex shrink-0 items-center gap-1 font-medium text-primary hover:underline"
              aria-label={`查看${plan.name || plan.symbol}在${plan.platform.label}的定投计划`}>
              查看计划<ArrowUpRight className="size-4" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      <dl className="mx-4 grid grid-cols-3 divide-x divide-border rounded-lg bg-muted px-4 py-3 text-xs text-muted-foreground">
        <div>
          <dt>{shared ? "同日计划合计" : "计划金额"}</dt>
          <dd className="mt-1 text-base font-semibold text-foreground"><OverviewMoney value={item.total} /></dd>
        </div>
        <div className="pl-5">
          <dt>{referenceOnly ? "今日限额" : shared ? "共享日限额" : "日限额"}</dt>
          <dd className="mt-1 text-base font-semibold text-foreground">{paused ? "暂停申购" : <OverviewMoney value={rule.limit} />}</dd>
        </div>
        <div className="pl-5">
          <dt>{paused ? "受影响金额" : referenceOnly ? "预计超出" : "超出金额"}</dt>
          <dd className="mt-1 text-base font-semibold text-limit"><OverviewMoney value={item.excess} /></dd>
        </div>
      </dl>
      <footer className="flex items-baseline justify-between gap-4 px-4 py-3 text-xs text-muted-foreground">
        <span>{rule.kind === "announced" ? "公告生效日" : "额度核验日"} {rule.effectiveOn}{rule.locator && ` · ${rule.locator}`}</span>
        <a href={rule.sourceUrl} target="_blank" rel="noreferrer" className="shrink-0 underline underline-offset-4 hover:text-primary">查看额度依据</a>
      </footer>
    </article>
  );
}

function PlanWarnings({ warnings }: { warnings: PlanQuotaWarning[] }) {
  const count = new Set(warnings.flatMap(({ plans }) => plans.map(({ id }) => id))).size;
  const first = warnings[0];
  const shared = first.plans.length > 1;
  return (
    <div role="alert" aria-label="定投额度提醒">
      <Dialog>
        <DialogTrigger className="block w-full rounded-xl border border-[#eddbb6] bg-limit-wash px-3.5 py-3 text-left text-sm text-limit hover:border-limit/60">
          <span className="flex items-center gap-2 font-semibold">
            <Bell aria-hidden className="size-4" />今日注意事项
            <span className="ml-auto text-xs font-medium">{count} 项定投需核对</span>
            <ChevronRight aria-hidden className="size-4" />
          </span>
          <span className="mt-1.5 block text-xs leading-relaxed">
            {first.plans[0].name || first.plans[0].symbol}{shared && "等共用额度"} · {first.referenceOnly && "按今日规则，"}
            {first.rule.state === "paused" ? "暂停申购" :
              <>{first.referenceOnly ? "预计超出" : "超出限额"} <OverviewMoney value={first.excess} /></>}
          </span>
        </DialogTrigger>
        <DialogContent className="flex max-h-[85dvh] flex-col gap-4 pc:max-w-[680px]">
          <DialogHeader className="shrink-0 pr-6">
            <DialogTitle>今日注意事项</DialogTitle>
            <DialogDescription>
              {count} 项定投需核对额度。计划调整生效或额度恢复后，符合限额的计划会自动移出。
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 space-y-3 overflow-y-auto overscroll-contain text-sm">
            {warnings.map((item) => (
              <WarningDetails key={`${item.key}:${item.rule.effectiveOn}`} item={item} />
            ))}
          </div>
          <p className="text-xs text-muted-foreground">请在购买平台核对实际扣款。本站不会自动修改定投计划。</p>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function PlanAttention({ overview }: { overview: AttentionData }) {
  // A resolved debit only closes that installment. It cannot resolve a recurring quota mismatch.
  const pending = overview.reviews?.filter((row) => row.outcome === "pending").length ?? 0;
  return (
    <>
      {overview.warnings.length > 0 && <PlanWarnings warnings={overview.warnings} />}
      {pending > 0 && (
        <Link href="/dca" className="flex items-center gap-2 text-sm hover:text-primary">
          <ReceiptText className="size-4 text-primary" aria-hidden />扣款待核对 · {pending} 笔
          <span className="ml-auto inline-flex items-center gap-1 text-xs text-primary">限额核对<ArrowUpRight className="size-4" aria-hidden /></span>
        </Link>
      )}
    </>
  );
}
