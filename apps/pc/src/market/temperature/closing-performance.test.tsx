import { load } from "cheerio";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { closingPerformance, type Price } from "@/lib/ndx-temperature";
import { ClosingPerformance } from "./closing-performance";

function render(prices: Pick<Price, "date" | "close">[]) {
  const data = {
    ...closingPerformance(prices),
    last: { ...prices.at(-1)!, heat: null },
    historyStart: prices[0].date,
  };
  return load(renderToStaticMarkup(<ClosingPerformance data={data} />));
}

it("把年末基准和两个不同的收盘高点列清楚，回撤始终算到同一天", () => {
  const $ = render([
    { date: "2025-02-03", close: 32500 },
    { date: "2025-12-31", close: 25000 },
    { date: "2026-01-02", close: 31000 },
    { date: "2026-01-05", close: 22000 },
    { date: "2026-01-06", close: 26000 },
  ]);
  const cells = $("section > div").map((_, el) => $(el).text()).get();
  expect(cells[0]).toContain("今年以来涨跌幅+4.00%上涨 1,000.00 点上年末收盘 25,000.00 · 2025-12-31");
  expect(cells[1]).toContain("距今年高点回撤-16.13%回落 5,000.00 点最高收盘 31,000.00 · 2026-01-02");
  expect(cells[2]).toContain("自 2025-02-03 起-20.00%回落 6,500.00 点最高收盘 32,500.00 · 2025-02-03");
});

it("缺少上年基准时单独留空，当前创新高不显示负零", () => {
  const $ = render([{ date: "2026-01-02", close: 31000 }]);
  expect($("strong").map((_, el) => $(el).text()).get()).toEqual(["—", "0.00%", "0.00%"]);
  expect($("section").text()).toContain("缺少上年末收盘数据");
  expect($("section").text()).not.toMatch(/NaN|undefined|回落 0/);
});
