"use client";

import { useAmountVisibility } from "@/components/amount-visibility";
import type { PersonalQuota } from "@/lib/personal-quota";

function quotaMoney(currency: string, amount: number) {
  return new Intl.NumberFormat("zh-CN", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
}

export function PersonalQuotaLine({ label, value }: { label?: string; value?: PersonalQuota }) {
  const visible = useAmountVisibility();
  const remaining = value?.remaining;
  const ready = value?.state === "ready" && remaining != null && Number.isFinite(remaining);
  const exceeded = visible && ready && value.excess > 0;
  return <span className={`personal-quota-line flex min-h-6 items-center gap-1.5 ${exceeded ? "text-destructive" : "text-muted-foreground"}`}>
    {label && <span className="text-xs font-medium">{label}</span>}
    {value?.pendingReview ? "待核对" : !ready ? "—" : !visible ? <span aria-label="金额已隐藏">••••</span> :
      exceeded ? <span className="font-semibold">已超限</span> :
        <span className="font-mono font-semibold tabular-nums text-foreground">{quotaMoney(value.currency, remaining)}</span>}
  </span>;
}

export function PersonalQuotaUsage({ value }: { value: PersonalQuota }) {
  if (!useAmountVisibility()) return <span aria-label="金额已隐藏">••••</span>;
  const money = (amount: number) => quotaMoney(value.currency, amount);
  return <div className="space-y-1 text-xs leading-relaxed text-muted-foreground">
    {value.pendingReview > 0 && <p>待核对计划金额 {money(value.pendingReview)}，请在计划详情核对平台扣款。核实前暂不估算余量。</p>}
    <p>已记录 {money(value.recorded)}<br />待执行 {money(value.scheduled)}</p>
    <p>本站记录不证明平台实扣，实际余额以购买平台为准。</p>
    {value.excess > 0 && <p className="text-destructive">今日计划超额 {money(value.excess)}</p>}
    {value.shared && <p>与其他份额或渠道共用额度</p>}
  </div>;
}
