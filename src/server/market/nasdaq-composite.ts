import snapshot from "../../../config/nasdaq-composite-history.json";
import { isISODate, isWeekdayISO, shiftISO } from "@/lib/format";
import type { CompositeHistory, IndexBar } from "@/lib/nasdaq-composite";

const easternClock = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

type CalendarPayload = { data?: { clndr_dt?: string; isBusinessDay?: boolean; closeRaw?: string; prevTrdDTRaw?: string } };

function easternTime(now: Date) {
  const parts = Object.fromEntries(easternClock.formatToParts(now).map(({ type, value }) => [type, value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

function sessionClose(date: string, calendar?: CalendarPayload) {
  const raw = calendar?.data?.closeRaw;
  return typeof raw === "string" && raw.startsWith(`${date}T`) && /^([01]\d|2[0-3]):[0-5]\d:\d{2}$/.test(raw.slice(11))
    ? raw.slice(11, 16) : "16:00";
}

export function lastClosedDate(now: Date, calendar?: CalendarPayload) {
  const { date, time } = easternTime(now);
  const session = calendar?.data;
  if (typeof session?.clndr_dt === "string" && session.clndr_dt.slice(0, 10) === date) {
    const previous = typeof session.prevTrdDTRaw === "string" && session.prevTrdDTRaw.slice(0, 10);
    if (previous && isISODate(previous) && previous < date) {
      if (session.isBusinessDay === false) return previous;
      if (session.isBusinessDay === true) {
        return time >= sessionClose(date, calendar) ? date : previous;
      }
    }
  }
  // Without a current exchange calendar, wait for the regular close.
  let day = time >= "16:00" ? date : shiftISO(date, -1);
  while (!isWeekdayISO(day)) day = shiftISO(day, -1);
  return day;
}

function closedSessionCutoff(now: Date, calendar?: CalendarPayload) {
  const { date, time } = easternTime(now);
  const current = calendar?.data?.clndr_dt?.slice(0, 10) === date ? calendar : undefined;
  // A previous-session field can lag behind a published Friday close.
  // Use the clock and today's hours to bound candles, rather than truncating
  // both providers to that older field.
  let day = current?.data?.isBusinessDay !== false && time >= sessionClose(date, current)
    ? date : shiftISO(date, -1);
  while (!isWeekdayISO(day)) day = shiftISO(day, -1);
  return day;
}

function indexValue(value: unknown) {
  if (typeof value !== "string" || !/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(value)) return NaN;
  return Number(value.replaceAll(",", ""));
}

type NasdaqPayload = { data?: { symbol?: string; totalRecords?: number; tradesTable?: { rows?: Record<string, unknown>[] } } };

type RawBar = { date: string; open: unknown; high: unknown; low: unknown; close: unknown };

function validateBars(rows: RawBar[], from: string, through: string): IndexBar[] {
  const bars: IndexBar[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const { date } = row;
    if (!isISODate(date)) throw new Error("指数交易日无效");
    if (date < from || date > through) continue;
    const [open, high, low, close] = [row.open, row.high, row.low, row.close].map(indexValue);
    if (seen.has(date) || ![open, high, low, close].every((v) => Number.isFinite(v) && v > 0)
      || low > Math.min(open, close) || high < Math.max(open, close)) throw new Error("指数日线无效");
    seen.add(date);
    bars.push({ date, open, high, low, close });
  }
  if (bars.length < 2) throw new Error("缺少可比较的日线");
  return bars.sort((a, b) => a.date.localeCompare(b.date));
}

export function readCompositeBars(payload: NasdaqPayload, from: string, through: string) {
  const data = payload?.data;
  const rows = data?.tradesTable?.rows;
  if (data?.symbol !== "COMP" || !Array.isArray(rows) || rows.length !== data.totalRecords)
    throw new Error("指数日线数据不完整");
  return validateBars(rows.map(({ date, open, high, low, close }) => ({
    date: String(date).replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, "$3-$1-$2"), open, high, low, close,
  })), from, through);
}

type TencentPayload = { code?: number; data?: { "us.IXIC"?: { day?: unknown[][]; qt?: { "us.IXIC"?: unknown[] } } } };

function readTencentBars(payload: TencentPayload, from: string, through: string, closeTime?: string) {
  const index = payload?.data?.["us.IXIC"];
  const days = index?.day;
  if (payload?.code !== 0 || !Array.isArray(days)) throw new Error("缺少纳斯达克综合指数日线");
  // The last day can still be provisional while the provider's delayed quote is catching up.
  const stamp = index?.qt?.["us.IXIC"]?.[30];
  const confirmed = !closeTime || (typeof stamp === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(stamp)
    && stamp.slice(0, 10) === through && stamp.slice(11, 16) >= closeTime);
  const cutoff = confirmed ? through : shiftISO(through, -1);
  return validateBars(days.map(([date, open, close, high, low]) => ({ date: String(date), open, high, low, close })), from, cutoff);
}

async function fetchData<T>(url: string, source: string): Promise<T | undefined> {
  const cacheBuster = `_qmp=${Date.now()}`;
  const requestUrl = `${url}${url.includes("?") ? "&" : "?"}${cacheBuster}`;
  const headers: Record<string, string> = {
    Accept: "application/json, text/plain, */*",
    "Accept-Language": "en-US,en;q=0.9",
    "User-Agent": "qqq-million-plan/1.0",
  };
  if (source === "nasdaq") {
    headers.Origin = "https://www.nasdaq.com";
    headers.Referer = "https://www.nasdaq.com/";
  }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(requestUrl, {
        headers, signal: AbortSignal.timeout(5000), cache: "no-store",
      });
      if (response.ok) {
        const text = await response.text();
        const body = text.match(/^[A-Za-z0-9_]+=(\{[\s\S]*\});?$/)?.[1] ?? text;
        return JSON.parse(body) as T;
      }
      console.warn(`[market] ${source} returned HTTP ${response.status}`);
    } catch (error) {
      console.warn(`[market] ${source} request failed`, error instanceof Error ? error.message : String(error));
      if (attempt === 0) continue;
    }
    break;
  }
}

function usableHistory(read: () => IndexBar[], from: string) {
  try {
    const bars = read();
    if (bars.length >= 45 && bars[0].date <= shiftISO(from, 7)) return bars;
  } catch { /* A malformed or incomplete series cannot replace a verified one. */ }
}

// Shared public prices only. Keep the last valid series when an upstream request fails.
let cached: CompositeHistory = { bars: snapshot, source: "nasdaq", historical: true };
let retryAt = 0;

export async function loadCompositeHistory(): Promise<CompositeHistory> {
  const now = new Date();
  if (now.getTime() < retryAt) return cached;
  const { date } = easternTime(now);
  const from = shiftISO(date, -91);
  const query = new URLSearchParams({ assetclass: "index", fromdate: from, todate: date, limit: "100" });
  const tencentUrl = `https://proxy.finance.qq.com/ifzqgtimg/appstock/app/newfqkline/get?_var=kline_day&param=us.IXIC,day,${from},${date},100,qfq`;
  const [calendar, primary, secondary] = await Promise.all([
    fetchData<CalendarPayload>("https://api.nasdaq.com/api/market-info", "nasdaq-calendar"),
    fetchData<NasdaqPayload>(`https://api.nasdaq.com/api/quote/COMP/historical?${query}`, "nasdaq-history"),
    fetchData<TencentPayload>(tencentUrl, "tencent"),
  ]);
  const through = closedSessionCutoff(now, calendar);
  const expected = lastClosedDate(now, calendar);
  let bars = primary && usableHistory(() => readCompositeBars(primary, from, through), from);
  let source: CompositeHistory["source"] = "nasdaq";
  const closeTime = through === date ? sessionClose(date, calendar) : undefined;
  const backup = secondary && usableHistory(() => readTencentBars(secondary, from, through, closeTime), from);
  if (backup && (!bars || backup[backup.length - 1].date > bars[bars.length - 1].date)) {
    bars = backup;
    source = "tencent";
  }
  const end = bars?.at(-1)?.date;
  if (bars && end && end >= cached.bars[cached.bars.length - 1].date) {
    cached = { bars, source, historical: end < expected };
  } else {
    cached = { ...cached, historical: true };
  }
  // Recheck published prices at most one minute later, including at the close.
  const interval = 60_000;
  retryAt = (Math.floor(now.getTime() / interval) + 1) * interval;
  return cached;
}
