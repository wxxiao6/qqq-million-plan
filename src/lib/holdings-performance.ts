import { decimal, roundMoney, sumMoney } from "./decimal";
import type { Position } from "@/server/ledger";

export type PerformanceNav = { symbol: string; asOf: string; nav: number };
export type PerformancePoint = {
  date: string;
  pnl: number | null;
  marketValue: number | null;
  cost: number | null;
  activeFundCount: number;
  valuedFundCount: number;
};

const MAX_NAV_AGE_DAYS = 10;

function ageInDays(older: string, newer: string) {
  return (Date.parse(`${newer}T00:00:00Z`) - Date.parse(`${older}T00:00:00Z`)) / 86_400_000;
}

/**
 * Rebuilds contribution-neutral holding P&L from confirmed lots and published NAVs.
 * A lot enters on T day, or recordedOn for a starting-balance snapshot. Incomplete
 * dates and stale/missing NAVs stay visible as coverage gaps instead of zeroes.
 */
export function buildHoldingsPerformance(positions: Position[], history: PerformanceNav[], today: string, days = 180) {
  const startDate = new Date(`${today}T00:00:00Z`);
  startDate.setUTCDate(startDate.getUTCDate() - days + 1);
  const firstDate = startDate.toISOString().slice(0, 10);
  const settled = positions.filter((position) => position.status === "settled");
  const lots = settled.filter((position) => position.shares != null && position.shares > 0 && Number.isFinite(position.cost) && position.cost >= 0)
    .map((position) => ({ position, effectiveDate: position.tDate ?? position.recordedOn }))
    .filter((row): row is { position: Position; effectiveDate: string } => Boolean(row.effectiveDate && /^\d{4}-\d{2}-\d{2}$/.test(row.effectiveDate)));
  const excludedPositionCount = settled.length - lots.length;
  const bySymbol = new Map<string, PerformanceNav[]>();
  for (const row of history.filter((item) => item.nav > 0 && Number.isFinite(item.nav) && item.asOf <= today)) {
    const rows = bySymbol.get(row.symbol) ?? [];
    rows.push(row);
    bySymbol.set(row.symbol, rows);
  }
  for (const rows of bySymbol.values()) rows.sort((a, b) => a.asOf.localeCompare(b.asOf));
  const symbolsInScope = new Set(lots.map(({ position }) => position.symbol));
  const scopedHistory = history.filter((row) => symbolsInScope.has(row.symbol));
  const tradeDates = lots.map(({ position }) => position.tDate).filter((date): date is string => Boolean(date && date >= firstDate && date <= today));
  const timeline = [...new Set([...scopedHistory.map((row) => row.asOf), ...tradeDates].filter((date) => date >= firstDate && date <= today))].sort();
  const points: PerformancePoint[] = timeline.map((date) => {
    const active = lots.filter((lot) => lot.effectiveDate <= date);
    const symbols = [...new Set(active.map(({ position }) => position.symbol))];
    if (!symbols.length) return { date, pnl: null, marketValue: null, cost: null, activeFundCount: 0, valuedFundCount: 0 };
    const currentNavs = new Map<string, PerformanceNav>();
    for (const symbol of symbols) {
      const tradedToday = active.filter(({ position }) => position.symbol === symbol && position.tDate === date);
      const tradePrices = [...new Set(tradedToday.map(({ position }) => position.tNav).filter((nav): nav is number => nav != null && Number.isFinite(nav) && nav > 0))];
      if (tradePrices.length > 1) continue;
      const rows = bySymbol.get(symbol) ?? [];
      const row = [...rows].reverse().find((item) => item.asOf <= date);
      if (tradedToday.length && tradePrices.length === 1) currentNavs.set(symbol, { symbol, asOf: date, nav: tradePrices[0] });
      else if (row?.asOf === date) currentNavs.set(symbol, row);
      else if (!tradedToday.length && row && ageInDays(row.asOf, date) <= MAX_NAV_AGE_DAYS) currentNavs.set(symbol, row);
    }
    if (currentNavs.size !== symbols.length) return { date, pnl: null, marketValue: null, cost: null, activeFundCount: symbols.length, valuedFundCount: currentNavs.size };
    const marketValue = sumMoney(active.map(({ position }) => decimal(position.shares!).mul(currentNavs.get(position.symbol)!.nav).toNumber()));
    const cost = sumMoney(active.map(({ position }) => position.cost));
    return { date, pnl: roundMoney(decimal(marketValue).minus(cost).toNumber()), marketValue, cost, activeFundCount: symbols.length, valuedFundCount: currentNavs.size };
  });
  const latestDataDate = scopedHistory.filter((row) => row.nav > 0 && Number.isFinite(row.nav) && row.asOf <= today)
    .map((row) => row.asOf).sort().at(-1) ?? null;
  const gaps = points.filter((point) => point.activeFundCount > 0 && point.pnl == null).length;
  const latestCompletePoint = [...points].reverse().find((point) => point.pnl != null) ?? null;
  return { points, firstDate, latestDataDate, latestCompletePoint, excludedPositionCount, gapCount: gaps };
}
