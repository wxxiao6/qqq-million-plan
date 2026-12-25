import { load } from "cheerio";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { SiteContext } from "@/components/site-navigation";
import { groupNasdaqHoldings } from "@/lib/holdings-dashboard";
import { HoldingPnlAllocation } from "./holding-pnl-allocation";

const privacy = vi.hoisted(() => ({ visible: true }));
vi.mock("@/components/amount-visibility", () => ({ useAmountVisibility: () => privacy.visible }));

function render(site: "pc" | "mobile", amounts: (number | null)[], visible = true) {
  privacy.visible = visible;
  const groups = groupNasdaqHoldings(amounts.map((amount, id) => ({
    id, symbol: String(100000 + id), exposure: "nasdaq", status: "settled", account: "jd", shares: 10, cost: 100,
    note: null, recordedOn: null, expectedConfirmOn: null, dcaPlanId: null, cashDebited: 100, feeAmount: 0,
    tNav: null, confirmedOn: null, executionOn: null, cutoffPeriod: null, tDate: null, orderOrigin: null,
    closedOn: null, nav: 10, navAsOf: "2026-12-14", marketValue: amount == null ? null : 100 + amount,
    holdingPnl: amount, today: null,
  })), { "100000": "测试指数联接基金(QDII)A", "100001": "测试指数联接基金(QDII)C" });
  return load(renderToStaticMarkup(<SiteContext value={site}>
    <HoldingPnlAllocation groups={groups} filtered onChoose={vi.fn()} />
  </SiteContext>));
}

it.each(["pc", "mobile"] as const)("%s 盈亏分别归一，所有基金都保留可操作的明细", site => {
  const $ = render(site, [60, 30, 9, 1, -20, -5, 0, null]);
  expect($("body").text()).toContain("当前筛选");
  expect($("body").text()).toContain("1 笔缺少有效估值");
  expect($('svg[role="img"]')).toHaveLength(site === "pc" ? 2 : 0);
  if (site === "pc") expect($("circle title").first().text()).toBe("测试指数联接基金(QDII)A · 60.0%");
  expect($(".pnl-fund")).toHaveLength(site === "mobile" ? 6 : 0);
  expect($('button[aria-label*="100000"]').text()).toContain("60.0%");
  expect($('button[aria-label*="100004"]').text()).toContain("80.0%");
  expect($("details button")).toHaveLength(site === "pc" ? 1 : 2);
  expect($("button")).toHaveLength(6);
});

it.each(["pc", "mobile"] as const)("%s 隐私、零盈亏和无估值单独处理", site => {
  const hidden = render(site, [60, -20], false);
  expect(hidden.html()).not.toMatch(/¥|100000|100001|%|<circle/);
  expect(hidden("body").text()).toContain("投资金额已隐藏");
  expect(render(site, [0])("body").text()).toContain("持有盈亏均为 0");
  expect(render(site, [null])("body").text()).toContain("没有可计算盈亏的持仓");
});
