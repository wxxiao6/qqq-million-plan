import type { PortfolioSummary } from "@/server/overview/model";
import { OverviewGainRate, OverviewMoney } from "./overview-values";

export function OverviewReturns({ portfolio }: { portfolio: PortfolioSummary }) {
  return <section aria-label="当前收益">
    <dl className="grid grid-cols-3 gap-4 border-t border-border/80 pt-4">
      <div>
        <dt className="text-xs text-muted-foreground">{portfolio.unvaluedCount ? "持仓收益 · 已估值部分" : "持仓收益"}</dt>
        <dd className="mt-1.5 text-xl font-semibold"><OverviewMoney value={portfolio.holdingPnl} signed /></dd>
      </div>
      <div>
        <dt className="text-xs text-muted-foreground">持仓收益率</dt>
        <dd className="mt-1.5 text-xl font-semibold"><OverviewGainRate value={portfolio.gainRate} /></dd>
      </div>
      <div>
        <dt className="text-xs text-muted-foreground">{portfolio.incomeDate ? `${portfolio.incomeDate} 收益` : "最近一日收益"}</dt>
        <dd className="mt-1.5 text-xl font-semibold"><OverviewMoney value={portfolio.today} signed /></dd>
      </div>
    </dl>
    {portfolio.incomeFundCount < portfolio.datedIncomeFundCount ?
      <p className="mt-2 text-xs text-muted-foreground">单日收益仅汇总该收益日期的 {portfolio.incomeFundCount} 只基金。</p> : null}
  </section>;
}
