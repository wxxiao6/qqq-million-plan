import { expect, it } from "vitest";
import { closingPerformance, maxDrawdown } from "./ndx-temperature";

it("从 31,000 跌至 22,000 再回到 26,000，回撤按最新收盘计算", () => {
  const prices = [
    { date: "2025-12-31", close: 25000 },
    { date: "2026-01-02", close: 31000 },
    { date: "2026-01-05", close: 22000 },
    { date: "2026-01-06", close: 26000 },
  ];
  const result = closingPerformance(prices);
  expect(result.yearToDate?.percent).toBeCloseTo(4);
  expect(result.yearHigh.percent).toBeCloseTo(-16.13, 2);
  expect(result.yearHigh.close - prices.at(-1)!.close).toBe(5000);
  expect(result.historicalHigh).toEqual(result.yearHigh);
  expect(maxDrawdown(prices.map(({ close }) => close))).toBeCloseTo(-29.03, 2);
});

it("按最新收盘的交易年切换，年初首日只与当年收盘比较，历史高点可以在更早年份", () => {
  const prices = [
    { date: "2021-12-31", close: 24000 },
    { date: "2022-12-30", close: 30000 },
    { date: "2023-01-03", close: 27000 },
  ];
  const result = closingPerformance(prices, 36000, "2020-10-05");
  expect(result.yearToDate?.date).toBe("2022-12-30");
  expect(result.yearToDate?.percent).toBeCloseTo(-10);
  expect(result.yearHigh).toEqual({ date: "2023-01-03", close: 27000, percent: 0 });
  expect(result.historicalHigh).toEqual({ date: "2020-10-05", close: 36000, percent: -25 });
  expect(closingPerformance(prices).historicalHigh.percent).toBeCloseTo(-10);
});

it("不拿本年首日或更早年份代替上年末，创下或追平高点时回撤归零", () => {
  const result = closingPerformance([
    { date: "2024-12-31", close: 100 },
    { date: "2026-01-02", close: 120 },
    { date: "2026-01-05", close: 90 },
    { date: "2026-01-06", close: 120 },
  ]);
  expect(result.yearToDate).toBeNull();
  expect(result.yearHigh).toEqual({ date: "2026-01-06", close: 120, percent: 0 });
  expect(result.historicalHigh).toEqual(result.yearHigh);
  expect(result.drawdowns).toEqual([0, 0, -25, 0]);
});
