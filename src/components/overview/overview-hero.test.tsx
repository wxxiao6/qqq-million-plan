import { load } from "cheerio";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { AssetCard } from "@/components/opaline/assets";
import { SiteContext } from "@/components/site-navigation";
import { summarizeNasdaqHoldings } from "@/lib/holdings-dashboard";
import { OverviewHero } from "./overview-hero";

const privacy = vi.hoisted(() => ({ visible: true }));
vi.mock("@/components/amount-visibility", () => ({ useAmountVisibility: () => privacy.visible }));
vi.mock("@/server/overview/holding-start-action", () => ({}));

it.each(["pc", "mobile"] as const)("%s 上卡保留可比较范围，下卡仅呈现单日收益，隐藏金额同时遮盖明细与图表", site => {
  const portfolio = {
    ...summarizeNasdaqHoldings([]), settledCount: 4, estimatedCount: 2, cost: 500, marketValue: 480, holdingPnl: 80,
    unvaluedCount: 1, today: 10, incomeDate: "2026-10-12", incomeFundCount: 1, navAsOf: "2026-10-08",
  };
  const render = (visible: boolean) => {
    privacy.visible = visible;
    return load(renderToStaticMarkup(<SiteContext value={site}>
      <AssetCard portfolio={portfolio} history={{ dates: [], series: [], currentAssets: { date: "2026-10-12", marketValue: 480, pendingCash: 33 } }} />
      <OverviewHero portfolio={portfolio} today="2026-10-12" settledFunds={3} holdingStart={{ ledger: "2026-10-02", custom: null }}
        contributions={[{ category: "nasdaq", amount: 10, funds: [{ symbol: "019547", name: "示例", amount: 10, isQdii: true, navDate: "2026-10-09" }] }]} />
    </SiteContext>));
  };
  const $ = render(true);
  const upper = $(".op-asset").text(), lower = $(".asset-hero").text();
  for (const label of ["¥500.00", "¥480.00", "+¥80.00", "持仓收益率", "只计已估值部分"]) {
    expect(upper).toContain(label);
    expect(lower).not.toContain(label);
  }
  expect($(".op-tag").text()).toContain("—");
  expect($(".op-barplot [title]").length).toBe(1);
  for (const label of ["+¥10.00", "单日收益明细", "收益展示日 2026-10-12", "计入净值日 2026-10-09", "单日覆盖 1/3",
    "最早净值日 2026-10-08", "含 2 笔估算", "1 笔缺少净值或份额", "持有纳指"]) expect(lower).toContain(label);
  expect($(".asset-hero a").attr("href")).toBe(site === "pc" ? "/holdings" : "/m/holdings");
  const hidden = render(false);
  expect(hidden("body").text()).not.toMatch(/¥|单日收益明细/);
  expect(hidden(".op-barplot")).toHaveLength(0);
});
