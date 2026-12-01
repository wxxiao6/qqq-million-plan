import { afterEach, expect, it, vi } from "vitest";
import { lastClosedDate, readCompositeBars } from "./nasdaq-composite";
import { closingQuote } from "@/lib/nasdaq-composite";
import snapshot from "../../../config/nasdaq-composite-history.json";

const row = { date: "11/27/2026", open: "23,958.46", high: "24,149.09", low: "23,690.60", close: "24,129.50" };
const previous = { date: "11/25/2026", open: "22,948.48", high: "23,627.45", low: "22,632.40", close: "23,585.80" };
const payload = (rows = [row, previous], symbol = "COMP") => ({ data: { symbol, totalRecords: rows.length, tradesTable: { rows } } });
const raw = snapshot.map((bar) => ({
  date: `${bar.date.slice(5, 7)}/${bar.date.slice(8)}/${bar.date.slice(0, 4)}`,
  open: String(bar.open), high: String(bar.high), low: String(bar.low), close: String(bar.close),
}));
const backupRows = snapshot.map((bar) => [bar.date, bar.open, bar.close, bar.high, bar.low].map(String));
const monday = ["2026-11-30", "24263.16", "24479.21", "24573.59", "24238.25"];
const tencent = (days: string[][], stamp = "2026-11-30 17:15:59") => ({
  code: 0, data: { "us.IXIC": { day: days, qt: { "us.IXIC": [...Array(30), stamp] } } },
});

function feeds(primary: unknown, backup?: unknown) {
  const fetch = vi.fn(async (url: string) => {
    if (url.includes("/historical?")) return Response.json(primary);
    if (backup && url.includes("gtimg.cn")) return Response.json(backup);
    return new Response(null, { status: 503 });
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.resetModules(); });

it("uses the Eastern close through daylight saving changes", () => {
  expect(lastClosedDate(new Date("2026-10-06T19:59:59Z"))).toBe("2026-10-05");
  expect(lastClosedDate(new Date("2026-10-06T20:00:00Z"))).toBe("2026-10-06");
  expect(lastClosedDate(new Date("2026-11-30T20:59:59Z"))).toBe("2026-11-27");
  expect(lastClosedDate(new Date("2026-11-30T21:00:00Z"))).toBe("2026-11-30");
});

it("uses the exchange calendar on a holiday and at a half-day close", () => {
  const data = { clndr_dt: "2026-11-27T00:00:00", prevTrdDTRaw: "2026-11-25T00:00:00", closeRaw: "2026-11-27T13:00:00", isBusinessDay: true };
  expect(lastClosedDate(new Date("2026-11-27T17:59:59Z"), { data })).toBe("2026-11-25");
  expect(lastClosedDate(new Date("2026-11-27T18:00:00Z"), { data })).toBe("2026-11-27");
  expect(lastClosedDate(new Date("2026-11-26T23:00:00Z"), { data: { ...data, clndr_dt: "2026-11-26T00:00:00", isBusinessDay: false } })).toBe("2026-11-25");
});

it("compares consecutive published closes and excludes later bars", () => {
  const bars = readCompositeBars(payload([{ ...row, date: "11/30/2026" }, row, previous]), "2026-09-01", "2026-11-27");
  expect(bars.map(({ date }) => date)).toEqual(["2026-11-25", "2026-11-27"]);
  expect(closingQuote(bars)).toMatchObject({ points: "+543.70", percent: "+2.31%" });
});

it("rejects partial, malformed or non-Composite data instead of drawing it", () => {
  for (const p of [payload([row], "NDX"), payload([row, row]), payload([{ ...row, close: "—" }, previous]),
    payload([{ ...row, high: "10.00" }, previous]), payload([{ ...row, date: "02/31/2026" }, previous]),
    payload([row]), { data: { ...payload().data, totalRecords: 8 } }]) {
    expect(() => readCompositeBars(p, "2026-01-01", "2026-12-01")).toThrow();
  }
});

it("preserves the last successful series and labels it historical on failure", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-01T02:00:00Z"));
  const fetch = feeds(payload([...raw, { ...row, date: "11/30/2026" }]));
  const { loadCompositeHistory } = await import("./nasdaq-composite");
  const first = await loadCompositeHistory();
  expect(first.historical).toBe(false);
  expect(first.bars.at(-1)?.date).toBe("2026-11-30");
  await loadCompositeHistory();
  expect(fetch).toHaveBeenCalledTimes(2); // Calendar and official history, no backup.
  vi.advanceTimersByTime(31 * 60_000);
  fetch.mockRejectedValue(new Error("upstream unavailable"));
  expect(await loadCompositeHistory()).toEqual({ ...first, historical: true });
});

it("rechecks at the close, takes a complete newer IXIC series, and excludes future candles", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-30T20:59:59Z"));
  const intraday = ["2026-12-01", ...monday.slice(1)];
  feeds(payload(raw), tencent([...backupRows, monday, intraday]));
  const { loadCompositeHistory } = await import("./nasdaq-composite");
  expect((await loadCompositeHistory()).bars.at(-1)?.date).toBe("2026-11-27");
  vi.advanceTimersByTime(1_000);
  const result = await loadCompositeHistory();
  expect(result).toMatchObject({ source: "tencent", historical: false });
  expect(closingQuote(result.bars)).toMatchObject({
    latest: { date: "2026-11-30", open: 24263.16, high: 24573.59, low: 24238.25, close: 24479.21 },
    points: "+349.71", percent: "+1.45%",
  });
});

it.each([
  ["both sources lag", tencent(backupRows)],
  ["partial newer bar", tencent([...backupRows, [monday[0], "—", ...monday.slice(2)]])],
  ["today’s quote timestamp is still intraday", tencent([...backupRows, monday], "2026-11-30 15:58:00")],
  ["different index", { code: 0, data: { "us.NDX": { day: [...backupRows, monday] } } }],
])("labels the available date unconfirmed when %s", async (_, backup) => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-01T02:00:00Z"));
  feeds(payload(raw), backup);
  const { loadCompositeHistory } = await import("./nasdaq-composite");
  const result = await loadCompositeHistory();
  expect(result.bars.at(-1)?.date).toBe("2026-11-27");
  expect(result).toMatchObject({ source: "nasdaq", historical: true });
});
