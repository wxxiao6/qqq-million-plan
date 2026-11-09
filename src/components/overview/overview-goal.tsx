"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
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
    <DialogTrigger asChild><Button variant="outline" size="sm">{goal == null ? "设置市值目标" : "调整市值目标"}</Button></DialogTrigger>
    <DialogContent className="sm:max-w-md" showCloseButton={!pending}>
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
  const note = marketValue == null
    ? (unvaluedCount ? "当前持仓缺少可用净值或份额，暂无法计算进度。" : "有可估值持仓后显示进度。")
    : (unvaluedCount ? `进度按已估值部分计算，另有 ${unvaluedCount} 笔持仓缺少估值。` : "进度按持仓市值计算，待确认申购单列。");

  return <section aria-labelledby="overview-goal-title" className="mt-5 rounded-xl bg-secondary/50 px-4 py-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h3 id="overview-goal-title" className="flex items-center gap-1.5 text-sm font-semibold">
          <Target className="size-4 text-copper" aria-hidden />个人市值目标
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          {goal == null ? "尚未设置目标" : <>目标金额 <OverviewMoney value={goal} /></>}
        </p>
      </div>
      {showAmounts ? <GoalEditor goal={goal} /> : <p className="text-xs text-muted-foreground">显示金额后可编辑</p>}
    </div>
    {goal != null ? <>
      {progress ? <div className="mt-3 space-y-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
          <span className="text-muted-foreground">{progress.reached ? "已达成目标" : "目标进度"}</span>
          <span className="font-mono font-semibold">{progress.label}</span>
        </div>
        <div role="progressbar" aria-label="市值目标进度" aria-valuenow={progress.barValue} aria-valuetext={progress.label}
          className="h-1.5 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-copper" style={{ width: `${progress.barValue}%` }} />
        </div>
      </div> : null}
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{note}</p>
    </> : null}
  </section>;
}
