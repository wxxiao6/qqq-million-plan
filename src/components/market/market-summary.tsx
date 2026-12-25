import Link from "@/components/site-navigation";
import { ArrowUpRight } from "lucide-react";
import { closingQuote, formatIndex } from "@/lib/nasdaq-composite";
import { loadCompositeHistory } from "@/server/market/nasdaq-composite";

export async function MarketSummary() {
  const { bars, historical } = await loadCompositeHistory();
  const { latest, delta, percent } = closingQuote(bars);
  return <Link href="/market" className="inline-flex flex-wrap items-baseline gap-x-2 text-xs tabular-nums hover:underline underline-offset-4">
    <span className="font-medium text-foreground">纳斯达克综合指数</span>
    <span className="text-foreground">{formatIndex(latest.close)}</span>
    <span className={delta > 0 ? "text-gain" : delta < 0 ? "text-loss" : undefined}>{percent}</span>
    <span><time dateTime={latest.date}>{latest.date}</time> 美东收盘{historical && " · 最新日线待核实"}</span>
    <ArrowUpRight aria-hidden className="size-3 self-center" />
  </Link>;
}
