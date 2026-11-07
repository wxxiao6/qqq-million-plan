import type { PersonalQuota } from "@/lib/personal-quota";
import { dcaAccountLabel } from "@/components/labels";

export function PersonalQuotaEstimate({ value }: { value: PersonalQuota }) {
  const money = (amount: number) => new Intl.NumberFormat("zh-CN", { style: "currency", currency: value.currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
  return <div className="space-y-1.5 whitespace-nowrap">
    {value.state === "ready" ? <p className={`font-mono text-sm font-semibold tabular-nums ${value.excess ? "text-limit" : "text-foreground"}`}
      title={value.shared ? "与其他份额或渠道共用额度" : undefined}>
      {money(value.remaining ?? 0)}
    </p> : <p className="text-sm text-muted-foreground">{value.state === "paused" ? "暂停申购" : "暂无法计算"}</p>}
    {value.excess > 0 ? <p className="text-xs font-medium text-limit">今日预计超额 {money(value.excess)}</p> : null}
    <p className="text-xs leading-relaxed text-muted-foreground">
      已记录 {money(value.recorded)} · 本工具待执行 {money(value.scheduled)}
    </p>
    {value.details.length ? <details className="max-w-72 whitespace-normal pt-1 text-xs">
      <summary className="cursor-pointer font-medium text-copper outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">查看额度池明细（{value.details.length}）</summary>
      <div className="mt-2 space-y-2 rounded-lg border border-border bg-card p-3">
        <p className="text-muted-foreground">{value.shared ? "共用额度范围内各基金与账户的今日金额" : "该基金渠道内各账户的今日金额"}</p>
        {value.details.map((detail) => <div key={`${detail.symbol}:${detail.account}`} className="flex items-start justify-between gap-3 border-t border-border/70 pt-2">
          <div className="min-w-0"><p className="truncate font-medium" title={detail.name}>{detail.name}</p><p className="mt-0.5 text-muted-foreground">{detail.symbol} · {detail.account ? dcaAccountLabel(detail.account) : "账户待核实"}</p></div>
          <div className="shrink-0 text-right"><p>本工具待执行 {money(detail.scheduled)}</p><p className="mt-0.5 text-muted-foreground">已记录 {money(detail.recorded)}</p></div>
        </div>)}
      </div>
    </details> : null}
  </div>;
}
