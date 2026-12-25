import Link from "@/components/site-navigation";
import { ChartCandlestick, Thermometer } from "lucide-react";

export function MarketTabs({ temperature = false }: { temperature?: boolean }) {
  return (
    <nav aria-label="行情视图" className="choice-strip">
      <Link href="/market" className="inline-flex items-center gap-1.5" aria-current={!temperature ? "page" : undefined}>
        <ChartCandlestick size={15} />
        指数行情
      </Link>
      <Link
        href="/market/temperature"
        className="inline-flex items-center gap-1.5"
        aria-current={temperature ? "page" : undefined}
      >
        <Thermometer size={15} />
        纳指温度计
      </Link>
    </nav>
  );
}
