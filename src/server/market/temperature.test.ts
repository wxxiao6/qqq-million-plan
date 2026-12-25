import { expect, it, vi } from "vitest";
import { analyzeMarket, heatLabel, maxDrawdown, percentile } from "@/lib/ndx-temperature";
import snapshot from "../../../config/ndx-temperature.json";
import { parseSentiment, parseSeries, parseValuation, readFeed, readTemperature } from "./temperature";
const now = new Date("2026-12-15T02:00:00Z");
const date = "2026-12-14";
const ndx = snapshot.prices.map(([date, value]) => ({ date, value }));

it("只在网络异常时重试一次，来源拒绝请求则直接停止", async () => {
  const request = vi.fn().mockRejectedValueOnce(new Error("timeout")).mockResolvedValueOnce(new Response("ok"))
    .mockResolvedValueOnce(new Response(null, { status: 429 }));
  vi.stubGlobal("fetch", request);
  try {
    expect(await readFeed("ndx")).toBe("ok");
    await expect(readFeed("vxn")).rejects.toThrow("HTTP 429");
    expect(request).toHaveBeenCalledTimes(3);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("使用收盘数据、同日 VXN 和此前的历史样本，不回填未来观测", async () => {
  const result = await readTemperature(now, async () => {
    throw new Error("offline");
  });
  const { dashboard: d } = result;
  expect(d.failed).toHaveLength(4);
  expect(d.last).toEqual({ date, close: 25951.63, heat: 13 });
  expect(d.vxn).toBe(31.72);
  expect(d.rsi).toBeCloseTo(40.57, 2);
  expect(d.ma[2].level).toBeCloseTo(28202.93, 2);
  expect(d.historyStart).toBe("1985-10-01");
  expect(d.yearToDate).toMatchObject({ date: "2025-12-31", close: 25249.85 });
  expect(d.yearToDate?.percent).toBeCloseTo(2.78, 2);
  expect(d.yearHigh).toMatchObject({ date: "2026-10-06", close: 31224.47 });
  expect(d.historicalHigh).toEqual(d.yearHigh);
  expect(d.historicalHigh.percent).toBe(d.drawdown);
  expect(d.drawdown).toBeCloseTo(-16.89, 2);
  expect(d.maxLoss).toBeCloseTo(-19.84, 2);
  expect(d.peStart).toBe("2026-05-11");
  expect(d.history[0].date < "2016-12-14").toBe(true);
  const after = await readTemperature(new Date("2026-12-16T02:00:00Z"), async (key) => {
    if (key !== "ndx") throw new Error("offline");
    return JSON.stringify({
      ticker: "^NDX",
      series: [...ndx, { date: "2026-12-15", value: 26000 }, { date: "2026-12-16", value: 27000 }],
    });
  });
  expect(after.dashboard.last).toEqual({ date: "2026-12-15", close: 26000, heat: null });
  expect(after.dashboard.yearHigh.percent).toBeCloseTo((26000 / 31224.47 - 1) * 100);
  expect(after.dashboard.yearToDate?.percent).toBeCloseTo((26000 / 25249.85 - 1) * 100);
  expect(after.dashboard.history.at(-2)).toEqual(d.last);
});

it("排除错标、重复、盘中、量级错误及截断的行情", () => {
  const payload = { ticker: "^NDX", series: ndx };
  expect(parseSeries(payload, "^NDX", "2026-12-11").at(-1)?.value).toBe(26312.85);
  expect(() => parseSeries(payload, "^VXN", date)).toThrow();
  for (const series of [ndx.slice(100), [...ndx, ndx.at(-1)], [...ndx.slice(0, -1), { date, value: 10.21 }]])
    expect(() => parseSeries({ ...payload, series }, "^NDX", date)).toThrow();
});

it("区分预期估值序列和美股情绪，拒绝错用加密市场数值", () => {
  const pe = parseValuation(
    { ...snapshot, label: "Nasdaq 100 Trailing P/E", current: { trailingCoverage: 88 } },
    "2026-12-15"
  );
  expect(pe.forwardOwn.at(-1)?.value).toBe(17.21);
  const html = (v: unknown) =>
    `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { data: v } } })}</script>`;
  expect(parseSentiment(html({ fgi: { latest: { date, now: 0 } } }), date).value).toBe(0);
  expect(() => parseSentiment(html({ fgi_crypto: { latest: { date, now: 78 } } }), date)).toThrow();
});

it("平盘样本、先低后高和阈值边界", () => {
  expect(percentile([1, 2, 2, 3], 2)).toBe(50);
  expect(maxDrawdown([5, 10, 12, 9, 15])).toBe(-25);
  expect([0, 20, 40, 60, 80, 100, null].map(heatLabel)).toEqual(["极冷", "偏冷", "适中", "偏热", "极热", "极热", "待核实"]);
  const flat = analyzeMarket(
    ndx.slice(0, 1500).map((p) => ({ date: String(p.date), close: 100, vxn: 15 })),
    10
  );
  expect(flat.last.heat).toBe(50);
  expect(flat.rsi).toBe(50);
});
