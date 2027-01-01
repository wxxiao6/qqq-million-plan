import Link from "@/components/site-navigation";
import { researchHome } from "@/lib/research-paths";

const views = [
  ["index", "/market", "指数行情"],
  ["temperature", "/market/temperature", "纳指温度计"],
  ["research", researchHome, "策略实验室"],
] as const;

export function MarketTabs({ active = "index" }: { active?: (typeof views)[number][0] }) {
  return <div>
    <header className="op-title"><div><h1>行情</h1><p>指数行情与市场研究</p></div></header>
    <nav aria-label="行情视图" className="op-tabs">
      {views.map(([key, href, title]) => (
        <Link key={key} href={href} aria-current={active === key ? "page" : undefined}>{title}</Link>
      ))}
    </nav>
  </div>;
}
