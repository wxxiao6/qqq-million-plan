import type { Metadata } from "next";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import Link from "@/components/site-navigation";
import { MarketTabs } from "./market-tabs";
import { IndexCandles } from "./index-candles";
import { Dial } from "./temperature-panels";
import { closingQuote, compositeSources, formatIndex } from "@/lib/nasdaq-composite";
import { researchHome } from "@/lib/research-paths";
import { loadCompositeHistory } from "@/server/market/nasdaq-composite";
import { loadTemperature } from "@/server/market/temperature";
import "./temperature.css";

export const metadata: Metadata = {
  title: "纳斯达克综合指数行情 · 百万纳指计划",
  description: "查看纳斯达克综合指数近三个月的日 K 线、每日开高低收和收盘涨跌。",
};

export default async function MarketPage() {
  const [{ bars, historical, source }, temperature] = await Promise.all([
    loadCompositeHistory(), loadTemperature().catch(() => null),
  ]);
  const { latest, delta, points, percent } = closingQuote(bars);
  return <article className="market-desk">
    <MarketTabs />
    <div className="op-indices">
      <section className="op-quote" aria-label="指数走势">
        <header>
          <h2>纳斯达克综合指数</h2>
          <p>IXIC · 美东 <time dateTime={latest.date}>{latest.date}</time> 收盘{historical && " · 最新日线待核实"}</p>
        </header>
        <div className="op-close"><strong>{formatIndex(latest.close)}</strong>
          <span className={delta > 0 ? "text-gain" : delta < 0 ? "text-loss" : "text-muted-foreground"}>{points}　{percent}</span>
        </div>
        <IndexCandles bars={bars} />
        <dl aria-label="最新交易日行情">
          {([["开盘", latest.open], ["最高", latest.high], ["最低", latest.low], ["前收盘", bars[bars.length-2].close]] as const)
            .map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{formatIndex(value)}</dd></div>)}
        </dl>
        <footer>
          <a href={compositeSources[source].url} target="_blank" rel="noreferrer" className="inline-flex items-center">数据来源 {compositeSources[source].name}<ArrowUpRight size={14} /></a>
          <span>美东交易日 · 轻触或用左右方向键查看明细</span>
          <span><b className="text-gain">上涨</b>　<b className="text-loss">下跌</b></span>
        </footer>
      </section>
      <aside>
        {temperature ? <Dial data={temperature} preview /> :
          <Link className="block workspace-panel" href="/market/temperature">纳指温度计 · 暂无可核验数据 ↗</Link>}
        <Link className="op-pill op-dark" href={researchHome}>策略实验室<ArrowRight size={16} /></Link>
      </aside>
    </div>
  </article>;
}
