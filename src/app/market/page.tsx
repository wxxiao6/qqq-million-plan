import type { Metadata } from "next";
import { ArrowUpRight, CandlestickChart } from "lucide-react";
import { MarketTabs } from "@/components/market/market-tabs";
import { IndexCandles } from "@/components/market/index-candles";
import { PageHeader } from "@/components/region";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { closingQuote, compositeSources, formatIndex } from "@/lib/nasdaq-composite";
import { loadCompositeHistory } from "@/server/market/nasdaq-composite";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "纳斯达克综合指数行情 · 百万纳指计划",
  description: "查看纳斯达克综合指数近三个月的日 K 线、每日开高低收和收盘涨跌。",
};

export default async function MarketPage() {
  const { bars, historical, source } = await loadCompositeHistory();
  const { latest, delta, points, percent } = closingQuote(bars);
  return <article className="market-desk">
    <PageHeader title="纳斯达克综合指数"
      meta={<>NASDAQ Composite · IXIC <span className="mx-2" aria-hidden>·</span><time dateTime={latest.date}>{latest.date}</time> 美东收盘{historical && " · 最新日线待核实"}</>}
      aside={<div className="flex flex-wrap items-center gap-x-3 tabular-nums">
        <span className="text-3xl font-semibold tracking-tight">{formatIndex(latest.close)}<span className="ml-1 text-sm font-normal text-muted-foreground">点</span></span>
        <span className={delta > 0 ? "text-gain" : delta < 0 ? "text-loss" : "text-muted-foreground"}>{points} ({percent})</span>
        <MarketTabs />
      </div>} />
    <dl className="mb-5 grid grid-cols-4 gap-4" aria-label="最新交易日行情">
      {([["开盘", latest.open], ["最高", latest.high], ["最低", latest.low], ["前收盘", bars[bars.length-2].close]] as const).map(([label, value], i) => <div key={label} className={`workspace-panel ${i === 0 ? "dark-metric" : ""}`}>
        <dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1.5 text-2xl font-semibold">{formatIndex(value)}</dd>
      </div>)}
    </dl>
    <Card aria-labelledby="index-chart-title" role="region" className="gap-4 py-5">
      <CardHeader className="flex flex-wrap items-baseline justify-between gap-3">
        <CardTitle><h2 id="index-chart-title" className="flex items-center gap-2 text-lg tracking-tight">
          <CandlestickChart className="size-4 text-copper" aria-hidden />指数走势
        </h2></CardTitle>
        <p className="text-xs tabular-nums text-muted-foreground">按交易日展示 · 悬停或使用左右方向键查看明细</p>
      </CardHeader>
      <CardContent><IndexCandles bars={bars} /></CardContent>
      <CardFooter className="justify-between border-t border-border text-xs text-muted-foreground">
        <div className="flex items-center gap-4">
          <a href={compositeSources[source].url} target="_blank" rel="noreferrer"
            className="inline-flex items-center gap-1 font-medium text-copper underline-offset-4 hover:underline">数据来源 {compositeSources[source].name}<ArrowUpRight className="size-3.5" aria-hidden /></a>
          <span>交易日期按美东时间</span>
        </div>
        <div className="flex gap-4">
          <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-sm bg-gain" aria-hidden />上涨</span>
          <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-sm bg-loss" aria-hidden />下跌</span>
        </div>
      </CardFooter>
    </Card>
  </article>;
}
