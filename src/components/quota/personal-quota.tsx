"use client";

import { useAmountVisibility } from "@/components/amount-visibility";
import type { PersonalQuota } from "@/lib/personal-quota";

export function PersonalQuotaEstimate({ value, display = "full" }: { value: PersonalQuota; display?: "full" | "remaining" | "usage" }) {
  if (!useAmountVisibility()) return <span aria-label="金额已隐藏">••••</span>;
  const money = (amount: number) => new Intl.NumberFormat("zh-CN", { style: "currency", currency: value.currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
  return <div className="space-y-1.5 whitespace-normal">
    {display !== "usage" && (value.state === "ready" ? <p className={`font-mono text-sm font-semibold tabular-nums ${value.excess ? "text-limit" : "text-foreground"}`}
      title={value.excess ? `今日计划超额 ${money(value.excess)}` : value.shared ? "与其他份额或渠道共用额度" : undefined}>
      {money(value.remaining ?? 0)}
    </p> : <p className="text-sm text-muted-foreground">{value.state === "paused" ? "暂停申购" : "暂无法计算"}</p>)}
    {display === "remaining" && value.excess > 0 && <p className="text-xs text-limit">今日计划超额 {money(value.excess)}</p>}
    {display === "remaining" && value.shared && <p className="text-xs text-muted-foreground">与其他份额或渠道共用额度</p>}
    {display !== "remaining" && <p className="text-xs leading-relaxed text-muted-foreground">
      已记录 {money(value.recorded)}<br />待执行 {money(value.scheduled)}
    </p>}
  </div>;
}
