"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { decimal, roundMoney } from "@/lib/decimal";
import { Target } from "lucide-react";
import { useAmountVisibility } from "@/components/amount-visibility";
import { FormError } from "@/components/form-error";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { notifySaved } from "@/lib/notify";
import { portfolioGoalProgress } from "@/lib/portfolio-goal";
import { savePortfolioGoal } from "@/server/overview/portfolio-goal-action";
import type { PortfolioSummary } from "@/server/overview/model";
import { OverviewMoney } from "./overview-values";

function GoalEditor({ goal }: { goal: number | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const result = await savePortfolioGoal(amount);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setOpen(false);
      notifySaved(result.value == null ? "市值目标已清除" : "市值目标已保存");
      router.refresh();
    } catch {
      setError("暂时无法保存目标，填写的内容已保留，请重试。");
    } finally {
      setPending(false);
    }
  }

  return <Dialog open={open} onOpenChange={(next) => {
    if (pending) return;
    if (next) {
      setAmount(goal == null ? "" : String(goal));
      setError(null);
    }
    setOpen(next);
  }}>
    <DialogTrigger asChild><Button variant="link" size="sm" className="h-auto p-0 text-xs">{goal == null ? "设置市值目标" : "调整市值目标"}</Button></DialogTrigger>
    <DialogContent className="pc:max-w-md" showCloseButton={!pending}>
      <form className="grid gap-4" onSubmit={save} aria-busy={pending}>
        <DialogHeader className="text-left">
          <DialogTitle>个人市值目标</DialogTitle>
          <DialogDescription>设定各平台合计的持仓市值目标。留空保存可清除目标。</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Label htmlFor="portfolio-goal-amount">目标金额（元）</Label>
          <Input id="portfolio-goal-amount" inputMode="decimal" autoComplete="off" placeholder="例如 1000000.00"
            value={amount} onChange={(event) => setAmount(event.target.value)} disabled={pending} />
        </div>
        <FormError error={error} />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>取消</Button>
          <Button type="submit" disabled={pending}>{pending ? "保存中…" : "保存目标"}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

export function OverviewGoal({ goal, marketValue, unvaluedCount }: Pick<PortfolioSummary, "marketValue" | "unvaluedCount"> & { goal: number | null }) {
  const showAmounts = useAmountVisibility();
  const progress = showAmounts && goal != null ? portfolioGoalProgress(marketValue, goal) : null;
  const gap = progress && !progress.reached && !unvaluedCount ? roundMoney(decimal(goal!).minus(marketValue!)) : null;
  return <section aria-labelledby="overview-goal-title" className="border-t border-border pt-5">
    <div className="flex items-center justify-between gap-3">
      <h3 id="overview-goal-title" className="inline-flex items-center gap-2 font-semibold">
        <Target className="size-[18px] text-primary" aria-hidden />市值目标
        {progress && <span className="ml-1 text-primary tabular-nums">{progress.label}</span>}
      </h3>
      {showAmounts ? <GoalEditor goal={goal} /> : <span className="text-xs text-muted-foreground">显示金额后可编辑</span>}
    </div>
    {progress && <div role="progressbar" aria-label="市值目标进度" aria-valuenow={progress.barValue} aria-valuetext={progress.label}
      className="my-3 h-2 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full bg-primary" style={{ width: `${progress.barValue}%` }} /></div>}
    <div className="mt-2 flex flex-wrap justify-between gap-2 text-sm text-muted-foreground">
      {goal == null ? <span>设置目标后，可按全部持仓市值查看进度。</span> : <>
        <span>目标 <OverviewMoney value={goal} /></span>
        {gap != null ? <span>还差 <OverviewMoney value={gap} /></span> : progress?.reached && <span>已达成目标</span>}
        {marketValue == null ? <span>暂无可估值持仓，无法计算进度。</span> : unvaluedCount > 0 && <span>仅按已估值部分计算，{unvaluedCount} 笔缺少估值。</span>}
      </>}
    </div>
  </section>;
}
