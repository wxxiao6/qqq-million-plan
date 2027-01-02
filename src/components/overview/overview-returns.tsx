"use client";

import Link from "@/components/site-navigation";
import { ArrowUpRight, ChartNoAxesColumn } from "lucide-react";
import { useAmountVisibility } from "@/components/amount-visibility";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { HOLDING_FUND_LABELS } from "@/lib/fund-category";
import type { InvestmentOverview } from "@/server/overview/model";
import { OverviewMoney } from "./overview-values";

type IncomeProps = Pick<InvestmentOverview, "portfolio" | "contributions" | "settledFunds">;

export function OverviewReturns({ portfolio, contributions, settledFunds }: IncomeProps) {
  const visible = useAmountVisibility();
  const largest = Math.max(0, ...contributions.map(item => Math.abs(item.amount)));
  const date = portfolio.incomeDate;
  const excluded = settledFunds - portfolio.incomeFundCount;
  const funds = contributions.flatMap(item => item.funds);
  const navDates = [...new Set(funds.map(fund => fund.navDate).filter(Boolean))].sort();
  return <div className="min-w-0">
    <div className="flex flex-wrap items-center gap-x-4">
      <p className="overview-amount font-semibold leading-tight"><OverviewMoney value={portfolio.today} signed /></p>
      {visible && contributions.length > 0 ? <Dialog>
        <DialogTrigger className="inline-flex min-h-11 items-center gap-1.5 py-1 text-sm font-medium text-primary hover:underline">
          <ChartNoAxesColumn className="size-4" aria-hidden />单日收益明细<ArrowUpRight className="size-3.5" aria-hidden />
        </DialogTrigger>
        <DialogContent className="max-h-[85vh] gap-5 overflow-y-auto pc:max-w-xl">
          <DialogHeader><DialogTitle>单日收益明细</DialogTitle>
            <DialogDescription>收益展示日 {date ?? "—"} · 已计入 {portfolio.incomeFundCount} 只基金。按类别展开可查看各基金贡献。</DialogDescription>
          </DialogHeader>
          <div className="divide-y divide-border">{contributions.map(({ category, amount, funds }) => <details key={category} className="group border-0 py-3" open={contributions.length === 1}>
            <summary className="list-none text-sm font-medium">
              <span className="flex items-center justify-between"><span>{HOLDING_FUND_LABELS[category]} <span className="ml-1 text-xs text-muted-foreground">{funds.length} 只 <span className="group-open:hidden">＋</span><span className="hidden group-open:inline">−</span></span></span>
                <OverviewMoney value={amount} signed /></span>
              <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                <span className={`block h-full rounded-full ${amount < 0 ? "bg-loss" : "bg-gain"}`} style={{ width: `${largest ? Math.abs(amount) / largest * 100 : 0}%` }} />
              </span>
            </summary>
            {funds.map(fund => <Link key={fund.symbol} href={`/holdings?fund=${fund.symbol}`} className="mt-3 flex min-h-11 flex-wrap items-center justify-between gap-2 text-sm hover:underline">
              <span>{fund.name} <span className="text-xs text-muted-foreground">{fund.symbol} ↗</span>
                <span className="block text-xs text-muted-foreground">{fund.isQdii ? "QDII · " : ""}净值日 {fund.navDate ?? "—"}</span></span><OverviewMoney value={fund.amount} signed />
            </Link>)}
          </details>)}</div>
          <div className="flex justify-between border-t border-border pt-4 font-semibold"><span>单日合计</span><OverviewMoney value={portfolio.today} signed /></div>
          <p className="text-xs leading-relaxed text-muted-foreground">条长按各类损益绝对值对比。{excluded > 0 && `另有 ${excluded} 只持仓基金收益日不同或缺少可比较净值，未计入。`}新增投入不计作收益。</p>
        </DialogContent>
      </Dialog> : null}
    </div>
    <div className="mt-1 space-y-1 text-xs leading-relaxed text-muted-foreground">
      {settledFunds > 0 && <p>单日覆盖 {portfolio.incomeFundCount}/{settledFunds} 只持仓基金
        {excluded > 0 && (portfolio.incomeFundCount ? "，其他基金展示日不同或缺少可比较净值。" : "，暂无可比较的单日收益。")}</p>}
      {navDates.length > 0 && <p>计入净值日 {navDates.join("、")}
        {funds.some(fund => fund.isQdii) && " · QDII 顺延至下一个工作日展示（仅跳过周末）"}
        {funds.some(fund => !fund.isQdii) && " · 非 QDII 按净值日展示"}</p>}
    </div>
  </div>;
}
