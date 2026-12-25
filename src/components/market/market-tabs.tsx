import Link from "@/components/site-navigation";
import { ChartCandlestick, FlaskConical, Thermometer } from "lucide-react";
import { researchHome } from "@/lib/research-paths";

const views = [
  { key: "index", href: "/market", title: "指数行情", Icon: ChartCandlestick },
  { key: "temperature", href: "/market/temperature", title: "纳指温度计", Icon: Thermometer },
  { key: "research", href: researchHome, title: "策略实验室", Icon: FlaskConical },
] as const;

export function MarketTabs({ active = "index" }: { active?: (typeof views)[number]["key"] }) {
  return (
    <nav aria-label="行情视图" className="choice-strip market-tabs">
      {views.map(({ key, href, title, Icon }) => (
        <Link key={key} href={href} className="inline-flex items-center gap-1.5" aria-current={active === key ? "page" : undefined}>
          <Icon size={15} aria-hidden />{title}
        </Link>
      ))}
    </nav>
  );
}
