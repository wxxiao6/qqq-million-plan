import type { PersonalQuota } from "@/lib/personal-quota";
import { dcaAccountLabel } from "@/components/labels";
import { dcaFrequencyLabel } from "@/lib/dca";
import Link from "next/link";

export function PersonalQuotaEstimate({ value }: { value: PersonalQuota }) {
  const money = (amount: number) => new Intl.NumberFormat("zh-CN", { style: "currency", currency: value.currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
  const changeLabels = { reduced: "额度收紧", increased: "额度放宽", paused: "暂停申购", resumed: "恢复申购", status_changed: "申购状态变化", unchanged: "额度无变化", comparison_unavailable: "金额无法比较" };
  return <div className="space-y-1.5 whitespace-nowrap">
    {value.state === "ready" ? <p className={`font-mono text-sm font-semibold tabular-nums ${value.excess ? "text-limit" : "text-foreground"}`}
      title={value.shared ? "与其他份额或渠道共用额度" : undefined}>
      {money(value.remaining ?? 0)}
    </p> : <p className="text-sm text-muted-foreground">{value.state === "paused" ? "暂停申购" : "额度无法可靠估算（可能已过期或覆盖不全）"}</p>}
    {value.excess > 0 ? <p className="text-xs font-medium text-limit">今日预计超额 {money(value.excess)}</p> : null}
    {value.pressure !== "none" && (value.pausedScope === "pool" || value.affectedPlanCount > 0) ? <div className="rounded-md bg-muted/50 px-2 py-1.5 text-xs leading-relaxed" role="status">
      {value.pressure === "over_limit" ? <p className="font-medium text-limit">该额度池今日预计超出 {money(value.excess)}，关联 {value.affectedPlanCount} 条进行中计划，请核对</p> : null}
      {value.pressure === "paused" ? <p className="font-medium text-limit">{value.pausedScope === "pool" ? `该${value.pauseIsShared ? "共用" : ""}额度池暂停申购，涉及` : "该基金/渠道暂停申购，涉及"} {value.affectedPlanCount} 条进行中计划，请核对</p> : null}
      {value.pressure === "unknown" ? <p className="font-medium">额度状态或覆盖不完整，无法判断 {value.affectedPlanCount} 条计划的今日可投情况</p> : null}
      <p className="mt-0.5 text-muted-foreground">提示基于额度池与本工具记录/计划估算；不会自动暂停外部平台扣款。</p>
    </div> : null}
    <p className="text-xs leading-relaxed text-muted-foreground">
      已记录 {money(value.recorded)} · 本工具待执行 {money(value.scheduled)}
    </p>
    {value.details.length ? <details className="max-w-72 whitespace-normal pt-1 text-xs">
      <summary className="cursor-pointer font-medium text-copper outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">查看额度池明细（{value.details.length}）</summary>
      <div className="mt-2 space-y-2 rounded-lg border border-border bg-card p-3">
        <p className="text-muted-foreground">{value.shared ? "共用额度范围内各基金与账户的今日金额" : "该基金渠道内各账户的今日金额"}</p>
        {value.quotaChange ? <div className={`rounded-md px-2 py-1.5 ${["reduced", "paused"].includes(value.quotaChange.kind) ? "bg-limit/10 text-limit" : "bg-muted/50"}`}>
          <p className="font-medium">本基金/渠道额度变化：{changeLabels[value.quotaChange.kind]}</p>
          <p className="mt-0.5 text-muted-foreground">{value.quotaChange.previousLimit == null ? "此前未公布金额" : `此前 ${money(value.quotaChange.previousLimit)}`} → {value.quotaChange.currentLimit == null ? "当前无金额额度" : `当前 ${money(value.quotaChange.currentLimit)}`}
            {value.quotaChange.previousObservedAt ? ` · 上次记录 ${value.quotaChange.previousObservedAt.slice(0, 10)}` : ""}</p>
        </div> : null}
        {value.plans.length ? <div className="space-y-1 border-t border-border/70 pt-2">
          <p className="font-medium">该额度范围下的进行中计划（不限于今日执行）</p>
          {value.plans.map((plan) => {
            const query = new URLSearchParams({ symbol: plan.symbol, channel: plan.channel });
            if (plan.channel === "agency" && plan.account) query.set("account", plan.account);
            return <Link key={plan.id} href={`/dca?${query.toString()}`} className="flex items-start justify-between gap-3 rounded-md py-1 text-foreground no-underline hover:bg-muted/40">
              <span className="min-w-0"><span className="block truncate font-medium" title={plan.name ?? plan.symbol}>{plan.name ?? plan.symbol}</span>
                <span className="mt-0.5 block text-muted-foreground">{plan.symbol} · {plan.account ? dcaAccountLabel(plan.account) : "账户待核实"} · {dcaFrequencyLabel(plan.frequency, plan.weekday, plan.monthDay)} · 下次 {plan.nextDebitDate ?? "待计算"}</span></span>
              <span className="shrink-0 text-right"><span className="block">{money(plan.amount)}/期</span><span className="text-copper">查看计划 →</span></span>
            </Link>;
          })}
        </div> : <p className="border-t border-border/70 pt-2 text-muted-foreground">当前额度范围没有进行中的计划。</p>}
        {value.details.map((detail) => <div key={`${detail.symbol}:${detail.account}`} className="flex items-start justify-between gap-3 border-t border-border/70 pt-2">
          <div className="min-w-0"><p className="truncate font-medium" title={detail.name}>{detail.name}</p><p className="mt-0.5 text-muted-foreground">{detail.symbol} · {detail.account ? dcaAccountLabel(detail.account) : "账户待核实"}</p></div>
          <div className="shrink-0 text-right"><p>本工具待执行 {money(detail.scheduled)}</p><p className="mt-0.5 text-muted-foreground">已记录 {money(detail.recorded)}</p></div>
        </div>)}
      </div>
    </details> : null}
  </div>;
}
