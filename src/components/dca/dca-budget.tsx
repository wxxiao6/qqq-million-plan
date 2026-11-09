"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { DcaAmount } from "@/components/dca/dca-amount";
import { useAmountVisibility } from "@/components/amount-visibility";
import { FormError } from "@/components/form-error";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { decimal } from "@/lib/decimal";
import { notifySaved } from "@/lib/notify";
import { saveDcaBudget } from "@/server/dca/budget-action";

export function DcaBudget({ budget, projected }: { budget: number | null; projected: number }) {
  const router = useRouter();
  const showAmounts = useAmountVisibility();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const usage = budget ? decimal(projected).times(100).div(budget).toDecimalPlaces(1).toNumber() : null;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const result = await saveDcaBudget(amount);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setOpen(false);
      notifySaved(result.value == null ? "月度预算已清除" : "月度预算已保存");
      router.refresh();
    } catch {
      setError("暂时无法保存预算，填写的内容已保留，请重试。");
    } finally {
      setPending(false);
    }
  }

  return <section aria-label="全平台月度预算" className="rounded-2xl border border-border bg-card p-5">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h2 className="font-semibold">全平台月度预算</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {budget == null ? "尚未设置预算" : <>预算 <DcaAmount value={budget} /> · 预计使用 <DcaAmount value={projected} />
            {showAmounts && usage != null ? <span className={projected > budget ? "ml-2 font-medium text-loss" : "ml-2"}>
              {usage.toLocaleString("zh-CN")}%{projected > budget ? " · 超出预算" : ""}
            </span> : null}</>}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">按全部平台的本月记账与待记账计划计算。</p>
      </div>
      <Dialog open={open} onOpenChange={(next) => {
        if (pending) return;
        if (next) { setAmount(budget == null ? "" : String(budget)); setError(null); }
        setOpen(next);
      }}>
        <DialogTrigger asChild><Button variant="outline" size="sm">{budget == null ? "设置月度预算" : "调整月度预算"}</Button></DialogTrigger>
        <DialogContent className="sm:max-w-md" showCloseButton={!pending}>
          <form className="grid gap-4" onSubmit={save} aria-busy={pending}>
            <DialogHeader className="text-left"><DialogTitle>月度预算</DialogTitle>
              <DialogDescription>设置全部平台合计的月度投入目标，留空可取消预算。</DialogDescription>
            </DialogHeader>
            <div className="grid gap-2">
              <Label htmlFor="dca-monthly-budget">每月预算（元）</Label>
              <Input id="dca-monthly-budget" inputMode="decimal" placeholder="例如 5000.00" value={amount}
                maxLength={12} onChange={(event) => setAmount(event.target.value)} disabled={pending} />
            </div>
            <FormError error={error} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>取消</Button>
              <Button type="submit" disabled={pending}>{pending ? "保存中…" : "保存预算"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
    {showAmounts && usage != null ? <div aria-hidden className="mt-4 h-1.5 overflow-hidden rounded-full bg-muted">
      <div className={`h-full rounded-full ${projected > (budget ?? 0) ? "bg-loss" : "bg-primary"}`} style={{ width: `${Math.min(100, usage)}%` }} />
    </div> : null}
  </section>;
}
