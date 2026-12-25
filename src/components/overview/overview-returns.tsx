"use client";

import Link from "@/components/site-navigation";
import { ArrowUpRight, ChartNoAxesColumn } from "lucide-react";
import { useAmountVisibility } from "@/components/amount-visibility";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { HOLDING_FUND_LABELS } from "@/lib/fund-category";
import type { InvestmentOverview } from "@/server/overview/model";
import { OverviewGainRate, OverviewMoney } from "./overview-values";

type IncomeProps = Pick<InvestmentOverview, "portfolio" | "contributions" | "settledFunds">;

export function OverviewReturns({ portfolio, contributions, settledFunds }: IncomeProps) {
  const visible = useAmountVisibility();
  const largest = Math.max(0, ...contributions.map(item => Math.abs(item.amount)));
  const date = portfolio.incomeDate;
  const excluded = settledFunds - portfolio.incomeFundCount;
  return <section aria-label="当前收益" className="mt-5 flex flex-wrap items-end gap-x-8 gap-y-3">
    <dl className="flex flex-wrap gap-x-9 gap-y-3 text-sm">
      <div><dt className="text-muted-foreground">单日收益{date && <time className="ml-1.5 text-xs" dateTime={date}>{date.slice(5).replace("-", "/")}</time>}</dt>
        <dd className="mt-1 text-xl font-semibold"><OverviewMoney value={portfolio.today} signed /></dd></div>
      <div><dt className="text-muted-foreground">持仓收益{portfolio.unvaluedCount ? "（已估值）" : ""}</dt>
        <dd className="mt-1 text-xl font-semibold"><OverviewMoney value={portfolio.holdingPnl} signed /></dd></div>
      <div><dt className="text-muted-foreground">持仓收益率</dt>
        <dd className="mt-1 text-xl font-semibold"><OverviewGainRate value={portfolio.gainRate} /></dd></div>
    </dl>
    {visible && contributions.length > 0 ? <Dialog>
      <DialogTrigger className="ml-auto inline-flex items-center gap-1.5 py-1 text-sm font-medium text-primary hover:underline">
        <ChartNoAxesColumn className="size-4" aria-hidden />单日收益明细<ArrowUpRight className="size-3.5" aria-hidden />
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] gap-5 overflow-y-auto pc:max-w-xl">
        <DialogHeader><DialogTitle>单日收益明细</DialogTitle>
          <DialogDescription>{date ?? "收益日未知"} · 已计入 {portfolio.incomeFundCount} 只基金。按类别展开可查看各基金贡献。</DialogDescription>
        </DialogHeader>
        <div className="divide-y divide-border">{contributions.map(({ category, amount, funds }) => <details key={category} className="group border-0 py-3" open={contributions.length === 1}>
          <summary className="list-none text-sm font-medium">
            <span className="flex items-center justify-between"><span>{HOLDING_FUND_LABELS[category]} <span className="ml-1 text-xs text-muted-foreground">{funds.length} 只 <span className="group-open:hidden">＋</span><span className="hidden group-open:inline">−</span></span></span>
              <OverviewMoney value={amount} signed /></span>
            <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
              <span className={`block h-full rounded-full ${amount < 0 ? "bg-loss" : "bg-gain"}`} style={{ width: `${largest ? Math.abs(amount) / largest * 100 : 0}%` }} />
            </span>
          </summary>
          {funds.map(fund => <Link key={fund.symbol} href={`/holdings?fund=${fund.symbol}`} className="mt-3 flex justify-between gap-3 text-sm hover:underline">
            <span>{fund.name} <span className="text-xs text-muted-foreground">{fund.symbol} ↗</span></span><OverviewMoney value={fund.amount} signed />
          </Link>)}
        </details>)}</div>
        <div className="flex justify-between border-t border-border pt-4 font-semibold"><span>单日合计</span><OverviewMoney value={portfolio.today} signed /></div>
        <p className="text-xs leading-relaxed text-muted-foreground">条长按各类损益绝对值对比。{excluded > 0 && `另有 ${excluded} 只持仓基金收益日不同或缺少可比较净值，未计入。`}新增投入不计作收益。</p>
      </DialogContent>
    </Dialog> : null}
    {excluded > 0 && <p className="w-full text-xs text-muted-foreground">{portfolio.incomeFundCount ? `当日收益覆盖 ${portfolio.incomeFundCount}/${settledFunds} 只持仓基金，其他基金日期不同或缺少可比较净值。` : "暂无可比较的单日收益。"}</p>}
  </section>;
}
