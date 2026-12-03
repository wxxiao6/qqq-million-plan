import { load } from "cheerio";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { PositionDetail } from "@/server/ledger";
import { beijingTodayISO } from "@/lib/format";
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
