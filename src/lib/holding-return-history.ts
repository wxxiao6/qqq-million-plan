import { decimal, roundMoney, sumMoney } from "./decimal";
import { isISODate, isWeekdayISO, shiftISO } from "./format";
import { buildAssetDays, type AssetDay } from "./holding-asset-history";
import { effectivePlatformKey } from "./named-platform";

export const RETURN_WINDOW_DAYS = 30;

type HistoryIdentity = { account: string; platformKey?: string | null; symbol: string; exposure: "nasdaq" | "fund" };
export type HistoryLot = HistoryIdentity & {
  status: "settled" | "pending" | "failed" | "cancelled"; shares: number | null; cost: number; cashDebited: number;
  executionOn?: string | null; recordedOn?: string | null; confirmedOn?: string | null; closedOn?: string | null;
  tDate: string | null; coveredOn: string | null; estimated: number;
};
export type HistoryBaseline = HistoryIdentity & { id: number; asOf: string; shares: number };
export type HistoryNav = { symbol: string; date: string; nav: number };

type HoldingDay = {
  active: boolean; hasQuote: boolean; gain: number | null; bookedCost: number;
};
export type HoldingReturnSeries = HistoryIdentity & {
  days: HoldingDay[];
  assets?: ReturnType<typeof buildAssetDays>;
  undatedCount: number;
  estimated: boolean;
  pendingCash: number;
  pendingCount: number;
};
export type HoldingReturnHistory = { dates: string[]; series: HoldingReturnSeries[]; currentAssets?: AssetDay };
export type HoldingReturnPoint = {
  date: string; cumulative: number | null; daily: number | null;
  missingFundCount: number; bookedCost: number;
};

export function holdingReturnStart(today: string) {
  return shiftISO(today, 1 - RETURN_WINDOW_DAYS);
}

type HoldingEvent = { date: string; shares: number; cost: number; balance: boolean; estimated: boolean };

function prepareSeries(identity: HistoryIdentity, lots: HistoryLot[], balances: HistoryBaseline[], dates: string[], start: string, quotes: Map<string, number>, assetDates?: string[]): HoldingReturnSeries {
  // Retain the most recent revision for a cutoff. It applies after the price
  // movement for that date and may cover rows imported later.
  const revisions = new Map<string, HistoryBaseline>();
  for (const balance of balances) {
    if (!isISODate(balance.asOf)) continue;
    const previous = revisions.get(balance.asOf);
    if (!previous || previous.id < balance.id) revisions.set(balance.asOf, balance);
  }
  const events: HoldingEvent[] = [...revisions.values()].map(({ asOf, shares }) => ({ date: asOf, shares, cost: 0, balance: true, estimated: false }));
  const cutoffs = [...revisions.keys()];
  let undatedCount = 0;
  const pending = lots.filter((lot) => lot.status === "pending");
  for (const lot of lots) {
    if (lot.status !== "settled") continue;
    if (lot.shares == null || !lot.coveredOn || !isISODate(lot.coveredOn)) { undatedCount++; continue; }
    const economicDate = lot.tDate && isISODate(lot.tDate) ? lot.tDate : lot.coveredOn;
    const crossesCutoff = cutoffs.some((cutoff) => economicDate <= cutoff && cutoff < lot.coveredOn!);
    events.push({ date: crossesCutoff ? lot.coveredOn : economicDate, shares: lot.shares, cost: lot.cost, balance: false, estimated: Boolean(lot.estimated) });
  }
  events.sort((a, b) => a.date.localeCompare(b.date) || Number(a.balance) - Number(b.balance));
  let shares = decimal(0);
  let estimated = false;
  let estimateInBalance = false;
  let nextEvent = 0;
  let previous = shiftISO(start, -1);
  while (!isWeekdayISO(previous) && !quotes.has(previous)) previous = shiftISO(previous, -1);
  function apply(event: HoldingEvent) {
    shares = event.balance ? decimal(event.shares) : shares.plus(event.shares);
    estimateInBalance = !event.balance && (estimateInBalance || event.estimated);
  }
  const days = dates.map((date): HoldingDay => {
    while (events[nextEvent] && events[nextEvent].date < date) apply(events[nextEvent++]);
    const opening = shares;
    const estimatedOpening = estimateInBalance;
    let booked = decimal(0);
    while (events[nextEvent]?.date === date) {
      const event = events[nextEvent++];
      apply(event);
      booked = booked.plus(event.cost);
    }
    const nav = quotes.get(date);
    const prior = quotes.get(previous);
    const active = opening.gt(0) || shares.gt(0);
    const gain = !active ? null : nav == null || (opening.gt(0) && prior == null) ? null :
      opening.gt(0) ? roundMoney(opening.times(decimal(nav).minus(prior!))) : 0;
    if (isWeekdayISO(date) || nav != null) {
      previous = date;
      estimated ||= active && (estimatedOpening || estimateInBalance);
    }
    return { active, hasQuote: nav != null, gain, bookedCost: roundMoney(booked) };
  });
  return {
    ...identity, days, undatedCount, estimated,
    ...(assetDates && { assets: buildAssetDays(lots, revisions, assetDates, quotes) }),
    pendingCash: sumMoney(pending.map((lot) => lot.cashDebited)), pendingCount: pending.length,
  };
}

/** Prepare an independently filterable time series for each fund share and purchase platform. */
export function buildHoldingReturnHistory(lots: HistoryLot[], balances: HistoryBaseline[], navs: HistoryNav[], today: string, includeAssets = false): HoldingReturnHistory {
  const start = holdingReturnStart(today);
  const quoteDates = new Set<string>();
  const quotes = new Map<string, Map<string, number>>();
  for (const { symbol, date, nav } of navs) {
    if (!isISODate(date) || date > today || !Number.isFinite(nav) || nav <= 0) continue;
    quoteDates.add(date);
    if (!quotes.has(symbol)) quotes.set(symbol, new Map());
    quotes.get(symbol)!.set(date, nav);
  }
  const isValuationDay = (date: string) => isWeekdayISO(date) || quoteDates.has(date);
  const calendar: string[] = [];
  for (let date = start; date <= today; date = shiftISO(date, 1)) calendar.push(date);
  const dates = calendar.filter(isValuationDay);
  const keys = new Map<string, { identity: HistoryIdentity; lots: HistoryLot[]; balances: HistoryBaseline[] }>();
  function byIdentity({ account, platformKey, symbol, exposure }: HistoryIdentity) {
    const key = JSON.stringify([effectivePlatformKey(account, platformKey), symbol]);
    if (!keys.has(key)) keys.set(key, { identity: { account, ...(platformKey && { platformKey }), symbol, exposure }, lots: [], balances: [] });
    return keys.get(key)!;
  }
  for (const lot of lots) byIdentity(lot).lots.push(lot);
  for (const baseline of balances) byIdentity(baseline).balances.push(baseline);
  return { dates, series: [...keys.values()].map(({ identity, lots, balances }) =>
    prepareSeries(identity, lots, balances, dates, start, quotes.get(identity.symbol) ?? new Map(), includeAssets ? calendar : undefined)) };
}

/** Include gains only when all active fund shares in the chosen scope are comparable. */
export function summarizeHoldingReturnHistory(dates: string[], series: HoldingReturnSeries[]) {
  const through = dates.findLastIndex((_, i) => series.some((row) => row.days[i].active && row.days[i].hasQuote));
  const first = dates.findIndex((_, i) => series.some((row) => row.days[i].active));
  const points: HoldingReturnPoint[] = [];
  let cumulative = decimal(0);
  let skippedIntervals = 0;
  for (let i = first; first >= 0 && i <= through; i++) {
    const active = series.filter((row) => row.days[i].active);
    if (!isWeekdayISO(dates[i]) && !active.some((row) => row.days[i].hasQuote)) continue;
    const missingFundCount = new Set(active.filter((row) => row.days[i].gain == null).map((row) => row.symbol)).size;
    if (missingFundCount) skippedIntervals++;
    const daily = active.length && !missingFundCount ? sumMoney(active.map((row) => row.days[i].gain!)) : null;
    if (daily != null) cumulative = cumulative.plus(daily);
    points.push({
      date: dates[i], daily, cumulative: daily == null ? null : roundMoney(cumulative), missingFundCount,
      bookedCost: sumMoney(active.map((row) => row.days[i].bookedCost)),
    });
  }
  return {
    points, skippedIntervals, hasDatedHoldings: first >= 0,
    pendingCount: series.reduce((sum, row) => sum + row.pendingCount, 0),
    pendingCash: sumMoney(series.map((row) => row.pendingCash)),
    undatedCount: series.reduce((sum, row) => sum + row.undatedCount, 0),
    estimated: series.some((row) => row.estimated),
  };
}
