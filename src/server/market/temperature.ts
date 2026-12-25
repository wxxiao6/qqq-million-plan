import snapshot from "../../../config/ndx-temperature.json";
import { beijingTodayISO, isISODate, isWeekdayISO, shiftISO } from "@/lib/format";
import { analyzeMarket, percentile, type Observation, type Price } from "@/lib/ndx-temperature";
import { lastClosedDate } from "./nasdaq-composite";

export const sources = {
  ndx: "https://historyofmarket.com/api/ndx/daily.json",
  vxn: "https://historyofmarket.com/api/ndx/vxn.json",
  pe: "https://historyofmarket.com/api/ndx/forward-pe.json",
  fear: "https://www.feargreedmeter.com/",
};

function parsePoints(rows: unknown, through: string, market = false): Observation[] {
  if (!Array.isArray(rows)) throw new Error("缺少序列");
  const result: Observation[] = [];
  for (const item of rows) {
    const { date, value } = item ?? {};
    if (
      typeof date !== "string" ||
      !isISODate(date) ||
      !Number.isFinite(value) ||
      value <= 0 ||
      (market && !isWeekdayISO(date)) ||
      (result.at(-1)?.date ?? "") >= date
    )
      throw new Error("观测值无效");
    if (date <= through && date >= "2010-01-01") result.push({ date, value });
  }
  if (!result.length) throw new Error("没有可用观测值");
  return result;
}

export function parseSeries(data: { ticker?: string; series?: unknown }, symbol: "^NDX" | "^VXN", through: string) {
  if (data.ticker !== symbol) throw new Error("指数不匹配");
  const rows = parsePoints(data.series, through, true);
  if (rows.length < 4000 || rows[0].date > "2010-01-08") throw new Error("历史序列不完整");
  for (let i = 1; i < rows.length; i++) {
    const ratio = rows[i].value / rows[i - 1].value;
    if (
      Date.parse(rows[i].date) - Date.parse(rows[i - 1].date) > 8 * 86400000 ||
      (symbol === "^NDX" && Math.abs(ratio - 1) > 0.3) ||
      (symbol === "^VXN" && rows[i].value > 200)
    )
      throw new Error("日线断档或异常");
  }
  return rows;
}

export function parseSentiment(html: string, through: string): Observation {
  const text = html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  const point = text && JSON.parse(text)?.props?.pageProps?.data?.fgi?.latest;
  if (
    !point ||
    !Number.isFinite(point.now) ||
    point.now < 0 ||
    point.now > 100 ||
    !isISODate(point.date) ||
    point.date > through
  )
    throw new Error("美股情绪数据无效");
  return { date: point.date, value: point.now };
}

export function parseValuation(
  data: { trailing?: unknown; forwardOwn?: unknown; current?: { trailingCoverage?: number }; label?: string },
  today: string
) {
  if (!data.label?.startsWith("Nasdaq 100 Trailing P/E")) throw new Error("估值标的不匹配");
  // Only the provider's own daily estimates are used, never the licensed terminal series.
  const trailing = parsePoints(data.trailing, today),
    forwardOwn = parsePoints(data.forwardOwn, today);
  const coverage = data.current?.trailingCoverage;
  if (trailing.length < 30 || typeof coverage !== "number" || coverage <= 0 || coverage > 100)
    throw new Error("估值样本异常");
  return { trailing, forwardOwn, coverage };
}

export async function readFeed(key: keyof typeof sources) {
  async function request(timeout: number) {
    const response = await fetch(sources[key], { cache: "no-store", signal: AbortSignal.timeout(timeout) });
    return { status: response.status, text: response.ok ? await response.text() : null };
  }
  // Retry a transient network failure once, never retry a rejected request or invalid data.
  const response = await request(2800).catch(() => request(3200));
  if (response.text == null) throw new Error(`HTTP ${response.status}`);
  return response.text;
}

const initial: Price[] = snapshot.prices.map(([date, close, vxn]) => ({
  date: String(date),
  close: Number(close),
  vxn: vxn == null ? null : Number(vxn),
}));
const stored = {
  ndx: initial.map(({ date, close }) => ({ date, value: close })),
  vxn: initial.flatMap(({ date, vxn }) => (vxn == null ? [] : [{ date, value: vxn }])),
  pe: { trailing: snapshot.trailing, forwardOwn: snapshot.forwardOwn, coverage: snapshot.coverage },
  fear: snapshot.sentiment,
};

export async function readTemperature(now = new Date(), feed = readFeed, previous = stored) {
  const through = lastClosedDate(now),
    today = beijingTodayISO(now);
  const failed: string[] = [];
  async function get<T>(key: keyof typeof sources, parse: (text: string) => T, fallback: T, date: (value: T) => string) {
    try {
      const value = parse(await feed(key));
      if (date(value) >= date(fallback)) return value;
    } catch {
      /* A single unavailable provider must not erase the other indicators. */
    }
    failed.push({ ndx: "指数", vxn: "VXN", pe: "估值", fear: "恐惧贪婪" }[key]);
    return fallback;
  }
  const [ndx, vxn, pe, fear] = await Promise.all([
    get(
      "ndx",
      (text) => parseSeries(JSON.parse(text), "^NDX", through),
      previous.ndx,
      (s) => s.at(-1)!.date
    ),
    get(
      "vxn",
      (text) => parseSeries(JSON.parse(text), "^VXN", through),
      previous.vxn,
      (s) => s.at(-1)!.date
    ),
    get(
      "pe",
      (text) => parseValuation(JSON.parse(text), today),
      previous.pe,
      (s) => s.trailing.at(-1)!.date
    ),
    get(
      "fear",
      (text) => parseSentiment(text, through),
      previous.fear,
      (s) => s.date
    ),
  ]);
  const volatility = new Map(vxn.map((row) => [row.date, row.value]));
  const prices = ndx
    .filter((row) => row.date <= through)
    .map(({ date, value }) => ({ date, close: value, vxn: volatility.get(date) ?? null }));
  const analysis = analyzeMarket(prices, snapshot.priorHigh, snapshot.priorHighDate);
  const sample = pe.trailing.filter((p) => p.date <= today);
  const trailing = sample.at(-1)!;
  const forward = pe.forwardOwn.filter((p) => p.date <= today).at(-1)!;
  const peRank = percentile(
    sample.slice(0, -1).map((item) => item.value),
    trailing.value
  );
  return {
    raw: { ndx, vxn, pe, fear },
    dashboard: {
      ...analysis,
      historyStart: snapshot.historyStart,
      failed,
      through,
      stale: analysis.last.date < through,
      fear: fear.date <= through ? fear : null,
      trailing,
      forward,
      peRank,
      peStart: sample[0].date,
      peCount: sample.length,
      coverage: pe.coverage,
      peSpark: sample.slice(-42).map((p) => p.value),
      checked: now.toISOString(),
      lagging: [trailing, forward, fear].some((p) => p.date < shiftISO(through, -4)),
    },
  };
}

export type Temperature = Awaited<ReturnType<typeof readTemperature>>["dashboard"];
let cache: Awaited<ReturnType<typeof readTemperature>> | undefined;
let pending: ReturnType<typeof readTemperature> | undefined;
let retryAt = 0;
export async function loadTemperature() {
  if (cache && Date.now() < retryAt) return cache.dashboard;
  pending ??= readTemperature(new Date(), readFeed, cache?.raw)
    .then((result) => {
      cache = result;
      retryAt = Date.now() + (result.dashboard.failed.length ? 60_000 : 15 * 60_000);
      return result;
    })
    .finally(() => {
      pending = undefined;
    });
  return (await pending).dashboard;
}
