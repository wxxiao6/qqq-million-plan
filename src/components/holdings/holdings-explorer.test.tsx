import { load } from "cheerio";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { PositionDetail } from "@/server/ledger";
import { beijingTodayISO } from "@/lib/format";
import { SiteContext } from "@/components/site-navigation";
import { HoldingsExplorer } from "./holdings-explorer";

vi.mock("@/components/amount-visibility", () => ({ useAmountVisibility: () => true }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("./holding-analysis", () => ({ HoldingAnalysis: () => null }));

function holding(id: number, exposure: PositionDetail["exposure"], navAsOf: string, today: number): PositionDetail {
  return {
    id, symbol: String(id).padStart(6, "0"), exposure, navAsOf, today, status: "settled",
    account: "alipay", shares: 100, cost: 100, nav: 1.1, marketValue: 110, holdingPnl: 10,
    dcaPlanId: 1, note: null, recordedOn: null, expectedConfirmOn: null, cashDebited: 100,
    feeAmount: 0, tNav: null, confirmedOn: null, executionOn: null, cutoffPeriod: null,
    tDate: null, orderOrigin: null, closedOn: null,
  };
}

function overview(positions: PositionDetail[], today: string, initialFund = "") {
  const html = renderToStaticMarkup(<HoldingsExplorer positions={positions} today={today} initialFund={initialFund}
    history={{ dates: [], series: [] }} names={{}} managers={{}} qdiiFunds={{}} />);
  return load(html)('section[aria-label="持仓总览"]').text();
}

it("12 月 3 日按基金展示两组净值日期，收益仍按 12 月 2 日归集", () => {
  const qdii = Array.from({ length: 35 }, (_, i) => holding(i + 1, "nasdaq", "2026-12-01", i === 0 ? 41.38 : 85));
  const other = Array.from({ length: 3 }, (_, i) => holding(i + 36, "fund", "2026-12-02", -51.28));
  const duplicatePlatform: PositionDetail = { ...qdii[0], account: "jd", id: 39, today: 0 };
  const rows = [...qdii, ...other, duplicatePlatform];
  const today = beijingTodayISO(new Date("2026-12-02T16:00:00Z"));
  const text = overview(rows, today);
  for (const label of ["昨日收益（12月2日）", "+¥2,777.54", "已计入 38/38 只基金", "35 只按 12月1日净值", "3 只按 12月2日净值"]) {
    expect(text).toContain(label);
  }
  const filtered = overview(rows, today, other[0].symbol);
  expect(filtered).toContain("1 只按 12月2日净值");
  expect(filtered).toContain("已计入 1/1 只基金");
  expect(filtered).not.toContain("12月1日");
});

it("当天、周末延迟、跨年与暂无收益分别使用对应的标题", () => {
  const rows = [holding(1, "fund", "2026-12-04", 2)];
  expect(overview(rows, "2026-12-04")).toContain("今日收益（12月4日）");
  expect(overview(rows, "2026-12-07")).toContain("12月4日收益");
  expect(overview(rows, "2027-01-01")).toContain("2026年12月4日收益");
  const empty = overview([], "2026-12-03");
  expect(empty).toContain("暂无可估值的基金");
  expect(empty).toContain("暂无可计算的单日收益");
});

it("有净值但缺少份额的基金不计入市值日期分布", () => {
  const rows = [
    holding(1, "fund", "2026-12-02", 2),
    { ...holding(2, "fund", "2026-12-01", 0), shares: null, marketValue: null, holdingPnl: null, today: null },
  ];
  const text = overview(rows, "2026-12-03");
  expect(text).toContain("1 只按 12月2日净值");
  expect(text).not.toContain("12月1日");
  expect(text).toContain("已计入 1/2 只基金（部分）");
});

it("全部类别逐只展示 38 只基金，跨平台同一基金合并并在折叠时提示待确认", () => {
  const funds = Array.from({ length: 38 }, (_, index) => holding(index + 1, index < 35 ? "nasdaq" : "fund", "2026-12-02", 2));
  const pending: PositionDetail = { ...funds[0], account: "jd", id: 39, status: "pending", shares: null, marketValue: null, today: null, holdingPnl: null };
  const html = renderToStaticMarkup(<HoldingsExplorer positions={[...funds, pending]} today="2026-12-03"
    history={{ dates: [], series: [] }} names={{}} managers={{}} qdiiFunds={{}} />);
  const $ = load(html);
  const cards = $("#holdings-results > details");
  expect(cards.map((_, card) => $(card).attr("id")).get().sort()).toEqual(funds.map(row => `holding-${row.symbol}`));
  expect($("#holding-000001 > summary").text()).toContain("1 笔待确认申购");
});

it.each(["mobile", "pc"] as const)("keeps holdings and filters in the expected order for %s", site => {
  const html = renderToStaticMarkup(<SiteContext value={site}>
    <HoldingsExplorer positions={[holding(1, "nasdaq", "2026-12-02", 2)]} today="2026-12-03" initialFund="000001"
      history={{ dates: [], series: [] }} names={{}} managers={{}} qdiiFunds={{}} />
  </SiteContext>);
  const $ = load(html);
  expect($("#holding-categories")).toHaveLength(1);
  expect($("#holdings-results")).toHaveLength(1);
  expect(html.indexOf('id="holding-categories"')).toBeLessThan(html.indexOf('id="holdings-results"'));
  expect($("#holding-categories").parents("details")).toHaveLength(site === "mobile" ? 1 : 0);
  if (site === "mobile") {
    expect($("#holding-analysis .analysis-tabs")).toHaveLength(0);
    expect($("#holding-profit").parents("details")).toHaveLength(0);
    expect($("#holding-profit .pnl-fund")).toHaveLength(1);
    expect($("#holding-returns").is("details")).toBe(true);
  }
  expect($('.filter-panel [aria-label="持仓筛选"]').length).toBe(site === "mobile" ? 1 : 0);
  expect($('input[type="search"]').attr("value")).toBe("000001");
});
