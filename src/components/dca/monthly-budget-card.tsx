"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Money } from "@/components/money";
import { formatMoney } from "@/lib/format";
import type { DcaBudgetSummary } from "@/lib/dca-budget";
import { saveDcaMonthlyBudget } from "@/server/dca/actions";

export function MonthlyBudgetCard({ summary }: { summary: DcaBudgetSummary }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(summary.budget == null ? "" : String(summary.budget));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setError("");
    const amount = value.trim() === "" ? null : Number(value);
    if (amount !== null && (!Number.isFinite(amount) || amount < 1 || amount > 1_000_000_000)) {
      setError("请输入 1 至 1,000,000,000 元之间的月预算，或留空取消预算。"); setBusy(false); return;
    }
    try {
      const result = await saveDcaMonthlyBudget(amount);
      if (!result.ok) { setError(result.error); return; }
      setOpen(false); router.refresh();
    } catch {
      setError("预算暂时无法保存，请稍后重试。");
    } finally { setBusy(false); }
  };
  const usage = summary.usagePercent;
  return <section aria-label="月度定投预算" className="rounded-2xl border border-border bg-card px-5 py-5 shadow-[0_12px_36px_rgba(70,52,36,.04)] md:px-7">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div><p className="text-xs font-medium tracking-wide text-muted-foreground">{summary.month} · 全部账户定投预算</p>
        {summary.budget == null ? <><h2 className="mt-2 text-lg font-semibold">设置每月投入上限</h2><p className="mt-1 text-sm text-muted-foreground">预算由你设定；未设置时不计算使用率。</p></> : <><p className="mt-2 font-display text-3xl font-semibold"><Money value={summary.occupied} /></p><p className="mt-1 text-sm text-muted-foreground">预计占用 {usage?.toFixed(1)}% · 月预算 <Money value={summary.budget} /></p></>}
      </div>
      <Dialog open={open} onOpenChange={(next) => { if (!busy) { setOpen(next); if (next) { setValue(summary.budget == null ? "" : String(summary.budget)); setError(""); } } }}>
        <DialogTrigger asChild><Button variant="outline">{summary.budget == null ? "设置预算" : "调整预算"}</Button></DialogTrigger>
        <DialogContent className="sm:max-w-md"><DialogHeader className="text-left"><DialogTitle>{summary.budget == null ? "设置每月定投预算" : "调整每月定投预算"}</DialogTitle><DialogDescription>这是你为所有平台账户设定的月度计划上限，不会修改支付宝、京东、银行或基金公司的真实定投。留空并保存可取消预算。</DialogDescription></DialogHeader>
          <div className="grid gap-2"><Label htmlFor="dca-monthly-budget">每月预算（元）</Label><Input id="dca-monthly-budget" type="number" min="1" max="1000000000" step="0.01" inputMode="decimal" value={value} onChange={(event) => setValue(event.target.value)} placeholder="例如 10000" aria-describedby={error ? "dca-budget-error" : undefined} />{error ? <p id="dca-budget-error" role="alert" className="text-sm text-loss">{error}</p> : null}</div>
          <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>取消</Button><Button type="button" disabled={busy} onClick={save}>{busy ? "保存中…" : "保存预算"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
    <dl className="mt-5 grid gap-3 border-t border-border pt-4 sm:grid-cols-4">
      <BudgetMetric label="已确认扣款" value={summary.confirmed} detail="本月已确认份额，含手续费" />
      <BudgetMetric label="待确认扣款" value={summary.pending} detail="本月仍待核对" />
      <BudgetMetric label="未来计划" value={summary.planned} detail="今日及之后当前计划的估算金额" />
      <div><dt className="text-xs text-muted-foreground">预算剩余</dt><dd className={`mt-1 font-semibold ${summary.remaining != null && summary.remaining < 0 ? "text-loss" : ""}`}>{summary.remaining == null ? "设置预算后显示" : <Money value={summary.remaining} signed />}</dd><p className="mt-1 text-xs text-muted-foreground">{summary.overBy > 0 ? `预计超出 ${formatMoney(summary.overBy)}` : summary.remaining != null ? "按当前计划估算" : "预算未设置"}</p></div>
    </dl>
    {summary.budget != null ? <div className="mt-4 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="月预算预计占用" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.max(0, usage ?? 0))}><div className={`h-full rounded-full transition-[width] ${summary.overBy > 0 ? "bg-loss" : "bg-copper"}`} style={{ width: `${Math.min(100, Math.max(0, usage ?? 0))}%` }} /></div> : null}
    <p className="mt-3 text-xs leading-relaxed text-muted-foreground">预算按日历月统计；预计占用 = 已确认扣款 + 待确认扣款 + 今日及之后当前计划估算。计划估算不代表实际扣款，也不需要逐日手动确认；可在投资记录中批量核对平台流水。超过预算只提示，不限制计划。</p>
  </section>;
}

function BudgetMetric({ label, value, detail }: { label: string; value: number; detail: string }) {
  return <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 font-semibold"><Money value={value} /></dd><p className="mt-1 text-xs text-muted-foreground">{detail}</p></div>;
}
