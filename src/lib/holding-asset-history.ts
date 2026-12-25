import { decimal, roundMoney, sumMoney } from "./decimal";
import { isISODate } from "./format";
import type { HistoryBaseline, HistoryLot, HoldingReturnSeries } from "./holding-return-history";

export type AssetDay = { date: string; marketValue: number | null; pendingCash: number };
export type AssetPoint = AssetDay & { total: number | null };
type AssetEvent =
  | { date: string; kind: "cash"; amount: number }
  | { date: string; kind: "units"; shares: number; tDate: string | null }
  | { date: string; kind: "balance"; shares: number };

/** One fund on one platform. Cash is held on [debit, confirmation or closure). */
export function buildAssetDays(lots: HistoryLot[], revisions: Map<string, HistoryBaseline>, dates: string[], quotes: Map<string, number>) {
  const events: AssetEvent[] = [...revisions.values()].map(({ asOf, shares }) => ({ date: asOf, kind: "balance", shares }));
  const cutoffs = [...revisions.keys()].sort();
  let undatedCount = 0;
  for (const lot of lots) {
    const debit = lot.executionOn ?? (lot.status !== "settled" ? lot.recordedOn : null);
    let end = lot.status === "pending" ? null : lot.closedOn;
    if (lot.status === "settled") {
      const covered = lot.coveredOn;
      if (lot.shares == null || !covered || !isISODate(covered)) { undatedCount++; continue; }
      end = covered;
      // Estimated units enter the ledger on processing day, but a balance
      // already covering their T date supersedes them even before processing.
      if (lot.estimated && lot.confirmedOn && isISODate(lot.confirmedOn) && lot.confirmedOn > covered) {
        const cutoff = cutoffs.find(date => date >= covered);
        end = cutoff && cutoff < lot.confirmedOn ? cutoff : lot.confirmedOn;
      }
      events.push({ date: end, kind: "units", shares: lot.shares, tDate: lot.tDate });
    } else if (lot.status !== "pending" && (!end || !isISODate(end))) continue;
    if (!debit || !isISODate(debit)) {
      if (lot.status === "pending") undatedCount++;
      continue;
    }
    if (end && debit >= end) continue;
    events.push({ date: debit, kind: "cash", amount: lot.cashDebited });
    if (end) events.push({ date: end, kind: "cash", amount: -lot.cashDebited });
  }
  // A same-day revision replaces all units covered on or before the cutoff.
  events.sort((a, b) => a.date.localeCompare(b.date) || Number(a.kind === "balance") - Number(b.kind === "balance"));
  let shares = decimal(0), cash = decimal(0), next = 0, requiredNav = "";
  let navDate = "";
  for (const date of quotes.keys()) if (date < dates[0] && date > navDate) navDate = date;
  const days: AssetDay[] = [];
  for (const date of dates) {
    while (events[next] && events[next].date <= date) {
      const event = events[next++];
      if (event.kind === "cash") cash = cash.plus(event.amount);
      else if (event.kind === "balance") { shares = decimal(event.shares); requiredNav = ""; }
      else {
        shares = shares.plus(event.shares);
        if (event.tDate && event.tDate > requiredNav) requiredNav = event.tDate;
      }
    }
    if (quotes.has(date)) navDate = date;
    if (!next) continue;
    const nav = quotes.get(navDate);
    const marketValue = shares.isZero() ? 0 : nav == null || navDate < requiredNav ? null : roundMoney(shares.times(nav));
    days.push({ date, marketValue, pendingCash: roundMoney(cash) });
  }
  return { days, undatedCount };
}

export function summarizeHoldingAssets(series: HoldingReturnSeries[], period: 7 | 30, current?: AssetDay) {
  const byDate = new Map<string, AssetDay[]>();
  let undatedCount = 0;
  for (const row of series) {
    if (!row.assets) continue;
    undatedCount += row.assets.undatedCount;
    for (const day of row.assets.days.slice(-period)) {
      if (!byDate.has(day.date)) byDate.set(day.date, []);
      byDate.get(day.date)!.push(day);
    }
  }
  // Today uses the same filtered ledger valuation as the holdings header.
  // Historical NAV backfills and undated imports can differ from that snapshot.
  if (current) byDate.set(current.date, [current]);
  const points = [...byDate.keys()].sort().map((date): AssetPoint => {
    const rows = byDate.get(date)!;
    const values = rows.map(row => row.marketValue);
    const marketValue = values.every(value => value != null) ? sumMoney(values) : null;
    const pendingCash = sumMoney(rows.map(row => row.pendingCash));
    return { date, marketValue, pendingCash, total: marketValue == null ? null : sumMoney([marketValue, pendingCash]) };
  });
  return { points, undatedCount };
}
