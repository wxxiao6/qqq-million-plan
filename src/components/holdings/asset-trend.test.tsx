import { load } from "cheerio";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { useAmountVisibility } from "@/components/amount-visibility";
import { buildHoldingReturnHistory } from "@/lib/holding-return-history";
import { HoldingAssetTrend } from "./asset-trend";

vi.mock("@/components/amount-visibility", () => ({ useAmountVisibility: vi.fn() }));

const date = "2026-12-15";
const history = buildHoldingReturnHistory([{
  account: "jd", symbol: "016452", exposure: "nasdaq", status: "settled", shares: 10, cost: 100,
  cashDebited: 100, tDate: null, coveredOn: null, estimated: 0,
}], [], [], date, true);

function render(visible: boolean, marketValue: number | null) {
  vi.mocked(useAmountVisibility).mockReturnValue(visible);
  return load(renderToStaticMarkup(<HoldingAssetTrend range="当前筛选" history={{
    ...history, currentAssets: { date, marketValue, pendingCash: 17.31 },
  }} />));
}

it("uses today's filtered ledger total even for an undated import and shows the historical limitation", () => {
  const $ = render(true, 122.12);
  expect($("strong").text()).toBe("¥139.43");
  expect($("dd").map((_, el) => $(el).text()).get()).toEqual(["¥122.12", "¥17.31"]);
  expect($("time").text()).toBe(date);
  expect($("section").text()).toContain("无法回溯历史资产");
  expect($("svg").length).toBe(1);
  expect(render(true, null)("section").text()).toContain("暂时无法计算总资产");
});

it("removes the chart, amounts and selected date while amounts are hidden", () => {
  const $ = render(false, 122.12);
  expect($("section").text()).toContain("投资金额已隐藏");
  expect($("section").text()).not.toContain("¥");
  expect($("time, dl, svg path[vector-effect]").length).toBe(0);
});
